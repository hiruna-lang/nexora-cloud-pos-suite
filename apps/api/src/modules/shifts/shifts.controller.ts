import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser } from '@nexora/types';
import {
  closeShiftSchema,
  openShiftSchema,
  shiftCashMovementSchema,
  type CloseShiftInput,
  type OpenShiftInput,
  type ShiftCashMovementInput,
} from '@nexora/validation';
import {
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { assertUserBranchAccess } from '../../common/guards/permission-entitlement.guard';
import type { TenantScopedRequest } from '../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { ShiftsService } from './shifts.service';

@ApiTags('Cash Register Shifts')
@Controller('shifts')
@RequireModules('core.shifts')
export class ShiftsController {
  constructor(private readonly shiftsService: ShiftsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.SHIFT_OPEN)
  list(@Req() req: TenantScopedRequest, @Query('branchId') branchId?: string) {
    return this.shiftsService.listShifts(req.tenantDb!, branchId);
  }

  @Post('open')
  @RequirePermissions(PERMISSIONS.SHIFT_OPEN)
  open(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(openShiftSchema)) body: OpenShiftInput,
  ) {
    assertUserBranchAccess(user.branchIds, body.branchId);
    return this.shiftsService.openShift({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post(':shiftId/cash-movements')
  @RequirePermissions(PERMISSIONS.SHIFT_CASH_MOVE)
  cashMovement(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('shiftId') shiftId: string,
    @Body(new ZodValidationPipe(shiftCashMovementSchema)) body: ShiftCashMovementInput,
  ) {
    return this.shiftsService.recordCashMovement({
      db: req.tenantDb!,
      shiftId,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get(':shiftId/report')
  @RequirePermissions(PERMISSIONS.SHIFT_OPEN)
  report(@Req() req: TenantScopedRequest, @Param('shiftId') shiftId: string) {
    return this.shiftsService.getReportSnapshot(req.tenantDb!, shiftId);
  }

  @Post(':shiftId/close')
  @RequirePermissions(PERMISSIONS.SHIFT_CLOSE)
  close(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('shiftId') shiftId: string,
    @Body(new ZodValidationPipe(closeShiftSchema)) body: CloseShiftInput,
  ) {
    return this.shiftsService.closeShift({
      db: req.tenantDb!,
      shiftId,
      input: body,
      actorUserId: user.id,
    });
  }
}
