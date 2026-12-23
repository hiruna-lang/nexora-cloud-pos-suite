-- CreateEnum
CREATE TYPE "ProductionBatchStatus" AS ENUM ('PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CustomCakeStatus" AS ENUM ('PENDING', 'CONFIRMED', 'IN_PRODUCTION', 'READY', 'COLLECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CafeQueueStatus" AS ENUM ('PREPARING', 'READY', 'COLLECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SalonAppointmentStatus" AS ENUM ('BOOKED', 'CHECKED_IN', 'IN_SERVICE', 'COMPLETED', 'CANCELLED', 'NO_SHOW', 'WAITLISTED');

-- CreateEnum
CREATE TYPE "MedicineScheduleClass" AS ENUM ('OTC', 'SCHEDULE_I', 'SCHEDULE_II', 'SCHEDULE_IIB', 'SCHEDULE_III', 'CONTROLLED');

-- CreateEnum
CREATE TYPE "PrescriptionStatus" AS ENUM ('DRAFT', 'APPROVED', 'PARTIALLY_DISPENSED', 'FULLY_DISPENSED', 'CANCELLED');

-- AlterTable
ALTER TABLE "product_variants" ADD COLUMN     "isPackaging" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isSoldOut" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "recipes" ADD COLUMN     "deductOnSale" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "production_batches" (
    "id" TEXT NOT NULL,
    "batchNumber" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "recipeId" TEXT NOT NULL,
    "finishedVariantId" TEXT NOT NULL,
    "plannedQty" DECIMAL(18,4) NOT NULL,
    "actualQty" DECIMAL(18,4) NOT NULL,
    "lossQty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "ingredientCostMinor" BIGINT NOT NULL DEFAULT 0,
    "unitBatchCostMinor" BIGINT NOT NULL DEFAULT 0,
    "mfgDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiryDate" TIMESTAMP(3),
    "status" "ProductionBatchStatus" NOT NULL DEFAULT 'COMPLETED',
    "notes" TEXT,
    "producedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "production_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custom_cake_orders" (
    "id" TEXT NOT NULL,
    "orderNumber" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "cakeDescription" TEXT NOT NULL,
    "sizeLabel" TEXT NOT NULL,
    "flavour" TEXT NOT NULL,
    "decorationNotes" TEXT,
    "customMessage" TEXT,
    "collectionAt" TIMESTAMP(3) NOT NULL,
    "isDelivery" BOOLEAN NOT NULL DEFAULT false,
    "deliveryAddress" TEXT,
    "totalMinor" BIGINT NOT NULL,
    "advanceDepositMinor" BIGINT NOT NULL DEFAULT 0,
    "paidTotalMinor" BIGINT NOT NULL DEFAULT 0,
    "status" "CustomCakeStatus" NOT NULL DEFAULT 'CONFIRMED',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "custom_cake_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cafe_order_queues" (
    "id" TEXT NOT NULL,
    "tokenNumber" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "restaurantOrderId" TEXT,
    "saleId" TEXT,
    "orderType" "RestaurantOrderType" NOT NULL DEFAULT 'TAKEAWAY',
    "station" "KitchenStation" NOT NULL DEFAULT 'KITCHEN',
    "customerLabel" TEXT,
    "modifiersSummary" TEXT,
    "isPreOrder" BOOLEAN NOT NULL DEFAULT false,
    "scheduledFor" TIMESTAMP(3),
    "status" "CafeQueueStatus" NOT NULL DEFAULT 'PREPARING',
    "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readyAt" TIMESTAMP(3),
    "collectedAt" TIMESTAMP(3),
    "notes" TEXT,

    CONSTRAINT "cafe_order_queues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salon_service_items" (
    "id" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "durationMinutes" INTEGER NOT NULL DEFAULT 45,
    "defaultCommissionBps" INTEGER NOT NULL DEFAULT 1000,
    "consumableVariantId" TEXT,
    "consumableQty" DECIMAL(18,4),
    "staffPricingJson" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "salon_service_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salon_resources" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "resourceType" TEXT NOT NULL DEFAULT 'CHAIR',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "salon_resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salon_appointments" (
    "id" TEXT NOT NULL,
    "appointmentNumber" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "resourceId" TEXT,
    "staffUserIds" TEXT[],
    "serviceVariantIds" TEXT[],
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "isWalkIn" BOOLEAN NOT NULL DEFAULT false,
    "status" "SalonAppointmentStatus" NOT NULL DEFAULT 'BOOKED',
    "depositMinor" BIGINT NOT NULL DEFAULT 0,
    "tipMinor" BIGINT NOT NULL DEFAULT 0,
    "cancellationPolicyNotes" TEXT,
    "notes" TEXT,
    "saleId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "salon_appointments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salon_packages" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "totalSessions" INTEGER NOT NULL,
    "usedSessions" INTEGER NOT NULL DEFAULT 0,
    "priceMinor" BIGINT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "salon_packages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "medicine_specs" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "genericName" TEXT NOT NULL,
    "brandName" TEXT NOT NULL,
    "strength" TEXT NOT NULL,
    "dosageForm" TEXT NOT NULL,
    "manufacturer" TEXT NOT NULL,
    "nmraRegistrationRef" TEXT,
    "scheduleClass" "MedicineScheduleClass" NOT NULL DEFAULT 'OTC',
    "packSize" INTEGER NOT NULL DEFAULT 10,
    "stripsPerBox" INTEGER NOT NULL DEFAULT 10,
    "maxRetailPriceMinor" BIGINT,
    "requiresPrescription" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "medicine_specs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinic_patients" (
    "id" TEXT NOT NULL,
    "patientRef" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "dateOfBirth" TIMESTAMP(3),
    "gender" TEXT,
    "phone" TEXT NOT NULL,
    "address" TEXT,
    "allergies" TEXT,
    "medicalHistory" TEXT,
    "pdpaConsentRecorded" BOOLEAN NOT NULL DEFAULT false,
    "pdpaConsentAt" TIMESTAMP(3),
    "isFictionalDevRecord" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clinic_patients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinic_appointments" (
    "id" TEXT NOT NULL,
    "tokenNumber" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "doctorUserId" TEXT NOT NULL,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "isWalkIn" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clinic_appointments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinical_encounters" (
    "id" TEXT NOT NULL,
    "encounterNumber" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "doctorUserId" TEXT NOT NULL,
    "appointmentId" TEXT,
    "chiefComplaint" TEXT NOT NULL,
    "vitalsJson" JSONB NOT NULL DEFAULT '{}',
    "clinicalNotes" TEXT NOT NULL,
    "doctorDiagnosis" TEXT,
    "investigationNotes" TEXT,
    "followUpInstructions" TEXT,
    "referralNotes" TEXT,
    "isSigned" BOOLEAN NOT NULL DEFAULT false,
    "signedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clinical_encounters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "encounter_amendments" (
    "id" TEXT NOT NULL,
    "encounterId" TEXT NOT NULL,
    "amendedByUserId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "amendmentNote" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "encounter_amendments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prescriptions" (
    "id" TEXT NOT NULL,
    "prescriptionNumber" TEXT NOT NULL,
    "patientId" TEXT,
    "patientRefSnapshot" TEXT,
    "prescriberName" TEXT NOT NULL,
    "prescriberSlmcRef" TEXT,
    "encounterId" TEXT,
    "doctorUserId" TEXT,
    "status" "PrescriptionStatus" NOT NULL DEFAULT 'DRAFT',
    "approvedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "prescriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prescription_items" (
    "id" TEXT NOT NULL,
    "prescriptionId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "medicineNameSnapshot" TEXT NOT NULL,
    "strengthSnapshot" TEXT,
    "doseInstructions" TEXT NOT NULL,
    "frequency" TEXT NOT NULL,
    "durationDays" INTEGER NOT NULL DEFAULT 5,
    "route" TEXT NOT NULL DEFAULT 'Oral',
    "prescribedQty" DECIMAL(18,4) NOT NULL,
    "dispensedQty" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "prescription_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispensing_records" (
    "id" TEXT NOT NULL,
    "dispenseNumber" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "prescriptionId" TEXT,
    "prescriptionItemId" TEXT,
    "warehouseId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "batchNumberSnapshot" TEXT NOT NULL,
    "expiryDateSnapshot" TIMESTAMP(3) NOT NULL,
    "quantityDispensed" DECIMAL(18,4) NOT NULL,
    "dispensedByUserId" TEXT NOT NULL,
    "pharmacistRegRef" TEXT,
    "dosageLabelText" TEXT NOT NULL,
    "dispensedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dispensing_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "production_batches_batchNumber_key" ON "production_batches"("batchNumber");

-- CreateIndex
CREATE UNIQUE INDEX "production_batches_idempotencyKey_key" ON "production_batches"("idempotencyKey");

-- CreateIndex
CREATE INDEX "production_batches_branchId_mfgDate_idx" ON "production_batches"("branchId", "mfgDate");

-- CreateIndex
CREATE INDEX "production_batches_finishedVariantId_idx" ON "production_batches"("finishedVariantId");

-- CreateIndex
CREATE UNIQUE INDEX "custom_cake_orders_orderNumber_key" ON "custom_cake_orders"("orderNumber");

-- CreateIndex
CREATE INDEX "custom_cake_orders_branchId_collectionAt_status_idx" ON "custom_cake_orders"("branchId", "collectionAt", "status");

-- CreateIndex
CREATE INDEX "cafe_order_queues_branchId_status_queuedAt_idx" ON "cafe_order_queues"("branchId", "status", "queuedAt");

-- CreateIndex
CREATE UNIQUE INDEX "salon_service_items_variantId_key" ON "salon_service_items"("variantId");

-- CreateIndex
CREATE UNIQUE INDEX "salon_resources_code_key" ON "salon_resources"("code");

-- CreateIndex
CREATE INDEX "salon_resources_branchId_isActive_idx" ON "salon_resources"("branchId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "salon_appointments_appointmentNumber_key" ON "salon_appointments"("appointmentNumber");

-- CreateIndex
CREATE INDEX "salon_appointments_branchId_startsAt_endsAt_idx" ON "salon_appointments"("branchId", "startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "salon_appointments_resourceId_startsAt_endsAt_idx" ON "salon_appointments"("resourceId", "startsAt", "endsAt");

-- CreateIndex
CREATE UNIQUE INDEX "salon_packages_code_key" ON "salon_packages"("code");

-- CreateIndex
CREATE INDEX "salon_packages_customerId_status_idx" ON "salon_packages"("customerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "medicine_specs_productId_key" ON "medicine_specs"("productId");

-- CreateIndex
CREATE INDEX "medicine_specs_genericName_idx" ON "medicine_specs"("genericName");

-- CreateIndex
CREATE INDEX "medicine_specs_brandName_idx" ON "medicine_specs"("brandName");

-- CreateIndex
CREATE UNIQUE INDEX "clinic_patients_patientRef_key" ON "clinic_patients"("patientRef");

-- CreateIndex
CREATE INDEX "clinic_patients_fullName_idx" ON "clinic_patients"("fullName");

-- CreateIndex
CREATE INDEX "clinic_patients_phone_idx" ON "clinic_patients"("phone");

-- CreateIndex
CREATE INDEX "clinic_appointments_branchId_scheduledAt_status_idx" ON "clinic_appointments"("branchId", "scheduledAt", "status");

-- CreateIndex
CREATE INDEX "clinic_appointments_doctorUserId_scheduledAt_idx" ON "clinic_appointments"("doctorUserId", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "clinical_encounters_encounterNumber_key" ON "clinical_encounters"("encounterNumber");

-- CreateIndex
CREATE INDEX "clinical_encounters_patientId_createdAt_idx" ON "clinical_encounters"("patientId", "createdAt");

-- CreateIndex
CREATE INDEX "clinical_encounters_doctorUserId_createdAt_idx" ON "clinical_encounters"("doctorUserId", "createdAt");

-- CreateIndex
CREATE INDEX "encounter_amendments_encounterId_createdAt_idx" ON "encounter_amendments"("encounterId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "prescriptions_prescriptionNumber_key" ON "prescriptions"("prescriptionNumber");

-- CreateIndex
CREATE INDEX "prescriptions_patientId_createdAt_idx" ON "prescriptions"("patientId", "createdAt");

-- CreateIndex
CREATE INDEX "prescriptions_status_createdAt_idx" ON "prescriptions"("status", "createdAt");

-- CreateIndex
CREATE INDEX "prescription_items_prescriptionId_idx" ON "prescription_items"("prescriptionId");

-- CreateIndex
CREATE UNIQUE INDEX "dispensing_records_dispenseNumber_key" ON "dispensing_records"("dispenseNumber");

-- CreateIndex
CREATE UNIQUE INDEX "dispensing_records_idempotencyKey_key" ON "dispensing_records"("idempotencyKey");

-- CreateIndex
CREATE INDEX "dispensing_records_prescriptionId_idx" ON "dispensing_records"("prescriptionId");

-- CreateIndex
CREATE INDEX "dispensing_records_batchId_idx" ON "dispensing_records"("batchId");

-- AddForeignKey
ALTER TABLE "medicine_specs" ADD CONSTRAINT "medicine_specs_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_appointments" ADD CONSTRAINT "clinic_appointments_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "clinic_patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinical_encounters" ADD CONSTRAINT "clinical_encounters_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "clinic_patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "encounter_amendments" ADD CONSTRAINT "encounter_amendments_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "clinical_encounters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescriptions" ADD CONSTRAINT "prescriptions_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "clinic_patients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescriptions" ADD CONSTRAINT "prescriptions_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "clinical_encounters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescription_items" ADD CONSTRAINT "prescription_items_prescriptionId_fkey" FOREIGN KEY ("prescriptionId") REFERENCES "prescriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

