-- CreateEnum
CREATE TYPE "ProductReadiness" AS ENUM ('PLANNED', 'IN_DEVELOPMENT', 'TESTING', 'AVAILABLE');

-- CreateEnum
CREATE TYPE "TenantEnvironment" AS ENUM ('PRODUCTION', 'DEMO', 'HEALTHCARE');

-- CreateEnum
CREATE TYPE "ClientStatus" AS ENUM ('PROSPECT', 'TRIAL', 'DEVELOPMENT', 'TESTING', 'ACTIVE', 'RENEWAL_DUE', 'GRACE_PERIOD', 'SUSPENDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('ACTIVE', 'RENEWAL_DUE', 'GRACE_PERIOD', 'SUSPENDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "NexoraInvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'VOIDED');

-- CreateEnum
CREATE TYPE "DemoAccountStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'REVOKED', 'CONVERTED');

-- CreateEnum
CREATE TYPE "DeploymentStatus" AS ENUM ('QUEUED', 'PROVISIONING_DB', 'MIGRATING', 'HEALTH_CHECKING', 'ACTIVE', 'FAILED', 'ROLLED_BACK');

-- CreateEnum
CREATE TYPE "BackupStatus" AS ENUM ('RUNNING', 'VERIFIED', 'FAILED');

-- CreateEnum
CREATE TYPE "SupportTicketStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'WAITING_CLIENT', 'RESOLVED', 'CLOSED');

-- CreateEnum
CREATE TYPE "SupportAccessLevel" AS ENUM ('READ_ONLY', 'LIMITED_WRITE');

-- CreateTable
CREATE TABLE "product_editions" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "displayOrder" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "shortDescription" TEXT NOT NULL,
    "defaultModules" TEXT[],
    "readinessStatus" "ProductReadiness" NOT NULL DEFAULT 'PLANNED',
    "demoPublished" BOOLEAN NOT NULL DEFAULT false,
    "requiresHealthcareBoundary" BOOLEAN NOT NULL DEFAULT false,
    "setupFeeMinor" BIGINT NOT NULL DEFAULT 0,
    "annualFeeMinor" BIGINT NOT NULL DEFAULT 0,
    "supportedVersion" TEXT NOT NULL DEFAULT '0.1.0',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_editions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clients" (
    "id" TEXT NOT NULL,
    "referenceCode" TEXT NOT NULL,
    "businessName" TEXT NOT NULL,
    "businessCategory" TEXT NOT NULL,
    "registrationNumber" TEXT,
    "contactName" TEXT NOT NULL,
    "contactEmail" TEXT NOT NULL,
    "contactPhone" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "productEditionId" TEXT NOT NULL,
    "environment" "TenantEnvironment" NOT NULL DEFAULT 'PRODUCTION',
    "subdomain" TEXT NOT NULL,
    "databaseRef" TEXT NOT NULL,
    "encryptedDbUri" TEXT NOT NULL,
    "enabledModules" TEXT[],
    "branchLimit" INTEGER NOT NULL DEFAULT 1,
    "terminalLimit" INTEGER NOT NULL DEFAULT 2,
    "userLimit" INTEGER NOT NULL DEFAULT 10,
    "hardwareNotes" TEXT,
    "softwareVersion" TEXT NOT NULL DEFAULT '0.1.0',
    "status" "ClientStatus" NOT NULL DEFAULT 'DEVELOPMENT',
    "currencyCode" TEXT NOT NULL DEFAULT 'LKR',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Colombo',
    "installedAt" TIMESTAMP(3),
    "renewalDate" TIMESTAMP(3),
    "onboardingStep" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leads" (
    "id" TEXT NOT NULL,
    "businessName" TEXT NOT NULL,
    "contactName" TEXT NOT NULL,
    "contactEmail" TEXT NOT NULL,
    "contactPhone" TEXT NOT NULL,
    "productEditionCode" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'DEMO_PORTAL',
    "marketingOptIn" BOOLEAN NOT NULL DEFAULT false,
    "consentAcceptedAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "notes" TEXT,
    "convertedClientId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "planName" TEXT NOT NULL,
    "setupFeeMinor" BIGINT NOT NULL DEFAULT 0,
    "annualHostingMinor" BIGINT NOT NULL DEFAULT 0,
    "annualMaintMinor" BIGINT NOT NULL DEFAULT 0,
    "customisationMinor" BIGINT NOT NULL DEFAULT 0,
    "hardwareMinor" BIGINT NOT NULL DEFAULT 0,
    "currencyCode" TEXT NOT NULL DEFAULT 'LKR',
    "startDate" TIMESTAMP(3) NOT NULL,
    "expiryDate" TIMESTAMP(3) NOT NULL,
    "renewalDate" TIMESTAMP(3) NOT NULL,
    "gracePeriodDays" INTEGER NOT NULL DEFAULT 14,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contracts" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "contractRef" TEXT NOT NULL,
    "documentUrl" TEXT,
    "signedAt" TIMESTAMP(3),
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "termsSummary" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "nexora_invoices" (
    "id" TEXT NOT NULL,
    "invoiceNumber" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "paidMinor" BIGINT NOT NULL DEFAULT 0,
    "currencyCode" TEXT NOT NULL DEFAULT 'LKR',
    "dueDate" TIMESTAMP(3) NOT NULL,
    "status" "NexoraInvoiceStatus" NOT NULL DEFAULT 'ISSUED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "nexora_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "nexora_payments" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "method" TEXT NOT NULL,
    "referenceNo" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nexora_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "demo_accounts" (
    "id" TEXT NOT NULL,
    "businessName" TEXT NOT NULL,
    "contactName" TEXT NOT NULL,
    "contactEmail" TEXT NOT NULL,
    "contactPhone" TEXT NOT NULL,
    "productEditionId" TEXT NOT NULL,
    "subdomain" TEXT NOT NULL,
    "databaseRef" TEXT NOT NULL,
    "isInstantSandbox" BOOLEAN NOT NULL DEFAULT false,
    "enabledModules" TEXT[],
    "inviteTokenHash" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "maxRecords" INTEGER NOT NULL DEFAULT 5000,
    "status" "DemoAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "revokedAt" TIMESTAMP(3),
    "convertedClientId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "demo_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "servers" (
    "id" TEXT NOT NULL,
    "hostname" TEXT NOT NULL,
    "ipAddress" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'Hostinger VPS',
    "tier" TEXT NOT NULL DEFAULT 'KVM 1',
    "environment" "TenantEnvironment" NOT NULL DEFAULT 'PRODUCTION',
    "cpuPercent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "memoryPercent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "storagePercent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "activeDbConns" INTEGER NOT NULL DEFAULT 0,
    "isHealthy" BOOLEAN NOT NULL DEFAULT true,
    "lastHeartbeatAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "servers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "software_releases" (
    "id" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "productEditionId" TEXT,
    "gitTag" TEXT NOT NULL,
    "releaseNotes" TEXT NOT NULL,
    "migrationTag" TEXT,
    "isApproved" BOOLEAN NOT NULL DEFAULT false,
    "approvedById" TEXT,
    "releasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "software_releases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deployments" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "serverId" TEXT,
    "templateName" TEXT NOT NULL,
    "targetVersion" TEXT NOT NULL,
    "status" "DeploymentStatus" NOT NULL DEFAULT 'QUEUED',
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "healthCheckPassed" BOOLEAN NOT NULL DEFAULT false,
    "errorSummary" TEXT,
    "initiatedById" TEXT NOT NULL,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "deployments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "backup_jobs" (
    "id" TEXT NOT NULL,
    "clientId" TEXT,
    "scope" TEXT NOT NULL,
    "storageTarget" TEXT NOT NULL,
    "isEncrypted" BOOLEAN NOT NULL DEFAULT true,
    "checksumSha256" TEXT,
    "sizeBytes" BIGINT,
    "status" "BackupStatus" NOT NULL DEFAULT 'RUNNING',
    "errorSummary" TEXT,
    "restoreVerifiedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "backup_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_tickets" (
    "id" TEXT NOT NULL,
    "ticketNumber" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "status" "SupportTicketStatus" NOT NULL DEFAULT 'OPEN',
    "assignedToId" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "support_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_access_grants" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "supportTicketId" TEXT NOT NULL,
    "engineerId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "accessLevel" "SupportAccessLevel" NOT NULL DEFAULT 'READ_ONLY',
    "clientApprovedBy" TEXT,
    "approvedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_access_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'NEXORA_SUPER_ADMIN',
    "passwordHash" TEXT NOT NULL,
    "totpSecretEnc" TEXT,
    "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "admin_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_sessions" (
    "id" TEXT NOT NULL,
    "adminUserId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "mfaVerified" BOOLEAN NOT NULL DEFAULT false,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_audit_logs" (
    "id" TEXT NOT NULL,
    "adminUserId" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "product_editions_code_key" ON "product_editions"("code");

-- CreateIndex
CREATE UNIQUE INDEX "product_editions_displayOrder_key" ON "product_editions"("displayOrder");

-- CreateIndex
CREATE INDEX "product_editions_readinessStatus_demoPublished_idx" ON "product_editions"("readinessStatus", "demoPublished");

-- CreateIndex
CREATE UNIQUE INDEX "clients_referenceCode_key" ON "clients"("referenceCode");

-- CreateIndex
CREATE UNIQUE INDEX "clients_subdomain_key" ON "clients"("subdomain");

-- CreateIndex
CREATE UNIQUE INDEX "clients_databaseRef_key" ON "clients"("databaseRef");

-- CreateIndex
CREATE INDEX "clients_status_productEditionId_idx" ON "clients"("status", "productEditionId");

-- CreateIndex
CREATE INDEX "clients_renewalDate_idx" ON "clients"("renewalDate");

-- CreateIndex
CREATE INDEX "leads_status_createdAt_idx" ON "leads"("status", "createdAt");

-- CreateIndex
CREATE INDEX "subscriptions_clientId_status_idx" ON "subscriptions"("clientId", "status");

-- CreateIndex
CREATE INDEX "subscriptions_renewalDate_idx" ON "subscriptions"("renewalDate");

-- CreateIndex
CREATE UNIQUE INDEX "contracts_contractRef_key" ON "contracts"("contractRef");

-- CreateIndex
CREATE INDEX "contracts_clientId_idx" ON "contracts"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "nexora_invoices_invoiceNumber_key" ON "nexora_invoices"("invoiceNumber");

-- CreateIndex
CREATE INDEX "nexora_invoices_clientId_status_idx" ON "nexora_invoices"("clientId", "status");

-- CreateIndex
CREATE INDEX "nexora_payments_invoiceId_idx" ON "nexora_payments"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "demo_accounts_subdomain_key" ON "demo_accounts"("subdomain");

-- CreateIndex
CREATE UNIQUE INDEX "demo_accounts_inviteTokenHash_key" ON "demo_accounts"("inviteTokenHash");

-- CreateIndex
CREATE INDEX "demo_accounts_status_expiresAt_idx" ON "demo_accounts"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "servers_hostname_key" ON "servers"("hostname");

-- CreateIndex
CREATE UNIQUE INDEX "software_releases_version_key" ON "software_releases"("version");

-- CreateIndex
CREATE UNIQUE INDEX "deployments_idempotencyKey_key" ON "deployments"("idempotencyKey");

-- CreateIndex
CREATE INDEX "deployments_clientId_status_idx" ON "deployments"("clientId", "status");

-- CreateIndex
CREATE INDEX "backup_jobs_status_startedAt_idx" ON "backup_jobs"("status", "startedAt");

-- CreateIndex
CREATE INDEX "backup_jobs_clientId_startedAt_idx" ON "backup_jobs"("clientId", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "support_tickets_ticketNumber_key" ON "support_tickets"("ticketNumber");

-- CreateIndex
CREATE INDEX "support_tickets_clientId_status_idx" ON "support_tickets"("clientId", "status");

-- CreateIndex
CREATE INDEX "support_access_grants_clientId_engineerId_expiresAt_idx" ON "support_access_grants"("clientId", "engineerId", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "admin_users_email_key" ON "admin_users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "admin_sessions_tokenHash_key" ON "admin_sessions"("tokenHash");

-- CreateIndex
CREATE INDEX "admin_sessions_adminUserId_revokedAt_idx" ON "admin_sessions"("adminUserId", "revokedAt");

-- CreateIndex
CREATE INDEX "admin_audit_logs_createdAt_idx" ON "admin_audit_logs"("createdAt");

-- CreateIndex
CREATE INDEX "admin_audit_logs_entityType_entityId_idx" ON "admin_audit_logs"("entityType", "entityId");

-- AddForeignKey
ALTER TABLE "clients" ADD CONSTRAINT "clients_productEditionId_fkey" FOREIGN KEY ("productEditionId") REFERENCES "product_editions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nexora_invoices" ADD CONSTRAINT "nexora_invoices_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nexora_payments" ADD CONSTRAINT "nexora_payments_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "nexora_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "demo_accounts" ADD CONSTRAINT "demo_accounts_productEditionId_fkey" FOREIGN KEY ("productEditionId") REFERENCES "product_editions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "software_releases" ADD CONSTRAINT "software_releases_productEditionId_fkey" FOREIGN KEY ("productEditionId") REFERENCES "product_editions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "servers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "backup_jobs" ADD CONSTRAINT "backup_jobs_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_access_grants" ADD CONSTRAINT "support_access_grants_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_access_grants" ADD CONSTRAINT "support_access_grants_supportTicketId_fkey" FOREIGN KEY ("supportTicketId") REFERENCES "support_tickets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_access_grants" ADD CONSTRAINT "support_access_grants_engineerId_fkey" FOREIGN KEY ("engineerId") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_sessions" ADD CONSTRAINT "admin_sessions_adminUserId_fkey" FOREIGN KEY ("adminUserId") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_audit_logs" ADD CONSTRAINT "admin_audit_logs_adminUserId_fkey" FOREIGN KEY ("adminUserId") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

