import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { getEnv } from './common/config/env';
import { StructuredLogger } from './common/logging/structured-logger';

// Load workspace .env automatically in local development when present
for (const candidate of [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')]) {
  if (existsSync(candidate) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(candidate);
    break;
  }
}

async function bootstrap(): Promise<void> {
  const env = getEnv();
  const logger = new StructuredLogger();

  const app = await NestFactory.create(AppModule, { logger });
  // Money columns are BigInt, which JSON cannot encode. Services that already convert are unaffected.
  app.getHttpAdapter().getInstance().set('json replacer', (_key: string, value: unknown) => {
    if (typeof value !== 'bigint') return value;
    return Number.isSafeInteger(Number(value)) ? Number(value) : value.toString();
  });
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();

  // Security headers via Helmet (strict CSP, X-Frame-Options, nosniff, HSTS)
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'", 'ws:', 'wss:'],
          frameAncestors: ["'none'"],
        },
      },
      frameguard: { action: 'deny' },
    }),
  );

  app.use(cookieParser());

  // Strict CORS allowlist
  const allowedOrigins = new Set([
    env.POS_WEB_ORIGIN,
    env.SUPER_ADMIN_ORIGIN,
    env.DEMO_PORTAL_ORIGIN,
  ]);
  const rootDomainSuffix = `.${env.ALLOWED_ROOT_DOMAIN.toLowerCase()}`;

  app.enableCors({
    credentials: true,
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      if (allowedOrigins.has(origin)) {
        callback(null, true);
        return;
      }
      try {
        const hostname = new URL(origin).hostname.toLowerCase();
        if (hostname.endsWith(rootDomainSuffix)) {
          callback(null, true);
          return;
        }
      } catch {
        // reject malformed origins below
      }
      callback(new Error('Origin not allowed by Nexora CORS policy'));
    },
    allowedHeaders:
      env.NODE_ENV !== 'production'
        ? [
            'Content-Type',
            'X-CSRF-Token',
            'Idempotency-Key',
            'X-Nexora-Demo-Edition',
            'X-Nexora-Client-Subdomain',
          ]
        : ['Content-Type', 'X-CSRF-Token', 'Idempotency-Key'],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  // OpenAPI / Swagger documentation (disabled in production unless explicitly enabled)
  if (env.NODE_ENV !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Nexora Cloud POS Suite API')
      .setDescription(
        'Modular monolith REST API for Nexora Digital Solutions (15 POS Editions, Super Admin Control Plane, and Public Demo Portal).',
      )
      .setVersion(env.APP_VERSION)
      .addCookieAuth('nexora_session')
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  await app.listen(env.PORT);
  logger.log(`Nexora Cloud POS API listening on port ${env.PORT} (${env.NODE_ENV})`, 'Bootstrap');
}

void bootstrap();
