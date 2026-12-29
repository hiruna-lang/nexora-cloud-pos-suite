import { ConflictException, ForbiddenException } from '@nestjs/common';
import { PaymentMethod, type TenantPrisma, type TenantPrismaClient } from '@nexora/db-tenant';
import { z } from 'zod';

export const paymentPolicySchema = z
  .object({
    version: z.number().int().positive(),
    methods: z
      .array(z.nativeEnum(PaymentMethod))
      .min(1)
      .max(8)
      .refine((values) => new Set(values).size === values.length, 'Duplicate payment method')
      .refine(
        (values) => values.some((value) => value !== 'CREDIT' && value !== 'CHEQUE'),
        'Keep at least one POS checkout method enabled',
      ),
  })
  .strict();

export async function savePaymentPolicy(
  db: TenantPrismaClient,
  branchId: string,
  actorUserId: string,
  input: z.infer<typeof paymentPolicySchema>,
) {
  return db.$transaction(async (tx) => {
    const current = await tx.branch.findFirst({
      where: { id: branchId, isActive: true, paymentVersion: input.version },
      select: { paymentMethods: true },
    });
    if (!current) throw new ConflictException('Branch changed. Refresh before saving.');
    const changed = await tx.branch.updateMany({
      where: { id: branchId, isActive: true, paymentVersion: input.version },
      data: { paymentMethods: input.methods, paymentVersion: { increment: 1 } },
    });
    if (!changed.count)
      throw new ConflictException('Payment methods changed. Refresh before saving.');
    await tx.auditEvent.create({
      data: {
        actorUserId,
        action: 'BRANCH.PAYMENT_METHODS_UPDATED',
        entityType: 'Branch',
        entityId: branchId,
        metadata: {
          previous: current.paymentMethods,
          methods: input.methods,
          version: input.version + 1,
        },
      },
    });
    return { version: input.version + 1, methods: input.methods };
  });
}

export async function requirePaymentMethods(
  tx: TenantPrisma.TransactionClient,
  branchId: string,
  payments: readonly { method: PaymentMethod }[],
) {
  // Retain a shared lock until the checkout commits so a simultaneous settings edit waits.
  const [branch] = await tx.$queryRaw<Array<{ methods: string[] }>>`
    SELECT "paymentMethods"::text[] AS methods FROM branches
    WHERE id = ${branchId} AND "isActive" FOR SHARE`;
  if (!branch || payments.some((p) => !branch.methods.includes(p.method))) {
    throw new ForbiddenException('Payment method unavailable at this branch. Refresh checkout.');
  }
}
