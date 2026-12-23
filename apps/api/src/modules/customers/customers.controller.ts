import { Body, Controller, Get, NotFoundException, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser } from '@nexora/types';
import {
  nonNegativeMinorSchema,
  paginationQuerySchema,
  recordAccountPaymentSchema,
  sriLankaPhoneSchema,
  type RecordAccountPaymentInput,
} from '@nexora/validation';
import { z } from 'zod';
import {
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { serializeSafeJson } from '../../common/filters/global-exception.filter';
import type { TenantScopedRequest } from '../../common/guards/tenant-resolution.guard';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';

const createCustomerSchema = z
  .object({
    name: z.string().trim().min(2).max(140),
    phone: sriLankaPhoneSchema,
    email: z.string().trim().email().max(160).optional(),
    address: z.string().trim().max(400).optional(),
    creditLimitMinor: nonNegativeMinorSchema.default(0),
    notes: z.string().trim().max(400).optional(),
  })
  .strict();

@ApiTags('Customers & Credit Accounts')
@Controller('customers')
@RequireModules('core.customers')
export class CustomersController {
  constructor(private readonly idempotency: IdempotencyService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.CUSTOMER_READ)
  async list(
    @Req() req: TenantScopedRequest,
    @Query(new ZodValidationPipe(paginationQuerySchema))
    pagination?: { page: number; pageSize: number; search?: string },
  ) {
    const page = pagination?.page ?? 1;
    const pageSize = pagination?.pageSize ?? 25;
    const search = pagination?.search?.trim();
    const where = {
      isActive: true,
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' as const } },
              { phone: { contains: search, mode: 'insensitive' as const } },
              { code: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const [total, items] = await Promise.all([
      req.tenantDb!.customer.count({ where }),
      req.tenantDb!.customer.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { name: 'asc' },
      }),
    ]);
    return serializeSafeJson({
      items,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    });
  }

  @Post()
  @RequirePermissions(PERMISSIONS.CUSTOMER_WRITE)
  async create(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createCustomerSchema))
    body: z.infer<typeof createCustomerSchema>,
  ) {
    const code = `CUST-${Date.now().toString().slice(-6)}`;
    const customer = await req.tenantDb!.customer.create({
      data: {
        code,
        name: body.name,
        phone: body.phone,
        email: body.email,
        address: body.address,
        creditLimitMinor: BigInt(body.creditLimitMinor),
        notes: body.notes,
      },
    });
    await req.tenantDb!.auditEvent.create({
      data: {
        actorUserId: user.id,
        action: 'CUSTOMER.CREATED',
        entityType: 'Customer',
        entityId: customer.id,
      },
    });
    return serializeSafeJson(customer);
  }

  @Get(':customerId/statement')
  @RequirePermissions(PERMISSIONS.CUSTOMER_READ)
  async getStatement(
    @Req() req: TenantScopedRequest,
    @Param('customerId') customerId: string,
  ) {
    const db = req.tenantDb!;
    const customer = await db.customer.findUnique({ where: { id: customerId } });
    if (!customer) {
      throw new NotFoundException({ code: 'CUSTOMER_NOT_FOUND', message: 'Customer not found' });
    }

    const [sales, payments] = await Promise.all([
      db.sale.findMany({
        where: { customerId, status: { not: 'HELD' } },
        include: { payments: true, invoice: { select: { invoiceNumber: true } } },
        orderBy: { createdAt: 'asc' },
        take: 250,
      }),
      db.customerPayment.findMany({
        where: { customerId },
        orderBy: { receivedAt: 'asc' },
        take: 250,
      }),
    ]);

    const creditCharges = sales
      .map((s) => {
        const creditMinor = s.payments
          .filter((p) => p.method === 'CREDIT')
          .reduce((sum, p) => sum + p.amountMinor, 0n);
        return {
          date: s.completedAt ?? s.createdAt,
          reference: s.invoice?.invoiceNumber ?? s.saleNumber,
          creditMinor,
        };
      })
      .filter((c) => c.creditMinor > 0n);

    // FIFO allocation of received payments against oldest credit charges for accurate receivable ageing
    let unallocatedPaid = payments.reduce((sum, p) => sum + p.amountMinor, 0n);
    const nowMs = Date.now();
    const ageing = {
      current0To30Minor: 0n,
      days31To60Minor: 0n,
      days61To90Minor: 0n,
      over90DaysMinor: 0n,
    };

    for (const charge of creditCharges) {
      const covered = unallocatedPaid >= charge.creditMinor ? charge.creditMinor : unallocatedPaid;
      unallocatedPaid -= covered;
      const openMinor = charge.creditMinor - covered;
      if (openMinor > 0n) {
        const ageDays = Math.floor((nowMs - charge.date.getTime()) / (24 * 60 * 60 * 1000));
        if (ageDays <= 30) ageing.current0To30Minor += openMinor;
        else if (ageDays <= 60) ageing.days31To60Minor += openMinor;
        else if (ageDays <= 90) ageing.days61To90Minor += openMinor;
        else ageing.over90DaysMinor += openMinor;
      }
    }

    const rawEntries = [
      ...creditCharges.map((c) => ({
        date: c.date,
        type: 'CREDIT_SALE' as const,
        reference: c.reference,
        notes: 'Credit invoice',
        debitMinor: c.creditMinor,
        creditMinor: 0n,
      })),
      ...payments.map((p) => ({
        date: p.receivedAt,
        type: 'PAYMENT' as const,
        reference: p.paymentNumber,
        notes: p.referenceNo ?? p.notes ?? p.method,
        debitMinor: 0n,
        creditMinor: p.amountMinor,
      })),
    ].sort((a, b) => a.date.getTime() - b.date.getTime());

    let running = 0n;
    const entries = rawEntries.map((e) => {
      running += e.debitMinor - e.creditMinor;
      return {
        date: e.date.toISOString(),
        type: e.type,
        reference: e.reference,
        notes: e.notes,
        debitMinor: e.debitMinor,
        creditMinor: e.creditMinor,
        runningBalanceMinor: running,
      };
    });

    return serializeSafeJson({
      customer,
      totalCreditBilledMinor: creditCharges.reduce((s, c) => s + c.creditMinor, 0n),
      totalSettledMinor: payments.reduce((s, p) => s + p.amountMinor, 0n),
      currentBalanceMinor: customer.balanceMinor,
      ageing,
      entries,
    });
  }

  @Get(':customerId/payments')
  @RequirePermissions(PERMISSIONS.CUSTOMER_READ)
  async listPayments(
    @Req() req: TenantScopedRequest,
    @Param('customerId') customerId: string,
  ) {
    const items = await req.tenantDb!.customerPayment.findMany({
      where: { customerId },
      orderBy: { receivedAt: 'desc' },
      take: 100,
    });
    return serializeSafeJson(items);
  }

  @Post(':customerId/payments')
  @RequirePermissions(PERMISSIONS.CUSTOMER_PAYMENT_WRITE)
  async recordPayment(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('customerId') customerId: string,
    @Body(new ZodValidationPipe(recordAccountPaymentSchema)) body: RecordAccountPaymentInput,
  ) {
    return this.idempotency.execute({
      db: req.tenantDb!,
      scope: `CUSTOMER_PAYMENT:${customerId}`,
      key: body.idempotencyKey,
      payload: body,
      handler: async () => {
        const customer = await req.tenantDb!.customer.findUnique({ where: { id: customerId } });
        if (!customer) {
          throw new NotFoundException({ code: 'CUSTOMER_NOT_FOUND', message: 'Customer not found' });
        }
        const paymentNumber = `CPAY-${Date.now().toString().slice(-7)}`;
        const created = await req.tenantDb!.$transaction(async (tx) => {
          const pay = await tx.customerPayment.create({
            data: {
              paymentNumber,
              idempotencyKey: body.idempotencyKey,
              customerId: customer.id,
              saleId: body.saleId,
              amountMinor: BigInt(body.amountMinor),
              method: body.method,
              referenceNo: body.referenceNo,
              notes: body.notes,
              receivedById: user.id,
            },
          });
          await tx.customer.update({
            where: { id: customer.id },
            data: { balanceMinor: { decrement: BigInt(body.amountMinor) } },
          });
          await tx.auditEvent.create({
            data: {
              actorUserId: user.id,
              action: 'CUSTOMER.PAYMENT_ALLOCATED',
              entityType: 'CustomerPayment',
              entityId: pay.id,
              metadata: {
                customerId: customer.id,
                saleId: body.saleId,
                amountMinor: body.amountMinor,
              },
            },
          });
          return pay;
        });
        return serializeSafeJson(created);
      },
    });
  }
}
