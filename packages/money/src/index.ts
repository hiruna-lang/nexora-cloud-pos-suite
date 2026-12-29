/**
 * @nexora/money — Authoritative Minor-Unit & Exact-Decimal Financial Engine
 *
 * Uses integer minor units (e.g., LKR cents: 100 === LKR 1.00) and BigInt
 * intermediate scaling (10_000 scale for quantities and basis points) so
 * IEEE-754 floating-point drift never affects invoices, tax, discounts,
 * cash change, refunds, or weighted-average COGS.
 */

export const QUANTITY_SCALE = 10_000n; // 4 decimal places for fractional quantities (kg, L, m)
export const BPS_DENOMINATOR = 10_000n; // 100.00% = 10_000 basis points

export type RoundingMode = 'HALF_UP' | 'HALF_EVEN';

export type DiscountSpec =
  | { type: 'NONE' }
  | { type: 'FIXED_MINOR'; amountMinor: number }
  | { type: 'PERCENT_BPS'; rateBps: number };

export interface TaxSpec {
  rateBps: number; // e.g., 1800 = 18.00%
  isInclusive: boolean;
}

export interface SaleLineInput {
  lineId: string;
  unitPriceMinor: number; // Integer minor units (cents)
  quantityDecimal: string; // Exact decimal string up to 4 fractional digits, e.g., "2", "0.7500"
  discount?: DiscountSpec;
  tax?: TaxSpec;
}

export interface ComputedSaleLine {
  lineId: string;
  quantityScaled: string; // Scaled integer as string (qty * 10000)
  unitPriceMinor: number;
  grossMinor: number;
  lineDiscountMinor: number;
  allocatedInvoiceDiscountMinor: number;
  netBeforeTaxMinor: number;
  taxMinor: number;
  lineTotalMinor: number;
}

export interface SaleTotalsInput {
  lines: SaleLineInput[];
  invoiceDiscount?: DiscountSpec;
  serviceChargeBps?: number; // e.g., 1000 = 10.00% restaurant service charge
  cashRoundingUnitMinor?: number; // e.g., 100 for nearest LKR 1.00, 0 or undefined for exact cents
}

export interface ComputedSaleTotals {
  lines: ComputedSaleLine[];
  grossSubtotalMinor: number;
  totalLineDiscountMinor: number;
  invoiceDiscountMinor: number;
  totalDiscountMinor: number;
  netSubtotalMinor: number;
  serviceChargeMinor: number;
  taxTotalMinor: number;
  rawGrandTotalMinor: number;
  roundingAdjustmentMinor: number;
  grandTotalMinor: number;
}

/** Assert value is a safe integer minor-unit amount. */
export function assertSafeMinor(value: number, label = 'amountMinor'): bigint {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} must be a safe integer in minor units, received: ${value}`);
  }
  return BigInt(value);
}

/** Convert a BigInt back to a safe JS integer. */
export function toSafeNumber(value: bigint, label = 'result'): number {
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  const min = BigInt(Number.MIN_SAFE_INTEGER);
  if (value > max || value < min) {
    throw new RangeError(`${label} exceeds safe integer bounds: ${value.toString()}`);
  }
  return Number(value);
}

/**
 * Parse a decimal string (e.g. "1250.50") into integer minor units (e.g. 125050 for 2 minor digits)
 * without ever passing through float arithmetic.
 */
export function parseMajorToMinor(decimalStr: string, minorDigits = 2): number {
  const trimmed = decimalStr.trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid monetary decimal string: "${decimalStr}"`);
  }
  const sign = match[1] === '-' ? -1n : 1n;
  const wholePart = match[2] ?? '0';
  const fracPart = match[3] ?? '';
  if (fracPart.length > minorDigits) {
    throw new Error(
      `Monetary value "${decimalStr}" exceeds ${minorDigits} minor decimal digits`,
    );
  }
  const paddedFrac = fracPart.padEnd(minorDigits, '0');
  const scale = 10n ** BigInt(minorDigits);
  const minor = sign * (BigInt(wholePart) * scale + BigInt(paddedFrac || '0'));
  return toSafeNumber(minor, 'parseMajorToMinor');
}

