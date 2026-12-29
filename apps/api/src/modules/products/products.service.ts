import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import type {
  CreateProductInput,
  CreateScheduledPriceInput,
  UpdateVariantInput,
} from '@nexora/validation';
import { serializeSafeJson } from '../../common/filters/global-exception.filter';
import { assertUserBranchAccess } from '../../common/guards/permission-entitlement.guard';
import { applyScheduledPrices } from '../../common/pricing/scheduled-price';

@Injectable()
export class ProductsService {
  async listCatalogue(params: {
    db: TenantPrismaClient;
    warehouseId?: string;
    categoryId?: string;
    search?: string;
    page: number;
    pageSize: number;
    favouritesOnly?: boolean;
  }) {
    const search = params.search?.trim();
    const where = {
      isActive: true,
      ...(params.categoryId ? { categoryId: params.categoryId } : {}),
      ...(params.favouritesOnly ? { isFavourite: true } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' as const } },
              {
                variants: {
                  some: {
                    OR: [
                      { sku: { contains: search, mode: 'insensitive' as const } },
                      { name: { contains: search, mode: 'insensitive' as const } },
                      { barcodes: { some: { barcode: { equals: search } } } },
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      params.db.product.count({ where }),
      params.db.product.findMany({
        where,
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
        orderBy: [{ isFavourite: 'desc' }, { name: 'asc' }],
        include: {
          category: { select: { id: true, name: true } },
          unitOfMeasure: { select: { id: true, code: true, name: true, allowDecimal: true } },
          taxRule: { select: { id: true, code: true, name: true, rateBps: true, isInclusive: true } },
          modifierGroups: {
            include: {
              modifierGroup: {
                include: { modifiers: { where: { isActive: true } } },
              },
            },
          },
          variants: {
            where: { isActive: true },
            include: {
              barcodes: { select: { barcode: true } },
              balances: params.warehouseId
                ? { where: { warehouseId: params.warehouseId } }
                : true,
            },
          },
        },
      }),
    ]);

    const priced = params.warehouseId
      ? await applyScheduledPrices(
          params.db,
          { warehouseId: params.warehouseId },
          items.flatMap((p) => p.variants),
        )
      : items.flatMap((p) => p.variants);
    const pricedById = new Map(priced.map((v) => [v.id, v]));

    return serializeSafeJson({
      items: items.map((p) => ({ ...p, variants: p.variants.map((v) => pricedById.get(v.id)!) })),
      total,
      page: params.page,
      pageSize: params.pageSize,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    });
  }

  async lookupByBarcode(db: TenantPrismaClient, barcode: string, warehouseId?: string) {
    const clean = barcode.trim();
    const found = await db.productBarcode.findUnique({
      where: { barcode: clean },
      include: {
        variant: {
          include: {
            product: {
              include: {
                taxRule: true,
                unitOfMeasure: true,
              },
            },
            balances: warehouseId ? { where: { warehouseId } } : true,
          },
        },
      },
    });

    if (!found || !found.variant.isActive || !found.variant.product.isActive) {
      throw new NotFoundException({
        code: 'BARCODE_NOT_FOUND',
        message: `No active product matches barcode "${clean}"`,
      });
    }
    const [variant] = warehouseId
      ? await applyScheduledPrices(db, { warehouseId }, [found.variant])
      : [found.variant];
    return serializeSafeJson(variant);
  }

  async createProduct(params: {
    db: TenantPrismaClient;
    input: CreateProductInput;
    actorUserId: string;
  }) {
    const unit = await params.db.unitOfMeasure.findUnique({
      where: { id: params.input.unitOfMeasureId },
    });
    if (!unit) {
      throw new BadRequestException({ code: 'INVALID_UOM', message: 'Unit of measure not found' });
    }

    const created = await params.db.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          name: params.input.name,
          description: params.input.description,
          categoryId: params.input.categoryId,
          brandId: params.input.brandId,
          unitOfMeasureId: params.input.unitOfMeasureId,
          taxRuleId: params.input.taxRuleId,
          itemType: params.input.itemType,
          trackBatches: params.input.trackBatches,
          trackSerials: params.input.trackSerials,
          trackExpiry: params.input.trackExpiry,
          kitchenStation: params.input.kitchenStation,
          variants: {
            create: params.input.variants.map((v) => ({
              sku: v.sku,
              name: v.name,
              costMinor: BigInt(v.costMinor),
              sellingPriceMinor: BigInt(v.sellingPriceMinor),
              wholesalePriceMinor:
                v.wholesalePriceMinor !== undefined ? BigInt(v.wholesalePriceMinor) : null,
              minSellingPriceMinor:
                v.minSellingPriceMinor !== undefined ? BigInt(v.minSellingPriceMinor) : null,
              reorderLevel: v.reorderLevelDecimal,
              attributes: v.attributes,
              barcodes: {
                create: v.barcodes.map((b) => ({ barcode: b })),
              },
            })),
          },
        },
        include: { variants: { include: { barcodes: true } } },
      });

      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'PRODUCT.CREATED',
          entityType: 'Product',
          entityId: product.id,
          metadata: { name: product.name, variantCount: product.variants.length },
        },
      });
      return product;
    });

    return serializeSafeJson(created);
  }

  async updateVariant(params: {
    db: TenantPrismaClient;
    variantId: string;
    input: UpdateVariantInput;
    actorUserId: string;
  }) {
    const { sellingPriceMinor, minSellingPriceMinor, reorderLevelDecimal, ...rest } = params.input;
    const updated = await params.db.$transaction(async (tx) => {
      const before = await tx.productVariant.findUnique({ where: { id: params.variantId } });
      if (!before) {
        throw new NotFoundException({ code: 'VARIANT_NOT_FOUND', message: 'Product not found' });
      }
      const after = await tx.productVariant.update({
        where: { id: before.id },
        data: {
          ...rest,
          sellingPriceMinor: sellingPriceMinor === undefined ? undefined : BigInt(sellingPriceMinor),
          minSellingPriceMinor:
            minSellingPriceMinor === undefined || minSellingPriceMinor === null
              ? minSellingPriceMinor
              : BigInt(minSellingPriceMinor),
          reorderLevel: reorderLevelDecimal,
        },
      });
      this.assertAboveMinimum(after.sellingPriceMinor, after.minSellingPriceMinor);
      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'PRODUCT.VARIANT_UPDATED',
          entityType: 'ProductVariant',
          entityId: before.id,
          metadata: {
            changes: params.input,
            previousSellingPriceMinor: Number(before.sellingPriceMinor),
          },
        },
      });
      return after;
    });
    return serializeSafeJson(updated);
  }

  private assertAboveMinimum(priceMinor: bigint, minimumMinor: bigint | null) {
    if (minimumMinor !== null && priceMinor < minimumMinor) {
      throw new BadRequestException({
        code: 'BELOW_MIN_SELLING_PRICE',
        message: 'The price is below the minimum selling price',
      });
    }
  }

  /** An all-branch price change needs access to every branch it would affect. */
  private async assertPriceScope(
    db: TenantPrismaClient,
    branchIds: string[],
    branchId: string | null,
  ) {
    if (branchId) {
      assertUserBranchAccess(branchIds, branchId);
      return;
    }
    const outside = await db.branch.count({ where: { isActive: true, id: { notIn: branchIds } } });
    if (outside > 0) {
      throw new ForbiddenException({
        code: 'BRANCH_ACCESS_DENIED',
        message: 'Choose a branch: you do not manage every branch',
      });
    }
  }

  async listScheduledPrices(db: TenantPrismaClient, branchIds: string[]) {
    const now = new Date();
    const items = await db.scheduledPrice.findMany({
      where: {
        cancelledAt: null,
        AND: [
          { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
          { OR: [{ branchId: null }, { branchId: { in: branchIds } }] },
        ],
      },
      include: {
        variant: { select: { sku: true, name: true, sellingPriceMinor: true } },
        branch: { select: { name: true } },
      },
      orderBy: { startsAt: 'asc' },
      take: 200,
    });
    return serializeSafeJson(items);
  }

  async createScheduledPrice(params: {
    db: TenantPrismaClient;
    input: CreateScheduledPriceInput;
    user: { id: string; branchIds: string[] };
  }) {
    const { input, db } = params;
    await this.assertPriceScope(db, params.user.branchIds, input.branchId ?? null);
    if (input.endsAt && new Date(input.endsAt) <= new Date()) {
      throw new BadRequestException({ code: 'PRICE_ENDED', message: 'The end date has passed' });
    }
    const variant = await db.productVariant.findUnique({ where: { id: input.variantId } });
    if (!variant) {
      throw new NotFoundException({ code: 'VARIANT_NOT_FOUND', message: 'Product not found' });
    }
    this.assertAboveMinimum(BigInt(input.priceMinor), variant.minSellingPriceMinor);
    const created = await db.$transaction(async (tx) => {
      const row = await tx.scheduledPrice.create({
        data: {
          variantId: input.variantId,
          branchId: input.branchId,
          priceMinor: BigInt(input.priceMinor),
          startsAt: new Date(input.startsAt),
          endsAt: input.endsAt ? new Date(input.endsAt) : null,
          reason: input.reason,
          createdById: params.user.id,
        },
      });
      await tx.auditEvent.create({
        data: {
          actorUserId: params.user.id,
          action: 'PRICE.SCHEDULED',
          entityType: 'ScheduledPrice',
          entityId: row.id,
          metadata: input,
        },
      });
      return row;
    });
    return serializeSafeJson(created);
  }

  async cancelScheduledPrice(params: {
    db: TenantPrismaClient;
    id: string;
    user: { id: string; branchIds: string[] };
  }) {
    const row = await params.db.scheduledPrice.findUnique({ where: { id: params.id } });
    if (!row) {
      throw new NotFoundException({ code: 'PRICE_NOT_FOUND', message: 'Scheduled price not found' });
    }
    await this.assertPriceScope(params.db, params.user.branchIds, row.branchId);
    await params.db.$transaction(async (tx) => {
      const { count } = await tx.scheduledPrice.updateMany({
        where: { id: row.id, cancelledAt: null },
        data: { cancelledAt: new Date() },
      });
      if (count === 0) {
        throw new ConflictException({ code: 'PRICE_CANCELLED', message: 'Already cancelled' });
      }
      await tx.auditEvent.create({
        data: {
          actorUserId: params.user.id,
          action: 'PRICE.SCHEDULE_CANCELLED',
          entityType: 'ScheduledPrice',
          entityId: row.id,
        },
      });
    });
    return { cancelled: true };
  }

  async listTaxonomy(db: TenantPrismaClient) {
    const [categories, brands, units, taxRules] = await Promise.all([
      db.category.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
      db.brand.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }),
      db.unitOfMeasure.findMany({ orderBy: { name: 'asc' } }),
      db.taxRule.findMany({ where: { isActive: true }, orderBy: { effectiveFrom: 'desc' } }),
    ]);
    return { categories, brands, units, taxRules };
  }
}
