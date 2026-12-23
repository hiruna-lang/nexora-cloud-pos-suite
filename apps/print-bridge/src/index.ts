import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createConnection } from 'node:net';
import type { LocalPrintBridgeJob } from '@nexora/printing';

// Standard ESC/POS command byte sequences
const ESC_INIT = Buffer.from([0x1b, 0x40]);
const ESC_CUT_PARTIAL = Buffer.from([0x1d, 0x56, 0x42, 0x00]);
const ESC_CASH_DRAWER_KICK = Buffer.from([0x1b, 0x70, 0x00, 0x19, 0xfa]);

/** Convert safe printable receipt HTML into stripped plain lines for ESC/POS thermal buffers. */
export function stripHtmlToLines(html: string): string[] {
  const withoutStyle = html.replace(/<style[\s\S]*?<\/style>/gi, '');
  const withBreaks = withoutStyle
    .replace(/<\/?(?:div|p|tr|br|hr|h[1-6])[^>]*>/gi, '\n')
    .replace(/<\/t[dh]>/gi, '  ');
  const stripped = withBreaks
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
  return stripped
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/** Build deterministic ESC/POS binary buffer from a LocalPrintBridgeJob. */
export function buildEscPosBuffer(job: LocalPrintBridgeJob): Buffer {
  const chunks: Buffer[] = [ESC_INIT];
  const lines = stripHtmlToLines(job.htmlContent);
  const textBody = `${lines.join('\n')}\n\n\n`;
  chunks.push(Buffer.from(textBody, 'utf8'));
  if (job.openCashDrawer) {
    chunks.push(ESC_CASH_DRAWER_KICK);
  }
  chunks.push(ESC_CUT_PARTIAL);
  const singleCopy = Buffer.concat(chunks);
  const copies = Math.max(1, Math.min(5, job.copies || 1));
  return Buffer.concat(Array.from({ length: copies }, () => singleCopy));
}

/** Transmit raw ESC/POS buffer to a LAN thermal printer (TCP 9100 on client's private LAN). */
export function sendToTcpThermalPrinter(
  host: string,
  port: number,
  buffer: Buffer,
  timeoutMs = 5000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host, port, timeout: timeoutMs }, () => {
      socket.write(buffer, (err) => {
        if (err) {
          socket.destroy();
          reject(err);
          return;
        }
        socket.end(() => resolve());
      });
    });
    socket.on('timeout', () => {
      socket.destroy();
      reject(new Error(`Thermal printer ${host}:${port} timed out after ${timeoutMs}ms`));
    });
    socket.on('error', (err) => {
      socket.destroy();
      reject(err);
    });
  });
}

function setCorsHeaders(req: IncomingMessage, res: ServerResponse): void {
  const origin = req.headers.origin;
  if (
    origin &&
    (origin.startsWith('http://localhost:') ||
      origin.startsWith('https://') && origin.endsWith('.nexorapos.lk'))
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
}

/**
 * Starts the local loopback-only HTTP print bridge bound strictly to 127.0.0.1.
 * The cloud API never connects directly into client LANs; the cashier browser posts
 * verified print jobs here.
 */
export function startLocalPrintBridge(port = Number(process.env['PRINT_BRIDGE_PORT'] ?? '9100')) {
  const server = createServer((req, res) => {
    setCorsHeaders(req, res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ok',
          service: 'nexora-local-print-bridge',
          bind: '127.0.0.1',
          port,
          supports: ['ESCPOS_UTF8', 'HTML_RASTER'],
        }),
      );
      return;
    }

    if (req.method === 'POST' && req.url === '/print') {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', async () => {
        try {
          const payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) as LocalPrintBridgeJob & {
            tcpHost?: string;
            tcpPort?: number;
            dryRun?: boolean;
          };
          if (!payload.jobId || !payload.htmlContent) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'Missing jobId or htmlContent' }));
            return;
          }

          const escPosBuffer = buildEscPosBuffer(payload);
          if (payload.tcpHost && !payload.dryRun) {
            await sendToTcpThermalPrinter(payload.tcpHost, payload.tcpPort ?? 9100, escPosBuffer);
          }

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              ok: true,
              jobId: payload.jobId,
              renderMode: payload.renderMode,
              bytesEncoded: escPosBuffer.length,
              dispatchedToHardware: Boolean(payload.tcpHost && !payload.dryRun),
            }),
          );
        } catch (err) {
          res.writeHead(502, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              ok: false,
              error: err instanceof Error ? err.message : 'Print dispatch failed',
            }),
          );
        }
      });
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: 'Not found' }));
  });

  // Strictly loopback 127.0.0.1 — never expose to LAN or external interfaces
  server.listen(port, '127.0.0.1', () => {
    process.stdout.write(`[nexora-print-bridge] Listening on http://127.0.0.1:${port}\n`);
  });
  return server;
}

if (require.main === module) {
  startLocalPrintBridge();
}
