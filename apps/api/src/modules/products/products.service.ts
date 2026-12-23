import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import type { CreateProductInput } from '@nexora/validation';
import { serializeSafeJson } from '../../common/filters/global-exception.filter';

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

    return serializeSafeJson({
      items,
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
    return serializeSafeJson(found.variant);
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
