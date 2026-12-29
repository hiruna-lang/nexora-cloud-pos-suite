import { Body, Controller, Delete, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser } from '@nexora/types';
import {
  createExpenseSchema,
  createRecurringExpenseSchema,
  decideExpenseSchema,
  generateRecurringExpensesSchema,
  type CreateExpenseInput,
  type CreateRecurringExpenseInput,
  type DecideExpenseInput,
  type GenerateRecurringExpensesInput,
} from '@nexora/validation';
import {
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import type { TenantScopedRequest } from '../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { ExpensesService } from './expenses.service';

const actorOf = (user: AuthenticatedUser) => ({
  id: user.id,
  branchIds: user.branchIds,
  canApprove: user.permissions.includes(PERMISSIONS.EXPENSE_APPROVE),
});

@ApiTags('Operational Expenses')
@Controller('expenses')
@RequireModules('core.expenses')
export class ExpensesController {
  constructor(private readonly service: ExpensesService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.EXPENSE_READ)
  list(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Query('branchId') branchId?: string,
  ) {
    return this.service.list(req.tenantDb!, actorOf(user), branchId);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.EXPENSE_WRITE)
  create(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createExpenseSchema)) body: CreateExpenseInput,
  ) {
    return this.service.create(req.tenantDb!, actorOf(user), body);
  }

  @Get('recurring')
  @RequirePermissions(PERMISSIONS.EXPENSE_READ)
  listRecurring(@Req() req: TenantScopedRequest, @CurrentUser() user: AuthenticatedUser) {
    return this.service.listRecurring(req.tenantDb!, actorOf(user));
  }

  @Post('recurring')
  @RequirePermissions(PERMISSIONS.EXPENSE_APPROVE)
  createRecurring(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createRecurringExpenseSchema)) body: CreateRecurringExpenseInput,
  ) {
    return this.service.createRecurring(req.tenantDb!, actorOf(user), body);
  }

  @Post('recurring/generate')
  @RequirePermissions(PERMISSIONS.EXPENSE_WRITE)
  generate(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(generateRecurringExpensesSchema))
    body: GenerateRecurringExpensesInput,
  ) {
    return this.service.generateRecurring(req.tenantDb!, actorOf(user), body);
  }

  @Delete('recurring/:recurringId')
  @RequirePermissions(PERMISSIONS.EXPENSE_APPROVE)
  stopRecurring(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('recurringId') recurringId: string,
  ) {
    return this.service.stopRecurring(req.tenantDb!, actorOf(user), recurringId);
  }

  @Post(':expenseId/decision')
  @RequirePermissions(PERMISSIONS.EXPENSE_APPROVE)
  decide(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('expenseId') expenseId: string,
    @Body(new ZodValidationPipe(decideExpenseSchema)) body: DecideExpenseInput,
  ) {
    return this.service.decide(req.tenantDb!, actorOf(user), expenseId, body);
  }

  @Post(':expenseId/reimburse')
  @RequirePermissions(PERMISSIONS.EXPENSE_APPROVE)
  reimburse(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('expenseId') expenseId: string,
  ) {
    return this.service.reimburse(req.tenantDb!, actorOf(user), expenseId);
  }
}
