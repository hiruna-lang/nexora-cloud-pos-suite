import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import { formatQuantityScaled, parseQuantityScaled } from '@nexora/money';
import { renderBusinessDocumentHtml, type BusinessDocument } from '@nexora/printing';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import { formatSriLankaDate } from '@nexora/utilities';
import {
  DOCUMENT_TYPES,
  type DocumentTypeCode,
  type UpdateDocumentTemplateInput,
} from '@nexora/validation';
import { serializeSafeJson } from '../../common/filters/global-exception.filter';
import { assertUserBranchAccess } from '../../common/guards/permission-entitlement.guard';

const DEFAULTS: Record<DocumentTypeCode, { title: string; prefix: string }> = {
  INVOICE: { title: 'Invoice', prefix: 'INV' },
  QUOTATION: { title: 'Quotation', prefix: 'QT' },
  DELIVERY_NOTE: { title: 'Delivery Note', prefix: 'DN' },
};

type DocumentContent = Pick<
  BusinessDocument,
  'documentNumber' | 'issuedAtUtc' | 'customer' | 'references' | 'lines' | 'totals'
> & { branchId: string };

@Injectable()
export class DocumentsService {
  private defaults(documentType: DocumentTypeCode) {
    return {
      documentType,
      ...DEFAULTS[documentType],
      headerText: null,
      termsText: null,
      footerText: null,
      showTaxNumber: true,
      showSignature: true,
      useSequence: false,
      nextNumber: 1,
    };
  }

  async listTemplates(db: TenantPrismaClient) {
    const saved = await db.documentTemplate.findMany();
    return serializeSafeJson(
      DOCUMENT_TYPES.map(
        (type) => saved.find((t) => t.documentType === type) ?? this.defaults(type),
      ),
    );
  }

