import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import {
  completeSalonAppointmentSchema,
  createRecurringSalonAppointmentSchema,
  createSalonAppointmentSchema,
  createSalonPackageSchema,
  createSalonResourceSchema,
  upsertSalonServiceSchema,
  type CompleteSalonAppointmentInput,
  type CreateRecurringSalonAppointmentInput,
  type CreateSalonAppointmentInput,
  type CreateSalonPackageInput,
  type CreateSalonResourceInput,
  type UpsertSalonServiceInput,
} from '@nexora/validation';
import { z } from 'zod';
import {
  CurrentTenant,
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../../common/decorators/auth.decorators';
import { assertUserBranchAccess } from '../../../common/guards/permission-entitlement.guard';
import type { TenantScopedRequest } from '../../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { SalonService } from './salon.service';

const appointmentStatusBody = z
  .object({
    status: z.enum(['CHECKED_IN', 'IN_SERVICE', 'CANCELLED', 'NO_SHOW', 'WAITLISTED']),
  })
  .strict();

@ApiTags('Product 10 — Salon & Spa POS (Appointments, Resources, Packages & Commissions)')
@Controller('salon')
@RequireModules('salon.appointments')
export class SalonController {
  constructor(private readonly salonService: SalonService) {}

  @Get('services')
  @RequirePermissions(PERMISSIONS.PRODUCT_READ)
  listServices(@Req() req: TenantScopedRequest) {
    return this.salonService.listSalonServices(req.tenantDb!);
  }

  @Post('services')
  @RequirePermissions(PERMISSIONS.PRODUCT_WRITE)
  upsertService(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(upsertSalonServiceSchema)) body: UpsertSalonServiceInput,
  ) {
    return this.salonService.upsertSalonService({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('resources')
  @RequirePermissions(PERMISSIONS.SALON_APPOINTMENT_MANAGE)
  listResources(@Req() req: TenantScopedRequest, @Query('branchId') branchId?: string) {
    return this.salonService.listResources(req.tenantDb!, branchId);
  }

  @Post('resources')
  @RequirePermissions(PERMISSIONS.BRANCH_MANAGE)
  createResource(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createSalonResourceSchema)) body: CreateSalonResourceInput,
  ) {
    assertUserBranchAccess(user.branchIds, body.branchId);
    return this.salonService.createResource(req.tenantDb!, body);
  }

  @Get('appointments')
  @RequirePermissions(PERMISSIONS.SALON_APPOINTMENT_MANAGE)
  listAppointments(
    @Req() req: TenantScopedRequest,
    @Query('branchId') branchId?: string,
    @Query('status') status?: string,
  ) {
    return this.salonService.listAppointments(req.tenantDb!, branchId, status);
  }

  @Post('appointments')
  @RequirePermissions(PERMISSIONS.SALON_APPOINTMENT_MANAGE)
  bookAppointment(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createSalonAppointmentSchema)) body: CreateSalonAppointmentInput,
  ) {
    assertUserBranchAccess(user.branchIds, body.branchId);
    return this.salonService.bookAppointment({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Patch('appointments/:appointmentId/status')
  @RequirePermissions(PERMISSIONS.SALON_APPOINTMENT_MANAGE)
  updateStatus(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('appointmentId') appointmentId: string,
    @Body(new ZodValidationPipe(appointmentStatusBody))
    body: { status: 'CHECKED_IN' | 'IN_SERVICE' | 'CANCELLED' | 'NO_SHOW' | 'WAITLISTED' },
  ) {
    return this.salonService.updateAppointmentStatus({
      db: req.tenantDb!,
      appointmentId,
      status: body.status,
      actorUserId: user.id,
    });
  }

  @Post('appointments/:appointmentId/complete')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  completeAppointment(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('appointmentId') appointmentId: string,
    @Body(new ZodValidationPipe(completeSalonAppointmentSchema)) body: CompleteSalonAppointmentInput,
  ) {
    return this.salonService.completeAppointmentAndBill({
      db: req.tenantDb!,
      tenant,
      user,
      appointmentId,
      input: body,
    });
  }

  @Get('packages')
  @RequirePermissions(PERMISSIONS.CUSTOMER_READ)
  listPackages(@Req() req: TenantScopedRequest, @Query('customerId') customerId?: string) {
    return this.salonService.listPackages(req.tenantDb!, customerId);
  }

  @Post('packages')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  createPackage(
    @Req() req: TenantScopedRequest,
    @Body(new ZodValidationPipe(createSalonPackageSchema)) body: CreateSalonPackageInput,
  ) {
    return this.salonService.createPackage(req.tenantDb!, body);
  }

  @Post('packages/:packageId/redeem')
  @RequirePermissions(PERMISSIONS.SALON_APPOINTMENT_MANAGE)
  redeemPackage(@Req() req: TenantScopedRequest, @Param('packageId') packageId: string) {
    return this.salonService.redeemPackageSession(req.tenantDb!, packageId);
  }

  @Post('appointments/recurring')
  @RequirePermissions(PERMISSIONS.SALON_APPOINTMENT_MANAGE)
  bookRecurring(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createRecurringSalonAppointmentSchema))
    body: CreateRecurringSalonAppointmentInput,
  ) {
    assertUserBranchAccess(user.branchIds, body.branchId);
    return this.salonService.bookRecurringSeries({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('reports/commissions')
  @RequirePermissions(PERMISSIONS.COMMISSION_READ)
  getStaffCommissions(@Req() req: TenantScopedRequest) {
    return this.salonService.getStaffCommissionsStatement(req.tenantDb!);
  }

  @Get('clients/:customerId/visits')
  @RequirePermissions(PERMISSIONS.CUSTOMER_READ)
  getClientVisits(@Req() req: TenantScopedRequest, @Param('customerId') customerId: string) {
    return this.salonService.getClientVisitHistory(req.tenantDb!, customerId);
  }

  @Get('reports/analytics')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  getAnalytics(@Req() req: TenantScopedRequest, @Query('branchId') branchId?: string) {
    return this.salonService.getSalonAnalytics(req.tenantDb!, branchId);
  }
}
