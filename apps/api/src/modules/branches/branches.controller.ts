import { Body, Controller, Get, NotFoundException, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import {
  createApprovalRequestSchema,
  createAuditExportSchema,
  createBranchSchema,
  createTerminalSchema,
  reviewApprovalRequestSchema,
  updateBranchConfigSchema,
  updatePolicyRulesSchema,
  updateTenantSettingsSchema,
  upsertCustomFieldSchema,
  type CreateApprovalRequestInput,
  type CreateAuditExportInput,
  type CreateBranchInput,
  type CreateTerminalInput,
  type ReviewApprovalRequestInput,
  type UpdateBranchConfigInput,
  type UpdatePolicyRulesInput,
  type UpdateTenantSettingsInput,
  type UpsertCustomFieldInput,
} from '@nexora/validation';
import {
  CurrentTenant,
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { assertUserBranchAccess } from '../../common/guards/permission-entitlement.guard';
import type { TenantScopedRequest } from '../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { BranchesService } from './branches.service';
import { paymentPolicySchema, savePaymentPolicy } from './payment-policy';

@ApiTags('Branches, Effective Config, Policies, Custom Fields & Exports (POS-01..06, POS-09)')
@Controller('branches')
export class BranchesController {
  constructor(private readonly branchesService: BranchesService) {}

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

  @Get('effective-config')
  @RequirePermissions(PERMISSIONS.SETTINGS_READ)
  effectiveConfig(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Query('branchId') branchId?: string,
    @Query('terminalId') terminalId?: string,
  ) {
    if (branchId) assertUserBranchAccess(user.branchIds, branchId);
    return this.branchesService.getEffectiveConfig({
      db: req.tenantDb!,
      tenant,
      user,
      branchId,
      terminalId,
    });
  }

  @Post()
  @RequirePermissions(PERMISSIONS.BRANCH_MANAGE)
  createBranch(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createBranchSchema)) body: CreateBranchInput,
  ) {
    return this.branchesService.createBranch({
      db: req.tenantDb!,
      tenant,
      user,
      input: body,
    });
  }

  @Post(':branchId/terminals')
  @RequirePermissions(PERMISSIONS.BRANCH_MANAGE)
  createTerminal(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('branchId') branchId: string,
    @Body(new ZodValidationPipe(createTerminalSchema)) body: CreateTerminalInput,
  ) {
    assertUserBranchAccess(user.branchIds, branchId);
    return this.branchesService.createTerminal({
      db: req.tenantDb!,
      tenant,
      user,
      branchId,
      input: body,
    });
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

  @Get('policy-rules')
  @RequirePermissions(PERMISSIONS.SETTINGS_READ)
  getPolicyRules(@Req() req: TenantScopedRequest) {
    return this.branchesService.getPolicyRules(req.tenantDb!);
  }

  @Put('policy-rules')
  @RequirePermissions(PERMISSIONS.SETTINGS_UPDATE)
  updatePolicyRules(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(updatePolicyRulesSchema)) body: UpdatePolicyRulesInput,
  ) {
    return this.branchesService.updatePolicyRules({
      db: req.tenantDb!,
      tenant,
      actorUserId: user.id,
      input: body,
    });
  }

  @Get('approvals')
  @RequirePermissions(PERMISSIONS.SETTINGS_READ)
  listApprovals(
    @Req() req: TenantScopedRequest,
    @Query('branchId') branchId?: string,
    @Query('status') status?: string,
  ) {
    return this.branchesService.listApprovalRequests(req.tenantDb!, branchId, status);
  }

  @Post('approvals')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  createApproval(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createApprovalRequestSchema)) body: CreateApprovalRequestInput,
  ) {
    assertUserBranchAccess(user.branchIds, body.branchId);
    return this.branchesService.createApprovalRequest({
      db: req.tenantDb!,
      actorUserId: user.id,
      input: body,
    });
  }

  @Patch('approvals/:approvalId/review')
  @RequirePermissions(PERMISSIONS.SETTINGS_UPDATE)
  reviewApproval(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('approvalId') approvalId: string,
    @Body(new ZodValidationPipe(reviewApprovalRequestSchema)) body: ReviewApprovalRequestInput,
  ) {
    return this.branchesService.reviewApprovalRequest({
      db: req.tenantDb!,
      approvalId,
      actorUserId: user.id,
      input: body,
    });
  }

  @Get('custom-fields')
  @RequirePermissions(PERMISSIONS.SETTINGS_READ)
  listCustomFields(@Req() req: TenantScopedRequest, @Query('entityType') entityType?: string) {
    return this.branchesService.listCustomFields(req.tenantDb!, entityType);
  }

  @Post('custom-fields')
  @RequirePermissions(PERMISSIONS.SETTINGS_UPDATE)
  upsertCustomField(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(upsertCustomFieldSchema)) body: UpsertCustomFieldInput,
  ) {
    return this.branchesService.upsertCustomField({
      db: req.tenantDb!,
      actorUserId: user.id,
      input: body,
    });
  }

  @Get('audit-exports')
  @RequirePermissions(PERMISSIONS.AUDIT_READ)
  listAuditExports(@Req() req: TenantScopedRequest) {
    return this.branchesService.listAuditExports(req.tenantDb!);
  }

  @Post('audit-exports')
  @RequirePermissions(PERMISSIONS.AUDIT_READ)
  generateAuditExport(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createAuditExportSchema)) body: CreateAuditExportInput,
  ) {
    return this.branchesService.generateScopedAuditExport({
      db: req.tenantDb!,
      actorUserId: user.id,
      input: body,
    });
  }
}
