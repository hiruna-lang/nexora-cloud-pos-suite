-- CreateEnum
CREATE TYPE "ExpenseStatus" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "SettlementLineStatus" AS ENUM ('MATCHED', 'AMOUNT_MISMATCH', 'UNMATCHED', 'RESOLVED');

-- AlterTable
ALTER TABLE "expenses" ADD COLUMN     "approvedById" TEXT,
ADD COLUMN     "attachmentRef" TEXT,
ADD COLUMN     "decidedAt" TIMESTAMP(3),
ADD COLUMN     "decisionNote" TEXT,
ADD COLUMN     "isReimbursable" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "periodKey" TEXT,
ADD COLUMN     "recurringExpenseId" TEXT,
ADD COLUMN     "registerShiftId" TEXT,
ADD COLUMN     "reimbursedAt" TIMESTAMP(3),
ADD COLUMN     "status" "ExpenseStatus" NOT NULL DEFAULT 'APPROVED';

-- CreateTable
CREATE TABLE "recurring_expenses" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "paidFromCash" BOOLEAN NOT NULL DEFAULT false,
    "dayOfMonth" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recurring_expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saved_reports" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "definition" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "saved_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settlement_batches" (
    "id" TEXT NOT NULL,
    "batchRef" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "statementDate" TIMESTAMP(3) NOT NULL,
    "feeMinor" BIGINT NOT NULL DEFAULT 0,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "settlement_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settlement_lines" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "referenceNo" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "status" "SettlementLineStatus" NOT NULL,
    "paymentId" TEXT,
    "resolutionNote" TEXT,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "settlement_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "recurring_expenses_branchId_isActive_idx" ON "recurring_expenses"("branchId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "saved_reports_createdById_name_key" ON "saved_reports"("createdById", "name");

-- CreateIndex
CREATE UNIQUE INDEX "settlement_batches_batchRef_key" ON "settlement_batches"("batchRef");

-- CreateIndex
CREATE UNIQUE INDEX "settlement_batches_idempotencyKey_key" ON "settlement_batches"("idempotencyKey");

-- CreateIndex
CREATE INDEX "settlement_batches_branchId_statementDate_idx" ON "settlement_batches"("branchId", "statementDate");

-- CreateIndex
CREATE INDEX "settlement_lines_batchId_status_idx" ON "settlement_lines"("batchId", "status");

-- CreateIndex
CREATE INDEX "settlement_lines_paymentId_idx" ON "settlement_lines"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "expenses_recurringExpenseId_periodKey_key" ON "expenses"("recurringExpenseId", "periodKey");

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_recurringExpenseId_fkey" FOREIGN KEY ("recurringExpenseId") REFERENCES "recurring_expenses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_expenses" ADD CONSTRAINT "recurring_expenses_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement_lines" ADD CONSTRAINT "settlement_lines_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "settlement_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement_lines" ADD CONSTRAINT "settlement_lines_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Grant the new expense.approve permission to existing approver roles (idempotent)
UPDATE "roles" SET "permissions" = array_append("permissions", 'expense.approve')
WHERE "code" IN ('BUSINESS_OWNER', 'BUSINESS_ADMIN', 'BRANCH_MANAGER')
  AND NOT ('expense.approve' = ANY("permissions"));

UPDATE "roles" SET "permissions" = array_append("permissions", 'finance.reconcile')
WHERE "code" IN ('BUSINESS_OWNER', 'BUSINESS_ADMIN', 'ACCOUNTANT')
  AND NOT ('finance.reconcile' = ANY("permissions"));

-- A payment can be settled by at most one matched statement line
CREATE UNIQUE INDEX "settlement_lines_matched_payment_key" ON "settlement_lines"("paymentId") WHERE "status" = 'MATCHED';
