import { describe, expect, it } from 'vitest';
import {
  escapeCsvCell,
  escapeHtml,
  formatSriLankaDate,
  isValidIsbn,
  normalizeSriLankaPhone,
  parseEmbeddedScaleBarcode,
} from './index';

describe('@nexora/utilities', () => {
  it('formats dates in DD/MM/YYYY using Asia/Colombo timezone', () => {
    // 2026-06-15T20:00:00Z is 2026-06-16 01:30:00 in Asia/Colombo (UTC+5:30)
    expect(formatSriLankaDate('2026-06-15T20:00:00Z')).toBe('16/06/2026');
  });

  it('validates ISBN-10 and ISBN-13 accurately', () => {
    expect(isValidIsbn('978-0-13-110362-7')).toBe(true);
    expect(isValidIsbn('0-306-40615-2')).toBe(true);
    expect(isValidIsbn('978-0-13-110362-8')).toBe(false);
  });

  it('parses valid EAN-13 weight-embedded barcodes', () => {
    // Prefix 20, PLU 12345, weight 00500g -> digits "201234500500"
    // Checksum calculation: positions 0..11 => (2+1+3+5+0+0) + 3*(0+2+4+0+5+0) = 11 + 33 = 44 -> check digit 6
    const parsed = parseEmbeddedScaleBarcode('2012345005006');
    expect(parsed).toEqual({ kind: 'WEIGHT', pluCode: '12345', weightGrams: 500 });
    expect(parseEmbeddedScaleBarcode('2012345005009')).toBeNull();
  });

  it('sanitizes HTML and CSV formula injection payloads', () => {
    expect(escapeHtml('<script>alert("x")</script>')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;',
    );
    expect(escapeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
  });

  it('normalizes Sri Lankan telephone numbers to +94 format', () => {
    expect(normalizeSriLankaPhone('077 123 4567')).toBe('+94771234567');
  });
});
