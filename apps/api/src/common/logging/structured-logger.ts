import { LoggerService } from '@nestjs/common';

const REDACTED_KEYS = new Set([
  'password',
  'passwordhash',
  'pin',
  'cashierpin',
  'token',
  'tokenhash',
  'cookie',
  'authorization',
  'totpsecret',
  'cardnumber',
  'cvv',
  'encrypteddburi',
  'diagnosis',
  'clinicalnotes',
  'allergies',
  'nic',
]);

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveData(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (REDACTED_KEYS.has(key.toLowerCase())) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = redactSensitiveData(val, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export class StructuredLogger implements LoggerService {
  private write(level: string, message: unknown, context?: string, meta?: unknown): void {
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      context: context ?? 'Application',
      message: typeof message === 'string' ? message : redactSensitiveData(message),
      ...(meta !== undefined ? { meta: redactSensitiveData(meta) } : {}),
    };
    const serialized = `${JSON.stringify(entry)}\n`;
    if (level === 'error') {
      process.stderr.write(serialized);
    } else {
      process.stdout.write(serialized);
    }
  }

  log(message: unknown, context?: string): void {
    this.write('info', message, context);
  }

  error(message: unknown, trace?: string, context?: string): void {
    this.write('error', message, context, trace ? { trace } : undefined);
  }

  warn(message: unknown, context?: string): void {
    this.write('warn', message, context);
  }

  debug(message: unknown, context?: string): void {
    if (process.env['NODE_ENV'] !== 'production') {
      this.write('debug', message, context);
    }
  }

  verbose(message: unknown, context?: string): void {
    if (process.env['NODE_ENV'] === 'development') {
      this.write('verbose', message, context);
    }
  }
}
