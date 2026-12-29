import { randomUUID } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import {
  renderKitchenTicketHtml,
  renderThermalReceiptHtml,
  type LocalPrintBridgeJob,
  type ThermalPaperWidth,
} from '@nexora/printing';
import type { TenantContext } from '@nexora/types';
import type { UpsertPrinterProfileInput } from '@nexora/validation';
import { serializeSafeJson } from '../../common/filters/global-exception.filter';

@Injectable()
export class PrintingService {
  async listProfiles(db: TenantPrismaClient, branchIds: readonly string[]) {
    const profiles = await db.printerProfile.findMany({
      where: {
        isActive: true,
        branchId: { in: [...branchIds] },
      },
      orderBy: [{ role: 'asc' }, { name: 'asc' }],
    });
    return serializeSafeJson(profiles);
  }

  async createProfile(params: {
    db: TenantPrismaClient;
    input: UpsertPrinterProfileInput;
    actorUserId: string;
  }) {
    const created = await params.db.printerProfile.create({
      data: {
        branchId: params.input.branchId,
        name: params.input.name,
        role: params.input.role,
        station: params.input.station,
        paperWidth: params.input.paperWidth,
        connectionType: params.input.connectionType,
        bridgeUrl: params.input.bridgeUrl,
        deviceTarget: params.input.deviceTarget,
        copies: params.input.copies,
        openCashDrawer: params.input.openCashDrawer,
      },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'PRINTER.PROFILE_CREATED',
        entityType: 'PrinterProfile',
        entityId: created.id,
        metadata: { name: created.name, role: created.role, connectionType: created.connectionType },
      },
    });
    return serializeSafeJson(created);
  }

  async listJobs(db: TenantPrismaClient, branchIds: readonly string[], status?: 'QUEUED' | 'PRINTED' | 'FAILED') {
    const jobs = await db.printJob.findMany({
      where: { status, branchId: { in: [...branchIds] } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return serializeSafeJson(jobs);
  }

  async markPrinted(db: TenantPrismaClient, branchIds: readonly string[], jobId: string) {
    const job = await db.printJob.findUnique({ where: { id: jobId, branchId: { in: [...branchIds] } } });
    if (!job) throw new NotFoundException({ code: 'PRINT_JOB_NOT_FOUND', message: 'Print job not found' });
    const updated = await db.printJob.update({
      where: { id: job.id, branchId: job.branchId, status: 'QUEUED' },
      data: { status: 'PRINTED', printedAt: new Date(), lastError: null, attempts: { increment: 1 } },
    });
    return serializeSafeJson(updated);
  }

  async markFailed(db: TenantPrismaClient, branchIds: readonly string[], jobId: string, errorMessage: string) {
    const job = await db.printJob.findUnique({ where: { id: jobId, branchId: { in: [...branchIds] } } });
    if (!job) throw new NotFoundException({ code: 'PRINT_JOB_NOT_FOUND', message: 'Print job not found' });
    const updated = await db.printJob.update({
      where: { id: job.id, branchId: job.branchId, status: 'QUEUED' },
      data: { status: 'FAILED', lastError: errorMessage.slice(0, 400), attempts: { increment: 1 } },
    });
    return serializeSafeJson(updated);
  }

  /**
   * Safe retry handler: re-queues a failed print job WITHOUT ever creating
   * a duplicate sale, payment, or KOT record.
   */
  async retryJob(db: TenantPrismaClient, branchIds: readonly string[], jobId: string, actorUserId: string) {
    return db.$transaction(async (tx) => {
      const job = await tx.printJob.findUnique({ where: { id: jobId, branchId: { in: [...branchIds] } } });
      if (!job) throw new NotFoundException({ code: 'PRINT_JOB_NOT_FOUND', message: 'Print job not found' });
      const updated = await tx.printJob.update({
        where: { id: job.id, branchId: job.branchId, status: 'FAILED' },
        data: { status: 'QUEUED', lastError: null },
      });
      await tx.auditEvent.create({
        data: {
          actorUserId,
          action: 'PRINTER.JOB_RETRIED',
          entityType: 'PrintJob',
          entityId: job.id,
          metadata: { jobType: job.jobType, previousAttempts: job.attempts },
        },
      });
      return serializeSafeJson(updated);
    });
  }

  async createTestPrint(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    profileId?: string;
    previewOnly?: boolean;
    branchId: string;
    actorUserId: string;
  }) {
    const profile = params.profileId
      ? await params.db.printerProfile.findFirst({ where: { id: params.profileId, branchId: params.branchId, isActive: true } })
      : null;
    if (params.profileId && !profile) throw new NotFoundException('Active printer unavailable for branch');
    const width: ThermalPaperWidth = profile?.paperWidth === '58mm' ? '58mm' : '80mm';
    const isKot = profile?.role === 'KITCHEN' || profile?.role === 'BAR' || profile?.role === 'DESSERT';

    const html = isKot
      ? renderKitchenTicketHtml({
          ticketNumber: 'TEST-KOT-001',
          orderNumber: 'TEST-ORD',
          station: profile?.station ?? 'KITCHEN',
          orderType: 'DINE_IN',
          tableLabel: 'T-01',
          waiterName: 'Printer Test',
          issuedAtUtc: new Date().toISOString(),
          isCancellation: false,
          isDemo: params.tenant.isDemo,
          items: [
            {
              name: 'Test Dish / පරීක්ෂණ මෙනුව / சோதனை',
              quantityDecimal: '1',
              courseNo: 1,
              modifiers: ['UTF-8 English / Sinhala / Tamil Check'],
              preparationNotes: 'Verify cutter & paper width',
            },
          ],
        })
      : renderThermalReceiptHtml(
          {
            businessName: params.tenant.businessName,
            branchName: 'Printer Verification Test',
            address: 'Colombo, Sri Lanka',
            phone: '+94112345678',
            invoiceNumber: 'TEST-PRINT-001',
            issuedAtUtc: new Date().toISOString(),
            cashierName: 'System Diagnostic',
            terminalCode: 'POS-01',
            currencyCode: params.tenant.currencyCode,
            isDemo: params.tenant.isDemo,
            reprintCount: 0,
            lines: [
              {
                name: 'Printer Check / මුද්‍රණ පරීක්ෂාව',
                quantityDecimal: '1',
                unitPriceMinor: 10000,
                lineTotalMinor: 10000,
                discountMinor: 0,
              },
            ],
            subtotalMinor: 10000,
            discountMinor: 0,
            taxMinor: 0,
            serviceChargeMinor: 0,
            roundingAdjustmentMinor: 0,
            grandTotalMinor: 10000,
            payments: [{ method: 'CASH', amountMinor: 10000, isManualExternal: false }],
            changeMinor: 0,
            footerNote: 'Nexora Cloud POS Printer Diagnostic Sample',
          },
          width,
        );

    const job = params.previewOnly ? null : await params.db.printJob.create({
      data: {
        branchId: params.branchId,
        printerProfileId: profile?.id,
        jobType: isKot ? 'KOT_TEST' : 'RECEIPT_TEST',
        printerProfile: profile?.name ?? 'BROWSER_DEFAULT',
        payload: { html, paperWidth: width },
        status: 'QUEUED',
      },
    });

    const bridgePayload: LocalPrintBridgeJob = {
      jobId: job?.id ?? randomUUID(),
      printerProfileName: profile?.name ?? 'BROWSER_DEFAULT',
      paperWidth: width,
      renderMode: profile?.connectionType === 'LOCAL_BRIDGE_RASTER' ? 'HTML_RASTER' : 'ESCPOS_UTF8',
      htmlContent: html,
      openCashDrawer: profile?.openCashDrawer ?? false,
      copies: profile?.copies ?? 1,
    };

    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: job ? 'PRINTER.TEST_QUEUED' : 'PRINTER.PREVIEW_REQUESTED',
        entityType: job ? 'PrintJob' : 'Branch',
        entityId: job?.id ?? params.branchId,
      },
    });

    return {
      job: job ? serializeSafeJson(job) : null,
      bridgeUrl: profile?.bridgeUrl ?? 'http://127.0.0.1:9100',
      connectionType: profile?.connectionType ?? 'BROWSER',
      bridgePayload,
      html,
    };
  }
}
