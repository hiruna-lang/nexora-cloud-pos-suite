-- CreateEnum
CREATE TYPE "DocumentType" AS ENUM ('INVOICE', 'QUOTATION', 'DELIVERY_NOTE');

-- AlterTable
ALTER TABLE "tenant_settings" ADD COLUMN     "cashVarianceToleranceMinor" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "scheduled_prices" (
    "id" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "branchId" TEXT,
    "priceMinor" BIGINT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3),
    "reason" TEXT,
    "createdById" TEXT NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "scheduled_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_templates" (
    "id" TEXT NOT NULL,
    "documentType" "DocumentType" NOT NULL,
    "title" TEXT NOT NULL,
    "headerText" TEXT,
    "termsText" TEXT,
    "footerText" TEXT,
    "showTaxNumber" BOOLEAN NOT NULL DEFAULT true,
    "showSignature" BOOLEAN NOT NULL DEFAULT true,
    "useSequence" BOOLEAN NOT NULL DEFAULT false,
    "prefix" TEXT NOT NULL,
    "nextNumber" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "document_templates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "scheduled_prices_variantId_startsAt_idx" ON "scheduled_prices"("variantId", "startsAt");

-- CreateIndex
CREATE INDEX "scheduled_prices_branchId_startsAt_idx" ON "scheduled_prices"("branchId", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "document_templates_documentType_key" ON "document_templates"("documentType");

-- AddForeignKey
ALTER TABLE "scheduled_prices" ADD CONSTRAINT "scheduled_prices_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scheduled_prices" ADD CONSTRAINT "scheduled_prices_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

