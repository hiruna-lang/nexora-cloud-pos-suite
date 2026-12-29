import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import { formatQuantityScaled, parseQuantityScaled } from '@nexora/money';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import { escapeHtml, formatSriLankaDate } from '@nexora/utilities';
import type {
  AmendClinicalEncounterInput,
  CreateClinicAppointmentInput,
  CreateClinicalEncounterInput,
  CreatePrescriptionInput,
  DispenseMedicineInput,
  RegisterClinicPatientInput,
  UpdateMedicineBatchStatusInput,
  UpsertMedicineSpecInput,
} from '@nexora/validation';
import { serializeSafeJson } from '../../../common/filters/global-exception.filter';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import { InventoryService } from '../../inventory/inventory.service';

/**
 * Products 11 (Pharmacy POS) & 15 (Clinic & Dispensary Management System) — Isolated Dev/Demo Service.
 *
 * Non-negotiable Clinical, Safety & Privacy Invariants:
 * 1. ZERO automated diagnosis, prescribing, dosage selection, or unsupervised drug substitution.
 * 2. Hard-blocks expired, recalled, and quarantined medicine batches; never allows negative stock.
 * 3. Strictly segregates ClinicPatient from retail Customer and blocks PHI in audit metadata & public queue displays.
 * 4. Signed ClinicalEncounters are immutable; changes require append-only EncounterAmendment records.
 * 5. Rejects commercial non-healthcare PRODUCTION environments; enforces fictional-record flag in dev/demo mode.
 */
