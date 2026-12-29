import { ForbiddenException } from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import { hasAllPermissions, type PermissionCode } from '@nexora/permissions';
import type { CryptoService } from './crypto.service';

/** Checks a second person's password or PIN, branch and authority. Returns the approving user. */
export async function verifyApprover(params: {
  db: TenantPrismaClient;
  crypto: CryptoService;
  branchId: string;
  managerEmail: string;
  passwordOrPin: string;
  anyOfPermissions: PermissionCode[];
}) {
  const manager = await params.db.user.findUnique({
    where: { email: params.managerEmail.toLowerCase() },
    include: { roles: { include: { role: true } }, branches: true },
  });
  if (!manager || !manager.isActive) {
    throw new ForbiddenException({
      code: 'MANAGER_APPROVAL_DENIED',
      message: 'Invalid manager credentials',
    });
  }
  if (!manager.branches.some((b) => b.branchId === params.branchId)) {
    throw new ForbiddenException({
      code: 'MANAGER_BRANCH_MISMATCH',
      message: 'Approving manager is not assigned to this branch',
    });
  }
  const granted = manager.roles.flatMap((r) => r.role.permissions);
  if (!params.anyOfPermissions.some((p) => hasAllPermissions(granted, [p]))) {
    throw new ForbiddenException({
      code: 'INSUFFICIENT_APPROVAL_AUTHORITY',
      message: 'User does not hold manager approval authority',
    });
  }
  const verified =
    (await params.crypto.verifySecret(manager.passwordHash, params.passwordOrPin)) ||
    (manager.cashierPinHash !== null &&
      (await params.crypto.verifySecret(manager.cashierPinHash, params.passwordOrPin)));
  if (!verified) {
    throw new ForbiddenException({
      code: 'MANAGER_APPROVAL_DENIED',
      message: 'Invalid manager password or PIN',
    });
  }
  return manager;
}
