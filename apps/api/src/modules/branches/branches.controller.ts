import type { z } from 'zod';
import { paymentPolicySchema, savePaymentPolicy } from './payment-policy';
import { Body, Controller, Get, NotFoundException, Param, Patch, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser } from '@nexora/types';
import {
  updateBranchConfigSchema,
  updateTenantSettingsSchema,
  type UpdateBranchConfigInput,
  type UpdateTenantSettingsInput,
} from '@nexora/validation';
import {
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { assertUserBranchAccess } from '../../common/guards/permission-entitlement.guard';
import type { TenantScopedRequest } from '../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';

@ApiTags('Branches & Context')
@Controller('branches')
export class BranchesController {
  @Get()
  @RequirePermissions(PERMISSIONS.BRANCH_READ)
  async listAuthorisedBranches(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const branches = await req.tenantDb!.branch.findMany({
      where: {
        id: { in: user.branchIds },
        isActive: true,
      },
      include: {
        warehouses: { where: { isActive: true } },
        terminals: { where: { isActive: true } },
      },
      orderBy: { name: 'asc' },
    });
    const settings = await req.tenantDb!.tenantSettings.findFirst();
    const taxRules = await req.tenantDb!.taxRule.findMany({
      where: { isActive: true },
      orderBy: { effectiveFrom: 'desc' },
    });
    return { branches, settings, taxRules };
  }

  @Patch(':branchId/payment-methods')
  @RequireModules('core.pos')
  @RequirePermissions(PERMISSIONS.SETTINGS_UPDATE)
  paymentMethods(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('branchId') branchId: string,
    @Body(new ZodValidationPipe(paymentPolicySchema)) body: z.infer<typeof paymentPolicySchema>,
  ) {
    assertUserBranchAccess(user.branchIds, branchId);
    return savePaymentPolicy(req.tenantDb!, branchId, user.id, body);
  }

  @Patch('tenant-settings')
  @RequirePermissions(PERMISSIONS.SETTINGS_UPDATE)
  async updateTenantSettings(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateTenantSettingsSchema)) body: UpdateTenantSettingsInput,
  ) {
    const current = await req.tenantDb!.tenantSettings.findFirst();
    if (!current) {
      throw new NotFoundException({ code: 'SETTINGS_NOT_FOUND', message: 'Tenant settings missing' });
    }
    const updated = await req.tenantDb!.tenantSettings.update({
      where: { id: current.id },
      data: body,
    });
    await req.tenantDb!.auditEvent.create({
      data: {
        actorUserId: user.id,
        action: 'SETTINGS.TENANT_UPDATED',
        entityType: 'TenantSettings',
        entityId: current.id,
        metadata: body,
      },
    });
    return updated;
  }

  @Patch(':branchId/config')
  @RequirePermissions(PERMISSIONS.BRANCH_MANAGE)
  async updateBranchConfig(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('branchId') branchId: string,
    @Body(new ZodValidationPipe(updateBranchConfigSchema)) body: UpdateBranchConfigInput,
  ) {
    assertUserBranchAccess(user.branchIds, branchId);
    const updated = await req.tenantDb!.branch.update({
      where: { id: branchId },
      data: body,
    });
    await req.tenantDb!.auditEvent.create({
      data: {
        actorUserId: user.id,
        action: 'BRANCH.CONFIG_UPDATED',
        entityType: 'Branch',
        entityId: branchId,
        metadata: body,
      },
    });
    return updated;
  }
}