@Injectable()
export class HealthcareService {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly inventoryService: InventoryService,
  ) {}

  private assertIsolatedHealthcareBoundary(tenant: TenantContext): void {
    if (tenant.environment === 'PRODUCTION') {
      throw new ForbiddenException({
        code: 'HEALTHCARE_BOUNDARY_VIOLATION',
        message:
          'Healthcare modules require an isolated HEALTHCARE or DEMO environment and cannot run inside commercial retail PRODUCTION.',
      });
    }
  }

  // ======================== PRODUCT 11: PHARMACY POS ========================

  async upsertMedicineSpec(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    input: UpsertMedicineSpecInput;
    actorUserId: string;
  }) {
    this.assertIsolatedHealthcareBoundary(params.tenant);
    const product = await params.db.product.findUnique({ where: { id: params.input.productId } });
    if (!product) {
      throw new NotFoundException({ code: 'PRODUCT_NOT_FOUND', message: 'Medicine product not found' });
    }

    await params.db.product.update({
      where: { id: product.id },
      data: { trackBatches: true, trackExpiry: true },
    });

    const spec = await params.db.medicineSpec.upsert({
      where: { productId: product.id },
      create: {
        productId: product.id,
        genericName: params.input.genericName,
        brandName: params.input.brandName,
        strength: params.input.strength,
        dosageForm: params.input.dosageForm,
        manufacturer: params.input.manufacturer,
        nmraRegistrationRef: params.input.nmraRegistrationRef,
        scheduleClass: params.input.scheduleClass,
        packSize: params.input.packSize,
        stripsPerBox: params.input.stripsPerBox,
        maxRetailPriceMinor:
          params.input.maxRetailPriceMinor !== undefined
            ? BigInt(params.input.maxRetailPriceMinor)
            : null,
        requiresPrescription: params.input.requiresPrescription,
      },
      update: {
        genericName: params.input.genericName,
        brandName: params.input.brandName,
        strength: params.input.strength,
        dosageForm: params.input.dosageForm,
        manufacturer: params.input.manufacturer,
        nmraRegistrationRef: params.input.nmraRegistrationRef,
        scheduleClass: params.input.scheduleClass,
        packSize: params.input.packSize,
        stripsPerBox: params.input.stripsPerBox,
        maxRetailPriceMinor:
          params.input.maxRetailPriceMinor !== undefined
            ? BigInt(params.input.maxRetailPriceMinor)
            : null,
        requiresPrescription: params.input.requiresPrescription,
      },
      include: { product: { include: { variants: { include: { batches: true } } } } },
    });

    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'PHARMACY.MEDICINE_SPEC_UPSERTED',
        entityType: 'MedicineSpec',
        entityId: spec.id,
        metadata: {
          genericName: spec.genericName,
          scheduleClass: spec.scheduleClass,
          requiresPrescription: spec.requiresPrescription,
        },
      },
    });
    return spec;
  }

  async listMedicines(db: TenantPrismaClient, tenant: TenantContext, search?: string) {
    this.assertIsolatedHealthcareBoundary(tenant);
    const q = search?.trim();
    return db.medicineSpec.findMany({
      where: q
        ? {
            OR: [
              { genericName: { contains: q, mode: 'insensitive' } },
              { brandName: { contains: q, mode: 'insensitive' } },
              { nmraRegistrationRef: { contains: q, mode: 'insensitive' } },
            ],
          }
        : undefined,
      include: {
        product: {
          include: {
            variants: {
              include: {
                batches: { orderBy: { expiryDate: 'asc' } },
              },
            },
          },
        },
      },
      orderBy: { genericName: 'asc' },
      take: 100,
    });
  }

  /**
   * Authorised FEFO Medicine Dispensing.
   * - Hard-blocks expired, quarantined, and recalled batches.
   * - Enforces APPROVED prescription when `requiresPrescription === true`.
   * - Prevents over-dispensing beyond prescribed quantity and supports partial dispensing.
   * - Never permits negative stock on regulated medicine.
   */
  async dispenseMedicine(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    user: AuthenticatedUser;
    input: DispenseMedicineInput;
  }) {
    this.assertIsolatedHealthcareBoundary(params.tenant);

    return this.idempotency.execute({
      db: params.db,
      scope: 'PHARMACY_DISPENSE',
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const result = await params.db.$transaction(async (tx) => {
          const variant = await tx.productVariant.findUnique({
            where: { id: params.input.variantId },
            include: { product: { include: { medicineSpec: true } } },
          });
          if (!variant) {
            throw new NotFoundException({ code: 'MEDICINE_NOT_FOUND', message: 'Medicine variant not found' });
          }

          const spec = variant.product.medicineSpec;
          if (spec?.requiresPrescription && !params.input.prescriptionId) {
            throw new ForbiddenException({
              code: 'PRESCRIPTION_REQUIRED',
              message: `${spec.genericName} (${spec.strength}) requires an approved clinician prescription.`,
            });
          }

          const qtyScaled = parseQuantityScaled(params.input.quantityDecimal);

          // Verify prescription status & remaining prescribed quantity if linked
          if (params.input.prescriptionId) {
            const rx = await tx.prescription.findUnique({
              where: { id: params.input.prescriptionId },
              include: { items: true },
            });
            if (!rx) {
              throw new NotFoundException({ code: 'PRESCRIPTION_NOT_FOUND', message: 'Prescription not found' });
            }
            if (rx.status !== 'APPROVED' && rx.status !== 'PARTIALLY_DISPENSED') {
              throw new ConflictException({
                code: 'PRESCRIPTION_NOT_DISPENSABLE',
                message: `Prescription ${rx.prescriptionNumber} is in status ${rx.status} and cannot be dispensed.`,
              });
            }

            const rxItem = params.input.prescriptionItemId
              ? rx.items.find((i) => i.id === params.input.prescriptionItemId)
              : rx.items.find((i) => i.variantId === variant.id);
            if (!rxItem) {
              throw new BadRequestException({
                code: 'MEDICINE_NOT_ON_PRESCRIPTION',
                message:
                  'Selected medicine is not on this prescription. Unsupervised drug substitution is strictly prohibited.',
              });
            }

            const remainingScaled =
              parseQuantityScaled(rxItem.prescribedQty.toString()) -
              parseQuantityScaled(rxItem.dispensedQty.toString());
            if (qtyScaled > remainingScaled) {
              throw new ConflictException({
                code: 'OVER_DISPENSE_BLOCKED',
                message: `Dispense quantity exceeds remaining prescribed quantity (${formatQuantityScaled(remainingScaled)}).`,
              });
            }

            const nextDispensed = formatQuantityScaled(
              parseQuantityScaled(rxItem.dispensedQty.toString()) + qtyScaled,
            );
            await tx.prescriptionItem.update({
              where: { id: rxItem.id },
              data: { dispensedQty: nextDispensed },
            });

            // Recompute prescription overall dispensing status
            const refreshedItems = await tx.prescriptionItem.findMany({
              where: { prescriptionId: rx.id },
            });
            const fullyDone = refreshedItems.every(
              (i) =>
                parseQuantityScaled(i.dispensedQty.toString()) >=
                parseQuantityScaled(i.prescribedQty.toString()),
            );
            await tx.prescription.update({
              where: { id: rx.id },
              data: { status: fullyDone ? 'FULLY_DISPENSED' : 'PARTIALLY_DISPENSED' },
            });
          }

          // Strict FEFO batch selection: exclude expired, quarantined, and recalled batches
          const now = new Date();
          const eligibleBatches = await tx.inventoryBatch.findMany({
            where: {
              warehouseId: params.input.warehouseId,
              variantId: variant.id,
              isQuarantined: false,
              isRecalled: false,
              expiryDate: { gt: now },
            },
            orderBy: { expiryDate: 'asc' },
          });

          let remainingToDeduct = qtyScaled;
          const dispenseRecords = [];

          for (const batch of eligibleBatches) {
            if (remainingToDeduct <= 0n) break;
            const onHand = parseQuantityScaled(batch.quantityOnHand.toString());
            if (onHand <= 0n) continue;
            const takeScaled = onHand >= remainingToDeduct ? remainingToDeduct : onHand;
            const takeStr = formatQuantityScaled(takeScaled);
            const nextBatchQty = formatQuantityScaled(onHand - takeScaled);

            await tx.inventoryBatch.update({
              where: { id: batch.id },
              data: { quantityOnHand: nextBatchQty },
            });

            const disp = await tx.dispensingRecord.create({
              data: {
                dispenseNumber: `DSP-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 90 + 10)}`,
                idempotencyKey: `${params.input.idempotencyKey}:${batch.id}`,
                prescriptionId: params.input.prescriptionId,
                prescriptionItemId: params.input.prescriptionItemId,
                warehouseId: params.input.warehouseId,
                variantId: variant.id,
                batchId: batch.id,
                batchNumberSnapshot: batch.batchNumber,
                expiryDateSnapshot: batch.expiryDate!,
                quantityDispensed: takeStr,
                dispensedByUserId: params.user.id,
                pharmacistRegRef: params.input.pharmacistRegRef,
                dosageLabelText: params.input.dosageLabelText,
              },
            });
            dispenseRecords.push(disp);
            remainingToDeduct -= takeScaled;
          }

          if (remainingToDeduct > 0n) {
            throw new ConflictException({
              code: 'NO_VALID_UNEXPIRED_BATCH',
              message:
                'Insufficient non-expired, non-recalled, non-quarantined medicine batch stock available for FEFO dispensing.',
            });
          }

          // Deduct from aggregate inventory ledger (negative stock strictly forbidden)
          await this.inventoryService.applyStockDeltaTx({
            tx,
            warehouseId: params.input.warehouseId,
            variantId: variant.id,
            quantityDeltaDecimal: `-${params.input.quantityDecimal}`,
            movementType: 'SALE',
            allowNegativeStock: false,
            referenceType: 'DispensingRecord',
            referenceId: dispenseRecords[0]!.dispenseNumber,
            notes: `FEFO medicine dispensed across ${dispenseRecords.length} batch(es)`,
            actorUserId: params.user.id,
          });

          // Audit without leaking patient PHI
          await tx.auditEvent.create({
            data: {
              actorUserId: params.user.id,
              action: 'PHARMACY.MEDICINE_DISPENSED',
              entityType: 'DispensingRecord',
              entityId: dispenseRecords[0]!.id,
              metadata: {
                variantId: variant.id,
                quantityDispensed: params.input.quantityDecimal,
                batchCount: dispenseRecords.length,
                prescriptionId: params.input.prescriptionId ?? null,
              },
            },
          });

          return dispenseRecords;
        });

        return serializeSafeJson(result);
      },
    });
  }

  async traceBatchRecall(db: TenantPrismaClient, tenant: TenantContext, batchNumber: string) {
    this.assertIsolatedHealthcareBoundary(tenant);
    const [batches, records] = await Promise.all([
      db.inventoryBatch.findMany({
        where: { batchNumber },
        include: { variant: { include: { product: { include: { medicineSpec: true } } } } },
      }),
      db.dispensingRecord.findMany({
        where: { batchNumberSnapshot: batchNumber },
        orderBy: { dispensedAt: 'desc' },
      }),
    ]);
    return { batchNumber, batches, dispensingRecords: records };
  }

  /** PHA-01 — Quarantine or recall a medicine batch (immediately excludes from FEFO dispensing) */
  async updateMedicineBatchStatus(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    batchId: string;
    input: UpdateMedicineBatchStatusInput;
    actorUserId: string;
  }) {
    this.assertIsolatedHealthcareBoundary(params.tenant);
    const existing = await params.db.inventoryBatch.findUnique({ where: { id: params.batchId } });
    if (!existing) {
      throw new NotFoundException({ code: 'BATCH_NOT_FOUND', message: 'Medicine batch not found' });
    }
    const updated = await params.db.inventoryBatch.update({
      where: { id: existing.id },
      data: {
        ...(params.input.isQuarantined !== undefined ? { isQuarantined: params.input.isQuarantined } : {}),
        ...(params.input.isRecalled !== undefined ? { isRecalled: params.input.isRecalled } : {}),
      },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'PHARMACY.BATCH_STATUS_UPDATED',
        entityType: 'InventoryBatch',
        entityId: existing.id,
        metadata: {
          batchNumber: existing.batchNumber,
          isQuarantined: updated.isQuarantined,
          isRecalled: updated.isRecalled,
          reason: params.input.reason,
        },
      },
    });
    return serializeSafeJson(updated);
  }

  async renderMedicationLabelHtml(
    db: TenantPrismaClient,
    tenant: TenantContext,
    dispenseId: string,
  ) {
    this.assertIsolatedHealthcareBoundary(tenant);
    const rec = await db.dispensingRecord.findUnique({ where: { id: dispenseId } });
    if (!rec) {
      throw new NotFoundException({ code: 'DISPENSE_NOT_FOUND', message: 'Dispensing record not found' });
    }
    const [variant, rx] = await Promise.all([
      db.productVariant.findUnique({
        where: { id: rec.variantId },
        include: { product: { include: { medicineSpec: true } } },
      }),
      rec.prescriptionId
        ? db.prescription.findUnique({ where: { id: rec.prescriptionId } })
        : null,
    ]);
    const spec = variant?.product.medicineSpec;
    const html = `<!doctype html>
<html><head><meta charset="utf-8"/><title>Label ${escapeHtml(rec.dispenseNumber)}</title>
<style>body{font-family:Arial,sans-serif;width:72mm;padding:6px;border:1px solid #334155;font-size:11px;}</style></head>
<body>
<div style="font-weight:700;border-bottom:1px solid #94a3b8;padding-bottom:4px;">${escapeHtml(tenant.businessName)}</div>
<div style="color:#b45309;font-size:9px;font-weight:700;margin:3px 0;">DEV/DEMO FICTIONAL SANDBOX — NOT FOR REAL CLINICAL USE</div>
<div><strong>Medicine:</strong> ${escapeHtml(spec ? `${spec.genericName} ${spec.strength} (${spec.dosageForm})` : (variant?.name ?? rec.variantId))}</div>
<div><strong>Patient Ref:</strong> ${escapeHtml(rx?.patientRefSnapshot ?? 'Walk-in OTC')}</div>
<div><strong>Directions:</strong> ${escapeHtml(rec.dosageLabelText)}</div>
<div><strong>Qty:</strong> ${escapeHtml(rec.quantityDispensed.toString())} | <strong>Batch:</strong> ${escapeHtml(rec.batchNumberSnapshot)} | <strong>Exp:</strong> ${escapeHtml(formatSriLankaDate(rec.expiryDateSnapshot))}</div>
<div><strong>Dispensed:</strong> ${escapeHtml(formatSriLankaDate(rec.dispensedAt))}</div>
</body></html>`;
    return { dispenseNumber: rec.dispenseNumber, html };
  }

  // ======================== PRODUCT 15: CLINIC & DISPENSARY ========================

  async registerPatient(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    input: RegisterClinicPatientInput;
    actorUserId: string;
  }) {
    this.assertIsolatedHealthcareBoundary(params.tenant);

    // Duplicate-patient detection on exact fullName + phone
    const duplicate = await params.db.clinicPatient.findFirst({
      where: {
        fullName: { equals: params.input.fullName, mode: 'insensitive' },
        phone: params.input.phone,
      },
    });
    if (duplicate) {
      throw new ConflictException({
        code: 'DUPLICATE_PATIENT_DETECTED',
        message: `Matching patient record already exists (${duplicate.patientRef}).`,
      });
    }

    const count = await params.db.clinicPatient.count();
    const patientRef = `PAT-${String(count + 1).padStart(5, '0')}`;

    const patient = await params.db.clinicPatient.create({
      data: {
        patientRef,
        fullName: params.input.fullName,
        dateOfBirth: params.input.dateOfBirth ? new Date(params.input.dateOfBirth) : null,
        gender: params.input.gender,
        phone: params.input.phone,
        address: params.input.address,
        allergies: params.input.allergies,
        medicalHistory: params.input.medicalHistory,
        pdpaConsentRecorded: params.input.pdpaConsentRecorded,
        pdpaConsentAt: params.input.pdpaConsentRecorded ? new Date() : null,
        isFictionalDevRecord: true,
        createdById: params.actorUserId,
      },
    });

    // Strict PHI-free audit log: store ONLY opaque patientRef & ID
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'CLINIC.PATIENT_REGISTERED',
        entityType: 'ClinicPatient',
        entityId: patient.id,
        metadata: { patientRef, isFictionalDevRecord: true },
      },
    });
    return patient;
  }

  async searchPatients(db: TenantPrismaClient, tenant: TenantContext, search?: string) {
    this.assertIsolatedHealthcareBoundary(tenant);
    const q = search?.trim();
    return db.clinicPatient.findMany({
      where: q
        ? {
            OR: [
              { patientRef: { contains: q, mode: 'insensitive' } },
              { fullName: { contains: q, mode: 'insensitive' } },
              { phone: { contains: q, mode: 'insensitive' } },
            ],
          }
        : undefined,
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async createClinicAppointment(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    input: CreateClinicAppointmentInput;
    actorUserId: string;
  }) {
    this.assertIsolatedHealthcareBoundary(params.tenant);
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const todayCount = await params.db.clinicAppointment.count({
      where: { branchId: params.input.branchId, createdAt: { gte: startOfDay } },
    });
    const tokenNumber = `Q-${String(todayCount + 1).padStart(3, '0')}`;

    const appt = await params.db.clinicAppointment.create({
      data: {
        tokenNumber,
        branchId: params.input.branchId,
        patientId: params.input.patientId,
        doctorUserId: params.input.doctorUserId,
        scheduledAt: new Date(params.input.scheduledAt),
        isWalkIn: params.input.isWalkIn,
        status: 'WAITING',
      },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'CLINIC.APPOINTMENT_QUEUED',
        entityType: 'ClinicAppointment',
        entityId: appt.id,
        metadata: { tokenNumber, isWalkIn: appt.isWalkIn },
      },
    });
    return appt;
  }

  /** Privacy-conscious waiting room display: exposes ONLY tokenNumber & status — NEVER patient PHI. */
  async getPrivacySafeQueueDisplay(db: TenantPrismaClient, tenant: TenantContext, branchId?: string) {
    this.assertIsolatedHealthcareBoundary(tenant);
    const rows = await db.clinicAppointment.findMany({
      where: {
        branchId: branchId || undefined,
        status: { in: ['WAITING', 'IN_CONSULTATION'] },
      },
      select: {
        id: true,
        tokenNumber: true,
        status: true,
        scheduledAt: true,
      },
      orderBy: { scheduledAt: 'asc' },
      take: 50,
    });
    return rows;
  }

  async createClinicalEncounter(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    input: CreateClinicalEncounterInput;
    doctorUserId: string;
  }) {
    this.assertIsolatedHealthcareBoundary(params.tenant);
    const patient = await params.db.clinicPatient.findUnique({
      where: { id: params.input.patientId },
    });
    if (!patient) {
      throw new NotFoundException({ code: 'PATIENT_NOT_FOUND', message: 'Patient record not found' });
    }

    const encounter = await params.db.clinicalEncounter.create({
      data: {
        encounterNumber: `ENC-${Date.now().toString(36).toUpperCase()}`,
        patientId: patient.id,
        doctorUserId: params.doctorUserId,
        appointmentId: params.input.appointmentId,
        chiefComplaint: params.input.chiefComplaint,
        vitalsJson: params.input.vitalsJson,
        clinicalNotes: params.input.clinicalNotes,
        doctorDiagnosis: params.input.doctorDiagnosis,
        investigationNotes: params.input.investigationNotes,
        followUpInstructions: params.input.followUpInstructions,
        referralNotes: params.input.referralNotes,
        isSigned: params.input.signImmediately,
        signedAt: params.input.signImmediately ? new Date() : null,
      },
      include: { amendments: true },
    });

    if (params.input.appointmentId) {
      await params.db.clinicAppointment.update({
        where: { id: params.input.appointmentId },
        data: { status: 'COMPLETED' },
      });
    }

    // PHI-free audit log
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.doctorUserId,
        action: 'CLINIC.ENCOUNTER_RECORDED',
        entityType: 'ClinicalEncounter',
        entityId: encounter.id,
        metadata: {
          encounterNumber: encounter.encounterNumber,
          patientRef: patient.patientRef,
          isSigned: encounter.isSigned,
        },
      },
    });
    return encounter;
  }

  async signEncounter(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    encounterId: string;
    doctorUserId: string;
  }) {
    this.assertIsolatedHealthcareBoundary(params.tenant);
    const existing = await params.db.clinicalEncounter.findUnique({
      where: { id: params.encounterId },
    });
    if (!existing) {
      throw new NotFoundException({ code: 'ENCOUNTER_NOT_FOUND', message: 'Clinical encounter not found' });
    }
    if (existing.isSigned) {
      throw new ConflictException({
        code: 'ENCOUNTER_ALREADY_SIGNED',
        message: 'Signed clinical encounters are immutable. Submit an audited amendment instead.',
      });
    }
    return params.db.clinicalEncounter.update({
      where: { id: existing.id },
      data: { isSigned: true, signedAt: new Date() },
    });
  }

  async amendSignedEncounter(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    encounterId: string;
    input: AmendClinicalEncounterInput;
    doctorUserId: string;
  }) {
    this.assertIsolatedHealthcareBoundary(params.tenant);
    const existing = await params.db.clinicalEncounter.findUnique({
      where: { id: params.encounterId },
    });
    if (!existing) {
      throw new NotFoundException({ code: 'ENCOUNTER_NOT_FOUND', message: 'Clinical encounter not found' });
    }
    const amendment = await params.db.encounterAmendment.create({
      data: {
        encounterId: existing.id,
        amendedByUserId: params.doctorUserId,
        reason: params.input.reason,
        amendmentNote: params.input.amendmentNote,
      },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.doctorUserId,
        action: 'CLINIC.ENCOUNTER_AMENDED',
        entityType: 'EncounterAmendment',
        entityId: amendment.id,
        metadata: { encounterId: existing.id, encounterNumber: existing.encounterNumber },
      },
    });
    return amendment;
  }

  async createPrescription(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    input: CreatePrescriptionInput;
    doctorUserId: string;
  }) {
    this.assertIsolatedHealthcareBoundary(params.tenant);

    const patient = params.input.patientId
      ? await params.db.clinicPatient.findUnique({ where: { id: params.input.patientId } })
      : null;

    const variantIds = params.input.items.map((i) => i.variantId);
    const variants = await params.db.productVariant.findMany({
      where: { id: { in: variantIds } },
      include: { product: { include: { medicineSpec: true } } },
    });
    const varMap = new Map(variants.map((v) => [v.id, v]));

    const rx = await params.db.prescription.create({
      data: {
        prescriptionNumber: `RX-${Date.now().toString(36).toUpperCase()}`,
        patientId: patient?.id ?? null,
        patientRefSnapshot: patient?.patientRef ?? params.input.patientRefSnapshot ?? null,
        prescriberName: params.input.prescriberName,
        prescriberSlmcRef: params.input.prescriberSlmcRef,
        encounterId: params.input.encounterId,
        doctorUserId: params.doctorUserId,
        status: params.input.approveImmediately ? 'APPROVED' : 'DRAFT',
        approvedAt: params.input.approveImmediately ? new Date() : null,
        items: {
          create: params.input.items.map((i) => {
            const v = varMap.get(i.variantId);
            if (!v) {
              throw new NotFoundException({
                code: 'MEDICINE_VARIANT_NOT_FOUND',
                message: `Medicine variant ${i.variantId} not found`,
              });
            }
            return {
              variantId: v.id,
              medicineNameSnapshot: v.product.medicineSpec?.genericName ?? v.name,
              strengthSnapshot: v.product.medicineSpec?.strength ?? null,
              doseInstructions: i.doseInstructions,
              frequency: i.frequency,
              durationDays: i.durationDays,
              route: i.route,
              prescribedQty: i.prescribedQtyDecimal,
            };
          }),
        },
      },
      include: { items: true },
    });

    await params.db.auditEvent.create({
      data: {
        actorUserId: params.doctorUserId,
        action: 'CLINIC.PRESCRIPTION_CREATED',
        entityType: 'Prescription',
        entityId: rx.id,
        metadata: {
          prescriptionNumber: rx.prescriptionNumber,
          patientRef: rx.patientRefSnapshot,
          status: rx.status,
          itemCount: rx.items.length,
        },
      },
    });
    return rx;
  }

  async approvePrescription(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    prescriptionId: string;
    doctorUserId: string;
  }) {
    this.assertIsolatedHealthcareBoundary(params.tenant);
    const rx = await params.db.prescription.findUnique({ where: { id: params.prescriptionId } });
    if (!rx) {
      throw new NotFoundException({ code: 'PRESCRIPTION_NOT_FOUND', message: 'Prescription not found' });
    }
    if (rx.status !== 'DRAFT') {
      throw new ConflictException({
        code: 'PRESCRIPTION_NOT_DRAFT',
        message: `Prescription is already in status ${rx.status}.`,
      });
    }
    return params.db.prescription.update({
      where: { id: rx.id },
      data: { status: 'APPROVED', approvedAt: new Date() },
      include: { items: true },
    });
  }

  async listPrescriptions(db: TenantPrismaClient, tenant: TenantContext, status?: string) {
    this.assertIsolatedHealthcareBoundary(tenant);
    return db.prescription.findMany({
      where: { status: (status as never) || undefined },
      include: { items: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }
}
