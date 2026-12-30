import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ALL_PRODUCT_EDITIONS } from '@nexora/configuration';
import type { ControlPrisma } from '@nexora/db-control';
import { formatMinorToDecimal } from '@nexora/money';
import { toCsv } from '@nexora/utilities';
import type {
  AcceptCommercialQuotationInput,
  AddLeadActivityInput,
  AddOfferingPriceInput,
  CancelSubscriptionInput,
  ChangeSubscriptionPlanInput,
  CreateCommercialQuotationInput,
  CreateNexoraCreditInput,
  CreateOfferingInput,
  RenewSubscriptionInput,
  UpdateLeadInput,
  UpdateOfferingInput,
} from '@nexora/validation';
import { serializeSafeJson } from '../../common/filters/global-exception.filter';
import { ControlPrismaService } from '../../common/prisma/control-prisma.service';

type Tx = ControlPrisma.TransactionClient;
type Period = 'MONTHLY' | 'ANNUAL';

const DAY_MS = 24 * 60 * 60 * 1000;
const RENEWAL_NOTICE_DAYS = 30;
const INVOICE_DUE_DAYS = 14;

/** Adds one billing period, clamping to the last day of a shorter month. */
export function addBillingPeriod(date: Date, period: Period): Date {
  const next = new Date(date);
  const day = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + (period === 'ANNUAL' ? 12 : 1));
  const lastDay = new Date(
    Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0),
  ).getUTCDate();
  next.setUTCDate(Math.min(day, lastDay));
  return next;
}

export function resolveSubscriptionStatus(
  renewalDate: Date,
  gracePeriodDays: number,
  now: Date,
): 'ACTIVE' | 'RENEWAL_DUE' | 'GRACE_PERIOD' | 'SUSPENDED' {
  const untilRenewal = renewalDate.getTime() - now.getTime();
  if (untilRenewal > RENEWAL_NOTICE_DAYS * DAY_MS) return 'ACTIVE';
  if (untilRenewal > 0) return 'RENEWAL_DUE';
  return -untilRenewal <= gracePeriodDays * DAY_MS ? 'GRACE_PERIOD' : 'SUSPENDED';
}

@Injectable()
export class CommercialService {
  constructor(private readonly db: ControlPrismaService) {}

  private audit(
    tx: Tx,
    adminUserId: string,
    action: string,
    entityType: string,
    entityId: string,
    metadata: ControlPrisma.InputJsonObject = {},
  ) {
    return tx.adminAuditLog.create({
      data: { adminUserId, action, entityType, entityId, metadata },
    });
  }

  // --- SA-09 / SA-10: catalogue, plans and versioned prices ---

  async listOfferings() {
    const items = await this.db.commercialOffering.findMany({
      include: {
        productEdition: { select: { code: true, name: true, readinessStatus: true } },
        priceVersions: { orderBy: { version: 'desc' } },
      },
      orderBy: [{ kind: 'asc' }, { code: 'asc' }],
    });
    return serializeSafeJson(items);
  }

  async createOffering(params: { input: CreateOfferingInput; adminUserId: string }) {
    const { input } = params;
    const definition = ALL_PRODUCT_EDITIONS.find((e) => e.code === input.productEditionCode);
    const allowed = new Set<string>(
      definition
        ? definition.defaultModules
        : ALL_PRODUCT_EDITIONS.filter((e) => !e.requiresHealthcareBoundary).flatMap(
            (e) => e.defaultModules,
          ),
    );
    const modules =
      input.includedModules ??
      (input.kind === 'PLAN' && definition ? [...definition.defaultModules] : []);
    const unknown = modules.filter((m) => !allowed.has(m));
    if (unknown.length > 0) {
      throw new BadRequestException({
        code: 'OFFERING_MODULE_NOT_ALLOWED',
        message: `Modules not available for this offering: ${unknown.join(', ')}`,
      });
    }
    if (await this.db.commercialOffering.findUnique({ where: { code: input.code } })) {
      throw new ConflictException({
        code: 'OFFERING_CODE_EXISTS',
        message: `Offering code "${input.code}" already exists`,
      });
    }
    const edition = input.productEditionCode
      ? await this.db.productEdition.findUniqueOrThrow({
          where: { code: input.productEditionCode },
        })
      : null;

    const created = await this.db.$transaction(async (tx) => {
      const offering = await tx.commercialOffering.create({
        data: {
          code: input.code,
          kind: input.kind,
          name: input.name,
          description: input.description,
          productEditionId: edition?.id,
          includedModules: [...new Set(modules)],
          branchLimit: input.branchLimit,
          terminalLimit: input.terminalLimit,
          userLimit: input.userLimit,
          priceVersions: {
            create: input.prices.map((p, i) => ({
              version: i + 1,
              billingPeriod: p.billingPeriod,
              setupFeeMinor: BigInt(p.setupFeeMinor),
              recurringFeeMinor: BigInt(p.recurringFeeMinor),
              effectiveFrom: p.effectiveFrom ? new Date(p.effectiveFrom) : new Date(),
              createdById: params.adminUserId,
            })),
          },
        },
        include: { priceVersions: true },
      });
      await this.audit(tx, params.adminUserId, 'OFFERING.CREATED', 'CommercialOffering', offering.id, {
        code: offering.code,
      });
      return offering;
    });
    return serializeSafeJson(created);
  }

  async updateOffering(params: {
    offeringId: string;
    input: UpdateOfferingInput;
    adminUserId: string;
  }) {
    const current = await this.db.commercialOffering.findUnique({
      where: { id: params.offeringId },
      include: { productEdition: true },
    });
    if (!current) {
      throw new NotFoundException({ code: 'OFFERING_NOT_FOUND', message: 'Offering not found' });
    }
    if (params.input.isPublic && current.productEdition?.readinessStatus !== 'AVAILABLE') {
      throw new BadRequestException({
        code: 'PUBLIC_PRICE_REQUIRES_AVAILABLE_EDITION',
        message: 'Prices can be published only for an edition with AVAILABLE readiness',
      });
    }
    const updated = await this.db.$transaction(async (tx) => {
      const row = await tx.commercialOffering.update({
        where: { id: current.id },
        data: params.input,
      });
      await this.audit(
        tx,
        params.adminUserId,
        'OFFERING.UPDATED',
        'CommercialOffering',
        row.id,
        params.input,
      );
      return row;
    });
    return serializeSafeJson(updated);
  }

