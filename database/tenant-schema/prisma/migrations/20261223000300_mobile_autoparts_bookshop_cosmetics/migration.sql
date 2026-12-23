-- CreateEnum
CREATE TYPE "DeviceCondition" AS ENUM ('BRAND_NEW', 'OPEN_BOX', 'USED_EXCELLENT', 'USED_GOOD', 'USED_FAIR', 'FOR_PARTS');

-- CreateEnum
CREATE TYPE "RepairStatus" AS ENUM ('RECEIVED', 'DIAGNOSING', 'QUOTED', 'APPROVED', 'IN_REPAIR', 'READY_FOR_COLLECTION', 'COLLECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PartGrade" AS ENUM ('GENUINE_OEM', 'OEM_EQUIVALENT', 'AFTERMARKET');

-- CreateEnum
CREATE TYPE "CoreExchangeStatus" AS ENUM ('HELD', 'RETURNED_REFUNDED', 'FORFEITED');

-- CreateEnum
CREATE TYPE "ConsignmentStatus" AS ENUM ('ACTIVE', 'SETTLED', 'RETURNED');

-- CreateEnum
CREATE TYPE "CosmeticsNonSellableKind" AS ENUM ('TESTER', 'SAMPLE');

-- AlterTable
ALTER TABLE "inventory_serials" ADD COLUMN     "condition" "DeviceCondition" NOT NULL DEFAULT 'BRAND_NEW',
ADD COLUMN     "customerId" TEXT,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "purchaseCostMinor" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "soldAt" TIMESTAMP(3),
ADD COLUMN     "supplierId" TEXT;

-- AlterTable
ALTER TABLE "tenant_settings" ADD COLUMN     "loyaltyEarnPerMinor" INTEGER NOT NULL DEFAULT 10000;

-- CreateTable
CREATE TABLE "repair_job_cards" (
    "id" TEXT NOT NULL,
    "jobNumber" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "deviceBrand" TEXT NOT NULL,
    "deviceModel" TEXT NOT NULL,
    "serialOrImei" TEXT,
    "conditionAtIntake" TEXT NOT NULL,
    "reportedProblem" TEXT NOT NULL,
    "technicianId" TEXT,
    "diagnosisNotes" TEXT,
    "estimatedChargeMinor" BIGINT NOT NULL DEFAULT 0,
    "partsCostMinor" BIGINT NOT NULL DEFAULT 0,
    "laborChargeMinor" BIGINT NOT NULL DEFAULT 0,
    "advanceDepositMinor" BIGINT NOT NULL DEFAULT 0,
    "paidTotalMinor" BIGINT NOT NULL DEFAULT 0,
    "status" "RepairStatus" NOT NULL DEFAULT 'RECEIVED',
    "customerApprovedAt" TIMESTAMP(3),
    "collectedAt" TIMESTAMP(3),
    "collectedByName" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "repair_job_cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "repair_part_usages" (
    "id" TEXT NOT NULL,
    "repairJobCardId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "unitCostMinor" BIGINT NOT NULL,
    "unitChargeMinor" BIGINT NOT NULL,
    "consumedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "repair_part_usages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trade_in_records" (
    "id" TEXT NOT NULL,
    "tradeInNumber" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "deviceBrand" TEXT NOT NULL,
    "deviceModel" TEXT NOT NULL,
    "serialOrImei" TEXT NOT NULL,
    "condition" "DeviceCondition" NOT NULL,
    "appraisedValueMinor" BIGINT NOT NULL,
    "appliedSaleId" TEXT,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trade_in_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "installment_plans" (
    "id" TEXT NOT NULL,
    "planNumber" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "totalMinor" BIGINT NOT NULL,
    "downPaymentMinor" BIGINT NOT NULL DEFAULT 0,
    "paidMinor" BIGINT NOT NULL DEFAULT 0,
    "installmentCount" INTEGER NOT NULL,
    "nextDueDate" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "installment_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auto_part_specs" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "oemNumber" TEXT NOT NULL,
    "manufacturerCode" TEXT,
    "alternativeNumbers" TEXT[],
    "grade" "PartGrade" NOT NULL DEFAULT 'AFTERMARKET',
    "shelfBin" TEXT,
    "hasCoreExchange" BOOLEAN NOT NULL DEFAULT false,
    "coreDepositMinor" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "auto_part_specs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_fitments" (
    "id" TEXT NOT NULL,
    "autoPartSpecId" TEXT NOT NULL,
    "make" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "yearFrom" INTEGER NOT NULL,
    "yearTo" INTEGER NOT NULL,
    "engineCode" TEXT,
    "verifiedSource" TEXT NOT NULL,
    "verifiedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vehicle_fitments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core_exchange_records" (
    "id" TEXT NOT NULL,
    "exchangeNumber" TEXT NOT NULL,
    "saleId" TEXT,
    "customerId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "depositMinor" BIGINT NOT NULL,
    "status" "CoreExchangeStatus" NOT NULL DEFAULT 'HELD',
    "returnedAt" TIMESTAMP(3),
    "processedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "core_exchange_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "book_metadata" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "isbn10" TEXT,
    "isbn13" TEXT,
    "author" TEXT NOT NULL,
    "publisher" TEXT NOT NULL,
    "edition" TEXT,
    "publicationYear" INTEGER,
    "language" TEXT NOT NULL DEFAULT 'English',
    "genre" TEXT,
    "subject" TEXT,
    "schoolGrade" TEXT,
    "isStationery" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "book_metadata_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "school_booklists" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "schoolName" TEXT,
    "schoolGrade" TEXT NOT NULL,
    "academicYear" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "school_booklists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "school_booklist_items" (
    "id" TEXT NOT NULL,
    "schoolBooklistId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "school_booklist_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consignment_stock" (
    "id" TEXT NOT NULL,
    "consignmentRef" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "receivedQty" DECIMAL(18,4) NOT NULL,
    "soldQty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "returnedQty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "settledQty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "unitCostMinor" BIGINT NOT NULL,
    "status" "ConsignmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "consignment_stock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cosmetics_specs" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "shadeName" TEXT,
    "shadeHex" TEXT,
    "fragranceFamily" TEXT,
    "skinType" TEXT,
    "paoMonths" INTEGER,
    "packSizeLabel" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cosmetics_specs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cosmetics_tester_stock" (
    "id" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "stockKind" "CosmeticsNonSellableKind" NOT NULL DEFAULT 'TESTER',
    "quantityOnHand" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "consumedQty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cosmetics_tester_stock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_beauty_profiles" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "skinType" TEXT,
    "preferredShades" TEXT[],
    "preferredBrands" TEXT[],
    "allergiesOrSensitivities" TEXT,
    "assignedConsultantId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_beauty_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "repair_job_cards_jobNumber_key" ON "repair_job_cards"("jobNumber");

-- CreateIndex
CREATE INDEX "repair_job_cards_branchId_status_createdAt_idx" ON "repair_job_cards"("branchId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "repair_job_cards_serialOrImei_idx" ON "repair_job_cards"("serialOrImei");

-- CreateIndex
CREATE INDEX "repair_part_usages_repairJobCardId_idx" ON "repair_part_usages"("repairJobCardId");

-- CreateIndex
CREATE UNIQUE INDEX "trade_in_records_tradeInNumber_key" ON "trade_in_records"("tradeInNumber");

-- CreateIndex
CREATE INDEX "trade_in_records_branchId_createdAt_idx" ON "trade_in_records"("branchId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "installment_plans_planNumber_key" ON "installment_plans"("planNumber");

-- CreateIndex
CREATE INDEX "installment_plans_customerId_status_idx" ON "installment_plans"("customerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "auto_part_specs_productId_key" ON "auto_part_specs"("productId");

-- CreateIndex
CREATE INDEX "auto_part_specs_oemNumber_idx" ON "auto_part_specs"("oemNumber");

-- CreateIndex
CREATE INDEX "vehicle_fitments_make_model_yearFrom_yearTo_idx" ON "vehicle_fitments"("make", "model", "yearFrom", "yearTo");

-- CreateIndex
CREATE UNIQUE INDEX "core_exchange_records_exchangeNumber_key" ON "core_exchange_records"("exchangeNumber");

-- CreateIndex
CREATE INDEX "core_exchange_records_customerId_status_idx" ON "core_exchange_records"("customerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "book_metadata_productId_key" ON "book_metadata"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "book_metadata_isbn10_key" ON "book_metadata"("isbn10");

-- CreateIndex
CREATE UNIQUE INDEX "book_metadata_isbn13_key" ON "book_metadata"("isbn13");

-- CreateIndex
CREATE INDEX "book_metadata_author_idx" ON "book_metadata"("author");

-- CreateIndex
CREATE INDEX "book_metadata_publisher_idx" ON "book_metadata"("publisher");

-- CreateIndex
CREATE INDEX "book_metadata_schoolGrade_idx" ON "book_metadata"("schoolGrade");

-- CreateIndex
CREATE UNIQUE INDEX "school_booklists_code_key" ON "school_booklists"("code");

-- CreateIndex
CREATE INDEX "school_booklists_schoolGrade_academicYear_idx" ON "school_booklists"("schoolGrade", "academicYear");

-- CreateIndex
CREATE INDEX "school_booklist_items_schoolBooklistId_idx" ON "school_booklist_items"("schoolBooklistId");

-- CreateIndex
CREATE UNIQUE INDEX "consignment_stock_consignmentRef_key" ON "consignment_stock"("consignmentRef");

-- CreateIndex
CREATE INDEX "consignment_stock_supplierId_status_idx" ON "consignment_stock"("supplierId", "status");

-- CreateIndex
CREATE INDEX "consignment_stock_warehouseId_variantId_idx" ON "consignment_stock"("warehouseId", "variantId");

-- CreateIndex
CREATE UNIQUE INDEX "cosmetics_specs_productId_key" ON "cosmetics_specs"("productId");

-- CreateIndex
CREATE INDEX "cosmetics_specs_shadeName_idx" ON "cosmetics_specs"("shadeName");

-- CreateIndex
CREATE UNIQUE INDEX "cosmetics_tester_stock_warehouseId_variantId_stockKind_key" ON "cosmetics_tester_stock"("warehouseId", "variantId", "stockKind");

-- CreateIndex
CREATE UNIQUE INDEX "customer_beauty_profiles_customerId_key" ON "customer_beauty_profiles"("customerId");

-- AddForeignKey
ALTER TABLE "repair_part_usages" ADD CONSTRAINT "repair_part_usages_repairJobCardId_fkey" FOREIGN KEY ("repairJobCardId") REFERENCES "repair_job_cards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auto_part_specs" ADD CONSTRAINT "auto_part_specs_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_fitments" ADD CONSTRAINT "vehicle_fitments_autoPartSpecId_fkey" FOREIGN KEY ("autoPartSpecId") REFERENCES "auto_part_specs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "book_metadata" ADD CONSTRAINT "book_metadata_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_booklist_items" ADD CONSTRAINT "school_booklist_items_schoolBooklistId_fkey" FOREIGN KEY ("schoolBooklistId") REFERENCES "school_booklists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cosmetics_specs" ADD CONSTRAINT "cosmetics_specs_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

