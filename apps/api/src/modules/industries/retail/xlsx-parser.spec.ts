import { deflateRawSync } from 'node:zlib';
import { parseXlsxBase64Rows } from './xlsx-parser';

function buildZipBase64(entries: Array<{ name: string; content: Buffer; method?: number }>): string {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const method = entry.method ?? 8;
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const compBuf = method === 8 ? deflateRawSync(entry.content) : entry.content;

    const lh = Buffer.alloc(30 + nameBuf.length);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(compBuf.length, 18);
    lh.writeUInt32LE(entry.content.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(lh, 30);

    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(compBuf.length, 20);
    cd.writeUInt32LE(entry.content.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    nameBuf.copy(cd, 46);

    localParts.push(lh, compBuf);
    cdParts.push(cd);
    offset += lh.length + compBuf.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]).toString('base64');
}

describe('OOXML Excel (.xlsx) Parser Adversarial & Security Suite', () => {
  it('parses a valid workbook with sharedStrings and XML entities cleanly', () => {
    const ss = `<?xml version="1.0"?><sst><si><t>name</t></si><si><t>sku</t></si><si><t>Tea &amp; Spice</t></si><si><t>TEA-1</t></si></sst>`;
    const sh = `<?xml version="1.0"?><worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="s"><v>3</v></c></row></sheetData></worksheet>`;
    const b64 = buildZipBase64([
      { name: 'xl/sharedStrings.xml', content: Buffer.from(ss, 'utf8') },
      { name: 'xl/worksheets/sheet1.xml', content: Buffer.from(sh, 'utf8') },
    ]);
    const parsed = parseXlsxBase64Rows(b64);
    expect(parsed.headers).toEqual(['name', 'sku']);
    expect(parsed.rows[0]).toEqual({ name: 'Tea & Spice', sku: 'TEA-1' });
  });

  it('rejects ZIP path traversal entries (../../etc/passwd)', () => {
    const b64 = buildZipBase64([
      { name: '../../etc/passwd', content: Buffer.from('root:x:0:0', 'utf8') },
      {
        name: 'xl/worksheets/sheet1.xml',
        content: Buffer.from('<worksheet><sheetData></sheetData></worksheet>', 'utf8'),
      },
    ]);
    expect(() => parseXlsxBase64Rows(b64)).toThrow(/Unsafe archive entry path/);
  });

  it('rejects XML external entity (XXE) DOCTYPE/ENTITY declarations', () => {
    const xxeSheet = `<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>&xxe;</t></is></c></row></sheetData></worksheet>`;
    const b64 = buildZipBase64([
      { name: 'xl/worksheets/sheet1.xml', content: Buffer.from(xxeSheet, 'utf8') },
    ]);
    expect(() => parseXlsxBase64Rows(b64)).toThrow(/prohibited/);
  });

  it('rejects zip-bomb excessive compression ratios (>100x)', () => {
    // 500 KB of repetitive spaces compresses down to ~500 bytes (>500x ratio!)
    const repetitive = `<worksheet><sheetData>${' '.repeat(500_000)}</sheetData></worksheet>`;
    const b64 = buildZipBase64([
      { name: 'xl/worksheets/sheet1.xml', content: Buffer.from(repetitive, 'utf8') },
    ]);
    expect(() => parseXlsxBase64Rows(b64)).toThrow(/Excessive compression ratio/);
  });

  it('rejects oversized files (>5MB) before decompression', () => {
    const huge = Buffer.alloc(5 * 1024 * 1024 + 100, 65).toString('base64');
    expect(() => parseXlsxBase64Rows(huge)).toThrow(/under 5 MB/);
  });

  it('rejects malformed archives, missing sheet1.xml, and unsupported compression methods', () => {
    expect(() => parseXlsxBase64Rows(Buffer.from('not-a-zip').toString('base64'))).toThrow(
      /not a valid Excel/,
    );
    const noSheet = buildZipBase64([{ name: 'docProps/app.xml', content: Buffer.from('<a/>') }]);
    expect(() => parseXlsxBase64Rows(noSheet)).toThrow(/sheet1\.xml/);

    const badMethod = buildZipBase64([
      {
        name: 'xl/worksheets/sheet1.xml',
        content: Buffer.from('<worksheet><sheetData/></worksheet>'),
        method: 99,
      },
    ]);
    expect(() => parseXlsxBase64Rows(badMethod)).toThrow(/Unsupported ZIP compression/);
  });
});
