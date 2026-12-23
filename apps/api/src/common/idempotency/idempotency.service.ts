import { ConflictException, Injectable } from '@nestjs/common';
import type { TenantPrismaClient, TenantPrisma } from '@nexora/db-tenant';
import { CryptoService } from '../crypto/crypto.service';

export interface IdempotentResult<T> {
  replayed: boolean;
  data: T;
}

/**
 * Ensures critical operations (checkout, GRN, returns, KOT dispatch) execute
 * at most once per (scope, idempotencyKey). Rejects mismatched payloads reusing
 * an existing key with HTTP 409 Conflict.
 */
@Injectable()
export class IdempotencyService {
  constructor(private readonly crypto: CryptoService) {}

  async execute<T>(params: {
    db: TenantPrismaClient;
    scope: string;
    key: string;
    payload: unknown;
    ttlHours?: number;
    handler: () => Promise<T>;
  }): Promise<IdempotentResult<T>> {
    const requestHash = this.crypto.sha256Hex(JSON.stringify(params.payload));
    const existing = await params.db.idempotencyRecord.findUnique({
      where: { scope_key: { scope: params.scope, key: params.key } },
    });

    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new ConflictException({
          code: 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD',
          message: 'Idempotency key was previously used with a different request payload',
        });
      }
      return {
        replayed: true,
        data: existing.responseBody as T,
      };
    }

    const result = await params.handler();
    const safeBody = JSON.parse(
      JSON.stringify(result, (_k, v) => (typeof v === 'bigint' ? Number(v) : v)),
    ) as TenantPrisma.InputJsonValue;

    const ttlMs = (params.ttlHours ?? 24) * 60 * 60 * 1000;
    await params.db.idempotencyRecord.upsert({
      where: { scope_key: { scope: params.scope, key: params.key } },
      create: {
        scope: params.scope,
        key: params.key,
        requestHash,
        responseStatus: 200,
        responseBody: safeBody,
        expiresAt: new Date(Date.now() + ttlMs),
      },
      update: {},
    });

    return { replayed: false, data: result };
  }
}
