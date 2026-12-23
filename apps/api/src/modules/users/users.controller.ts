import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, TENANT_COMMERCIAL_PERMISSION_CODES } from '@nexora/permissions';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import {
  adminResetPasswordSchema,
  changePasswordSchema,
  createTenantUserSchema,
  paginationQuerySchema,
  updateRolePermissionsSchema,
  type AdminResetPasswordInput,
  type ChangePasswordInput,
  type CreateTenantUserInput,
  type UpdateRolePermissionsInput,
} from '@nexora/validation';
import { z } from 'zod';
import {
  CurrentTenant,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import type { TenantScopedRequest } from '../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { UsersService } from './users.service';

const toggleStatusSchema = z.object({ isActive: z.boolean() }).strict();
const confirmMfaSchema = z
  .object({ code: z.string().trim().regex(/^\d{6}$/, 'Enter 6-digit code') })
  .strict();

@ApiTags('Users, Roles, MFA & Audit History')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.USER_READ)
  list(@Req() req: TenantScopedRequest) {
    return this.usersService.listUsers(req.tenantDb!);
  }

  @Get('roles')
  @RequirePermissions(PERMISSIONS.USER_READ)
  async roles(@Req() req: TenantScopedRequest, @CurrentTenant() tenant: TenantContext) {
    const roles = await this.usersService.listEditionRoles(req.tenantDb!, tenant);
    return { roles, availablePermissions: TENANT_COMMERCIAL_PERMISSION_CODES };
  }

  @Patch('roles/:roleId/permissions')
  @RequirePermissions(PERMISSIONS.USER_MANAGE)
  updateRolePermissions(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('roleId') roleId: string,
    @Body(new ZodValidationPipe(updateRolePermissionsSchema)) body: UpdateRolePermissionsInput,
  ) {
    return this.usersService.updateRolePermissions({
      db: req.tenantDb!,
      roleId,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('sessions')
  listSessions(@Req() req: TenantScopedRequest, @CurrentUser() user: AuthenticatedUser) {
    return this.usersService.listUserSessions(req.tenantDb!, user.id, user.sessionId);
  }

  @Delete('sessions/:sessionId')
  revokeSession(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId') sessionId: string,
  ) {
    return this.usersService.revokeUserSession({
      db: req.tenantDb!,
      userId: user.id,
      sessionId,
    });
  }

  @Post('change-password')
  changePassword(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(changePasswordSchema)) body: ChangePasswordInput,
  ) {
    return this.usersService.changeOwnPassword({
      db: req.tenantDb!,
      userId: user.id,
      currentSessionId: user.sessionId,
      input: body,
    });
  }

  @Post(':userId/reset-password')
  @RequirePermissions(PERMISSIONS.USER_MANAGE)
  adminResetPassword(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('userId') targetUserId: string,
    @Body(new ZodValidationPipe(adminResetPasswordSchema)) body: AdminResetPasswordInput,
  ) {
    return this.usersService.adminResetUserPassword({
      db: req.tenantDb!,
      targetUserId,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post()
  @RequirePermissions(PERMISSIONS.USER_MANAGE)
  create(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createTenantUserSchema)) body: CreateTenantUserInput,
  ) {
    return this.usersService.createUser({
      db: req.tenantDb!,
      tenant,
      input: body,
      actorUserId: user.id,
    });
  }

  @Patch(':userId/status')
  @RequirePermissions(PERMISSIONS.USER_MANAGE)
  setStatus(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('userId') targetUserId: string,
    @Body(new ZodValidationPipe(toggleStatusSchema)) body: { isActive: boolean },
  ) {
    return this.usersService.setUserActiveStatus({
      db: req.tenantDb!,
      targetUserId,
      isActive: body.isActive,
      actorUserId: user.id,
    });
  }

  @Post('mfa/enroll')
  enrollMfa(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.usersService.enrollMfa(req.tenantDb!, user.id, tenant.businessName);
  }

  @Post('mfa/confirm')
  confirmMfa(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(confirmMfaSchema)) body: { code: string },
  ) {
    return this.usersService.confirmMfa(req.tenantDb!, user.id, user.sessionId, body.code);
  }

  @Get('audit-logs')
  @RequirePermissions(PERMISSIONS.AUDIT_READ)
  auditLogs(
    @Req() req: TenantScopedRequest,
    @Query(new ZodValidationPipe(paginationQuerySchema))
    pagination?: { page: number; pageSize: number },
  ) {
    return this.usersService.listAuditLogs(
      req.tenantDb!,
      pagination?.page ?? 1,
      pagination?.pageSize ?? 50,
    );
  }
}
