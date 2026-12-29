import { describe, expect, it } from 'vitest';
import { approvedPrinter, allowedBridgeOrigin, buildEscPosBuffer, stripHtmlToLines } from './index';

describe('@nexora/print-bridge ESC/POS encoder', () => {
  it('encodes thermal ESC/POS init, UTF-8 text, cash drawer kick, partial cut, and copies', () => {
    const buf = buildEscPosBuffer({
      jobId: 'job-1',
      printerProfileName: 'COUNTER_80MM',
      paperWidth: '80mm',
      renderMode: 'ESCPOS_UTF8',
      htmlContent: '<div>Ceylon Spice Kitchen</div><div>Chicken Kottu / චිකන් කොත්තු</div>',
      openCashDrawer: true,
      copies: 2,
    });

    // Starts with ESC @ (0x1b, 0x40)
    expect(buf[0]).toBe(0x1b);
    expect(buf[1]).toBe(0x40);
    // Contains UTF-8 Sinhala bytes
    expect(buf.toString('utf8')).toContain('චිකන් කොත්තු');
    // Contains cash drawer pulse (ESC p)
    expect(buf.includes(Buffer.from([0x1b, 0x70, 0x00, 0x19, 0xfa]))).toBe(true);
    // Contains partial cut (GS V B 0)
    expect(buf.includes(Buffer.from([0x1d, 0x56, 0x42, 0x00]))).toBe(true);
  });

  it('strips style blocks and escapes cleanly into thermal lines', () => {
    const lines = stripHtmlToLines('<style>body{color:#000}</style><div>A &amp; B</div><p>Total: LKR 1,000.00</p>');
    expect(lines).toEqual(['A & B', 'Total: LKR 1,000.00']);
  });
});

it('accepts only supported browser origins',()=>{
  expect(allowedBridgeOrigin('http://localhost:5173')).toBe(true);
  expect(allowedBridgeOrigin('https://shop.nexorapos.lk')).toBe(true);
  expect(allowedBridgeOrigin('https://shop.nexorapos.lk.example.org')).toBe(false);
  expect(allowedBridgeOrigin('http://localhost:9000')).toBe(false);
});
it('preserves English, Sinhala and Tamil text for encoding',()=>{
  const text='Receipt ???????? ?????';
  for (const paperWidth of ['58mm','80mm'] as const){
    const bytes=buildEscPosBuffer({jobId:'local',printerProfileName:'test',paperWidth,renderMode:'ESCPOS_UTF8',htmlContent:text,openCashDrawer:false,copies:1});
    expect(bytes.toString('utf8')).toContain(text);
  }
});

it('requires local authorization of each printer endpoint',()=>{
  expect(approvedPrinter('counter',9100,'')).toBe(false);
  expect(approvedPrinter('counter',9100,'counter:9100, kitchen:9100')).toBe(true);
  expect(approvedPrinter('counter',9101,'counter:9100')).toBe(false);
});