  /** Prices are append-only: earlier versions stay intact for issued quotes and contracts. */
  async addPriceVersion(params: {
    offeringId: string;
    input: AddOfferingPriceInput;
    adminUserId: string;
  }) {
    const created = await this.db.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM commercial_offerings WHERE id = ${params.offeringId} FOR UPDATE`;
      if (locked.length === 0) {
        throw new NotFoundException({ code: 'OFFERING_NOT_FOUND', message: 'Offering not found' });
      }
      const last = await tx.offeringPriceVersion.aggregate({
        where: { offeringId: params.offeringId },
        _max: { version: true },
      });
      const row = await tx.offeringPriceVersion.create({
        data: {
          offeringId: params.offeringId,
          version: (last._max.version ?? 0) + 1,
          billingPeriod: params.input.billingPeriod,
          setupFeeMinor: BigInt(params.input.setupFeeMinor),
          recurringFeeMinor: BigInt(params.input.recurringFeeMinor),
          effectiveFrom: params.input.effectiveFrom
            ? new Date(params.input.effectiveFrom)
            : new Date(),
          createdById: params.adminUserId,
        },
      });
      await this.audit(
        tx,
        params.adminUserId,
        'OFFERING.PRICE_VERSION_ADDED',
        'OfferingPriceVersion',
        row.id,
        { version: row.version, recurringFeeMinor: params.input.recurringFeeMinor },
      );
      return row;
    });
    return serializeSafeJson(created);
  }

  private async currentPrice(tx: Tx, offeringId: string, billingPeriod: Period, at: Date) {
    const price = await tx.offeringPriceVersion.findFirst({
      where: { offeringId, billingPeriod, effectiveFrom: { lte: at } },
      orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
    });
    if (!price) {
      throw new BadRequestException({
        code: 'NO_EFFECTIVE_PRICE',
        message: `No ${billingPeriod} price is in effect for this offering`,
      });
    }
    return price;
  }

  /** Demo Portal feed: published offerings of AVAILABLE editions only. */
  async listPublicPlans() {
    const now = new Date();
    const items = await this.db.commercialOffering.findMany({
      where: {
        isPublic: true,
        isActive: true,
        productEdition: { readinessStatus: 'AVAILABLE', requiresHealthcareBoundary: false },
      },
      include: {
        productEdition: { select: { code: true, name: true } },
        priceVersions: {
          where: { effectiveFrom: { lte: now } },
          orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
        },
      },
      orderBy: { code: 'asc' },
    });
    return serializeSafeJson({
      plans: items.map((o) => ({
        code: o.code,
        kind: o.kind,
        name: o.name,
        description: o.description,
        edition: o.productEdition,
        includedModules: o.includedModules,
        limits: { branches: o.branchLimit, terminals: o.terminalLimit, users: o.userLimit },
        prices: (['MONTHLY', 'ANNUAL'] as const).flatMap((period) => {
          const p = o.priceVersions.find((v) => v.billingPeriod === period);
          return p
            ? [
                {
                  billingPeriod: period,
                  version: p.version,
                  currencyCode: p.currencyCode,
                  setupFeeMinor: p.setupFeeMinor,
                  recurringFeeMinor: p.recurringFeeMinor,
                },
              ]
            : [];
        }),
      })),
    });
  }

  // --- SA-11: leads ---

  async updateLead(params: { leadId: string; input: UpdateLeadInput; adminUserId: string }) {
    const lead = await this.db.lead.findUnique({ where: { id: params.leadId } });
    if (!lead) throw new NotFoundException({ code: 'LEAD_NOT_FOUND', message: 'Lead not found' });
    if (params.input.assignedToId) {
      const admin = await this.db.adminUser.findUnique({
        where: { id: params.input.assignedToId },
      });
      if (!admin?.isActive) {
        throw new BadRequestException({
          code: 'ASSIGNEE_INVALID',
          message: 'Assign the lead to an active Nexora staff member',
        });
      }
    }
    const updated = await this.db.$transaction(async (tx) => {
      const row = await tx.lead.update({
        where: { id: lead.id },
        data: {
          ...params.input,
          ...(params.input.followUpAt ? { followUpAt: new Date(params.input.followUpAt) } : {}),
        },
      });
      await this.audit(tx, params.adminUserId, 'LEAD.UPDATED', 'Lead', lead.id, params.input);
      return row;
    });
    return serializeSafeJson(updated);
  }

  async listLeadActivities(leadId: string) {
    return serializeSafeJson(
      await this.db.leadActivity.findMany({
        where: { leadId },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    );
  }

  async addLeadActivity(params: {
    leadId: string;
    input: AddLeadActivityInput;
    adminUserId: string;
  }) {
    const lead = await this.db.lead.findUnique({ where: { id: params.leadId } });
    if (!lead) throw new NotFoundException({ code: 'LEAD_NOT_FOUND', message: 'Lead not found' });
    const row = await this.db.$transaction(async (tx) => {
      const activity = await tx.leadActivity.create({
        data: { leadId: lead.id, ...params.input, createdById: params.adminUserId },
      });
      if (lead.status === 'NEW' && params.input.type !== 'NOTE') {
        await tx.lead.update({ where: { id: lead.id }, data: { status: 'CONTACTED' } });
      }
      await this.audit(tx, params.adminUserId, 'LEAD.ACTIVITY_ADDED', 'Lead', lead.id, {
        type: params.input.type,
      });
      return activity;
    });
    return serializeSafeJson(row);
  }

  // --- SA-12: quotations ---

  async listQuotations() {
    const items = await this.db.commercialQuotation.findMany({
      include: {
        lines: { orderBy: { position: 'asc' } },
        productEdition: { select: { code: true, name: true } },
        client: { select: { referenceCode: true } },
        contract: { select: { id: true, contractRef: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return serializeSafeJson(items);
  }

  async createQuotation(params: { input: CreateCommercialQuotationInput; adminUserId: string }) {
    const { input } = params;
    const now = new Date();
    if (new Date(input.validUntil) <= now) {
      throw new BadRequestException({
        code: 'QUOTE_VALIDITY_INVALID',
        message: 'The quotation must stay valid beyond today',
      });
    }
    const created = await this.db.$transaction(async (tx) => {
      const plan = await tx.commercialOffering.findUnique({
        where: { id: input.planOfferingId },
        include: { productEdition: true },
      });
      if (!plan || plan.kind !== 'PLAN' || !plan.isActive || !plan.productEdition) {
        throw new BadRequestException({ code: 'PLAN_INVALID', message: 'Select an active plan' });
      }
      if (plan.productEdition.requiresHealthcareBoundary) {
        throw new BadRequestException({
          code: 'HEALTHCARE_SALES_BLOCKED',
          message: 'Healthcare editions cannot be sold before clinical and privacy sign-off',
        });
      }
      const customer = input.clientId
        ? await tx.client.findUnique({ where: { id: input.clientId } })
        : await tx.lead.findUnique({ where: { id: input.leadId! } });
      if (!customer) {
        throw new NotFoundException({
          code: 'QUOTE_CUSTOMER_NOT_FOUND',
          message: 'Client or lead not found',
        });
      }
      if ('productEditionId' in customer && customer.productEditionId !== plan.productEditionId) {
        throw new BadRequestException({
          code: 'PLAN_EDITION_MISMATCH',
          message: 'The plan does not match the client product edition',
        });
      }

      const lines: Array<{
        kind: 'PLAN' | 'ADD_ON' | 'SETUP' | 'HARDWARE' | 'SERVICE';
        offeringId?: string;
        priceVersionId?: string;
        description: string;
        quantity: number;
        unitPriceMinor: bigint;
        isRecurring: boolean;
      }> = [];
      const addOffering = async (
        offering: { id: string; name: string },
        kind: 'PLAN' | 'ADD_ON',
        quantity: number,
      ) => {
        const price = await this.currentPrice(tx, offering.id, input.billingPeriod, now);
        const ref = { offeringId: offering.id, priceVersionId: price.id, quantity };
        lines.push({
          ...ref,
          kind,
          description: `${offering.name} (${input.billingPeriod.toLowerCase()})`,
          unitPriceMinor: price.recurringFeeMinor,
          isRecurring: true,
        });
        if (price.setupFeeMinor > 0n) {
          lines.push({
            ...ref,
            kind: 'SETUP',
            description: `${offering.name} setup`,
            unitPriceMinor: price.setupFeeMinor,
            isRecurring: false,
          });
        }
      };
      await addOffering(plan, 'PLAN', 1);
      if (new Set(input.addOns.map((a) => a.offeringId)).size !== input.addOns.length) {
        throw new BadRequestException({
          code: 'DUPLICATE_ADD_ON',
          message: 'List each add-on once and use its quantity',
        });
      }
      for (const item of input.addOns) {
        const addOn = await tx.commercialOffering.findUnique({ where: { id: item.offeringId } });
        if (
          !addOn ||
          addOn.kind !== 'ADD_ON' ||
          !addOn.isActive ||
          (addOn.productEditionId && addOn.productEditionId !== plan.productEditionId)
        ) {
          throw new BadRequestException({
            code: 'ADD_ON_INVALID',
            message: 'An add-on is inactive or not available for this edition',
          });
        }
        await addOffering(addOn, 'ADD_ON', item.quantity);
      }
      for (const extra of input.extraLines) {
        lines.push({
          kind: extra.kind,
          description: extra.description,
          quantity: extra.quantity,
          unitPriceMinor: BigInt(extra.unitPriceMinor),
          isRecurring: false,
        });
      }

      const priced = lines.map((l, i) => ({
        ...l,
        position: i + 1,
        lineTotalMinor: l.unitPriceMinor * BigInt(l.quantity),
      }));
      const subtotal = priced.reduce((sum, l) => sum + l.lineTotalMinor, 0n);
      const recurring = priced.reduce((sum, l) => (l.isRecurring ? sum + l.lineTotalMinor : sum), 0n);
      const discount = BigInt(input.discountMinor);
      if (discount > subtotal) {
        throw new BadRequestException({
          code: 'DISCOUNT_EXCEEDS_SUBTOTAL',
          message: 'Discount cannot exceed the quotation subtotal',
        });
      }

      let quoteNumber = `NXQ-${now.getUTCFullYear()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      let revision = 1;
      if (input.revisesQuotationId) {
        await tx.$queryRaw`SELECT id FROM commercial_quotations WHERE id = ${input.revisesQuotationId} FOR UPDATE`;
        const previous = await tx.commercialQuotation.findUnique({
          where: { id: input.revisesQuotationId },
        });
        if (
          !previous ||
          previous.clientId !== (input.clientId ?? null) ||
          previous.leadId !== (input.leadId ?? null) ||
          !['DRAFT', 'APPROVED', 'REJECTED'].includes(previous.status)
        ) {
          throw new BadRequestException({
            code: 'QUOTE_NOT_REVISABLE',
            message: 'Only the open quotation of the same customer can be revised',
          });
        }
        quoteNumber = previous.quoteNumber;
        revision = previous.revision + 1;
        await tx.commercialQuotation.update({
          where: { id: previous.id },
          data: { status: 'SUPERSEDED' },
        });
      }

      const quote = await tx.commercialQuotation.create({
        data: {
          quoteNumber,
          revision,
          clientId: input.clientId,
          leadId: input.leadId,
          productEditionId: plan.productEdition.id,
          customerName: customer.businessName,
          billingPeriod: input.billingPeriod,
          subtotalMinor: subtotal,
          discountMinor: discount,
          totalMinor: subtotal - discount,
          recurringMinor: recurring,
          validUntil: new Date(input.validUntil),
          notes: input.notes,
          createdById: params.adminUserId,
          lines: { create: priced },
        },
        include: { lines: { orderBy: { position: 'asc' } } },
      });
      await this.audit(tx, params.adminUserId, 'QUOTATION.CREATED', 'CommercialQuotation', quote.id, {
        quoteNumber,
        revision,
        totalMinor: Number(quote.totalMinor),
      });
      return quote;
    });
    return serializeSafeJson(created);
  }

  async decideQuotation(params: {
    quotationId: string;
    decision: 'APPROVED' | 'REJECTED';
    adminUserId: string;
  }) {
    const from = params.decision === 'APPROVED' ? ['DRAFT' as const] : ['DRAFT' as const, 'APPROVED' as const];
    const result = await this.db.$transaction(async (tx) => {
      const changed = await tx.commercialQuotation.updateMany({
        where: {
          id: params.quotationId,
          status: { in: from },
          ...(params.decision === 'APPROVED' ? { validUntil: { gt: new Date() } } : {}),
        },
        data:
          params.decision === 'APPROVED'
            ? { status: 'APPROVED', approvedById: params.adminUserId, approvedAt: new Date() }
            : { status: 'REJECTED' },
      });
      if (changed.count === 0) {
        throw new ConflictException({
          code: 'QUOTE_STATE_CONFLICT',
          message: 'The quotation is expired, missing or no longer open for this decision',
        });
      }
      await this.audit(
        tx,
        params.adminUserId,
        `QUOTATION.${params.decision}`,
        'CommercialQuotation',
        params.quotationId,
      );
      return tx.commercialQuotation.findUniqueOrThrow({ where: { id: params.quotationId } });
    });
    return serializeSafeJson(result);
  }

  async exportQuotationCsv(quotationId: string): Promise<string> {
    const q = await this.db.commercialQuotation.findUnique({
      where: { id: quotationId },
      include: { lines: { orderBy: { position: 'asc' } } },
    });
    if (!q) {
      throw new NotFoundException({ code: 'QUOTE_NOT_FOUND', message: 'Quotation not found' });
    }
    const money = (v: bigint) => formatMinorToDecimal(Number(v));
    return toCsv(
      ['Quotation', 'Customer', 'Item', 'Quantity', 'Unit Price', 'Total', 'Currency'],
      [
        ...q.lines.map((l) => [
          `${q.quoteNumber} R${q.revision}`,
          q.customerName,
          l.description,
          l.quantity,
          money(l.unitPriceMinor),
          money(l.lineTotalMinor),
          q.currencyCode,
        ]),
        ['', '', 'Discount', '', '', money(-q.discountMinor), q.currencyCode],
        ['', '', 'Total', '', '', money(q.totalMinor), q.currencyCode],
      ],
    );
  }

  // --- SA-13 / SA-14: contract and subscription from an accepted quotation ---

  /**
   * Creates the contract, subscription and first invoice together, so their terms
   * always agree. Repeating the call returns the existing contract.
   */
  async acceptQuotation(params: {
    quotationId: string;
    input: AcceptCommercialQuotationInput;
    adminUserId: string;
  }) {
    const { input } = params;
    const result = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM commercial_quotations WHERE id = ${params.quotationId} FOR UPDATE`;
      const quote = await tx.commercialQuotation.findUnique({
        where: { id: params.quotationId },
        include: {
          lines: { include: { offering: true } },
          contract: { include: { subscription: { include: { invoices: true } } } },
        },
      });
      if (!quote) {
        throw new NotFoundException({ code: 'QUOTE_NOT_FOUND', message: 'Quotation not found' });
      }
      if (quote.contract) return { replayed: true, contract: quote.contract };
      if (quote.status !== 'APPROVED' || quote.validUntil <= new Date()) {
        throw new ConflictException({
          code: 'QUOTE_NOT_ACCEPTABLE',
          message: 'Only an approved, unexpired quotation can be accepted',
        });
      }
      const clientId = quote.clientId ?? input.clientId;
      if (!clientId || (quote.clientId && input.clientId && input.clientId !== quote.clientId)) {
        throw new BadRequestException({
          code: 'QUOTE_CLIENT_REQUIRED',
          message: 'Select the registered client for this quotation',
        });
      }
      // Serialises competing acceptances for the same client.
      await tx.$queryRaw`SELECT id FROM clients WHERE id = ${clientId} FOR UPDATE`;
      const client = await tx.client.findUnique({ where: { id: clientId } });
      if (!client || client.productEditionId !== quote.productEditionId) {
        throw new BadRequestException({
          code: 'PLAN_EDITION_MISMATCH',
          message: 'The client product edition does not match the quotation',
        });
      }
      if (await tx.contract.findUnique({ where: { contractRef: input.contractRef } })) {
        throw new ConflictException({
          code: 'CONTRACT_REF_EXISTS',
          message: `Contract reference "${input.contractRef}" already exists`,
        });
      }

      const previous = await tx.contract.findFirst({
        where: { clientId, status: 'ACTIVE' },
        orderBy: { version: 'desc' },
      });
      await tx.contract.updateMany({
        where: { clientId, status: 'ACTIVE' },
        data: { status: 'SUPERSEDED' },
      });
      const effectiveFrom = new Date(input.effectiveFrom);
      const renewalDate = addBillingPeriod(effectiveFrom, quote.billingPeriod);
      const contract = await tx.contract.create({
        data: {
          clientId,
          contractRef: input.contractRef,
          documentUrl: input.documentUrl,
          signedAt: input.signedAt ? new Date(input.signedAt) : null,
          effectiveFrom,
          termsSummary: input.termsSummary,
          version: (previous?.version ?? 0) + 1,
          previousContractId: previous?.id,
          quotationId: quote.id,
        },
      });

      // The new contract replaces earlier subscriptions; otherwise revenue counts twice.
      const replaced = await tx.subscription.findMany({
        where: { clientId, status: { not: 'CANCELLED' } },
      });
      for (const old of replaced) {
        await tx.subscription.update({
          where: { id: old.id },
          data: {
            status: 'CANCELLED',
            cancelledAt: new Date(),
            cancelReason: `Replaced by contract ${contract.contractRef}`,
          },
        });
        await tx.subscriptionEvent.create({
          data: {
            subscriptionId: old.id,
            type: 'REPLACED',
            fromStatus: old.status,
            toStatus: 'CANCELLED',
            metadata: { contractRef: contract.contractRef },
            createdById: params.adminUserId,
          },
        });
      }

      const planLine = quote.lines.find((l) => l.kind === 'PLAN')!;
      const sumOf = (kinds: string[]) =>
        quote.lines
          .filter((l) => kinds.includes(l.kind))
          .reduce((sum, l) => sum + l.lineTotalMinor, 0n);
      const entitlement = this.combineEntitlements(
        planLine.offering!,
        quote.lines.filter((l) => l.kind === 'ADD_ON'),
      );
      const subscription = await tx.subscription.create({
        data: {
          clientId,
          contractId: contract.id,
          planName: planLine.offering!.name,
          offeringId: planLine.offeringId,
          priceVersionId: planLine.priceVersionId,
          billingPeriod: quote.billingPeriod,
          recurringFeeMinor: quote.recurringMinor,
          annualHostingMinor:
            quote.billingPeriod === 'ANNUAL' ? quote.recurringMinor : quote.recurringMinor * 12n,
          setupFeeMinor: sumOf(['SETUP']),
          hardwareMinor: sumOf(['HARDWARE']),
          customisationMinor: sumOf(['SERVICE']),
          ...entitlement,
          startDate: effectiveFrom,
          expiryDate: renewalDate,
          renewalDate,
          events: {
            create: { type: 'CREATED', toStatus: 'ACTIVE', createdById: params.adminUserId },
          },
        },
      });
      if (quote.totalMinor > 0n) {
        await this.issueSubscriptionInvoice(tx, {
          clientId,
          subscriptionId: subscription.id,
          periodStart: effectiveFrom,
          amountMinor: quote.totalMinor,
          description: `${planLine.offering!.name} — ${quote.quoteNumber} R${quote.revision}`,
        });
      }
      await tx.client.update({ where: { id: clientId }, data: { renewalDate } });
      await tx.commercialQuotation.update({
        where: { id: quote.id },
        data: { status: 'ACCEPTED', acceptedAt: new Date(), clientId },
      });
      if (quote.leadId) {
        await tx.lead.update({
          where: { id: quote.leadId },
          data: { status: 'CONVERTED', convertedClientId: clientId },
        });
      }
      await this.audit(tx, params.adminUserId, 'QUOTATION.ACCEPTED', 'Contract', contract.id, {
        contractRef: contract.contractRef,
        subscriptionId: subscription.id,
      });
      return {
        replayed: false,
        contract: await tx.contract.findUniqueOrThrow({
          where: { id: contract.id },
          include: { subscription: { include: { invoices: true } } },
        }),
      };
    }, { maxWait: 10_000, timeout: 15_000 });
    return serializeSafeJson(result);
  }

  private combineEntitlements(
    plan: {
      includedModules: string[];
      branchLimit: number | null;
      terminalLimit: number | null;
      userLimit: number | null;
    },
    addOnLines: Array<{
      quantity: number;
      offering: {
        includedModules: string[];
        branchLimit: number | null;
        terminalLimit: number | null;
        userLimit: number | null;
      } | null;
    }>,
  ) {
    const limitOf = (key: 'branchLimit' | 'terminalLimit' | 'userLimit') =>
      plan[key] === null
        ? null
        : addOnLines.reduce((sum, l) => sum + (l.offering?.[key] ?? 0) * l.quantity, plan[key]);
    return {
      entitledModules: [
        ...new Set([
          ...plan.includedModules,
          ...addOnLines.flatMap((l) => l.offering?.includedModules ?? []),
        ]),
      ],
      branchLimit: limitOf('branchLimit'),
      terminalLimit: limitOf('terminalLimit'),
      userLimit: limitOf('userLimit'),
    };
  }

  private issueSubscriptionInvoice(
    tx: Tx,
    p: {
      clientId: string;
      subscriptionId: string;
      periodStart: Date;
      amountMinor: bigint;
      description: string;
    },
  ) {
    return tx.nexoraInvoice.create({
      data: {
        invoiceNumber: `NXINV-${crypto.randomUUID().slice(0, 13).toUpperCase()}`,
        clientId: p.clientId,
        subscriptionId: p.subscriptionId,
        periodStart: p.periodStart,
        description: p.description,
        amountMinor: p.amountMinor,
        dueDate: new Date(Math.max(p.periodStart.getTime(), Date.now()) + INVOICE_DUE_DAYS * DAY_MS),
      },
    });
  }

  private async lockSubscription(tx: Tx, subscriptionId: string) {
    await tx.$queryRaw`SELECT id FROM subscriptions WHERE id = ${subscriptionId} FOR UPDATE`;
    const sub = await tx.subscription.findUnique({
      where: { id: subscriptionId },
      include: {
        client: true,
        offering: true,
        contract: { include: { quotation: { include: { lines: { include: { offering: true } } } } } },
      },
    });
    if (!sub) {
      throw new NotFoundException({
        code: 'SUBSCRIPTION_NOT_FOUND',
        message: 'Subscription not found',
      });
    }
    return sub;
  }

  /** Renews one period at the contracted fee and issues exactly one invoice for it. */
  async renewSubscription(params: {
    subscriptionId: string;
    input: RenewSubscriptionInput;
    adminUserId: string;
  }) {
    const result = await this.db.$transaction(async (tx) => {
      const sub = await this.lockSubscription(tx, params.subscriptionId);
      const expected = new Date(params.input.expectedRenewalDate);
      if (sub.renewalDate.getTime() !== expected.getTime()) {
        const already = await tx.subscriptionEvent.findFirst({
          where: {
            subscriptionId: sub.id,
            type: 'RENEWED',
            metadata: { path: ['periodStart'], equals: expected.toISOString() },
          },
        });
        if (already) return { replayed: true, subscription: sub };
        throw new ConflictException({
          code: 'RENEWAL_DATE_CHANGED',
          message: 'The subscription changed; refresh before renewing',
        });
      }
      if (sub.status === 'CANCELLED') {
        throw new ConflictException({
          code: 'SUBSCRIPTION_CANCELLED',
          message: 'A cancelled subscription needs a new quotation',
        });
      }
      if (sub.renewalDate.getTime() - Date.now() > 60 * DAY_MS) {
        throw new BadRequestException({
          code: 'RENEWAL_TOO_EARLY',
          message: 'Renewal opens 60 days before the renewal date',
        });
      }
      const fee = sub.recurringFeeMinor ?? sub.annualHostingMinor + sub.annualMaintMinor;
      const next = addBillingPeriod(sub.renewalDate, sub.billingPeriod);
      const status = resolveSubscriptionStatus(next, sub.gracePeriodDays, new Date());
      if (fee > 0n) {
        await this.issueSubscriptionInvoice(tx, {
          clientId: sub.clientId,
          subscriptionId: sub.id,
          periodStart: sub.renewalDate,
          amountMinor: fee,
          description: `${sub.planName} renewal`,
        });
      }
      const updated = await tx.subscription.update({
        where: { id: sub.id },
        data: { renewalDate: next, expiryDate: next, status },
      });
      await tx.client.update({ where: { id: sub.clientId }, data: { renewalDate: next } });
      await tx.subscriptionEvent.create({
        data: {
          subscriptionId: sub.id,
          type: 'RENEWED',
          fromStatus: sub.status,
          toStatus: status,
          metadata: { periodStart: sub.renewalDate.toISOString(), feeMinor: Number(fee) },
          createdById: params.adminUserId,
        },
      });
      await this.audit(tx, params.adminUserId, 'SUBSCRIPTION.RENEWED', 'Subscription', sub.id);
      return { replayed: false, subscription: updated };
    });
    const { id, status, renewalDate } = result.subscription;
    return serializeSafeJson({
      replayed: result.replayed,
      subscription: { id, status, renewalDate },
    });
  }

  /**
   * Upgrade or downgrade. Entitlements change now; the new fee applies from the
   * next renewal, so issued invoices are never altered.
   */
  async changePlan(params: {
    subscriptionId: string;
    input: ChangeSubscriptionPlanInput;
    adminUserId: string;
  }) {
    const updated = await this.db.$transaction(async (tx) => {
      const sub = await this.lockSubscription(tx, params.subscriptionId);
      if (sub.status === 'CANCELLED' || sub.status === 'SUSPENDED') {
        throw new ConflictException({
          code: 'SUBSCRIPTION_NOT_CHANGEABLE',
          message: `A ${sub.status} subscription cannot change plan`,
        });
      }
      const plan = await tx.commercialOffering.findUnique({
        where: { id: params.input.offeringId },
      });
      if (
        !plan ||
        plan.kind !== 'PLAN' ||
        !plan.isActive ||
        plan.productEditionId !== sub.client.productEditionId
      ) {
        throw new BadRequestException({
          code: 'PLAN_INVALID',
          message: 'Select an active plan for the client product edition',
        });
      }
      const addOns = (sub.contract?.quotation?.lines ?? []).filter((l) => l.kind === 'ADD_ON');
      if (addOns.length > 0 && params.input.billingPeriod !== sub.billingPeriod) {
        throw new BadRequestException({
          code: 'BILLING_PERIOD_CHANGE_NEEDS_QUOTE',
          message: 'Changing the billing period with add-ons needs a new quotation',
        });
      }
      const entitlement = this.combineEntitlements(plan, addOns);
      const over = (
        [
          ['branches', sub.client.branchLimit, entitlement.branchLimit],
          ['terminals', sub.client.terminalLimit, entitlement.terminalLimit],
          ['users', sub.client.userLimit, entitlement.userLimit],
        ] as const
      ).filter(([, configured, allowed]) => allowed !== null && configured > allowed);
      if (over.length > 0) {
        throw new BadRequestException({
          code: 'DOWNGRADE_EXCEEDS_LIMITS',
          message: `Reduce the client configuration first: ${over
            .map(([name, configured, allowed]) => `${name} ${configured} > ${allowed}`)
            .join(', ')}`,
        });
      }
      const price = await this.currentPrice(tx, plan.id, params.input.billingPeriod, new Date());
      const fee = price.recurringFeeMinor + addOns.reduce((sum, l) => sum + l.lineTotalMinor, 0n);
      const row = await tx.subscription.update({
        where: { id: sub.id },
        data: {
          planName: plan.name,
          offeringId: plan.id,
          priceVersionId: price.id,
          billingPeriod: params.input.billingPeriod,
          recurringFeeMinor: fee,
          annualHostingMinor: params.input.billingPeriod === 'ANNUAL' ? fee : fee * 12n,
          annualMaintMinor: 0n,
          ...entitlement,
        },
      });
      await tx.subscriptionEvent.create({
        data: {
          subscriptionId: sub.id,
          type: 'PLAN_CHANGED',
          fromStatus: sub.status,
          toStatus: sub.status,
          metadata: {
            fromPlan: sub.planName,
            toPlan: plan.name,
            feeFromNextRenewalMinor: Number(fee),
            reason: params.input.reason,
          },
          createdById: params.adminUserId,
        },
      });
      await this.audit(tx, params.adminUserId, 'SUBSCRIPTION.PLAN_CHANGED', 'Subscription', sub.id, {
        toPlan: plan.code,
      });
      return row;
    });
    return serializeSafeJson(updated);
  }

  async cancelSubscription(params: {
    subscriptionId: string;
    input: CancelSubscriptionInput;
    adminUserId: string;
  }) {
    const updated = await this.db.$transaction(async (tx) => {
      const sub = await this.lockSubscription(tx, params.subscriptionId);
      if (sub.status === 'CANCELLED') return sub;
      const row = await tx.subscription.update({
        where: { id: sub.id },
        data: {
          status: 'CANCELLED',
          cancelledAt: new Date(),
          cancelReason: params.input.reason,
        },
      });
      if (sub.contractId) {
        await tx.contract.update({
          where: { id: sub.contractId },
          data: { status: 'TERMINATED', effectiveTo: new Date() },
        });
      }
      await tx.subscriptionEvent.create({
        data: {
          subscriptionId: sub.id,
          type: 'CANCELLED',
          fromStatus: sub.status,
          toStatus: 'CANCELLED',
          metadata: { reason: params.input.reason },
          createdById: params.adminUserId,
        },
      });
      await this.audit(tx, params.adminUserId, 'SUBSCRIPTION.CANCELLED', 'Subscription', sub.id, {
        reason: params.input.reason,
        clientDataDeleted: false,
      });
      return row;
    });
    return serializeSafeJson({ id: updated.id, status: updated.status });
  }

  /** Moves subscriptions and invoices to the state their dates imply. Never touches Client status. */
  async runLifecycleSweep(adminUserId: string) {
    const now = new Date();
    let subscriptionsChanged = 0;
    const subs = await this.db.subscription.findMany({
      where: { status: { not: 'CANCELLED' } },
      select: { id: true },
    });
    for (const { id } of subs) {
      await this.db.$transaction(async (tx) => {
        const sub = await this.lockSubscription(tx, id);
        if (sub.status === 'CANCELLED') return;
        const next = resolveSubscriptionStatus(sub.renewalDate, sub.gracePeriodDays, now);
        if (next === sub.status) return;
        await tx.subscription.update({ where: { id }, data: { status: next } });
        await tx.subscriptionEvent.create({
          data: {
            subscriptionId: id,
            type: 'STATUS_SWEEP',
            fromStatus: sub.status,
            toStatus: next,
            createdById: adminUserId,
          },
        });
        subscriptionsChanged += 1;
      });
    }
    const overdue = await this.db.nexoraInvoice.updateMany({
      where: { status: { in: ['ISSUED', 'PARTIALLY_PAID'] }, dueDate: { lt: now } },
      data: { status: 'OVERDUE' },
    });
    await this.db.adminAuditLog.create({
      data: {
        adminUserId,
        action: 'BILLING.LIFECYCLE_SWEEP',
        entityType: 'Subscription',
        metadata: { subscriptionsChanged, invoicesOverdue: overdue.count },
      },
    });
    return { subscriptionsChanged, invoicesOverdue: overdue.count };
  }

  /** Purchased entitlements for the client-configuration and activation owner. */
  async getClientEntitlements(clientId: string) {
    const client = await this.db.client.findUnique({
      where: { id: clientId },
      include: {
        subscriptions: { where: { status: { not: 'CANCELLED' } }, orderBy: { createdAt: 'desc' } },
      },
    });
    if (!client) {
      throw new NotFoundException({ code: 'CLIENT_NOT_FOUND', message: 'Client not found' });
    }
    const sub = client.subscriptions.find((s) => s.offeringId) ?? null;
    return serializeSafeJson({
      clientId: client.id,
      subscriptionStatus: sub?.status ?? null,
      planName: sub?.planName ?? null,
      purchasedModules: sub?.entitledModules ?? [],
      limits: sub
        ? { branches: sub.branchLimit, terminals: sub.terminalLimit, users: sub.userLimit }
        : null,
      configuredModulesNotPurchased: sub
        ? client.enabledModules.filter((m) => !sub.entitledModules.includes(m))
        : [],
    });
  }

  // --- SA-15: credit notes ---

  async createCredit(params: {
    invoiceId: string;
    input: CreateNexoraCreditInput;
    adminUserId: string;
  }) {
    const result = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM nexora_invoices WHERE id = ${params.invoiceId} FOR UPDATE`;
      const existing = await tx.nexoraCreditNote.findUnique({
        where: { idempotencyKey: params.input.idempotencyKey },
      });
      if (existing) {
        if (
          existing.invoiceId !== params.invoiceId ||
          existing.amountMinor !== BigInt(params.input.amountMinor)
        ) {
          throw new ConflictException({
            code: 'IDEMPOTENCY_KEY_REUSED',
            message: 'This request key was used for a different credit',
          });
        }
        return existing;
      }
      const inv = await tx.nexoraInvoice.findUnique({ where: { id: params.invoiceId } });
      if (!inv) {
        throw new NotFoundException({ code: 'INVOICE_NOT_FOUND', message: 'Invoice not found' });
      }
      const amount = BigInt(params.input.amountMinor);
      const outstanding = inv.amountMinor - inv.paidMinor - inv.creditedMinor;
      if (inv.status === 'VOIDED' || amount > outstanding) {
        throw new BadRequestException({
          code: 'CREDIT_EXCEEDS_OUTSTANDING',
          message: 'Credit exceeds the outstanding invoice balance',
        });
      }
      const credit = await tx.nexoraCreditNote.create({
        data: {
          creditNoteNumber: `NXCN-${crypto.randomUUID().slice(0, 13).toUpperCase()}`,
          invoiceId: inv.id,
          amountMinor: amount,
          reason: params.input.reason,
          idempotencyKey: params.input.idempotencyKey,
          createdById: params.adminUserId,
        },
      });
      await tx.nexoraInvoice.update({
        where: { id: inv.id },
        data: {
          creditedMinor: { increment: amount },
          ...(amount === outstanding
            ? { status: inv.paidMinor > 0n ? ('PAID' as const) : ('VOIDED' as const) }
            : {}),
        },
      });
      await this.audit(tx, params.adminUserId, 'NEXORA_CREDIT.ISSUED', 'NexoraCreditNote', credit.id, {
        invoiceNumber: inv.invoiceNumber,
        amountMinor: params.input.amountMinor,
      });
      return credit;
    });
    return serializeSafeJson(result);
  }

  // --- SA-17: commercial reports ---

  async getReport(fromStr?: string, toStr?: string) {
    const to = toStr ? new Date(toStr) : new Date();
    const from = fromStr ? new Date(fromStr) : new Date(to.getTime() - 365 * DAY_MS);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
      throw new BadRequestException({
        code: 'INVALID_DATE_RANGE',
        message: 'Invalid report date range',
      });
    }
    const range = { gte: from, lte: to };
    const now = new Date();
    const [invoiced, collected, credited, open, active, renewals, leads, trials, quotes] =
      await Promise.all([
        this.db.nexoraInvoice.aggregate({
          where: { createdAt: range },
          _sum: { amountMinor: true },
          _count: { id: true },
        }),
        this.db.nexoraPayment.aggregate({
          where: { receivedAt: range },
          _sum: { amountMinor: true },
          _count: { id: true },
        }),
        this.db.nexoraCreditNote.aggregate({
          where: { createdAt: range },
          _sum: { amountMinor: true },
        }),
        this.db.nexoraInvoice.findMany({
          where: { status: { in: ['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'] } },
          select: { amountMinor: true, paidMinor: true, creditedMinor: true, dueDate: true },
        }),
        this.db.subscription.aggregate({
          where: { status: { in: ['ACTIVE', 'RENEWAL_DUE', 'GRACE_PERIOD'] } },
          _sum: { annualHostingMinor: true, annualMaintMinor: true },
          _count: { id: true },
        }),
        this.db.subscription.findMany({
          where: {
            status: { not: 'CANCELLED' },
            renewalDate: { lte: new Date(now.getTime() + 90 * DAY_MS) },
          },
          include: { client: { select: { referenceCode: true, businessName: true } } },
          orderBy: { renewalDate: 'asc' },
          take: 100,
        }),
        this.db.lead.groupBy({ by: ['status'], where: { createdAt: range }, _count: { id: true } }),
        this.db.demoAccount.groupBy({
          by: ['status'],
          where: { createdAt: range, isInstantSandbox: false },
          _count: { id: true },
        }),
        this.db.commercialQuotation.groupBy({
          by: ['status'],
          where: { createdAt: range },
          _count: { id: true },
          _sum: { totalMinor: true },
        }),
      ]);

    const ageing = { notDueMinor: 0n, days1To30Minor: 0n, days31To60Minor: 0n, over60Minor: 0n };
    for (const inv of open) {
      const due = inv.amountMinor - inv.paidMinor - inv.creditedMinor;
      const days = Math.ceil((now.getTime() - inv.dueDate.getTime()) / DAY_MS);
      if (days <= 0) ageing.notDueMinor += due;
      else if (days <= 30) ageing.days1To30Minor += due;
      else if (days <= 60) ageing.days31To60Minor += due;
      else ageing.over60Minor += due;
    }
    const outstandingMinor = Object.values(ageing).reduce((sum, v) => sum + v, 0n);
    const counts = (rows: Array<{ status: string; _count: { id: number } }>) =>
      Object.fromEntries(rows.map((r) => [r.status, r._count.id]));

    return serializeSafeJson({
      period: { from: from.toISOString(), to: to.toISOString() },
      scope: 'Nexora platform billing only. Client POS sales are not included.',
      invoicedMinor: invoiced._sum.amountMinor ?? 0n,
      invoiceCount: invoiced._count.id,
      collectedMinor: collected._sum.amountMinor ?? 0n,
      paymentCount: collected._count.id,
      creditedMinor: credited._sum.amountMinor ?? 0n,
      outstandingMinor,
      ageing,
      activeSubscriptions: active._count.id,
      annualRecurringMinor:
        (active._sum.annualHostingMinor ?? 0n) + (active._sum.annualMaintMinor ?? 0n),
      renewalsNext90Days: renewals.map((r) => ({
        id: r.id,
        client: `${r.client.referenceCode} — ${r.client.businessName}`,
        planName: r.planName,
        renewalDate: r.renewalDate,
        status: r.status,
        feeMinor: r.recurringFeeMinor ?? r.annualHostingMinor + r.annualMaintMinor,
      })),
      funnel: {
        leads: counts(leads),
        trials: counts(trials),
        quotations: counts(quotes),
      },
    });
  }

  async exportInvoicesCsv(fromStr?: string, toStr?: string): Promise<string> {
    const report = await this.getReport(fromStr, toStr);
    const invoices = await this.db.nexoraInvoice.findMany({
      where: {
        createdAt: { gte: new Date(report.period.from), lte: new Date(report.period.to) },
      },
      include: { client: { select: { referenceCode: true, businessName: true } } },
      orderBy: { createdAt: 'asc' },
    });
    const money = (v: bigint) => formatMinorToDecimal(Number(v));
    return toCsv(
      ['Invoice', 'Client Ref', 'Client', 'Issued (UTC)', 'Due (UTC)', 'Status', 'Currency', 'Amount', 'Paid', 'Credited', 'Outstanding'],
      invoices.map((i) => [
        i.invoiceNumber,
        i.client.referenceCode,
        i.client.businessName,
        i.createdAt.toISOString(),
        i.dueDate.toISOString(),
        i.status,
        i.currencyCode,
        money(i.amountMinor),
        money(i.paidMinor),
        money(i.creditedMinor),
        money(i.status === 'VOIDED' ? 0n : i.amountMinor - i.paidMinor - i.creditedMinor),
      ]),
    );
  }
}
