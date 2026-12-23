import { Body, Controller, Get, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser } from '@nexora/types';
import { createExpenseSchema, type CreateExpenseInput } from '@nexora/validation';
import {
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { serializeSafeJson } from '../../common/filters/global-exception.filter';
import { assertUserBranchAccess } from '../../common/guards/permission-entitlement.guard';
import type { TenantScopedRequest } from '../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';

@ApiTags('Operational Expenses')
@Controller('expenses')
@RequireModules('core.expenses')
export class ExpensesController {
  @Get()
  @RequirePermissions(PERMISSIONS.EXPENSE_READ)
  async list(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Query('branchId') branchId?: string,
  ) {
    if (branchId) assertUserBranchAccess(user.branchIds, branchId);
    const items = await req.tenantDb!.expense.findMany({
      where: {
        branchId: branchId ? branchId : { in: user.branchIds },
      },
      include: { branch: { select: { code: true, name: true } } },
      orderBy: { incurredAt: 'desc' },
      take: 100,
    });
    const totalMinor = items.reduce((sum, e) => sum + e.amountMinor, 0n);
    return serializeSafeJson({ items, totalMinor });
  }

  @Post()
  @RequirePermissions(PERMISSIONS.EXPENSE_WRITE)
  async create(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createExpenseSchema)) body: CreateExpenseInput,
  ) {
    assertUserBranchAccess(user.branchIds, body.branchId);
    const expense = await req.tenantDb!.expense.create({
      data: {
        branchId: body.branchId,
        category: body.category,
        description: body.description,
        amountMinor: BigInt(body.amountMinor),
        paidFromCash: body.paidFromCash,
        recordedById: user.id,
      },
    });
    await req.tenantDb!.auditEvent.create({
      data: {
        actorUserId: user.id,
        action: 'EXPENSE.RECORDED',
        entityType: 'Expense',
        entityId: expense.id,
        metadata: { category: body.category, amountMinor: body.amountMinor },
      },
    });
    return serializeSafeJson(expense);
  }
}
