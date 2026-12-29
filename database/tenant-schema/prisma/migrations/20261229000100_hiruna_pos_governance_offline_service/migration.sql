-- AlterTable
ALTER TABLE "restaurant_orders" ADD COLUMN     "customerContact" TEXT,
ADD COLUMN     "deliveryAddress" TEXT,
ADD COLUMN     "fulfillmentStatus" TEXT;

-- AlterTable
ALTER TABLE "salon_appointments" ADD COLUMN     "recurrenceGroupId" TEXT,
ADD COLUMN     "recurrenceRule" TEXT;

-- AlterTable
ALTER TABLE "table_reservations" ADD COLUMN     "isWaitlisted" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "tenant_policy_rules" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "maxCashierDiscountBps" INTEGER NOT NULL DEFAULT 1500,
    "maxCreditLimitMinor" BIGINT NOT NULL DEFAULT 5000000,
    "returnWindowDays" INTEGER NOT NULL DEFAULT 14,
    "allowNegativeStock" BOOLEAN NOT NULL DEFAULT false,
    "expenseApprovalThresholdMinor" BIGINT NOT NULL DEFAULT 2500000,
    "purchaseApprovalThresholdMinor" BIGINT NOT NULL DEFAULT 10000000,
    "offlineCashEnabled" BOOLEAN NOT NULL DEFAULT true,
    "offlineMaxTxAmountMinor" BIGINT NOT NULL DEFAULT 2500000,
    "offlineMaxPendingCount" INTEGER NOT NULL DEFAULT 50,
    "updatedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenant_policy_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_requests" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "requestType" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "summary" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL DEFAULT 0,
    "policyVersion" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT NOT NULL,
    "reviewedById" TEXT,
    "reviewNotes" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custom_field_definitions" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "fieldKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "fieldType" TEXT NOT NULL,
    "options" TEXT[],
    "isRequired" BOOLEAN NOT NULL DEFAULT false,
    "isVisible" BOOLEAN NOT NULL DEFAULT true,
    "isReportable" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "custom_field_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offline_sync_records" (
    "id" TEXT NOT NULL,
    "clientQueueId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "terminalId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "registerShiftId" TEXT NOT NULL,
    "payloadJson" JSONB NOT NULL,
    "totalMinor" BIGINT NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'SYNCED',
    "syncedSaleId" TEXT,
    "conflictReason" TEXT,
    "recordedOfflineAt" TIMESTAMP(3) NOT NULL,
    "syncedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "offline_sync_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_data_export_requests" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'COMPLETED',
    "rowCount" INTEGER NOT NULL DEFAULT 0,
    "requestedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenant_data_export_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tenant_policy_rules_version_key" ON "tenant_policy_rules"("version");

-- CreateIndex
CREATE INDEX "approval_requests_branchId_status_createdAt_idx" ON "approval_requests"("branchId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "custom_field_definitions_entityType_isActive_idx" ON "custom_field_definitions"("entityType", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "custom_field_definitions_entityType_fieldKey_key" ON "custom_field_definitions"("entityType", "fieldKey");

-- CreateIndex
CREATE UNIQUE INDEX "offline_sync_records_clientQueueId_key" ON "offline_sync_records"("clientQueueId");

-- CreateIndex
CREATE UNIQUE INDEX "offline_sync_records_idempotencyKey_key" ON "offline_sync_records"("idempotencyKey");

-- CreateIndex
CREATE INDEX "offline_sync_records_branchId_status_createdAt_idx" ON "offline_sync_records"("branchId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "offline_sync_records_deviceId_status_idx" ON "offline_sync_records"("deviceId", "status");

-- CreateIndex
CREATE INDEX "tenant_data_export_requests_createdAt_idx" ON "tenant_data_export_requests"("createdAt");

