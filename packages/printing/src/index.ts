import { formatCurrencyMinor } from '@nexora/money';
import type { KitchenStation, PaymentMethod } from '@nexora/types';
import { escapeHtml, formatSriLankaDateTime } from '@nexora/utilities';

export type ThermalPaperWidth = '58mm' | '80mm';

export interface ReceiptDocument {
  businessName: string;
  branchName: string;
  address: string;
  phone: string;
  taxRegistrationNo?: string;
  invoiceNumber: string;
  issuedAtUtc: string;
  cashierName: string;
  terminalCode: string;
  tableLabel?: string;
  customerName?: string;
  currencyCode: string;
  isDemo: boolean;
  reprintCount: number;
  lines: Array<{
    name: string;
    quantityDecimal: string;
    unitPriceMinor: number;
    lineTotalMinor: number;
    discountMinor: number;
  }>;
  subtotalMinor: number;
  discountMinor: number;
  taxMinor: number;
  serviceChargeMinor: number;
  roundingAdjustmentMinor: number;
  grandTotalMinor: number;
  payments: Array<{
    method: PaymentMethod;
    amountMinor: number;
    isManualExternal: boolean;
  }>;
  changeMinor: number;
  headerNote?: string;
  footerNote?: string;
}

export interface KitchenTicketDocument {
  ticketNumber: string;
  orderNumber: string;
  station: KitchenStation;
  orderType: string;
  tableLabel?: string;
  waiterName: string;
  issuedAtUtc: string;
  isCancellation: boolean;
  isDemo: boolean;
  items: Array<{
    name: string;
    quantityDecimal: string;
    courseNo: number;
    modifiers: string[];
    preparationNotes?: string;
  }>;
}

/**
 * Generates clean, XSS-safe, UTF-8 printable HTML (supporting English, Sinhala, and Tamil)
 * for 58mm or 80mm browser thermal printing or raster local print bridges.
 */
