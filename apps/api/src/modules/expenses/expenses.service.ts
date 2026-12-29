import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TenantPrisma, TenantPrismaClient } from '@nexora/db-tenant';
import type {
  CreateExpenseInput,
  CreateRecurringExpenseInput,
  DecideExpenseInput,
  GenerateRecurringExpensesInput,
} from '@nexora/validation';
import { serializeSafeJson } from '../../common/filters/global-exception.filter';
import { assertUserBranchAccess } from '../../common/guards/permission-entitlement.guard';

interface Actor {
  id: string;
  branchIds: string[];
  canApprove: boolean;
}

@Injectable()
export class ExpensesService {
  async list(db: TenantPrismaClient, actor: Actor, branchId?: string) {
    if (branchId) assertUserBranchAccess(actor.branchIds, branchId);
    const where = { branchId: branchId ? branchId : { in: actor.branchIds } };
    const [items, approved] = await Promise.all([
      db.expense.findMany({
        where,
        include: { branch: { select: { code: true, name: true } } },
        orderBy: { incurredAt: 'desc' },
        take: 100,
      }),
      db.expense.aggregate({
        where: { ...where, status: 'APPROVED' },
        _sum: { amountMinor: true },
      }),
    ]);
    return serializeSafeJson({ items, totalMinor: approved._sum.amountMinor ?? 0n });
  }

  /** Approvers post directly; everyone else submits an expense for approval. */
  async create(db: TenantPrismaClient, actor: Actor, input: CreateExpenseInput) {
    assertUserBranchAccess(actor.branchIds, input.branchId);
    const expense = await db.$transaction(async (tx) => {
      if (input.registerShiftId) {
        if (!input.paidFromCash) {
          throw new BadRequestException({
            code: 'DRAWER_EXPENSE_MUST_BE_CASH',
            message: 'Only a cash expense can be paid from a register drawer',
          });
        }
        const shift = await tx.registerShift.findUnique({ where: { id: input.registerShiftId } });
        if (!shift || shift.branchId !== input.branchId || shift.status !== 'OPEN') {
          throw new BadRequestException({
            code: 'SHIFT_NOT_AVAILABLE',
            message: 'Select an open register shift of the same branch',
          });
        }
      }
      const row = await tx.expense.create({
        data: {
          branchId: input.branchId,
          category: input.category,
          description: input.description,
          amountMinor: BigInt(input.amountMinor),
          paidFromCash: input.paidFromCash,
          registerShiftId: input.registerShiftId,
          isReimbursable: input.isReimbursable ?? false,
          attachmentRef: input.attachmentRef,
          recordedById: actor.id,
          status: actor.canApprove ? 'APPROVED' : 'PENDING_APPROVAL',
          ...(actor.canApprove ? { approvedById: actor.id, decidedAt: new Date() } : {}),
        },
      });
      if (row.status === 'APPROVED') await this.postToDrawer(tx, row, actor.id);
      await this.audit(tx, actor.id, 'EXPENSE.RECORDED', row.id, {
        category: row.category,
        amountMinor: input.amountMinor,
        status: row.status,
      });
      return row;
    });
    return serializeSafeJson(expense);
  }

  async decide(
    db: TenantPrismaClient,
    actor: Actor,
    expenseId: string,
    input: DecideExpenseInput,
  ) {
    const expense = await db.$transaction(async (tx) => {
      const current = await this.lock(tx, actor, expenseId);
      if (current.status !== 'PENDING_APPROVAL') {
        throw new ConflictException({
          code: 'EXPENSE_ALREADY_DECIDED',
          message: `Expense is already ${current.status}`,
        });
      }
      const row = await tx.expense.update({
        where: { id: current.id },
        data: {
          status: input.decision,
          approvedById: actor.id,
          decidedAt: new Date(),
          decisionNote: input.note,
        },
      });
      if (row.status === 'APPROVED') await this.postToDrawer(tx, row, actor.id);
      await this.audit(tx, actor.id, `EXPENSE.${input.decision}`, row.id, {
        note: input.note ?? null,
      });
      return row;
    });
    return serializeSafeJson(expense);
  }

  async reimburse(db: TenantPrismaClient, actor: Actor, expenseId: string) {
    const expense = await db.$transaction(async (tx) => {
      const current = await this.lock(tx, actor, expenseId);
      if (!current.isReimbursable || current.status !== 'APPROVED') {
        throw new BadRequestException({
          code: 'EXPENSE_NOT_REIMBURSABLE',
          message: 'Only an approved, reimbursable expense can be reimbursed',
        });
      }
      if (current.reimbursedAt) return current;
      const row = await tx.expense.update({
        where: { id: current.id },
        data: { reimbursedAt: new Date() },
      });
      await this.audit(tx, actor.id, 'EXPENSE.REIMBURSED', row.id, {});
      return row;
    });
    return serializeSafeJson(expense);
  }

