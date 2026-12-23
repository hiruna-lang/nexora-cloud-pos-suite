-- CreateEnum
CREATE TYPE "ShrinkageCategory" AS ENUM ('DAMAGED', 'EXPIRED', 'THEFT', 'SPOILAGE', 'COUNT_LOSS');

-- CreateEnum
CREATE TYPE "QuotationStatus" AS ENUM ('DRAFT', 'SENT', 'APPROVED', 'CONVERTED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SalesOrderStatus" AS ENUM ('OPEN', 'PARTIALLY_DELIVERED', 'DELIVERED', 'INVOICED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DeliveryNoteStatus" AS ENUM ('PICKING', 'PACKED', 'DISPATCHED', 'DELIVERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ChequeStatus" AS ENUM ('RECEIVED', 'DEPOSITED', 'CLEARED', 'BOUNCED');

-- CreateEnum
CREATE TYPE "WarrantyStatus" AS ENUM ('ACTIVE', 'CLAIMED', 'REPLACED', 'EXPIRED');

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "department" TEXT,
ADD COLUMN     "isWeighted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "packUnitCount" INTEGER,
ADD COLUMN     "pluCode" TEXT;

-- AlterTable
ALTER TABLE "tenant_settings" ADD COLUMN     "scaleBarcodeConfig" JSONB NOT NULL DEFAULT '{"weightPrefix":"20","pricePrefix":"21","itemDigits":5,"valueDigits":5,"weightDecimals":3,"priceDecimals":2}';

-- CreateTable
CREATE TABLE "shrinkage_records" (
    "id" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "batchId" TEXT,
    "category" "ShrinkageCategory" NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "costMinor" BIGINT NOT NULL,
    "reason" TEXT NOT NULL,
    "recordedById" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shrinkage_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_accounts" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "projectName" TEXT NOT NULL,
    "siteAddress" TEXT,
    "creditLimitMinor" BIGINT NOT NULL DEFAULT 0,
    "balanceMinor" BIGINT NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_tiers" (
    "id" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "tierName" TEXT NOT NULL,
    "minQty" DECIMAL(18,4) NOT NULL,
    "unitPriceMinor" BIGINT NOT NULL,
    "isTradeOnly" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "price_tiers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quotations" (
    "id" TEXT NOT NULL,
    "quotationNumber" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "projectAccountId" TEXT,
    "status" "QuotationStatus" NOT NULL DEFAULT 'DRAFT',
    "validUntil" TIMESTAMP(3) NOT NULL,
    "subtotalMinor" BIGINT NOT NULL,
    "taxMinor" BIGINT NOT NULL DEFAULT 0,
    "grandTotalMinor" BIGINT NOT NULL,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "convertedOrderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quotations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quotation_lines" (
    "id" TEXT NOT NULL,
    "quotationId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "itemNameSnapshot" TEXT NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "unitCode" TEXT NOT NULL DEFAULT 'EA',
    "conversionFactor" DECIMAL(18,6) NOT NULL DEFAULT 1,
    "unitPriceMinor" BIGINT NOT NULL,
    "lineTotalMinor" BIGINT NOT NULL,

    CONSTRAINT "quotation_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_orders" (
    "id" TEXT NOT NULL,
    "orderNumber" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "projectAccountId" TEXT,
    "quotationId" TEXT,
    "customerPoRef" TEXT,
    "salesRepId" TEXT,
    "status" "SalesOrderStatus" NOT NULL DEFAULT 'OPEN',
    "reserveStock" BOOLEAN NOT NULL DEFAULT true,
    "deliveryDate" TIMESTAMP(3),
    "routeLabel" TEXT,
    "grandTotalMinor" BIGINT NOT NULL,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_order_lines" (
    "id" TEXT NOT NULL,
    "salesOrderId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "itemNameSnapshot" TEXT NOT NULL,
    "orderedQty" DECIMAL(18,4) NOT NULL,
    "deliveredQty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "invoicedQty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "unitCode" TEXT NOT NULL DEFAULT 'EA',
    "conversionFactor" DECIMAL(18,6) NOT NULL DEFAULT 1,
    "unitPriceMinor" BIGINT NOT NULL,
    "lineTotalMinor" BIGINT NOT NULL,

    CONSTRAINT "sales_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_notes" (
    "id" TEXT NOT NULL,
    "deliveryNumber" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "salesOrderId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "status" "DeliveryNoteStatus" NOT NULL DEFAULT 'DISPATCHED',
    "stockDeducted" BOOLEAN NOT NULL DEFAULT true,
    "vehicleRef" TEXT,
    "driverName" TEXT,
    "dispatchedById" TEXT NOT NULL,
    "dispatchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),
    "invoicedSaleId" TEXT,

    CONSTRAINT "delivery_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_note_lines" (
    "id" TEXT NOT NULL,
    "deliveryNoteId" TEXT NOT NULL,
    "salesOrderLineId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "baseUnitQty" DECIMAL(18,4) NOT NULL,
    "unitCode" TEXT NOT NULL DEFAULT 'EA',
    "conversionFactor" DECIMAL(18,6) NOT NULL DEFAULT 1,

    CONSTRAINT "delivery_note_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cheque_records" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "saleId" TEXT,
    "bankName" TEXT NOT NULL,
    "chequeNumber" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "chequeDate" TIMESTAMP(3) NOT NULL,
    "status" "ChequeStatus" NOT NULL DEFAULT 'RECEIVED',
    "notes" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cheque_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_advances" (
    "id" TEXT NOT NULL,
    "receiptNumber" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "projectAccountId" TEXT,
    "amountMinor" BIGINT NOT NULL,
    "remainingMinor" BIGINT NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "referenceNo" TEXT,
    "receivedById" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_advances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "warranty_records" (
    "id" TEXT NOT NULL,
    "warrantyNumber" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "customerId" TEXT,
    "serialOrRef" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "status" "WarrantyStatus" NOT NULL DEFAULT 'ACTIVE',
    "claimNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "warranty_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "shrinkage_records_warehouseId_category_recordedAt_idx" ON "shrinkage_records"("warehouseId", "category", "recordedAt");

-- CreateIndex
CREATE UNIQUE INDEX "project_accounts_code_key" ON "project_accounts"("code");

-- CreateIndex
CREATE INDEX "project_accounts_customerId_isActive_idx" ON "project_accounts"("customerId", "isActive");

-- CreateIndex
CREATE INDEX "price_tiers_variantId_isActive_idx" ON "price_tiers"("variantId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "price_tiers_variantId_minQty_key" ON "price_tiers"("variantId", "minQty");

-- CreateIndex
CREATE UNIQUE INDEX "quotations_quotationNumber_key" ON "quotations"("quotationNumber");

-- CreateIndex
CREATE INDEX "quotations_branchId_status_createdAt_idx" ON "quotations"("branchId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "quotations_customerId_idx" ON "quotations"("customerId");

-- CreateIndex
CREATE INDEX "quotation_lines_quotationId_idx" ON "quotation_lines"("quotationId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_orders_orderNumber_key" ON "sales_orders"("orderNumber");

-- CreateIndex
CREATE INDEX "sales_orders_branchId_status_createdAt_idx" ON "sales_orders"("branchId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "sales_orders_customerId_idx" ON "sales_orders"("customerId");

-- CreateIndex
CREATE INDEX "sales_order_lines_salesOrderId_idx" ON "sales_order_lines"("salesOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_notes_deliveryNumber_key" ON "delivery_notes"("deliveryNumber");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_notes_idempotencyKey_key" ON "delivery_notes"("idempotencyKey");

-- CreateIndex
CREATE INDEX "delivery_notes_salesOrderId_status_idx" ON "delivery_notes"("salesOrderId", "status");

-- CreateIndex
CREATE INDEX "delivery_note_lines_deliveryNoteId_idx" ON "delivery_note_lines"("deliveryNoteId");

-- CreateIndex
CREATE INDEX "cheque_records_customerId_status_chequeDate_idx" ON "cheque_records"("customerId", "status", "chequeDate");

-- CreateIndex
CREATE UNIQUE INDEX "customer_advances_receiptNumber_key" ON "customer_advances"("receiptNumber");

-- CreateIndex
CREATE UNIQUE INDEX "customer_advances_idempotencyKey_key" ON "customer_advances"("idempotencyKey");

-- CreateIndex
CREATE INDEX "customer_advances_customerId_remainingMinor_idx" ON "customer_advances"("customerId", "remainingMinor");

-- CreateIndex
CREATE UNIQUE INDEX "warranty_records_warrantyNumber_key" ON "warranty_records"("warrantyNumber");

-- CreateIndex
CREATE INDEX "warranty_records_saleId_idx" ON "warranty_records"("saleId");

-- CreateIndex
CREATE INDEX "warranty_records_customerId_status_idx" ON "warranty_records"("customerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "products_pluCode_key" ON "products"("pluCode");

-- AddForeignKey
ALTER TABLE "project_accounts" ADD CONSTRAINT "project_accounts_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_projectAccountId_fkey" FOREIGN KEY ("projectAccountId") REFERENCES "project_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotation_lines" ADD CONSTRAINT "quotation_lines_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "quotations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_projectAccountId_fkey" FOREIGN KEY ("projectAccountId") REFERENCES "project_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_salesOrderId_fkey" FOREIGN KEY ("salesOrderId") REFERENCES "sales_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_notes" ADD CONSTRAINT "delivery_notes_salesOrderId_fkey" FOREIGN KEY ("salesOrderId") REFERENCES "sales_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_note_lines" ADD CONSTRAINT "delivery_note_lines_deliveryNoteId_fkey" FOREIGN KEY ("deliveryNoteId") REFERENCES "delivery_notes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cheque_records" ADD CONSTRAINT "cheque_records_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_advances" ADD CONSTRAINT "customer_advances_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_advances" ADD CONSTRAINT "customer_advances_projectAccountId_fkey" FOREIGN KEY ("projectAccountId") REFERENCES "project_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