/** Format integer minor units into exact decimal major string (e.g. 125050 -> "1250.50"). */
export function formatMinorToDecimal(amountMinor: number, minorDigits = 2): string {
  const value = assertSafeMinor(amountMinor, 'amountMinor');
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const scale = 10n ** BigInt(minorDigits);
  const whole = abs / scale;
  const frac = abs % scale;
  const prefix = negative ? '-' : '';
  if (minorDigits === 0) {
    return `${prefix}${whole.toString()}`;
  }
  return `${prefix}${whole.toString()}.${frac.toString().padStart(minorDigits, '0')}`;
}

/** Format LKR (or any ISO currency) for display with grouping commas, e.g., "LKR 1,250.50". */
export function formatCurrencyMinor(
  amountMinor: number,
  currencyCode = 'LKR',
  minorDigits = 2,
): string {
  const raw = formatMinorToDecimal(amountMinor, minorDigits);
  const negative = raw.startsWith('-');
  const unsigned = negative ? raw.slice(1) : raw;
  const [wholePart = '0', fracPart] = unsigned.split('.');
  const grouped = wholePart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const signed = negative ? `-${grouped}` : grouped;
  return fracPart !== undefined
    ? `${currencyCode} ${signed}.${fracPart}`
    : `${currencyCode} ${signed}`;
}

/**
 * Parse an exact decimal quantity string into scaled BigInt (scale = 10_000, i.e., 4 decimals).
 */