  async listRecurring(db: TenantPrismaClient, actor: Actor) {
    return serializeSafeJson(
      await db.recurringExpense.findMany({
        where: { branchId: { in: actor.branchIds }, isActive: true },
        orderBy: { createdAt: 'desc' },
      }),
    );
  }

  async createRecurring(db: TenantPrismaClient, actor: Actor, input: CreateRecurringExpenseInput) {
    assertUserBranchAccess(actor.branchIds, input.branchId);
    const row = await db.$transaction(async (tx) => {
      const created = await tx.recurringExpense.create({
        data: { ...input, amountMinor: BigInt(input.amountMinor), createdById: actor.id },
      });
      await this.audit(tx, actor.id, 'EXPENSE.RECURRING_CREATED', created.id, {
        category: input.category,
      });
      return created;
    });
    return serializeSafeJson(row);
  }

  async stopRecurring(db: TenantPrismaClient, actor: Actor, recurringId: string) {
    const current = await db.recurringExpense.findUnique({ where: { id: recurringId } });
    if (!current) {
      throw new NotFoundException({
        code: 'RECURRING_EXPENSE_NOT_FOUND',
        message: 'Recurring expense not found',
      });
    }
    assertUserBranchAccess(actor.branchIds, current.branchId);
    await db.$transaction(async (tx) => {
      await tx.recurringExpense.update({ where: { id: current.id }, data: { isActive: false } });
      await this.audit(tx, actor.id, 'EXPENSE.RECURRING_STOPPED', current.id, {});
    });
    return { id: current.id, isActive: false };
  }

  /** Creates each month's entries once, as pending. (recurringExpenseId, periodKey) is unique. */
  async generateRecurring(
    db: TenantPrismaClient,
    actor: Actor,
    input: GenerateRecurringExpensesInput,
  ) {
    assertUserBranchAccess(actor.branchIds, input.branchId);
    const templates = await db.recurringExpense.findMany({
      where: { branchId: input.branchId, isActive: true },
    });
    const created = await db.$transaction(async (tx) => {
      const result = await tx.expense.createMany({
        data: templates.map((t) => ({
          branchId: t.branchId,
          category: t.category,
          description: `${t.description} (${input.periodKey})`,
          amountMinor: t.amountMinor,
          paidFromCash: t.paidFromCash,
          recordedById: actor.id,
          status: 'PENDING_APPROVAL' as const,
          recurringExpenseId: t.id,
          periodKey: input.periodKey,
          // Noon in Colombo, so the entry stays on its day in both UTC and local time
          incurredAt: new Date(
            `${input.periodKey}-${String(t.dayOfMonth).padStart(2, '0')}T12:00:00+05:30`,
          ),
        })),
        skipDuplicates: true,
      });
      await this.audit(tx, actor.id, 'EXPENSE.RECURRING_GENERATED', input.branchId, {
        periodKey: input.periodKey,
        createdCount: result.count,
      });
      return result.count;
    });
    return { periodKey: input.periodKey, createdCount: created, templateCount: templates.length };
  }

  private async lock(tx: TenantPrisma.TransactionClient, actor: Actor, expenseId: string) {
    await tx.$queryRaw`SELECT id FROM expenses WHERE id = ${expenseId} FOR UPDATE`;
    const row = await tx.expense.findUnique({ where: { id: expenseId } });
    if (!row) {
      throw new NotFoundException({ code: 'EXPENSE_NOT_FOUND', message: 'Expense not found' });
    }
    assertUserBranchAccess(actor.branchIds, row.branchId);
    return row;
  }

  private async postToDrawer(
    tx: TenantPrisma.TransactionClient,
    expense: { id: string; registerShiftId: string | null; amountMinor: bigint; description: string },
    actorUserId: string,
  ) {
    if (!expense.registerShiftId) return;
    const changed = await tx.registerShift.updateMany({
      where: { id: expense.registerShiftId, status: 'OPEN' },
      data: { expectedCashMinor: { decrement: expense.amountMinor } },
    });
    if (changed.count === 0) {
      throw new ConflictException({
        code: 'SHIFT_IMMUTABLE',
        message: 'The register shift is closed; reject this expense and record it without a drawer',
      });
    }
    await tx.registerShiftEntry.create({
      data: {
        registerShiftId: expense.registerShiftId,
        type: 'PETTY_EXPENSE',
        amountMinor: expense.amountMinor,
        reason: expense.description,
        referenceId: expense.id,
        createdById: actorUserId,
      },
    });
  }

  private audit(
    tx: TenantPrisma.TransactionClient,
    actorUserId: string,
    action: string,
    entityId: string,
    metadata: TenantPrisma.InputJsonObject,
  ) {
    return tx.auditEvent.create({
      data: { actorUserId, action, entityType: 'Expense', entityId, metadata },
    });
  }
}
