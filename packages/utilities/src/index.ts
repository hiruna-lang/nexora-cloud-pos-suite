/**
 * @nexora/utilities — Regional formatting, barcode/ISBN validators, CSV safety, and pure helpers.
 */

export function formatSriLankaDate(
  dateInput: Date | string,
  timeZone = 'Asia/Colombo',
): string {
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(date);
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
  return `${d}/${m}/${y}`;
}

export function formatSriLankaDateTime(
  dateInput: Date | string,
  use24Hour = true,
  timeZone = 'Asia/Colombo',
): string {
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  const datePart = formatSriLankaDate(date, timeZone);
  const timePart = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: !use24Hour,
  }).format(date);
  return `${datePart} ${timePart}`;
}

/** Validate ISBN-10 or ISBN-13 check digits (used by Bookshop POS). */
export function isValidIsbn(raw: string): boolean {
  const cleaned = raw.replace(/[-\s]/g, '').toUpperCase();
  if (/^\d{9}[\dX]$/.test(cleaned)) {
    let sum = 0;
    for (let i = 0; i < 10; i++) {
      const ch = cleaned[i];
      const digit = ch === 'X' ? 10 : Number(ch);
      sum += digit * (10 - i);
    }
    return sum % 11 === 0;
  }
  if (/^\d{13}$/.test(cleaned)) {
    let sum = 0;
    for (let i = 0; i < 13; i++) {
      const digit = Number(cleaned[i]);
      sum += digit * (i % 2 === 0 ? 1 : 3);
    }
    return sum % 10 === 0;
  }
  return false;
}

export interface ParsedEmbeddedBarcode {
  kind: 'WEIGHT' | 'PRICE';
  pluCode: string;
  weightGrams?: number;
  priceMinor?: number;
}

/**
 * Parse EAN-13 scale barcodes:
 * - Prefix "20" / "21": 5-digit PLU + 5-digit weight in grams + check digit
 * - Prefix "22" / "23": 5-digit PLU + 5-digit price in minor units (cents) + check digit
 */
export function parseEmbeddedScaleBarcode(barcode: string): ParsedEmbeddedBarcode | null {
  const clean = barcode.trim();
  if (!/^\d{13}$/.test(clean)) return null;
  // Validate EAN-13 checksum
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(clean[i]) * (i % 2 === 0 ? 1 : 3);
  }
  const expectedCheck = (10 - (sum % 10)) % 10;
  if (Number(clean[12]) !== expectedCheck) return null;

  const prefix = clean.slice(0, 2);
  const pluCode = clean.slice(2, 7);
  const valueDigits = Number(clean.slice(7, 12));

  if (prefix === '20' || prefix === '21') {
    return { kind: 'WEIGHT', pluCode, weightGrams: valueDigits };
  }
  if (prefix === '22' || prefix === '23') {
    return { kind: 'PRICE', pluCode, priceMinor: valueDigits };
  }
  return null;
}

/** Escape HTML special characters for safe receipt / printable document generation. */
export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Neutralise CSV spreadsheet formula injection (=, +, -, @, tab, CR) and quote properly. */
export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toCsv(headers: string[], rows: Array<Array<string | number | boolean | null | undefined>>): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return [headerLine, ...dataLines].join('\r\n');
}

/** Normalize a Sri Lankan phone number to E.164 (+94XXXXXXXXX). */
export function normalizeSriLankaPhone(raw: string): string {
  const digits = raw.replace(/[\s\-()]/g, '');
  if (digits.startsWith('+94')) return digits;
  if (digits.startsWith('94') && digits.length === 11) return `+${digits}`;
  if (digits.startsWith('0') && digits.length === 10) return `+94${digits.slice(1)}`;
  return digits;
}
