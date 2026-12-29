import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import { assertUserBranchAccess } from './permission-entitlement.guard';
import type { TenantScopedRequest } from './tenant-resolution.guard';

type BranchLookup = (db: TenantPrismaClient, id: string) => Promise<string | undefined>;

const warehouseBranch: BranchLookup = async (db, id) =>
  (await db.warehouse.findUnique({ where: { id } }))?.branchId;
const saleBranch: BranchLookup = async (db, id) =>
  (await db.sale.findUnique({ where: { id }, select: { branchId: true } }))?.branchId;
const shiftBranch: BranchLookup = async (db, id) =>
  (await db.registerShift.findUnique({ where: { id }, select: { branchId: true } }))?.branchId;

/** How to find the owning branch for each identifier a request can carry. */
const LOOKUPS: Record<string, BranchLookup> = {
  branchId: async (_db, id) => id,
  warehouseId: warehouseBranch,
  fromWarehouseId: warehouseBranch,
  saleId: saleBranch,
  originalSaleId: saleBranch,
  resumesHeldSaleId: saleBranch,
  shiftId: shiftBranch,
  registerShiftId: shiftBranch,
  quotationId: async (db, id) =>
    (await db.quotation.findUnique({ where: { id }, select: { branchId: true } }))?.branchId,
  salesOrderId: async (db, id) =>
    (await db.salesOrder.findUnique({ where: { id }, select: { branchId: true } }))?.branchId,
  deliveryNoteId: async (db, id) =>
    (
      await db.deliveryNote.findUnique({
        where: { id },
        select: { salesOrder: { select: { branchId: true } } },
      })
    )?.salesOrder.branchId,
  // Stock is received at the destination, so that branch must be the user's
  transferId: async (db, id) =>
    (
      await db.stockTransfer.findUnique({
        where: { id },
        select: { toWarehouse: { select: { branchId: true } } },
      })
    )?.toWarehouse.branchId,
  countId: async (db, id) =>
    (
      await db.stockCount.findUnique({
        where: { id },
        select: { warehouse: { select: { branchId: true } } },
      })
    )?.warehouse.branchId,
};

/**
 * Rejects any tenant request that names a branch, warehouse or branch-owned record outside the
 * user's branches. Unknown ids pass through so the handler can answer with its own "not found".
 * It cannot see what a list returns: endpoints without a branch filter must limit their own rows.
 */
@Injectable()
export class BranchScopeGuard implements CanActivate {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<TenantScopedRequest>();
    const { tenantDb, user } = req;
    if (!tenantDb || !user) return true;

    for (const source of [req.params, req.query, req.body] as unknown[]) {
      if (!source || typeof source !== 'object') continue;
      for (const [key, value] of Object.entries(source)) {
        const lookup = Object.hasOwn(LOOKUPS, key) ? LOOKUPS[key] : undefined;
        if (!lookup || value === '' || value === undefined || value === null) continue;
        // A repeated query parameter arrives as an array: check every value
        for (const id of Array.isArray(value) ? value : [value]) {
          if (typeof id !== 'string') continue;
          const branchId = await lookup(tenantDb, id);
          if (branchId) assertUserBranchAccess(user.branchIds, branchId);
        }
      }
    }
    return true;
  }
}