  async updateTemplate(params: {
    db: TenantPrismaClient;
    documentType: DocumentTypeCode;
    input: UpdateDocumentTemplateInput;
    actorUserId: string;
  }) {
    const { documentType, input } = params;
    const saved = await params.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM document_templates
        WHERE "documentType" = ${documentType}::"DocumentType" FOR UPDATE`;
      const current = await tx.documentTemplate.findUnique({ where: { documentType } });
      if (current && current.prefix === input.prefix && input.nextNumber < current.nextNumber) {
        throw new BadRequestException({
          code: 'NUMBER_ALREADY_USED',
          message: `The next number cannot go below ${current.nextNumber}`,
        });
      }
      if (input.useSequence && (await this.numberTaken(tx, documentType, input))) {
        throw new BadRequestException({
          code: 'NUMBER_ALREADY_USED',
          message: 'This prefix already has documents at or after that number',
        });
      }
      const row = await tx.documentTemplate.upsert({
        where: { documentType },
        create: { documentType, ...input },
        update: input,
      });
      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'DOCUMENT_TEMPLATE.UPDATED',
          entityType: 'DocumentTemplate',
          entityId: row.id,
          metadata: { documentType, ...input },
        },
      });
      return row;
    });
    return serializeSafeJson(saved);
  }

  /** Stops a new sequence from running into numbers that were issued before. */
  private async numberTaken(
    tx: Pick<TenantPrismaClient, 'invoice' | 'quotation' | 'deliveryNote'>,
    documentType: DocumentTypeCode,
    input: UpdateDocumentTemplateInput,
  ): Promise<boolean> {
    const startsWith = `${input.prefix}-`;
    const numbers =
      documentType === 'INVOICE'
        ? (
            await tx.invoice.findMany({
              where: { invoiceNumber: { startsWith } },
              select: { invoiceNumber: true },
            })
          ).map((d) => d.invoiceNumber)
        : documentType === 'QUOTATION'
          ? (
              await tx.quotation.findMany({
                where: { quotationNumber: { startsWith } },
                select: { quotationNumber: true },
              })
            ).map((d) => d.quotationNumber)
          : (
              await tx.deliveryNote.findMany({
                where: { deliveryNumber: { startsWith } },
                select: { deliveryNumber: true },
              })
            ).map((d) => d.deliveryNumber);
    return numbers.some((n) => {
      const rest = n.slice(startsWith.length);
      return /^\d+$/.test(rest) && Number(rest) >= input.nextNumber;
    });
  }

  async render(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    user: AuthenticatedUser;
    documentType: DocumentTypeCode;
    id: string;
  }) {
    const { db, documentType } = params;
    if (
      documentType !== 'INVOICE' &&
      !params.tenant.enabledModules.includes('hardware.quotations')
    ) {
      throw new ForbiddenException({
        code: 'MODULE_NOT_ENABLED',
        message: 'This document is not part of the current plan',
      });
    }
    const content =
      documentType === 'INVOICE'
        ? await this.invoice(db, params.id)
        : documentType === 'QUOTATION'
          ? await this.quotation(db, params.id)
          : await this.deliveryNote(db, params.id);
    if (!content) {
      throw new NotFoundException({ code: 'DOCUMENT_NOT_FOUND', message: 'Document not found' });
    }
    const { branchId, ...body } = content;
    assertUserBranchAccess(params.user.branchIds, branchId);

    const [settings, branch, saved] = await Promise.all([
      db.tenantSettings.findFirst(),
      db.branch.findUniqueOrThrow({ where: { id: branchId } }),
      db.documentTemplate.findUnique({ where: { documentType } }),
    ]);
    const template = saved ?? this.defaults(documentType);
    return {
      documentNumber: body.documentNumber,
      html: renderBusinessDocumentHtml({
        ...body,
        title: template.title,
        businessName: settings?.businessName ?? params.tenant.businessName,
        branchName: branch.name,
        address: branch.address,
        phone: branch.phone,
        taxRegistrationNo: template.showTaxNumber
          ? (settings?.taxRegistrationNo ?? undefined)
          : undefined,
        headerText: template.headerText ?? undefined,
        termsText: template.termsText ?? undefined,
        footerText: template.footerText ?? undefined,
        showSignature: template.showSignature,
        currencyCode: params.tenant.currencyCode,
        isDemo: params.tenant.isDemo,
      }),
    };
  }

  private contact(customer: { name: string; phone: string | null; address: string | null }) {
    return {
      name: customer.name,
      phone: customer.phone ?? undefined,
      address: customer.address ?? undefined,
    };
  }

  /** What the store must collect for the undelivered part of an order. Not a numbered document. */
  async pickingList(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    user: AuthenticatedUser;
    salesOrderId: string;
  }) {
    const order = await params.db.salesOrder.findUnique({
      where: { id: params.salesOrderId },
      include: { customer: true, lines: true },
    });
    if (!order) {
      throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Sales order not found' });
    }
    assertUserBranchAccess(params.user.branchIds, order.branchId);
    const [settings, branch, variants] = await Promise.all([
      params.db.tenantSettings.findFirst(),
      params.db.branch.findUniqueOrThrow({ where: { id: order.branchId } }),
      params.db.productVariant.findMany({
        where: { id: { in: order.lines.map((l) => l.variantId) } },
        select: { id: true, sku: true },
      }),
    ]);
    const skus = new Map(variants.map((v) => [v.id, v.sku]));
    const references = [
      { label: 'Customer PO', value: order.customerPoRef },
      {
        label: 'Deliver on',
        value: order.deliveryDate ? formatSriLankaDate(order.deliveryDate) : null,
      },
      { label: 'Route', value: order.routeLabel },
    ];
    return {
      documentNumber: order.orderNumber,
      html: renderBusinessDocumentHtml({
        title: 'Picking List',
        documentNumber: order.orderNumber,
        issuedAtUtc: new Date().toISOString(),
        businessName: settings?.businessName ?? params.tenant.businessName,
        branchName: branch.name,
        address: branch.address,
        phone: branch.phone,
        customer: this.contact(order.customer),
        references: references.flatMap((r) => (r.value ? [{ label: r.label, value: r.value }] : [])),
        currencyCode: params.tenant.currencyCode,
        isDemo: params.tenant.isDemo,
        lines: order.lines.flatMap((l) => {
          const open =
            parseQuantityScaled(l.orderedQty.toString()) -
            parseQuantityScaled(l.deliveredQty.toString());
          return open > 0n
            ? [
                {
                  name: `${skus.get(l.variantId) ?? ''} ${l.itemNameSnapshot}`.trim(),
                  quantityDecimal: formatQuantityScaled(open),
                  unitCode: l.unitCode,
                },
              ]
            : [];
        }),
        totals: [],
        showSignature: true,
      }),
    };
  }

  private async invoice(db: TenantPrismaClient, saleId: string): Promise<DocumentContent | null> {
    const sale = await db.sale.findUnique({
      where: { id: saleId },
      include: { lines: true, payments: true, customer: true, invoice: true },
    });
    if (!sale?.invoice) return null;
    const optional = [
      { label: 'Discount', amountMinor: -Number(sale.totalDiscountMinor) },
      { label: 'Service charge', amountMinor: Number(sale.serviceChargeMinor) },
      { label: 'Tax', amountMinor: Number(sale.taxTotalMinor) },
      { label: 'Rounding', amountMinor: Number(sale.roundingAdjustmentMinor) },
    ].filter((t) => t.amountMinor !== 0);
    return {
      branchId: sale.branchId,
      documentNumber: sale.invoice.invoiceNumber,
      issuedAtUtc: sale.invoice.issuedAt.toISOString(),
      customer: sale.customer ? this.contact(sale.customer) : undefined,
      references: [{ label: 'Sale', value: sale.saleNumber }],
      lines: sale.lines.map((l) => ({
        name: l.itemNameSnapshot,
        quantityDecimal: l.quantity.toString(),
        unitPriceMinor: Number(l.unitPriceMinor),
        lineTotalMinor: Number(l.lineTotalMinor),
      })),
      totals: [
        { label: 'Subtotal', amountMinor: Number(sale.grossSubtotalMinor) },
        ...optional,
        { label: 'Total', amountMinor: Number(sale.grandTotalMinor), isGrandTotal: true },
        ...sale.payments.map((p) => ({
          label: p.method === 'CREDIT' ? 'On account' : `Paid by ${p.method}`,
          amountMinor: Number(p.amountMinor),
        })),
      ],
    };
  }

  private async quotation(db: TenantPrismaClient, id: string): Promise<DocumentContent | null> {
    const q = await db.quotation.findUnique({
      where: { id },
      include: { lines: true, customer: true },
    });
    if (!q) return null;
    return {
      branchId: q.branchId,
      documentNumber: q.quotationNumber,
      issuedAtUtc: q.createdAt.toISOString(),
      customer: this.contact(q.customer),
      references: [
        { label: 'Valid until', value: formatSriLankaDate(q.validUntil.toISOString()) },
        { label: 'Status', value: q.status },
      ],
      lines: q.lines.map((l) => ({
        name: l.itemNameSnapshot,
        quantityDecimal: l.quantity.toString(),
        unitCode: l.unitCode,
        unitPriceMinor: Number(l.unitPriceMinor),
        lineTotalMinor: Number(l.lineTotalMinor),
      })),
      totals: [
        { label: 'Subtotal', amountMinor: Number(q.subtotalMinor) },
        ...(q.taxMinor > 0n ? [{ label: 'Tax', amountMinor: Number(q.taxMinor) }] : []),
        { label: 'Total', amountMinor: Number(q.grandTotalMinor), isGrandTotal: true },
      ],
    };
  }

  private async deliveryNote(db: TenantPrismaClient, id: string): Promise<DocumentContent | null> {
    const note = await db.deliveryNote.findUnique({
      where: { id },
      include: { lines: true, salesOrder: { include: { customer: true, lines: true } } },
    });
    if (!note) return null;
    const order = note.salesOrder;
    const names = new Map(order.lines.map((l) => [l.id, l.itemNameSnapshot]));
    const references = [
      { label: 'Order', value: order.orderNumber },
      { label: 'Customer PO', value: order.customerPoRef },
      { label: 'Vehicle', value: note.vehicleRef },
      { label: 'Driver', value: note.driverName },
    ];
    return {
      branchId: order.branchId,
      documentNumber: note.deliveryNumber,
      issuedAtUtc: note.dispatchedAt.toISOString(),
      customer: this.contact(order.customer),
      references: references.flatMap((r) => (r.value ? [{ label: r.label, value: r.value }] : [])),
      lines: note.lines.map((l) => ({
        name: names.get(l.salesOrderLineId) ?? 'Item',
        quantityDecimal: l.quantity.toString(),
        unitCode: l.unitCode,
      })),
      totals: [],
    };
  }
}
