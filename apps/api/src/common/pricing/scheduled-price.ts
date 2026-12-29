import type { TenantPrisma } from '@nexora/db-tenant';

/**
 * Replaces each variant's base selling price with the scheduled price that applies now.
 * A branch schedule beats an all-branch one; within each, the latest start wins.
 * Customer, trade and manual override prices are applied by callers on top of this.
 */
export async function applyScheduledPrices<T extends { id: string; sellingPriceMinor: bigint }>(
  db: TenantPrisma.TransactionClient,
  scope: { branchId: string } | { warehouseId: string },
  variants: T[],
  at = new Date(),
): Promise<T[]> {
  if (variants.length === 0) return variants;
  const branchId =
    'branchId' in scope
      ? scope.branchId
      : (await db.warehouse.findUnique({ where: { id: scope.warehouseId } }))?.branchId;
  if (!branchId) return variants;

  const schedules = await db.scheduledPrice.findMany({
    where: {
      variantId: { in: variants.map((v) => v.id) },
      cancelledAt: null,
      startsAt: { lte: at },
      AND: [
        { OR: [{ endsAt: null }, { endsAt: { gt: at } }] },
        { OR: [{ branchId: null }, { branchId }] },
      ],
    },
    orderBy: [{ startsAt: 'asc' }, { createdAt: 'asc' }],
  });
  const prices = new Map<string, bigint>();
  for (const s of schedules.filter((x) => x.branchId === null)) prices.set(s.variantId, s.priceMinor);
  for (const s of schedules.filter((x) => x.branchId !== null)) prices.set(s.variantId, s.priceMinor);
  return variants.map((v) => ({ ...v, sellingPriceMinor: prices.get(v.id) ?? v.sellingPriceMinor }));
}
