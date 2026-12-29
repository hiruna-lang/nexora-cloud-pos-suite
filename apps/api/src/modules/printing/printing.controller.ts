import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import {
  upsertPrinterProfileSchema,
  uuidSchema,
  type UpsertPrinterProfileInput,
} from '@nexora/validation';
import { z } from 'zod';
import {
  CurrentTenant,
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { assertUserBranchAccess } from '../../common/guards/permission-entitlement.guard';
import type { TenantScopedRequest } from '../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { PrintingService } from './printing.service';

const markFailedSchema = z.object({ error: z.string().trim().min(1).max(400) }).strict();
const testPrintSchema = z
  .object({
    branchId: uuidSchema,
    profileId: uuidSchema.optional(),
    previewOnly: z.boolean().optional(),
  })
  .strict();

@ApiTags('Printing & Hardware Queue')
@Controller('printing')
@RequireModules('core.printing')
export class PrintingController {
  constructor(private readonly printingService: PrintingService) {}

  @Get('profiles')
  @RequirePermissions(PERMISSIONS.PRINT_EXECUTE)
  profiles(@CurrentUser() user: AuthenticatedUser, @Req() req: TenantScopedRequest, @Query('branchId') branchId?: string) {
    if (branchId !== undefined) assertUserBranchAccess(user.branchIds, branchId);
    return this.printingService.listProfiles(req.tenantDb!, branchId ? [branchId] : user.branchIds);
  }

  @Post('profiles')
  @RequirePermissions(PERMISSIONS.PRINTER_MANAGE)
  createProfile(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(upsertPrinterProfileSchema)) body: UpsertPrinterProfileInput,
  ) {
    assertUserBranchAccess(user.branchIds, body.branchId);
    return this.printingService.createProfile({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('jobs')
  @RequirePermissions(PERMISSIONS.PRINT_EXECUTE)
  jobs(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: TenantScopedRequest,
    @Query('status') status?: 'QUEUED' | 'PRINTED' | 'FAILED',
  ) {
    return this.printingService.listJobs(req.tenantDb!, user.branchIds, status);
  }

  @Post('jobs/:jobId/mark-printed')
  @RequirePermissions(PERMISSIONS.PRINT_EXECUTE)
  markPrinted(@CurrentUser() user: AuthenticatedUser, @Req() req: TenantScopedRequest, @Param('jobId') jobId: string) {
    return this.printingService.markPrinted(req.tenantDb!, user.branchIds, jobId);
  }

  @Post('jobs/:jobId/mark-failed')
  @RequirePermissions(PERMISSIONS.PRINT_EXECUTE)
  markFailed(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: TenantScopedRequest,
    @Param('jobId') jobId: string,
    @Body(new ZodValidationPipe(markFailedSchema)) body: { error: string },
  ) {
    return this.printingService.markFailed(req.tenantDb!, user.branchIds, jobId, body.error);
  }

  @Post('jobs/:jobId/retry')
  @RequirePermissions(PERMISSIONS.PRINT_EXECUTE)
  retry(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('jobId') jobId: string,
  ) {
    return this.printingService.retryJob(req.tenantDb!, user.branchIds, jobId, user.id);
  }

  @Post('test')
  @RequirePermissions(PERMISSIONS.PRINT_EXECUTE)
  testPrint(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(testPrintSchema)) body: { branchId: string; profileId?: string; previewOnly?: boolean },
  ) {
    assertUserBranchAccess(user.branchIds, body.branchId);
    return this.printingService.createTestPrint({
      db: req.tenantDb!,
      tenant,
      branchId: body.branchId,
      profileId: body.profileId,
      previewOnly: body.previewOnly,
      actorUserId: user.id,
    });
  }
}
