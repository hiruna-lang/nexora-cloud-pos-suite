import { BadRequestException } from '@nestjs/common';
import { inflateRawSync } from 'node:zlib';

const MAX_XLSX_BASE64_CHARS = 7 * 1024 * 1024;
const MAX_XLSX_BYTES = 5 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 200;
const MAX_XML_ENTRY_BYTES = 8 * 1024 * 1024;
const MAX_COMPRESSION_RATIO = 100;
const MAX_IMPORT_ROWS = 10_000;
const MAX_IMPORT_COLS = 64;

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)));
}

function colLettersToIndex(letters: string): number {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function assertSafeEntryPath(entryName: string): void {
  if (
    entryName.includes('..') ||
    entryName.startsWith('/') ||
    entryName.startsWith('\\') ||
    /^[a-zA-Z]:/.test(entryName) ||
    entryName.includes('\0')
  ) {
    throw new BadRequestException({
      code: 'XLSX_ZIP_TRAVERSAL_BLOCKED',
      message: 'Unsafe archive entry path detected in uploaded spreadsheet',
    });
  }
}

function assertSafeXmlContent(xml: string): void {
  if (/<!DOCTYPE\b/i.test(xml) || /<!ENTITY\b/i.test(xml)) {
    throw new BadRequestException({
      code: 'XLSX_UNSAFE_XML',
      message: 'External XML DTD/ENTITY declarations are prohibited in spreadsheet imports',
    });
  }
}

/**
 * Extracts required OOXML entries from a ZIP buffer via the End-of-Central-Directory (EOCD).
 * Enforces strict bounds against path traversal, excessive entry counts, zip bombs
 * (decompression ratio & output cap), and unsupported compression algorithms.
 */
function unzipEntries(buf: Buffer): Map<string, Buffer> {
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) {
    throw new BadRequestException({
      code: 'INVALID_XLSX_ARCHIVE',
      message: 'Uploaded file is not a valid Excel (.xlsx) workbook',
    });
  }

  let eocdOffset = -1;
  const minPos = Math.max(0, buf.length - 65557);
  for (let pos = buf.length - 22; pos >= minPos; pos--) {
    if (buf.readUInt32LE(pos) === 0x06054b50) {
      eocdOffset = pos;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new BadRequestException({
      code: 'INVALID_XLSX_EOCD',
      message: 'Malformed Excel (.xlsx) central directory',
    });
  }

  const entryCount = buf.readUInt16LE(eocdOffset + 10);
  if (entryCount === 0 || entryCount > MAX_ZIP_ENTRIES) {
    throw new BadRequestException({
      code: 'XLSX_ENTRY_COUNT_EXCEEDED',
      message: `Workbook entry count (${entryCount}) exceeds safe import bounds`,
    });
  }

  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  if (cdOffset >= buf.length) {
    throw new BadRequestException({
      code: 'INVALID_XLSX_CD_OFFSET',
      message: 'Corrupted central directory offset in workbook',
    });
  }

  const entries = new Map<string, Buffer>();
  let cursor = cdOffset;

  for (let i = 0; i < entryCount; i++) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new BadRequestException({
        code: 'CORRUPTED_XLSX_CENTRAL_DIRECTORY',
        message: 'Corrupted workbook directory header',
      });
    }

    const compression = buf.readUInt16LE(cursor + 10);
    const compSize = buf.readUInt32LE(cursor + 20);
    const uncompSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localOffset = buf.readUInt32LE(cursor + 42);

    if (cursor + 46 + nameLen > buf.length) {
      throw new BadRequestException({
        code: 'CORRUPTED_XLSX_ENTRY_NAME',
        message: 'Truncated archive entry name',
      });
    }
    const name = buf.toString('utf8', cursor + 46, cursor + 46 + nameLen);
    assertSafeEntryPath(name);
    cursor += 46 + nameLen + extraLen + commentLen;

    if (name === 'xl/sharedStrings.xml' || name === 'xl/worksheets/sheet1.xml') {
      if (uncompSize > MAX_XML_ENTRY_BYTES) {
        throw new BadRequestException({
          code: 'XLSX_SHEET_TOO_LARGE',
          message: 'Worksheet exceeds maximum permitted decompressed size',
        });
      }
      if (compression !== 0 && compression !== 8) {
        throw new BadRequestException({
          code: 'XLSX_UNSUPPORTED_COMPRESSION',
          message: `Unsupported ZIP compression method (${compression})`,
        });
      }
      if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) {
        throw new BadRequestException({
          code: 'CORRUPTED_XLSX_LOCAL_HEADER',
          message: 'Invalid local entry header inside workbook',
        });
      }

      const lNameLen = buf.readUInt16LE(localOffset + 26);
      const lExtraLen = buf.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      if (dataStart + compSize > buf.length) {
        throw new BadRequestException({
          code: 'TRUNCATED_XLSX_ENTRY',
          message: 'Truncated compressed stream inside workbook',
        });
      }

      const rawSlice = buf.subarray(dataStart, dataStart + compSize);
      let content: Buffer;
      try {
        content =
          compression === 0
            ? Buffer.from(rawSlice)
            : inflateRawSync(rawSlice, { maxOutputLength: MAX_XML_ENTRY_BYTES });
      } catch {
        throw new BadRequestException({
          code: 'XLSX_DECOMPRESSION_FAILED',
          message: 'Failed to decompress workbook entry safely within size limits',
        });
      }

      if (compSize > 0 && content.length / compSize > MAX_COMPRESSION_RATIO && content.length > 65536) {
        throw new BadRequestException({
          code: 'XLSX_ZIP_BOMB_REJECTED',
          message: 'Excessive compression ratio detected in uploaded workbook',
        });
      }
      entries.set(name, content);
    }
  }

  return entries;
}