export function renderThermalReceiptHtml(
  doc: ReceiptDocument,
  width: ThermalPaperWidth = '80mm',
): string {
  const maxWidthPx = width === '58mm' ? '210px' : '295px';
  const demoBanner = doc.isDemo
    ? `<div style="border:1px solid #000;padding:4px;text-align:center;font-weight:700;margin-bottom:6px;font-size:11px;">DEMONSTRATION DOCUMENT — NOT A VALID INVOICE</div>`
    : '';
  const reprintBanner =
    doc.reprintCount > 0
      ? `<div style="text-align:center;font-weight:700;font-size:11px;margin-bottom:4px;">*** REPRINT #${doc.reprintCount} ***</div>`
      : '';

  const lineRows = doc.lines
    .map(
      (line) => `
      <tr>
        <td style="padding:2px 0;vertical-align:top;">
          <div>${escapeHtml(line.name)}</div>
          <div style="font-size:10px;color:#333;">${escapeHtml(line.quantityDecimal)} x ${escapeHtml(
            formatCurrencyMinor(line.unitPriceMinor, doc.currencyCode),
          )}</div>
        </td>
        <td style="padding:2px 0;text-align:right;vertical-align:top;white-space:nowrap;">
          ${escapeHtml(formatCurrencyMinor(line.lineTotalMinor, doc.currencyCode))}
        </td>
      </tr>`,
    )
    .join('');

  const paymentRows = doc.payments
    .map(
      (p) => `
      <tr>
        <td>${escapeHtml(p.method)}${p.isManualExternal ? ' (Recorded)' : ''}</td>
        <td style="text-align:right;">${escapeHtml(formatCurrencyMinor(p.amountMinor, doc.currencyCode))}</td>
      </tr>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Receipt ${escapeHtml(doc.invoiceNumber)}</title>
<style>
  @page { margin: 2mm; size: ${width} auto; }
  body { font-family: "Noto Sans", "Noto Sans Sinhala", "Noto Sans Tamil", monospace; width: ${maxWidthPx}; margin: 0 auto; font-size: 12px; color: #000; }
  table { width: 100%; border-collapse: collapse; }
  .rule { border-top: 1px dashed #000; margin: 6px 0; }
  .center { text-align: center; }
  .bold { font-weight: 700; }
</style>
</head>
<body>
  ${demoBanner}
  ${reprintBanner}
  <div class="center bold" style="font-size:14px;">${escapeHtml(doc.businessName)}</div>
  <div class="center">${escapeHtml(doc.branchName)}</div>
  <div class="center" style="font-size:11px;">${escapeHtml(doc.address)}</div>
  <div class="center" style="font-size:11px;">Tel: ${escapeHtml(doc.phone)}</div>
  ${doc.taxRegistrationNo ? `<div class="center" style="font-size:11px;">Tax Reg: ${escapeHtml(doc.taxRegistrationNo)}</div>` : ''}
  ${doc.headerNote ? `<div class="center" style="font-size:11px;">${escapeHtml(doc.headerNote)}</div>` : ''}
  <div class="rule"></div>
  <div style="font-size:11px;">
    <div>Invoice: <strong>${escapeHtml(doc.invoiceNumber)}</strong></div>
    <div>Date: ${escapeHtml(formatSriLankaDateTime(doc.issuedAtUtc))}</div>
    <div>Cashier: ${escapeHtml(doc.cashierName)} (${escapeHtml(doc.terminalCode)})</div>
    ${doc.tableLabel ? `<div>Table: ${escapeHtml(doc.tableLabel)}</div>` : ''}
    ${doc.customerName ? `<div>Customer: ${escapeHtml(doc.customerName)}</div>` : ''}
  </div>
  <div class="rule"></div>
  <table><tbody>${lineRows}</tbody></table>
  <div class="rule"></div>
  <table>
    <tbody>
      <tr><td>Subtotal</td><td style="text-align:right;">${escapeHtml(formatCurrencyMinor(doc.subtotalMinor, doc.currencyCode))}</td></tr>
      ${doc.discountMinor > 0 ? `<tr><td>Discounts</td><td style="text-align:right;">-${escapeHtml(formatCurrencyMinor(doc.discountMinor, doc.currencyCode))}</td></tr>` : ''}
      ${doc.taxMinor > 0 ? `<tr><td>Tax</td><td style="text-align:right;">${escapeHtml(formatCurrencyMinor(doc.taxMinor, doc.currencyCode))}</td></tr>` : ''}
      ${doc.serviceChargeMinor > 0 ? `<tr><td>Service Charge</td><td style="text-align:right;">${escapeHtml(formatCurrencyMinor(doc.serviceChargeMinor, doc.currencyCode))}</td></tr>` : ''}
      ${doc.roundingAdjustmentMinor !== 0 ? `<tr><td>Rounding</td><td style="text-align:right;">${escapeHtml(formatCurrencyMinor(doc.roundingAdjustmentMinor, doc.currencyCode))}</td></tr>` : ''}
      <tr class="bold" style="font-size:13px;"><td>TOTAL</td><td style="text-align:right;">${escapeHtml(formatCurrencyMinor(doc.grandTotalMinor, doc.currencyCode))}</td></tr>
    </tbody>
  </table>
  <div class="rule"></div>
  <table><tbody>${paymentRows}</tbody></table>
  ${doc.changeMinor > 0 ? `<div class="bold" style="display:flex;justify-content:space-between;margin-top:4px;"><span>Change</span><span>${escapeHtml(formatCurrencyMinor(doc.changeMinor, doc.currencyCode))}</span></div>` : ''}
  <div class="rule"></div>
  <div class="center" style="font-size:11px;">${escapeHtml(doc.footerNote ?? 'Thank you for your business.')}</div>
</body>
</html>`;
}

export interface BusinessDocument {
  title: string;
  documentNumber: string;
  issuedAtUtc: string;
  businessName: string;
  branchName: string;
  address: string;
  phone: string;
  taxRegistrationNo?: string;
  headerText?: string;
  customer?: { name: string; phone?: string; address?: string };
  /** Extra labelled facts, such as the order number or the expiry date */
  references: Array<{ label: string; value: string }>;
  currencyCode: string;
  isDemo: boolean;
  /** Prices are left out on documents such as delivery notes */
  lines: Array<{
    name: string;
    quantityDecimal: string;
    unitCode?: string;
    unitPriceMinor?: number;
    lineTotalMinor?: number;
  }>;
  totals: Array<{ label: string; amountMinor: number; isGrandTotal?: boolean }>;
  termsText?: string;
  footerText?: string;
  showSignature: boolean;
}

/** Printable A4 invoice, quotation or delivery note. All business text is escaped. */
export function renderBusinessDocumentHtml(doc: BusinessDocument): string {
  const money = (minor: number) => escapeHtml(formatCurrencyMinor(minor, doc.currencyCode));
  const text = (value: string) => escapeHtml(value).replace(/\n/g, '<br />');
  const priced = doc.lines.some((l) => l.unitPriceMinor !== undefined);
  const rows = doc.lines
    .map(
      (l, i) => `<tr>
        <td>${i + 1}</td>
        <td>${escapeHtml(l.name)}</td>
        <td class="num">${escapeHtml(l.quantityDecimal)} ${escapeHtml(l.unitCode ?? '')}</td>
        ${priced ? `<td class="num">${money(l.unitPriceMinor ?? 0)}</td><td class="num">${money(l.lineTotalMinor ?? 0)}</td>` : ''}
      </tr>`,
    )
    .join('');
  const totals = doc.totals
    .map(
      (t) =>
        `<tr${t.isGrandTotal ? ' class="grand"' : ''}><td>${escapeHtml(t.label)}</td><td class="num">${money(t.amountMinor)}</td></tr>`,
    )
    .join('');
  const facts = [
    { label: 'Number', value: doc.documentNumber },
    { label: 'Date', value: formatSriLankaDateTime(doc.issuedAtUtc) },
    ...doc.references,
  ]
    .map((r) => `<div>${escapeHtml(r.label)}: <strong>${escapeHtml(r.value)}</strong></div>`)
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(doc.title)} ${escapeHtml(doc.documentNumber)}</title>
<style>
  @page { size: A4; margin: 15mm; }
  body { font-family: "Noto Sans", "Noto Sans Sinhala", "Noto Sans Tamil", sans-serif; font-size: 12px; color: #0f172a; max-width: 180mm; margin: 0 auto; }
  h1 { font-size: 20px; margin: 0; }
  .top, .signatures { display: flex; justify-content: space-between; gap: 24px; }
  table { width: 100%; border-collapse: collapse; margin-top: 16px; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; }
  th, td { padding: 6px; border-bottom: 1px solid #cbd5e1; text-align: left; vertical-align: top; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .totals { width: 50%; margin-left: auto; }
  .grand td { font-weight: 700; font-size: 14px; }
  .demo { border: 1px solid #0f172a; padding: 6px; text-align: center; font-weight: 700; margin-bottom: 12px; }
  .signatures { margin-top: 56px; }
  .signatures div { width: 40%; border-top: 1px solid #0f172a; padding-top: 4px; text-align: center; }
</style>
</head>
<body>
  ${doc.isDemo ? '<div class="demo">DEMONSTRATION DOCUMENT — NOT VALID</div>' : ''}
  <div class="top">
    <div>
      <strong>${escapeHtml(doc.businessName)}</strong>
      <div>${escapeHtml(doc.branchName)}</div>
      <div>${text(doc.address)}</div>
      <div>Tel: ${escapeHtml(doc.phone)}</div>
      ${doc.taxRegistrationNo ? `<div>Tax Reg: ${escapeHtml(doc.taxRegistrationNo)}</div>` : ''}
      ${doc.headerText ? `<div>${text(doc.headerText)}</div>` : ''}
    </div>
    <div style="text-align:right;"><h1>${escapeHtml(doc.title)}</h1>${facts}</div>
  </div>
  ${doc.customer ? `<div style="margin-top:16px;">To: <strong>${escapeHtml(doc.customer.name)}</strong>${doc.customer.address ? `<div>${text(doc.customer.address)}</div>` : ''}${doc.customer.phone ? `<div>Tel: ${escapeHtml(doc.customer.phone)}</div>` : ''}</div>` : ''}
  <table>
    <thead><tr><th>#</th><th>Item</th><th class="num">Quantity</th>${priced ? '<th class="num">Unit price</th><th class="num">Amount</th>' : ''}</tr></thead>
    <tbody>${rows}</tbody>
  </table>
  ${totals ? `<table class="totals"><tbody>${totals}</tbody></table>` : ''}
  ${doc.termsText ? `<p><strong>Terms</strong><br />${text(doc.termsText)}</p>` : ''}
  ${doc.showSignature ? '<div class="signatures"><div>Issued by</div><div>Received by</div></div>' : ''}
  ${doc.footerText ? `<p style="text-align:center;">${text(doc.footerText)}</p>` : ''}
</body>
</html>`;
}

export function renderKitchenTicketHtml(doc: KitchenTicketDocument): string {
  const headerBadge = doc.isCancellation
    ? `<div style="background:#000;color:#fff;padding:4px;text-align:center;font-weight:700;">*** CANCELLATION TICKET ***</div>`
    : `<div style="border:1px solid #000;padding:3px;text-align:center;font-weight:700;">${escapeHtml(doc.station)} ORDER TICKET</div>`;

  const itemsHtml = doc.items
    .map(
      (item) => `
      <div style="margin:6px 0;border-bottom:1px dotted #444;padding-bottom:4px;">
        <div style="font-size:14px;font-weight:700;">${escapeHtml(item.quantityDecimal)} x ${escapeHtml(item.name)}</div>
        ${item.modifiers.length > 0 ? `<div style="font-size:12px;">+ ${escapeHtml(item.modifiers.join(', '))}</div>` : ''}
        ${item.preparationNotes ? `<div style="font-size:12px;font-style:italic;">Note: ${escapeHtml(item.preparationNotes)}</div>` : ''}
        <div style="font-size:10px;">Course ${item.courseNo}</div>
      </div>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>KOT ${escapeHtml(doc.ticketNumber)}</title></head>
<body style="font-family:monospace;width:290px;margin:0 auto;font-size:12px;">
  ${doc.isDemo ? '<div style="text-align:center;font-weight:700;">[DEMO MODE]</div>' : ''}
  ${headerBadge}
  <div style="margin-top:6px;">
    <div><strong>Ticket:</strong> ${escapeHtml(doc.ticketNumber)} | <strong>Order:</strong> ${escapeHtml(doc.orderNumber)}</div>
    <div><strong>Type:</strong> ${escapeHtml(doc.orderType)} ${doc.tableLabel ? `| <strong>Table:</strong> ${escapeHtml(doc.tableLabel)}` : ''}</div>
    <div><strong>Server:</strong> ${escapeHtml(doc.waiterName)}</div>
    <div><strong>Time:</strong> ${escapeHtml(formatSriLankaDateTime(doc.issuedAtUtc))}</div>
  </div>
  <hr />
  ${itemsHtml}
</body>
</html>`;
}

/**
 * Contract for optional local client-side print bridge (browser -> 127.0.0.1 only).
 * Cloud backend NEVER connects directly to private client LAN printers.
 */
export interface LocalPrintBridgeJob {
  jobId: string;
  printerProfileName: string;
  paperWidth: ThermalPaperWidth;
  renderMode: 'HTML_RASTER' | 'ESCPOS_UTF8';
  htmlContent: string;
  openCashDrawer: boolean;
  copies: number;
}

export interface BarcodeLabelItem {
  businessName: string;
  productName: string;
  sku: string;
  barcode: string;
  priceMinor: number;
  currencyCode: string;
  variantAttributes?: string;
  copies: number;
}

/**
 * Generates printable 50mm x 25mm thermal barcode stickers (UTF-8 safe for EN/SI/TA)
 * for Retail POS, Clothing & Fashion POS, Supermarket, Bookshop, and Cosmetics.
 */
export function renderBarcodeLabelsHtml(items: ReadonlyArray<BarcodeLabelItem>): string {
  const stickers: string[] = [];
  for (const item of items) {
    const count = Math.max(1, Math.min(200, item.copies));
    // Deterministic crisp visual bar stripes derived from barcode characters
    const bars = Array.from(item.barcode)
      .map((ch, idx) => {
        const w = ((ch.charCodeAt(0) + idx) % 3) + 1;
        return `<span style="display:inline-block;height:22px;width:${w}px;background:#000;margin-right:1px;"></span>`;
      })
      .join('');
    for (let i = 0; i < count; i++) {
      stickers.push(`
        <div class="label">
          <div class="biz">${escapeHtml(item.businessName)}</div>
          <div class="name">${escapeHtml(item.productName)}</div>
          ${item.variantAttributes ? `<div class="attr">${escapeHtml(item.variantAttributes)}</div>` : ''}
          <div class="bars">${bars}</div>
          <div class="code">${escapeHtml(item.barcode)} • ${escapeHtml(item.sku)}</div>
          <div class="price">${escapeHtml(formatCurrencyMinor(item.priceMinor, item.currencyCode))}</div>
        </div>`);
    }
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Barcode Labels</title>
<style>
  @page { margin: 2mm; }
  body { font-family: "Noto Sans", "Noto Sans Sinhala", "Noto Sans Tamil", sans-serif; margin: 0; padding: 4px; color: #000; }
  .grid { display: flex; flex-wrap: wrap; gap: 4px; }
  .label { width: 185px; min-height: 88px; border: 1px dashed #999; padding: 4px 6px; box-sizing: border-box; text-align: center; page-break-inside: avoid; }
  .biz { font-size: 8px; text-transform: uppercase; letter-spacing: 0.4px; }
  .name { font-size: 10px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .attr { font-size: 9px; color: #222; }
  .bars { margin: 3px 0 1px; line-height: 0; }
  .code { font-size: 8px; font-family: monospace; }
  .price { font-size: 12px; font-weight: 700; margin-top: 1px; }
</style>
</head>
<body><div class="grid">${stickers.join('')}</div></body>
</html>`;
}
