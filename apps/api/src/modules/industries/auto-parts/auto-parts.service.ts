import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import { parseQuantityScaled, formatQuantityScaled, multiplyMinorByQuantity, toSafeNumber } from '@nexora/money';
import type {
  AddVehicleFitmentInput,
  CreateCoreExchangeInput,
  UpsertAutoPartSpecInput,
} from '@nexora/validation';

/**
 * Product 12 — Auto Parts POS Service.
 * Manages OEM/manufacturer/interchange numbers, verified vehicle compatibility records
 * (never fictitious), shelf bin locations, refundable battery/core deposits, and profitability.
 * Workshop quotations, credit accounts, deliveries, and statements reuse TradeModule.
 */
@Injectable()
export class AutoPartsService {
  async upsertAutoPartSpec(params: {
    db: TenantPrismaClient;
    input: UpsertAutoPartSpecInput;
    actorUserId: string;
  }) {
    const product = await params.db.product.findUnique({ where: { id: params.input.productId } });
    if (!product) {
      throw new NotFoundException({ code: 'PRODUCT_NOT_FOUND', message: 'Auto part product not found' });
    }
    const spec = await params.db.autoPartSpec.upsert({
      where: { productId: params.input.productId },
      create: {
        productId: params.input.productId,
        oemNumber: params.input.oemNumber,
        manufacturerCode: params.input.manufacturerCode,
        alternativeNumbers: params.input.alternativeNumbers,
        grade: params.input.grade,
        shelfBin: params.input.shelfBin,
        hasCoreExchange: params.input.hasCoreExchange,
        coreDepositMinor: BigInt(params.input.coreDepositMinor),
      },
      update: {
        oemNumber: params.input.oemNumber,
        manufacturerCode: params.input.manufacturerCode,
        alternativeNumbers: params.input.alternativeNumbers,
        grade: params.input.grade,
        shelfBin: params.input.shelfBin,
        hasCoreExchange: params.input.hasCoreExchange,
        coreDepositMinor: BigInt(params.input.coreDepositMinor),
      },
      include: { product: { include: { variants: true } }, fitments: true },
    });

    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'AUTO_PARTS.SPEC_UPSERTED',
        entityType: 'AutoPartSpec',
        entityId: spec.id,
        metadata: { oemNumber: spec.oemNumber, grade: spec.grade, shelfBin: spec.shelfBin },
      },
    });
    return spec;
  }

  async addVerifiedVehicleFitment(params: {
    db: TenantPrismaClient;
    input: AddVehicleFitmentInput;
    actorUserId: string;
  }) {
    if (params.input.yearTo < params.input.yearFrom) {
      throw new BadRequestException({
        code: 'INVALID_FITMENT_YEARS',
        message: 'yearTo must be greater than or equal to yearFrom.',
      });
    }
    const spec = await params.db.autoPartSpec.findUnique({
      where: { id: params.input.autoPartSpecId },
    });
    if (!spec) {
      throw new NotFoundException({ code: 'PART_SPEC_NOT_FOUND', message: 'Auto part specification not found' });
    }

    return params.db.$transaction(async (tx) => {
      const fitment = await tx.vehicleFitment.create({
        data: {
          autoPartSpecId: spec.id,
          make: params.input.make,
          model: params.input.model,
          yearFrom: params.input.yearFrom,
          yearTo: params.input.yearTo,
          engineCode: params.input.engineCode,
          verifiedSource: params.input.verifiedSource,
          verifiedByUserId: params.actorUserId,
        },
      });

      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'AUTO_PARTS.FITMENT_VERIFIED',
          entityType: 'VehicleFitment',
          entityId: fitment.id,
          metadata: {
            make: fitment.make,
            model: fitment.model,
            years: `${fitment.yearFrom}-${fitment.yearTo}`,
            verifiedSource: fitment.verifiedSource,
          },
        },
      });
      return fitment;
    });
  }

  async searchParts(
    db: TenantPrismaClient,
    filters: {
      query?: string;
      make?: string;
      model?: string;
      year?: number;
      engineCode?: string;
      grade?: string;
    },
  ) {
    const q = filters.query?.trim();
    const hasFitmentFilter = Boolean(
      filters.make?.trim() || filters.model?.trim() || filters.year || filters.engineCode?.trim(),
    );

    return db.autoPartSpec.findMany({
      where: {
        grade: (filters.grade as never) || undefined,
        ...(q
          ? {
              OR: [
                { oemNumber: { contains: q, mode: 'insensitive' } },
                { manufacturerCode: { contains: q, mode: 'insensitive' } },
                { alternativeNumbers: { has: q } },
                { shelfBin: { contains: q, mode: 'insensitive' } },
                { product: { name: { contains: q, mode: 'insensitive' } } },
              ],
            }
          : {}),
        ...(hasFitmentFilter
          ? {
              fitments: {
                some: {
                  make: filters.make?.trim()
                    ? { contains: filters.make.trim(), mode: 'insensitive' }
                    : undefined,
                  model: filters.model?.trim()
                    ? { contains: filters.model.trim(), mode: 'insensitive' }
                    : undefined,
                  engineCode: filters.engineCode?.trim()
                    ? { contains: filters.engineCode.trim(), mode: 'insensitive' }
                    : undefined,
                  ...(filters.year
                    ? {
                        yearFrom: { lte: filters.year },
                        yearTo: { gte: filters.year },
                      }
                    : {}),
                },
              },
            }
          : {}),
      },
      include: {
        product: {
          include: {
            brand: true,
            category: true,
            variants: { include: { balances: true } },
          },
        },
        fitments: true,
      },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
  }

  async listCoreExchanges(db: TenantPrismaClient, customerId?: string, status?: string) {
    return db.coreExchangeRecord.findMany({
      where: {
        customerId: customerId || undefined,
        status: (status as never) || undefined,
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async createCoreExchange(params: {
    db: TenantPrismaClient;
    input: CreateCoreExchangeInput;
    actorUserId: string;
  }) {
    const rec = await params.db.coreExchangeRecord.create({
      data: {
        exchangeNumber: `COR-${Date.now().toString(36).toUpperCase()}`,
        saleId: params.input.saleId,
        customerId: params.input.customerId,
        variantId: params.input.variantId,
        depositMinor: BigInt(params.input.depositMinor),
        status: 'HELD',
        processedById: params.actorUserId,
      },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'AUTO_PARTS.CORE_DEPOSIT_HELD',
        entityType: 'CoreExchangeRecord',
        entityId: rec.id,
        metadata: { depositMinor: params.input.depositMinor },
      },
    });
    return rec;
  }

  async returnCoreAndRefundDeposit(params: {
    db: TenantPrismaClient;
    exchangeId: string;
    creditToStoreAccount: boolean;
    actorUserId: string;
  }) {
    return params.db.$transaction(async (tx) => {
      const existing = await tx.coreExchangeRecord.findUnique({
        where: { id: params.exchangeId },
      });
      if (!existing) {
        throw new NotFoundException({ code: 'CORE_EXCHANGE_NOT_FOUND', message: 'Core exchange record not found' });
      }
      if (existing.status !== 'HELD') {
        throw new ConflictException({
          code: 'CORE_ALREADY_SETTLED',
          message: `Core exchange is already in status ${existing.status}.`,
        });
      }

      const changed = await tx.coreExchangeRecord.updateMany({
        where: { id: existing.id, status: 'HELD' },
        data: { status: 'RETURNED_REFUNDED', returnedAt: new Date() },
      });

      if (!changed.count) throw new ConflictException('Core exchange already settled');
      const updated = await tx.coreExchangeRecord.findUniqueOrThrow({where:{id:existing.id}});

      if (params.creditToStoreAccount) {
        await tx.customer.update({
          where: { id: existing.customerId },
          data: { storeCreditMinor: { increment: existing.depositMinor } },
        });
      }

      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'AUTO_PARTS.CORE_RETURNED_REFUNDED',
          entityType: 'CoreExchangeRecord',
          entityId: existing.id,
          metadata: {
            depositMinor: existing.depositMinor.toString(),
            creditToStoreAccount: params.creditToStoreAccount,
          },
        },
      });
      return updated;
    });
  }

  async getSlowMovingAndProfitabilityReport(db: TenantPrismaClient, branchIds: readonly string[], lookbackDays = 60, page = 1) {
    const since = new Date(Date.now() - lookbackDays * 86_400_000);
    const specs = await db.autoPartSpec.findMany({
      orderBy: {id:'asc'},skip:(page-1)*50,take:51,
      include: {
        product: {
          include: {
            variants: {
              include: {
                balances: {where:{warehouse:{branchId:{in:[...branchIds]}}},select:{quantityOnHand:true}},
                saleLines: {
                  select:{quantity:true,unitCostMinor:true,lineTotalMinor:true},
                  where: { sale: { branchId:{in:[...branchIds]}, status: 'COMPLETED', completedAt: { gte: since } } },
                },
              },
            },
          },
        },
      },
    });

    const slowMoving: Array<{
      oemNumber: string;
      productName: string;
      shelfBin: string | null;
      stockOnHand: string;
      soldInWindow: string;
    }> = [];

    const profitability: Array<{
      oemNumber: string;
      productName: string;
      grade: string;
      qtySold: string;
      revenueMinor: number;
      cogsMinor: number;
      grossProfitMinor: number;
    }> = [];

    for (const s of specs.slice(0,50)) {
      let stockOnHandScaled = 0n;
      let soldQtyScaled = 0n;
      let revenueMinor = 0n;
      let cogsMinor = 0n;

      for (const v of s.product.variants) {
        for (const b of v.balances) {
          stockOnHandScaled += parseQuantityScaled(b.quantityOnHand.toString());
        }
        for (const sl of v.saleLines) {
          const qScaled = parseQuantityScaled(sl.quantity.toString());
          soldQtyScaled += qScaled;
          revenueMinor += sl.lineTotalMinor;
          cogsMinor += multiplyMinorByQuantity(toSafeNumber(sl.unitCostMinor), sl.quantity.toString());
        }
      }

      const stockNum = formatQuantityScaled(stockOnHandScaled);
      const soldNum = formatQuantityScaled(soldQtyScaled);

      if (stockOnHandScaled > 0n && soldQtyScaled <= 10000n) {
        slowMoving.push({
          oemNumber: s.oemNumber,
          productName: s.product.name,
          shelfBin: s.shelfBin,
          stockOnHand: stockNum,
          soldInWindow: soldNum,
        });
      }

      profitability.push({
        oemNumber: s.oemNumber,
        productName: s.product.name,
        grade: s.grade,
        qtySold: soldNum,
        revenueMinor: toSafeNumber(revenueMinor),
        cogsMinor: toSafeNumber(cogsMinor),
        grossProfitMinor: toSafeNumber(revenueMinor - cogsMinor),
      });
    }

    return { lookbackDays, slowMoving, profitability, hasMore: specs.length>50 };
  }
}