export function parseQuantityScaled(quantityDecimal: string): bigint {
  const trimmed = quantityDecimal.trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid quantity string: "${quantityDecimal}"`);
  }
  const sign = match[1] === '-' ? -1n : 1n;
  const whole = match[2] ?? '0';
  const frac = match[3] ?? '';
  if (frac.length > 4) {
    throw new Error(`Quantity "${quantityDecimal}" exceeds 4 decimal places`);
  }
  const padded = frac.padEnd(4, '0');
  return sign * (BigInt(whole) * QUANTITY_SCALE + BigInt(padded));
}

export function formatQuantityScaled(scaled: bigint): string {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const whole = abs / QUANTITY_SCALE;
  const frac = (abs % QUANTITY_SCALE).toString().padStart(4, '0').replace(/0+$/, '');
  const prefix = negative ? '-' : '';
  return frac.length > 0 ? `${prefix}${whole.toString()}.${frac}` : `${prefix}${whole.toString()}`;
}

/** Multiplies two quantities, e.g. boxes by pieces per box, rounded half up to 4 decimals. */
export function multiplyQuantity(a: string, b: string): string {
  return formatQuantityScaled(
    divideRound(parseQuantityScaled(a) * parseQuantityScaled(b), QUANTITY_SCALE, 'HALF_UP'),
  );
}

/** Exact integer division with deterministic HALF_UP or HALF_EVEN rounding. */
export function divideRound(
  numerator: bigint,
  denominator: bigint,
  mode: RoundingMode = 'HALF_UP',
): bigint {
  if (denominator <= 0n) {
    throw new RangeError('Denominator must be positive');
  }
  const negative = numerator < 0n;
  const absNum = negative ? -numerator : numerator;
  const quotient = absNum / denominator;
  const remainder = absNum % denominator;
  const twiceRem = remainder * 2n;

  let rounded = quotient;
  if (twiceRem > denominator) {
    rounded = quotient + 1n;
  } else if (twiceRem === denominator) {
    if (mode === 'HALF_UP') {
      rounded = quotient + 1n;
    } else if (quotient % 2n !== 0n) {
      rounded = quotient + 1n;
    }
  }
  return negative ? -rounded : rounded;
}

/** Multiply a minor-unit price by a scaled quantity (4 decimals), rounded HALF_UP. */
export function multiplyMinorByQuantity(unitPriceMinor: number, quantityDecimal: string): bigint {
  const unit = assertSafeMinor(unitPriceMinor, 'unitPriceMinor');
  const qty = parseQuantityScaled(quantityDecimal);
  return divideRound(unit * qty, QUANTITY_SCALE, 'HALF_UP');
}

/** Calculate basis-point percentage of a minor amount (e.g., 1000 bps = 10.00%). */
export function applyBps(amountMinor: bigint, rateBps: number): bigint {
  if (!Number.isSafeInteger(rateBps) || rateBps < 0) {
    throw new RangeError(`rateBps must be a non-negative integer, received: ${rateBps}`);
  }
  return divideRound(amountMinor * BigInt(rateBps), BPS_DENOMINATOR, 'HALF_UP');
}

/** Extract inclusive tax from a tax-inclusive gross amount: tax = gross * rate / (10000 + rate). */
export function extractInclusiveTax(grossMinor: bigint, rateBps: number): bigint {
  if (!Number.isSafeInteger(rateBps) || rateBps < 0) {
    throw new RangeError(`rateBps must be a non-negative integer, received: ${rateBps}`);
  }
  if (rateBps === 0 || grossMinor === 0n) return 0n;
  const rate = BigInt(rateBps);
  return divideRound(grossMinor * rate, BPS_DENOMINATOR + rate, 'HALF_UP');
}

function computeDiscount(baseAmount: bigint, discount?: DiscountSpec): bigint {
  if (!discount || discount.type === 'NONE' || baseAmount <= 0n) {
    return 0n;
  }
  if (discount.type === 'FIXED_MINOR') {
    const fixed = assertSafeMinor(discount.amountMinor, 'discount.amountMinor');
    if (fixed < 0n) throw new RangeError('Discount amount cannot be negative');
    return fixed > baseAmount ? baseAmount : fixed;
  }
  if (discount.rateBps > 10_000) {
    throw new RangeError('Discount percentage cannot exceed 100% (10000 bps)');
  }
  const pct = applyBps(baseAmount, discount.rateBps);
  return pct > baseAmount ? baseAmount : pct;
}

/**
 * Proportionally allocate a total minor amount across weighted buckets using
 * largest-remainder allocation so the allocated parts sum EXACTLY to totalMinor.
 */
export function allocateProportionally(totalMinor: bigint, weights: bigint[]): bigint[] {
  if (weights.length === 0) return [];
  const totalWeight = weights.reduce((acc, w) => acc + w, 0n);
  if (totalMinor === 0n || totalWeight === 0n) {
    return weights.map(() => 0n);
  }
  const sign = totalMinor < 0n ? -1n : 1n;
  const absTotal = totalMinor < 0n ? -totalMinor : totalMinor;

  const floors: bigint[] = [];
  const remainders: { idx: number; rem: bigint }[] = [];
  let sumFloors = 0n;

  for (let i = 0; i < weights.length; i++) {
    const w = weights[i] ?? 0n;
    const product = absTotal * w;
    const fl = product / totalWeight;
    const rem = product % totalWeight;
    floors.push(fl);
    remainders.push({ idx: i, rem });
    sumFloors += fl;
  }

  let leftover = absTotal - sumFloors;
  remainders.sort((a, b) => (b.rem > a.rem ? 1 : b.rem < a.rem ? -1 : a.idx - b.idx));

  for (let i = 0; i < remainders.length && leftover > 0n; i++) {
    const entry = remainders[i];
    if (entry) {
      floors[entry.idx] = (floors[entry.idx] ?? 0n) + 1n;
      leftover -= 1n;
    }
  }

  return floors.map((f) => f * sign);
}

/**
 * Authoritative invoice/sale calculation engine used on both server (authoritative)
 * and client (live cart preview).
 *
 * Rules:
 * 1. Line gross = unitPriceMinor * quantity.
 * 2. Line discount applies first (capped at line gross).
 * 3. Invoice discount allocates proportionally across discounted line bases (exact remainder preservation).
 * 4. Tax applies per line after discounts (inclusive extracts tax; exclusive adds tax).
 * 5. Service charge (if configured, e.g., restaurant 10%) applies to post-discount net subtotal.
 * 6. Optional cash rounding unit rounds final grand total cleanly and records roundingAdjustmentMinor.
 */
export function calculateSaleTotals(input: SaleTotalsInput): ComputedSaleTotals {
  if (input.lines.length === 0) {
    return {
      lines: [],
      grossSubtotalMinor: 0,
      totalLineDiscountMinor: 0,
      invoiceDiscountMinor: 0,
      totalDiscountMinor: 0,
      netSubtotalMinor: 0,
      serviceChargeMinor: 0,
      taxTotalMinor: 0,
      rawGrandTotalMinor: 0,
      roundingAdjustmentMinor: 0,
      grandTotalMinor: 0,
    };
  }

  const prelim = input.lines.map((line) => {
    const qtyScaled = parseQuantityScaled(line.quantityDecimal);
    if (qtyScaled <= 0n) {
      throw new RangeError(`Line ${line.lineId} quantity must be positive`);
    }
    const unit = assertSafeMinor(line.unitPriceMinor, `line ${line.lineId} unitPriceMinor`);
    if (unit < 0n) {
      throw new RangeError(`Line ${line.lineId} unitPriceMinor cannot be negative`);
    }
    const gross = divideRound(unit * qtyScaled, QUANTITY_SCALE, 'HALF_UP');
    const lineDiscount = computeDiscount(gross, line.discount);
    const afterLineDiscount = gross - lineDiscount;
    return { line, qtyScaled, gross, lineDiscount, afterLineDiscount };
  });

  const baseSum = prelim.reduce((acc, p) => acc + p.afterLineDiscount, 0n);
  const invoiceDiscountTotal = computeDiscount(baseSum, input.invoiceDiscount);
  const allocatedInvDiscounts = allocateProportionally(
    invoiceDiscountTotal,
    prelim.map((p) => p.afterLineDiscount),
  );

  let grossSubtotal = 0n;
  let totalLineDiscount = 0n;
  let netSubtotal = 0n;
  let taxTotal = 0n;
  let linesGrandSum = 0n;

  const computedLines: ComputedSaleLine[] = prelim.map((p, index) => {
    const allocInvDisc = allocatedInvDiscounts[index] ?? 0n;
    const discountedBase = p.afterLineDiscount - allocInvDisc;
    const taxSpec = p.line.tax ?? { rateBps: 0, isInclusive: false };

    let netBeforeTax: bigint;
    let taxMinor: bigint;
    let lineTotal: bigint;

    if (taxSpec.isInclusive) {
      taxMinor = extractInclusiveTax(discountedBase, taxSpec.rateBps);
      netBeforeTax = discountedBase - taxMinor;
      lineTotal = discountedBase;
    } else {
      netBeforeTax = discountedBase;
      taxMinor = applyBps(netBeforeTax, taxSpec.rateBps);
      lineTotal = netBeforeTax + taxMinor;
    }

    grossSubtotal += p.gross;
    totalLineDiscount += p.lineDiscount;
    netSubtotal += netBeforeTax;
    taxTotal += taxMinor;
    linesGrandSum += lineTotal;

    return {
      lineId: p.line.lineId,
      quantityScaled: p.qtyScaled.toString(),
      unitPriceMinor: p.line.unitPriceMinor,
      grossMinor: toSafeNumber(p.gross, 'grossMinor'),
      lineDiscountMinor: toSafeNumber(p.lineDiscount, 'lineDiscountMinor'),
      allocatedInvoiceDiscountMinor: toSafeNumber(allocInvDisc, 'allocatedInvoiceDiscountMinor'),
      netBeforeTaxMinor: toSafeNumber(netBeforeTax, 'netBeforeTaxMinor'),
      taxMinor: toSafeNumber(taxMinor, 'taxMinor'),
      lineTotalMinor: toSafeNumber(lineTotal, 'lineTotalMinor'),
    };
  });

  const serviceCharge =
    input.serviceChargeBps && input.serviceChargeBps > 0
      ? applyBps(netSubtotal, input.serviceChargeBps)
      : 0n;

  const rawGrandTotal = linesGrandSum + serviceCharge;

  let grandTotal = rawGrandTotal;
  let roundingAdjustment = 0n;

  if (input.cashRoundingUnitMinor && input.cashRoundingUnitMinor > 1) {
    const unit = assertSafeMinor(input.cashRoundingUnitMinor, 'cashRoundingUnitMinor');
    grandTotal = divideRound(rawGrandTotal, unit, 'HALF_UP') * unit;
    roundingAdjustment = grandTotal - rawGrandTotal;
  }

  return {
    lines: computedLines,
    grossSubtotalMinor: toSafeNumber(grossSubtotal, 'grossSubtotalMinor'),
    totalLineDiscountMinor: toSafeNumber(totalLineDiscount, 'totalLineDiscountMinor'),
    invoiceDiscountMinor: toSafeNumber(invoiceDiscountTotal, 'invoiceDiscountMinor'),
    totalDiscountMinor: toSafeNumber(totalLineDiscount + invoiceDiscountTotal, 'totalDiscountMinor'),
    netSubtotalMinor: toSafeNumber(netSubtotal, 'netSubtotalMinor'),
    serviceChargeMinor: toSafeNumber(serviceCharge, 'serviceChargeMinor'),
    taxTotalMinor: toSafeNumber(taxTotal, 'taxTotalMinor'),
    rawGrandTotalMinor: toSafeNumber(rawGrandTotal, 'rawGrandTotalMinor'),
    roundingAdjustmentMinor: toSafeNumber(roundingAdjustment, 'roundingAdjustmentMinor'),
    grandTotalMinor: toSafeNumber(grandTotal, 'grandTotalMinor'),
  };
}

/**
 * Compute new weighted-average unit cost (minor units) after receiving new stock.
 */
export function calculateWeightedAverageCostMinor(params: {
  existingQtyDecimal: string;
  existingAvgCostMinor: number;
  receivedQtyDecimal: string;
  receivedUnitCostMinor: number;
}): number {
  const existingQty = parseQuantityScaled(params.existingQtyDecimal);
  const receivedQty = parseQuantityScaled(params.receivedQtyDecimal);
  if (receivedQty <= 0n) {
    throw new RangeError('receivedQtyDecimal must be positive');
  }
  const existingUnit = assertSafeMinor(params.existingAvgCostMinor, 'existingAvgCostMinor');
  const receivedUnit = assertSafeMinor(params.receivedUnitCostMinor, 'receivedUnitCostMinor');

  const safeExistingQty = existingQty > 0n ? existingQty : 0n;
  const totalQty = safeExistingQty + receivedQty;
  const totalValue = safeExistingQty * existingUnit + receivedQty * receivedUnit;
  return toSafeNumber(divideRound(totalValue, totalQty, 'HALF_UP'), 'weightedAvgCostMinor');
}

/** Calculate cash change tendered vs payable due (returns 0 if underpaid/partial). */
export function calculateCashChangeMinor(tenderedMinor: number, dueMinor: number): number {
  const tendered = assertSafeMinor(tenderedMinor, 'tenderedMinor');
  const due = assertSafeMinor(dueMinor, 'dueMinor');
  if (tendered <= due) return 0;
  return toSafeNumber(tendered - due, 'changeMinor');
}