/**
 * Parses an Excel `.xlsx` workbook (base64 encoded) into `{ headers, rows }` matching our CSV importer.
 */
export function parseXlsxBase64Rows(base64Input: string): {
  headers: string[];
  rows: Array<Record<string, string>>;
} {
  const cleanB64 = base64Input.replace(/^data:[^;]+;base64,/, '').trim();
  if (cleanB64.length === 0 || cleanB64.length > MAX_XLSX_BASE64_CHARS) {
    throw new BadRequestException({
      code: 'XLSX_SIZE_INVALID',
      message: 'Excel workbook must be non-empty and under 5 MB',
    });
  }

  const buf = Buffer.from(cleanB64, 'base64');
  if (buf.length === 0 || buf.length > MAX_XLSX_BYTES) {
    throw new BadRequestException({
      code: 'XLSX_SIZE_INVALID',
      message: 'Excel workbook must be non-empty and under 5 MB',
    });
  }

  const entries = unzipEntries(buf);
  const sheetBuf = entries.get('xl/worksheets/sheet1.xml');
  if (!sheetBuf) {
    throw new BadRequestException({
      code: 'XLSX_MISSING_SHEET1',
      message: 'Excel workbook does not contain xl/worksheets/sheet1.xml',
    });
  }

  const sharedStrings: string[] = [];
  const ssBuf = entries.get('xl/sharedStrings.xml');
  if (ssBuf) {
    const ssXml = ssBuf.toString('utf8');
    assertSafeXmlContent(ssXml);
    const siMatches = ssXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g);
    for (const m of siMatches) {
      const tParts = Array.from(m[1]!.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)).map((t) =>
        decodeXmlEntities(t[1] ?? ''),
      );
      sharedStrings.push(tParts.join(''));
    }
  }

  const sheetXml = sheetBuf.toString('utf8');
  assertSafeXmlContent(sheetXml);
  if (!/<worksheet\b/i.test(sheetXml) || !/<sheetData\b/i.test(sheetXml)) {
    throw new BadRequestException({
      code: 'XLSX_MALFORMED_WORKSHEET',
      message: 'Unsupported or malformed Excel worksheet XML structure',
    });
  }

  const grid: string[][] = [];
  const rowMatches = sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g);
  for (const rm of rowMatches) {
    if (grid.length >= MAX_IMPORT_ROWS + 1) {
      throw new BadRequestException({
        code: 'XLSX_ROW_LIMIT_EXCEEDED',
        message: `Import exceeds maximum supported row limit (${MAX_IMPORT_ROWS})`,
      });
    }
    const rowArr: string[] = [];
    const cellMatches = rm[1]!.matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g);
    let fallbackCol = 0;
    for (const cm of cellMatches) {
      const attrs = cm[1] ?? '';
      const inner = cm[2] ?? '';
      const refMatch = /r="([A-Z]+)\d+"/.exec(attrs);
      const colIdx = refMatch?.[1] ? colLettersToIndex(refMatch[1]) : fallbackCol;
      if (colIdx < 0 || colIdx >= MAX_IMPORT_COLS) continue;
      fallbackCol = colIdx + 1;
      const typeMatch = /t="([^"]+)"/.exec(attrs);
      const cellType = typeMatch?.[1] ?? 'n';

      let val = '';
      if (cellType === 'inlineStr') {
        const tParts = Array.from(inner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)).map((t) =>
          decodeXmlEntities(t[1] ?? ''),
        );
        val = tParts.join('');
      } else {
        const vMatch = /<v>([\s\S]*?)<\/v>/.exec(inner);
        const rawVal = vMatch?.[1] ?? '';
        val = cellType === 's' ? (sharedStrings[Number(rawVal)] ?? '') : decodeXmlEntities(rawVal);
      }
      rowArr[colIdx] = val.trim();
    }
    if (rowArr.some((c) => c && c.length > 0)) {
      grid.push(rowArr);
    }
  }

  if (grid.length < 2) {
    throw new BadRequestException({
      code: 'XLSX_EMPTY',
      message: 'Excel sheet must contain a header row and at least one product data row',
    });
  }

  const headers = grid[0]!.map((h) => (h ?? '').trim());
  const rows = grid.slice(1).map((vals) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = (vals[idx] ?? '').trim();
    });
    return obj;
  });

  return { headers, rows };
}
