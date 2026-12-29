import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import {
  amendClinicalEncounterSchema,
  createClinicAppointmentSchema,
  createClinicalEncounterSchema,
  createPrescriptionSchema,
  dispenseMedicineSchema,
  registerClinicPatientSchema,
  updateMedicineBatchStatusSchema,
  upsertMedicineSpecSchema,
  type AmendClinicalEncounterInput,
  type CreateClinicAppointmentInput,
  type CreateClinicalEncounterInput,
  type CreatePrescriptionInput,
  type DispenseMedicineInput,
  type RegisterClinicPatientInput,
  type UpdateMedicineBatchStatusInput,
  type UpsertMedicineSpecInput,
} from '@nexora/validation';
import {
  CurrentTenant,
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../../common/decorators/auth.decorators';
import { assertUserBranchAccess } from '../../../common/guards/permission-entitlement.guard';
import type { TenantScopedRequest } from '../../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { HealthcareService } from './healthcare.service';

@ApiTags('Products 11 & 15 — Pharmacy & Clinic [Isolated Dev/Demo — Regulatory Gated]')
@Controller('healthcare')
export class HealthcareController {
  constructor(private readonly healthcareService: HealthcareService) {}

  @Get('pharmacy/medicines')
  @RequireModules('pharmacy.batches')
  @RequirePermissions(PERMISSIONS.PRODUCT_READ)
  listMedicines(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @Query('search') search?: string,
  ) {
    return this.healthcareService.listMedicines(req.tenantDb!, tenant, search);
  }

  @Post('pharmacy/medicines')
  @RequireModules('pharmacy.batches')
  @RequirePermissions(PERMISSIONS.PRODUCT_WRITE)
  upsertMedicine(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(upsertMedicineSpecSchema)) body: UpsertMedicineSpecInput,
  ) {
    return this.healthcareService.upsertMedicineSpec({
      db: req.tenantDb!,
      tenant,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post('pharmacy/dispense')
  @RequireModules('pharmacy.batches')
  @RequirePermissions(PERMISSIONS.PHARMACY_DISPENSE)
  dispenseMedicine(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(dispenseMedicineSchema)) body: DispenseMedicineInput,
  ) {
    return this.healthcareService.dispenseMedicine({
      db: req.tenantDb!,
      tenant,
      user,
      input: body,
    });
  }

  @Get('pharmacy/batches/:batchNumber/trace')
  @RequireModules('pharmacy.batches')
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  traceBatch(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @Param('batchNumber') batchNumber: string,
  ) {
    return this.healthcareService.traceBatchRecall(req.tenantDb!, tenant, batchNumber);
  }

  @Patch('pharmacy/batches/:batchId/status')
  @RequireModules('pharmacy.batches')
  @RequirePermissions(PERMISSIONS.INVENTORY_ADJUST)
  updateBatchStatus(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('batchId') batchId: string,
    @Body(new ZodValidationPipe(updateMedicineBatchStatusSchema)) body: UpdateMedicineBatchStatusInput,
  ) {
    return this.healthcareService.updateMedicineBatchStatus({
      db: req.tenantDb!,
      tenant,
      batchId,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('pharmacy/dispense/:dispenseId/label')
  @RequireModules('pharmacy.batches')
  @RequirePermissions(PERMISSIONS.PRINT_EXECUTE)
  renderLabel(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @Param('dispenseId') dispenseId: string,
  ) {
    return this.healthcareService.renderMedicationLabelHtml(req.tenantDb!, tenant, dispenseId);
  }

  @Get('clinic/patients')
  @RequireModules('clinic.patients')
  @RequirePermissions(PERMISSIONS.CLINIC_PATIENT_READ)
  searchPatients(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @Query('search') search?: string,
  ) {
    return this.healthcareService.searchPatients(req.tenantDb!, tenant, search);
  }

  @Post('clinic/patients')
  @RequireModules('clinic.patients')
  @RequirePermissions(PERMISSIONS.CLINIC_PATIENT_WRITE)
  registerPatient(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(registerClinicPatientSchema)) body: RegisterClinicPatientInput,
  ) {
    return this.healthcareService.registerPatient({
      db: req.tenantDb!,
      tenant,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post('clinic/appointments')
  @RequireModules('clinic.patients')
  @RequirePermissions(PERMISSIONS.CLINIC_PATIENT_WRITE)
  createAppointment(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createClinicAppointmentSchema)) body: CreateClinicAppointmentInput,
  ) {
    assertUserBranchAccess(user.branchIds, body.branchId);
    return this.healthcareService.createClinicAppointment({
      db: req.tenantDb!,
      tenant,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('clinic/queue/display')
  @RequireModules('clinic.patients')
  @RequirePermissions(PERMISSIONS.BRANCH_READ)
  getPrivacySafeQueue(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @Query('branchId') branchId?: string,
  ) {
    return this.healthcareService.getPrivacySafeQueueDisplay(req.tenantDb!, tenant, branchId);
  }

  @Post('clinic/encounters')
  @RequireModules('clinic.encounters')
  @RequirePermissions(PERMISSIONS.CLINIC_ENCOUNTER_WRITE)
  createEncounter(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createClinicalEncounterSchema)) body: CreateClinicalEncounterInput,
  ) {
    return this.healthcareService.createClinicalEncounter({
      db: req.tenantDb!,
      tenant,
      input: body,
      doctorUserId: user.id,
    });
  }

  @Post('clinic/encounters/:encounterId/sign')
  @RequireModules('clinic.encounters')
  @RequirePermissions(PERMISSIONS.CLINIC_ENCOUNTER_WRITE)
  signEncounter(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('encounterId') encounterId: string,
  ) {
    return this.healthcareService.signEncounter({
      db: req.tenantDb!,
      tenant,
      encounterId,
      doctorUserId: user.id,
    });
  }

  @Post('clinic/encounters/:encounterId/amend')
  @RequireModules('clinic.encounters')
  @RequirePermissions(PERMISSIONS.CLINIC_ENCOUNTER_WRITE)
  amendEncounter(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('encounterId') encounterId: string,
    @Body(new ZodValidationPipe(amendClinicalEncounterSchema)) body: AmendClinicalEncounterInput,
  ) {
    return this.healthcareService.amendSignedEncounter({
      db: req.tenantDb!,
      tenant,
      encounterId,
      input: body,
      doctorUserId: user.id,
    });
  }

  @Get('clinic/prescriptions')
  @RequireModules('pharmacy.prescriptions')
  @RequirePermissions(PERMISSIONS.PRODUCT_READ)
  listPrescriptions(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @Query('status') status?: string,
  ) {
    return this.healthcareService.listPrescriptions(req.tenantDb!, tenant, status);
  }

  @Post('clinic/prescriptions')
  @RequireModules('clinic.encounters')
  @RequirePermissions(PERMISSIONS.CLINIC_PRESCRIPTION_APPROVE)
  createPrescription(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createPrescriptionSchema)) body: CreatePrescriptionInput,
  ) {
    return this.healthcareService.createPrescription({
      db: req.tenantDb!,
      tenant,
      input: body,
      doctorUserId: user.id,
    });
  }

  @Post('clinic/prescriptions/:prescriptionId/approve')
  @RequireModules('clinic.encounters')
  @RequirePermissions(PERMISSIONS.CLINIC_PRESCRIPTION_APPROVE)
  approvePrescription(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('prescriptionId') prescriptionId: string,
  ) {
    return this.healthcareService.approvePrescription({
      db: req.tenantDb!,
      tenant,
      prescriptionId,
      doctorUserId: user.id,
    });
  }
}
