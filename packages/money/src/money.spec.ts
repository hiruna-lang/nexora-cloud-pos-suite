import { describe, expect, it } from 'vitest';
import {
  allocateProportionally,
  calculateCashChangeMinor,
  calculateSaleTotals,
  calculateWeightedAverageCostMinor,
  formatCurrencyMinor,
  formatMinorToDecimal,
  parseMajorToMinor,
} from './index';

describe('@nexora/money', () => {
  it('parses and formats minor units without floating point errors', () => {
    expect(parseMajorToMinor('0.10') + parseMajorToMinor('0.20')).toBe(30);
    expect(parseMajorToMinor('1250.75')).toBe(125075);
    expect(formatMinorToDecimal(125075)).toBe('1250.75');
    expect(formatCurrencyMinor(125075, 'LKR')).toBe('LKR 1,250.75');
    expect(formatCurrencyMinor(-5000, 'LKR')).toBe('LKR -50.00');
  });

  it('calculates exclusive VAT, line discounts, invoice discounts, and service charge accurately', () => {
    const result = calculateSaleTotals({
      lines: [
        {
          lineId: 'l1',
          unitPriceMinor: 150000, // LKR 1,500.00
          quantityDecimal: '2',
          discount: { type: 'PERCENT_BPS', rateBps: 1000 }, // 10% = LKR 300.00
          tax: { rateBps: 1800, isInclusive: false }, // 18% VAT
        },
        {
          lineId: 'l2',
          unitPriceMinor: 45000, // LKR 450.00
          quantityDecimal: '1',
          tax: { rateBps: 1800, isInclusive: false },
        },
      ],
      invoiceDiscount: { type: 'FIXED_MINOR', amountMinor: 15000 }, // LKR 150.00
      serviceChargeBps: 1000, // 10% restaurant service charge
    });

    // Gross: 3000.00 + 450.00 = 3450.00
    expect(result.grossSubtotalMinor).toBe(345000);
    // Line discount: 300.00
    expect(result.totalLineDiscountMinor).toBe(30000);
    // Invoice discount: 150.00
    expect(result.invoiceDiscountMinor).toBe(15000);
    // Net before tax: 3450 - 300 - 150 = 3000.00
    expect(result.netSubtotalMinor).toBe(300000);
    // Tax 18% of 3000.00 = 540.00
    expect(result.taxTotalMinor).toBe(54000);
    // Service charge 10% of net 3000.00 = 300.00
    expect(result.serviceChargeMinor).toBe(30000);
    // Grand total = 3000 + 540 + 300 = 3840.00
    expect(result.grandTotalMinor).toBe(384000);
  });

  it('extracts inclusive VAT accurately without drifting total', () => {
    const result = calculateSaleTotals({
      lines: [
        {
          lineId: 'inc1',
          unitPriceMinor: 118000, // LKR 1,180.00 VAT-inclusive
          quantityDecimal: '1',
          tax: { rateBps: 1800, isInclusive: true },
        },
      ],
    });
    expect(result.taxTotalMinor).toBe(18000);
    expect(result.netSubtotalMinor).toBe(100000);
    expect(result.grandTotalMinor).toBe(118000);
  });

  it('supports fractional weighted quantities and cash rounding', () => {
    const result = calculateSaleTotals({
      lines: [
        {
          lineId: 'w1',
          unitPriceMinor: 87500, // LKR 875.00 per kg
          quantityDecimal: '0.355', // 355g -> 310.625 -> 310.63
        },
      ],
      cashRoundingUnitMinor: 100, // nearest LKR 1.00
    });
    expect(result.rawGrandTotalMinor).toBe(31063);
    expect(result.grandTotalMinor).toBe(31100);
    expect(result.roundingAdjustmentMinor).toBe(37);
  });

  it('allocates odd discounts across lines with exact remainder preservation', () => {
    const parts = allocateProportionally(100n, [1n, 1n, 1n]);
    expect(parts).toEqual([34n, 33n, 33n]);
    expect(parts.reduce((a, b) => a + b, 0n)).toBe(100n);
  });

  it('calculates weighted average inventory cost and cash change accurately', () => {
    const avg = calculateWeightedAverageCostMinor({
      existingQtyDecimal: '10',
      existingAvgCostMinor: 10000, // LKR 100
      receivedQtyDecimal: '10',
      receivedUnitCostMinor: 15000, // LKR 150
    });
    expect(avg).toBe(12500);
    expect(calculateCashChangeMinor(500000, 384000)).toBe(116000);
    expect(calculateCashChangeMinor(100000, 384000)).toBe(0);
  });
});
