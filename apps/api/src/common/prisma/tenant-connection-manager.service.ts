import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { TenantPrismaClient } from '@nexora/db-tenant';
import { getEnv } from '../config/env';

interface CachedPoolEntry {
  client: TenantPrismaClient;
  lastUsedAt: number;
}

/**
 * Bounded LRU PostgreSQL connection manager for database-per-tenant isolation.
 * Enforces explicit per-tenant connection_limit and evicts idle clients so a
 * resource-constrained VPS never exhausts PostgreSQL max_connections.
 */
@Injectable()
export class TenantConnectionManager implements OnModuleDestroy {
  private readonly cache = new Map<string, CachedPoolEntry>();
  private readonly maxClients: number;
  private readonly connectionsPerTenant: number;
  private readonly idleTtlMs: number;
  private readonly cleanupTimer: NodeJS.Timeout;

  constructor() {
    const env = getEnv();
    this.maxClients = env.TENANT_POOL_MAX_CACHED_CLIENTS;
    this.connectionsPerTenant = env.TENANT_POOL_CONNECTIONS_PER_TENANT;
    this.idleTtlMs = env.TENANT_POOL_IDLE_TTL_MS;

    this.cleanupTimer = setInterval(() => {
      void this.evictExpired();
    }, 60_000);
    this.cleanupTimer.unref();
  }

  getClient(databaseRef: string, databaseUri: string): TenantPrismaClient {
    const existing = this.cache.get(databaseRef);
    if (existing) {
      existing.lastUsedAt = Date.now();
      // Refresh LRU ordering
      this.cache.delete(databaseRef);
      this.cache.set(databaseRef, existing);
      return existing.client;
    }

    if (this.cache.size >= this.maxClients) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) {
        const evicted = this.cache.get(oldestKey);
        this.cache.delete(oldestKey);
        if (evicted) {
          void evicted.client.$disconnect();
        }
      }
    }

    const boundedUrl = this.withConnectionLimit(databaseUri, this.connectionsPerTenant);
    const client = new TenantPrismaClient({
      datasources: { db: { url: boundedUrl } },
    });

    this.cache.set(databaseRef, { client, lastUsedAt: Date.now() });
    return client;
  }

  getActivePoolCount(): number {
    return this.cache.size;
  }

  async evictExpired(): Promise<void> {
    const cutoff = Date.now() - this.idleTtlMs;
    const disconnects: Promise<void>[] = [];
    for (const [key, entry] of this.cache.entries()) {
      if (entry.lastUsedAt < cutoff) {
        this.cache.delete(key);
        disconnects.push(entry.client.$disconnect());
      }
    }
    await Promise.allSettled(disconnects);
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.cleanupTimer);
    const disconnects = Array.from(this.cache.values()).map((entry) =>
      entry.client.$disconnect(),
    );
    this.cache.clear();
    await Promise.allSettled(disconnects);
  }

  private withConnectionLimit(uri: string, limit: number): string {
    try {
      const parsed = new URL(uri);
      if (!parsed.searchParams.has('connection_limit')) {
        parsed.searchParams.set('connection_limit', String(limit));
      }
      return parsed.toString();
    } catch {
      return uri;
    }
  }
}
