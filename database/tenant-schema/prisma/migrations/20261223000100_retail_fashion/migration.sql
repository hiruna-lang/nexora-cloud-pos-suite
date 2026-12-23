-- CreateEnum
CREATE TYPE "PromotionType" AS ENUM ('FIXED_AMOUNT', 'PERCENTAGE', 'QUANTITY_TIER', 'BUNDLE', 'BOGO');

-- CreateEnum
CREATE TYPE "GiftVoucherStatus" AS ENUM ('ACTIVE', 'REDEEMED', 'EXPIRED', 'VOIDED');

-- CreateEnum
CREATE TYPE "ReservationHoldStatus" AS ENUM ('RESERVED', 'COMPLETED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "CommissionStatus" AS ENUM ('EARNED', 'REVERSED', 'PAID');

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "collectionId" TEXT;

-- CreateTable
CREATE TABLE "promotions" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "PromotionType" NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "stackable" BOOLEAN NOT NULL DEFAULT false,
    "couponCode" TEXT,
    "discountMinor" BIGINT,
    "discountBps" INTEGER,
    "minQty" DECIMAL(18,4),
    "buyQty" INTEGER,
    "getQty" INTEGER,
    "targetCategoryId" TEXT,
    "targetVariantId" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "promotions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gift_vouchers" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "initialMinor" BIGINT NOT NULL,
    "balanceMinor" BIGINT NOT NULL,
    "customerId" TEXT,
    "expiresAt" TIMESTAMP(3),
    "status" "GiftVoucherStatus" NOT NULL DEFAULT 'ACTIVE',
    "issuedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "gift_vouchers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_transactions" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "saleId" TEXT,
    "pointsDelta" INTEGER NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_prices" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "priceMinor" BIGINT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fashion_collections" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "season" TEXT NOT NULL,
    "launchDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "markdownBps" INTEGER NOT NULL DEFAULT 0,
    "isClearance" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fashion_collections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "variant_exchanges" (
    "id" TEXT NOT NULL,
    "exchangeNumber" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "originalSaleId" TEXT NOT NULL,
    "returnedSaleLineId" TEXT NOT NULL,
    "returnedVariantId" TEXT NOT NULL,
    "replacementVariantId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "priceDiffMinor" BIGINT NOT NULL,
    "settlementMethod" "PaymentMethod" NOT NULL,
    "processedById" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "variant_exchanges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_reservations" (
    "id" TEXT NOT NULL,
    "reservationNumber" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "depositMinor" BIGINT NOT NULL DEFAULT 0,
    "totalMinor" BIGINT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "status" "ReservationHoldStatus" NOT NULL DEFAULT 'RESERVED',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_commissions" (
    "id" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "saleReturnId" TEXT,
    "staffUserId" TEXT NOT NULL,
    "rateBps" INTEGER NOT NULL,
    "commissionMinor" BIGINT NOT NULL,
    "status" "CommissionStatus" NOT NULL DEFAULT 'EARNED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_commissions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "promotions_code_key" ON "promotions"("code");

-- CreateIndex
CREATE UNIQUE INDEX "promotions_couponCode_key" ON "promotions"("couponCode");

-- CreateIndex
CREATE INDEX "promotions_isActive_priority_startsAt_idx" ON "promotions"("isActive", "priority", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "gift_vouchers_code_key" ON "gift_vouchers"("code");

-- CreateIndex
CREATE INDEX "gift_vouchers_status_expiresAt_idx" ON "gift_vouchers"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "loyalty_transactions_customerId_createdAt_idx" ON "loyalty_transactions"("customerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "customer_prices_customerId_variantId_key" ON "customer_prices"("customerId", "variantId");

-- CreateIndex
CREATE UNIQUE INDEX "fashion_collections_code_key" ON "fashion_collections"("code");

-- CreateIndex
CREATE INDEX "fashion_collections_season_isActive_idx" ON "fashion_collections"("season", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "variant_exchanges_exchangeNumber_key" ON "variant_exchanges"("exchangeNumber");

-- CreateIndex
CREATE UNIQUE INDEX "variant_exchanges_idempotencyKey_key" ON "variant_exchanges"("idempotencyKey");

-- CreateIndex
CREATE INDEX "variant_exchanges_originalSaleId_idx" ON "variant_exchanges"("originalSaleId");

-- CreateIndex
CREATE UNIQUE INDEX "product_reservations_reservationNumber_key" ON "product_reservations"("reservationNumber");

-- CreateIndex
CREATE INDEX "product_reservations_branchId_status_idx" ON "product_reservations"("branchId", "status");

-- CreateIndex
CREATE INDEX "product_reservations_variantId_status_idx" ON "product_reservations"("variantId", "status");

-- CreateIndex
CREATE INDEX "sales_commissions_staffUserId_status_createdAt_idx" ON "sales_commissions"("staffUserId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "sales_commissions_saleId_idx" ON "sales_commissions"("saleId");

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "fashion_collections"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gift_vouchers" ADD CONSTRAINT "gift_vouchers_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_prices" ADD CONSTRAINT "customer_prices_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_reservations" ADD CONSTRAINT "product_reservations_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
