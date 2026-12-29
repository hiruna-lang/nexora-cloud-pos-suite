-- AlterTable
ALTER TABLE "clients" ADD COLUMN     "activeConfigRevision" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "idempotencyKey" TEXT,
ADD COLUMN     "onboardingDraftJson" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "client_config_revisions" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "enabledModules" TEXT[],
    "branchLimit" INTEGER NOT NULL,
    "terminalLimit" INTEGER NOT NULL,
    "userLimit" INTEGER NOT NULL,
    "brandingJson" JSONB NOT NULL DEFAULT '{}',
    "branchDefaultsJson" JSONB NOT NULL DEFAULT '{}',
    "customFieldsJson" JSONB NOT NULL DEFAULT '[]',
    "changeSummary" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PUBLISHED',
    "publishedAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_config_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_governance_requests" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "requestType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reason" TEXT NOT NULL,
    "retentionDays" INTEGER,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenant_governance_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "client_config_revisions_clientId_createdAt_idx" ON "client_config_revisions"("clientId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "client_config_revisions_clientId_revision_key" ON "client_config_revisions"("clientId", "revision");

-- CreateIndex
CREATE INDEX "tenant_governance_requests_clientId_status_idx" ON "tenant_governance_requests"("clientId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "clients_idempotencyKey_key" ON "clients"("idempotencyKey");

-- AddForeignKey
ALTER TABLE "client_config_revisions" ADD CONSTRAINT "client_config_revisions_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_governance_requests" ADD CONSTRAINT "tenant_governance_requests_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

