import { describe, expect, it } from 'vitest';
import { renderKitchenTicketHtml, renderThermalReceiptHtml } from './index';

describe('@nexora/printing', () => {
  it('embeds mandatory demo watermark and escapes untrusted text in receipts', () => {
    const html = renderThermalReceiptHtml({
      businessName: 'Spice Garden <Colombo>',
      branchName: 'Main Branch',
      address: '45 Galle Road, Colombo 03',
      phone: '+94112345678',
      invoiceNumber: 'INV-2026-0001',
      issuedAtUtc: '2026-06-15T10:30:00Z',
      cashierName: 'Nimal',
      terminalCode: 'POS-01',
      currencyCode: 'LKR',
      isDemo: true,
      reprintCount: 1,
      lines: [
        {
          name: 'කොත්තු රොටී / Chicken Kottu',
          quantityDecimal: '1',
          unitPriceMinor: 145000,
          lineTotalMinor: 145000,
          discountMinor: 0,
        },
      ],
      subtotalMinor: 145000,
      discountMinor: 0,
      taxMinor: 0,
      serviceChargeMinor: 14500,
      roundingAdjustmentMinor: 0,
      grandTotalMinor: 159500,
      payments: [{ method: 'LANKA_QR', amountMinor: 159500, isManualExternal: true }],
      changeMinor: 0,
    });

    expect(html).toContain('DEMONSTRATION DOCUMENT');
    expect(html).toContain('REPRINT #1');
    expect(html).toContain('Spice Garden &lt;Colombo&gt;');
    expect(html).toContain('කොත්තු රොටී / Chicken Kottu');
    expect(html).toContain('LANKA_QR (Recorded)');
  });

  it('renders kitchen cancellation tickets cleanly', () => {
    const kot = renderKitchenTicketHtml({
      ticketNumber: 'KOT-001',
      orderNumber: 'ORD-001',
      station: 'KITCHEN',
      orderType: 'DINE_IN',
      tableLabel: 'T-04',
      waiterName: 'Kasun',
      issuedAtUtc: '2026-06-15T10:35:00Z',
      isCancellation: true,
      isDemo: false,
      items: [
        {
          name: 'Devilled Prawns',
          quantityDecimal: '1',
          courseNo: 1,
          modifiers: ['Extra Spicy'],
          preparationNotes: 'No peanuts',
        },
      ],
    });
    expect(kot).toContain('CANCELLATION TICKET');
    expect(kot).toContain('Extra Spicy');
    expect(kot).toContain('No peanuts');
  });
});
