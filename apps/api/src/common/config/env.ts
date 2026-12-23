import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

let envLoaded = false;
function loadDotEnvIfPresent(): void {
  if (envLoaded) return;
  envLoaded = true;
  if (typeof process.loadEnvFile !== 'function') return;
  for (const candidate of [
    resolve(process.cwd(), '.env'),
    resolve(process.cwd(), '../../.env'),
  ]) {
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      break;
    }
  }
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  APP_VERSION: z.string().default('0.1.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  POS_WEB_ORIGIN: z.string().default('http://localhost:5173'),
  SUPER_ADMIN_ORIGIN: z.string().default('http://localhost:5174'),
  DEMO_PORTAL_ORIGIN: z.string().default('http://localhost:5175'),
  ALLOWED_ROOT_DOMAIN: z.string().default('nexorapos.lk'),
  CONTROL_DATABASE_URL: z.string().default(''),
  DEFAULT_TENANT_DATABASE_URL: z.string().default(''),
  DEMO_TENANT_DATABASE_URL: z.string().default(''),
  TENANT_POOL_MAX_CACHED_CLIENTS: z.coerce.number().int().min(1).max(200).default(25),
  TENANT_POOL_CONNECTIONS_PER_TENANT: z.coerce.number().int().min(1).max(20).default(5),
  TENANT_POOL_IDLE_TTL_MS: z.coerce.number().int().min(30_000).default(300_000),
  SESSION_SECRET: z.string().default('dev-only-insecure-session-secret-replace-in-prod-000000000000'),
  CSRF_SECRET: z.string().default('dev-only-insecure-csrf-secret-replace-in-prod-000000000000000'),
  CREDENTIALS_ENCRYPTION_KEY: z
    .string()
    .default('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(72).default(12),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  COOKIE_DOMAIN: z.string().optional(),
  AUTH_LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(3).max(20).default(5),
  AUTH_LOGIN_LOCKOUT_MINUTES: z.coerce.number().int().min(1).max(120).default(15),
  THROTTLE_TTL_SECONDS: z.coerce.number().int().min(10).default(60),
  THROTTLE_LIMIT: z.coerce.number().int().min(10).default(120),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (cachedEnv) return cachedEnv;
  loadDotEnvIfPresent();
  const parsed = envSchema.parse(process.env);
  if (parsed.NODE_ENV === 'production') {
    if (
      parsed.SESSION_SECRET.includes('dev-only') ||
      parsed.CSRF_SECRET.includes('dev-only') ||
      parsed.CREDENTIALS_ENCRYPTION_KEY.startsWith('0123456789abcdef')
    ) {
      throw new Error('Refusing to start in production with placeholder cryptographic secrets');
    }
  }
  cachedEnv = parsed;
  return parsed;
}
