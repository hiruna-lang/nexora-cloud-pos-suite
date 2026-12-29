-- CreateEnum
CREATE TYPE "OfferingKind" AS ENUM ('PLAN', 'ADD_ON');

-- CreateEnum
CREATE TYPE "BillingPeriod" AS ENUM ('MONTHLY', 'ANNUAL');

-- CreateEnum
CREATE TYPE "QuotationStatus" AS ENUM ('DRAFT', 'APPROVED', 'ACCEPTED', 'REJECTED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "QuotationLineKind" AS ENUM ('PLAN', 'ADD_ON', 'SETUP', 'HARDWARE', 'SERVICE');

-- CreateEnum
CREATE TYPE "ContractStatus" AS ENUM ('DRAFT', 'ACTIVE', 'SUPERSEDED', 'TERMINATED');

-- AlterTable
ALTER TABLE "contracts" ADD COLUMN     "previousContractId" TEXT,
ADD COLUMN     "quotationId" TEXT,
ADD COLUMN     "status" "ContractStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "leads" ADD COLUMN     "assignedToId" TEXT,
ADD COLUMN     "followUpAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "nexora_invoices" ADD COLUMN     "creditedMinor" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "periodStart" TIMESTAMP(3),
ADD COLUMN     "subscriptionId" TEXT;

-- AlterTable
ALTER TABLE "nexora_payments" ADD COLUMN     "idempotencyKey" TEXT;

-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN     "billingPeriod" "BillingPeriod" NOT NULL DEFAULT 'ANNUAL',
ADD COLUMN     "branchLimit" INTEGER,
ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "contractId" TEXT,
ADD COLUMN     "entitledModules" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "offeringId" TEXT,
ADD COLUMN     "priceVersionId" TEXT,
ADD COLUMN     "recurringFeeMinor" BIGINT,
ADD COLUMN     "terminalLimit" INTEGER,
ADD COLUMN     "userLimit" INTEGER;

-- CreateTable
CREATE TABLE "commercial_offerings" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "kind" "OfferingKind" NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "productEditionId" TEXT,
    "includedModules" TEXT[],
    "branchLimit" INTEGER,
    "terminalLimit" INTEGER,
    "userLimit" INTEGER,
    "isPublic" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "commercial_offerings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offering_price_versions" (
    "id" TEXT NOT NULL,
    "offeringId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "billingPeriod" "BillingPeriod" NOT NULL,
    "setupFeeMinor" BIGINT NOT NULL,
    "recurringFeeMinor" BIGINT NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'LKR',
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "offering_price_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_activities" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commercial_quotations" (
    "id" TEXT NOT NULL,
    "quoteNumber" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "clientId" TEXT,
    "leadId" TEXT,
    "productEditionId" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "billingPeriod" "BillingPeriod" NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'LKR',
    "subtotalMinor" BIGINT NOT NULL,
    "discountMinor" BIGINT NOT NULL DEFAULT 0,
    "totalMinor" BIGINT NOT NULL,
    "recurringMinor" BIGINT NOT NULL,
    "status" "QuotationStatus" NOT NULL DEFAULT 'DRAFT',
    "validUntil" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "commercial_quotations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commercial_quotation_lines" (
    "id" TEXT NOT NULL,
    "quotationId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" "QuotationLineKind" NOT NULL,
    "offeringId" TEXT,
    "priceVersionId" TEXT,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPriceMinor" BIGINT NOT NULL,
    "lineTotalMinor" BIGINT NOT NULL,
    "isRecurring" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "commercial_quotation_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_events" (
    "id" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "fromStatus" TEXT,
    "toStatus" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "nexora_credit_notes" (
    "id" TEXT NOT NULL,
    "creditNoteNumber" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "reason" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nexora_credit_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "commercial_offerings_code_key" ON "commercial_offerings"("code");

-- CreateIndex
CREATE INDEX "commercial_offerings_productEditionId_isActive_idx" ON "commercial_offerings"("productEditionId", "isActive");

-- CreateIndex
CREATE INDEX "offering_price_versions_offeringId_billingPeriod_effectiveF_idx" ON "offering_price_versions"("offeringId", "billingPeriod", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "offering_price_versions_offeringId_version_key" ON "offering_price_versions"("offeringId", "version");

-- CreateIndex
CREATE INDEX "lead_activities_leadId_createdAt_idx" ON "lead_activities"("leadId", "createdAt");

-- CreateIndex
CREATE INDEX "commercial_quotations_status_createdAt_idx" ON "commercial_quotations"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "commercial_quotations_quoteNumber_revision_key" ON "commercial_quotations"("quoteNumber", "revision");

-- CreateIndex
CREATE INDEX "commercial_quotation_lines_quotationId_idx" ON "commercial_quotation_lines"("quotationId");

-- CreateIndex
CREATE INDEX "subscription_events_subscriptionId_createdAt_idx" ON "subscription_events"("subscriptionId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "nexora_credit_notes_creditNoteNumber_key" ON "nexora_credit_notes"("creditNoteNumber");

-- CreateIndex
CREATE UNIQUE INDEX "nexora_credit_notes_idempotencyKey_key" ON "nexora_credit_notes"("idempotencyKey");

-- CreateIndex
CREATE INDEX "nexora_credit_notes_invoiceId_idx" ON "nexora_credit_notes"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "contracts_previousContractId_key" ON "contracts"("previousContractId");

-- CreateIndex
CREATE UNIQUE INDEX "contracts_quotationId_key" ON "contracts"("quotationId");

-- CreateIndex
CREATE UNIQUE INDEX "nexora_invoices_subscriptionId_periodStart_key" ON "nexora_invoices"("subscriptionId", "periodStart");

-- CreateIndex
CREATE UNIQUE INDEX "nexora_payments_idempotencyKey_key" ON "nexora_payments"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_contractId_key" ON "subscriptions"("contractId");

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_offeringId_fkey" FOREIGN KEY ("offeringId") REFERENCES "commercial_offerings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "contracts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "commercial_quotations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nexora_invoices" ADD CONSTRAINT "nexora_invoices_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "subscriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commercial_offerings" ADD CONSTRAINT "commercial_offerings_productEditionId_fkey" FOREIGN KEY ("productEditionId") REFERENCES "product_editions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offering_price_versions" ADD CONSTRAINT "offering_price_versions_offeringId_fkey" FOREIGN KEY ("offeringId") REFERENCES "commercial_offerings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_activities" ADD CONSTRAINT "lead_activities_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "leads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commercial_quotations" ADD CONSTRAINT "commercial_quotations_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commercial_quotations" ADD CONSTRAINT "commercial_quotations_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commercial_quotations" ADD CONSTRAINT "commercial_quotations_productEditionId_fkey" FOREIGN KEY ("productEditionId") REFERENCES "product_editions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commercial_quotation_lines" ADD CONSTRAINT "commercial_quotation_lines_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "commercial_quotations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commercial_quotation_lines" ADD CONSTRAINT "commercial_quotation_lines_offeringId_fkey" FOREIGN KEY ("offeringId") REFERENCES "commercial_offerings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_events" ADD CONSTRAINT "subscription_events_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nexora_credit_notes" ADD CONSTRAINT "nexora_credit_notes_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "nexora_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

