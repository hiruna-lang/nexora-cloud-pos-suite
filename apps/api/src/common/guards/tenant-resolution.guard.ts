import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { getEditionBaseModules, PRODUCT_REGISTRY } from '@nexora/configuration';
import type { FeatureModuleCode, ProductEditionCode, TenantContext } from '@nexora/types';
import { getEnv } from '../config/env';
import { CryptoService } from '../crypto/crypto.service';
import {
  IS_CONTROL_PLANE_KEY,
  IS_PUBLIC_KEY,
  type NexoraRequest,
} from '../decorators/auth.decorators';
import { ControlPrismaService } from '../prisma/control-prisma.service';
import { TenantConnectionManager } from '../prisma/tenant-connection-manager.service';

export interface TenantScopedRequest extends NexoraRequest {
  tenantDb?: ReturnType<TenantConnectionManager['getClient']>;
}

/**
 * Resolves tenant strictly server-side from validated Host / subdomain against
 * the Control-Plane database. Never trusts a frontend-supplied tenantId.
 */
@Injectable()
export class TenantResolutionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly controlDb: ControlPrismaService,
    private readonly poolManager: TenantConnectionManager,
    private readonly crypto: CryptoService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isControlPlane = this.reflector.getAllAndOverride<boolean>(IS_CONTROL_PLANE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isControlPlane) {
      return true;
    }

    const req = context.switchToHttp().getRequest<TenantScopedRequest>();
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // Health and public demo catalog endpoints do not require tenant resolution
    if (isPublic && (req.path.includes('/health') || req.path.includes('/public/'))) {
      return true;
    }

    const subdomain = this.extractSubdomain(req);
    const env = getEnv();

    // 1. Check commercial client table
    if (subdomain && env.CONTROL_DATABASE_URL) {
      const client = await this.controlDb.client.findUnique({
        where: { subdomain },
        include: { productEdition: true },
      });

      if (client) {
        if (client.status === 'SUSPENDED' || client.status === 'CANCELLED') {
          throw new ForbiddenException({
            code: 'TENANT_INACTIVE',
            message: 'This workspace is currently unavailable. Contact Nexora Digital Solutions.',
          });
        }

        const dbUri = this.crypto.decryptAtRest(client.encryptedDbUri);
        const tenantContext: TenantContext = {
          tenantId: client.id,
          subdomain: client.subdomain,
          businessName: client.businessName,
          environment: client.environment,
          productEditionCode: client.productEdition.code as ProductEditionCode,
          enabledModules: client.enabledModules as FeatureModuleCode[],
          currencyCode: client.currencyCode,
          timezone: client.timezone,
          databaseRef: client.databaseRef,
          isDemo: client.environment === 'DEMO',
        };
        req.tenant = tenantContext;
        req.tenantDb = this.poolManager.getClient(client.databaseRef, dbUri);
        return true;
      }

      // 2. Check isolated Demo / Trial accounts
      const demo = await this.controlDb.demoAccount.findUnique({
        where: { subdomain },
        include: { productEdition: true },
      });

      if (demo) {
        if (demo.status !== 'ACTIVE' || demo.expiresAt.getTime() <= Date.now()) {
          throw new ForbiddenException({
            code: 'DEMO_EXPIRED',
            message: 'This demonstration or trial environment has expired.',
          });
        }
        const demoDbUri = env.DEMO_TENANT_DATABASE_URL || env.DEFAULT_TENANT_DATABASE_URL;
        const tenantContext: TenantContext = {
          tenantId: demo.id,
          subdomain: demo.subdomain,
          businessName: demo.businessName,
          environment: 'DEMO',
          productEditionCode: demo.productEdition.code as ProductEditionCode,
          enabledModules: demo.enabledModules as FeatureModuleCode[],
          currencyCode: 'LKR',
          timezone: 'Asia/Colombo',
          databaseRef: demo.databaseRef,
          isDemo: true,
        };
        req.tenant = tenantContext;
        req.tenantDb = this.poolManager.getClient(demo.databaseRef, demoDbUri);
        return true;
      }
    }

    // 3. Controlled local development DEMO sandbox ONLY on localhost in non-production.
    // Strictly isolated to environment='DEMO' and DEFAULT_TENANT_DATABASE_URL (never touches production DBs).
    if (
      env.NODE_ENV !== 'production' &&
      (req.hostname === 'localhost' || req.hostname === '127.0.0.1') &&
      env.DEFAULT_TENANT_DATABASE_URL
    ) {
      const requestedEdRaw = String(req.headers['x-nexora-demo-edition'] ?? '')
        .toLowerCase()
        .trim();
      const editionCode: ProductEditionCode =
        requestedEdRaw && requestedEdRaw in PRODUCT_REGISTRY
          ? (requestedEdRaw as ProductEditionCode)
          : 'restaurant';
      const editionDef = PRODUCT_REGISTRY[editionCode];
      const businessNames: Partial<Record<ProductEditionCode, string>> = {
        restaurant: 'Ceylon Spice Kitchen (Demo)',
        retail: 'Lanka Mart General Store (Demo)',
        fashion: 'Ceylon Loom Apparel (Demo)',
        supermarket: 'FreshWay Supermarket (Demo)',
        hardware: 'Metro Builders Hardware (Demo)',
        mobile: 'Colombo Mobile Hub & Repairs (Demo)',
        wholesale: 'Serendib Wholesale Distributors (Demo)',
        bakery: 'Golden Crust Artisan Bakery (Demo)',
        cafe: 'Kandy Brew & Bites Café (Demo)',
        salon: 'Saffron Glow Salon & Spa (Demo)',
        pharmacy: 'Lanka Care Pharmacy [Fictional Dev Sandbox]',
        'auto-parts': 'Lanka Auto Spares & Motors (Demo)',
        bookshop: 'Sarasavi Educational Bookshop (Demo)',
        cosmetics: 'Ceylon Botanics & Cosmetics (Demo)',
        clinic: 'Serendib Family Clinic [Fictional Dev Sandbox]',
      };
      const requestedProfile = String(req.headers['x-nexora-workspace-profile'] ?? '')
        .toLowerCase()
        .trim();
      const isBaseProfile = requestedProfile === 'base';

      if (isBaseProfile) {
        const isHealthcare = editionDef.requiresHealthcareBoundary;
        req.tenant = {
          tenantId: `base-${editionCode}-tenant`,
          subdomain: `base-${editionCode}`,
          businessName: isHealthcare
            ? `${editionDef.name} [Fictional Dev Sandbox]`
            : editionDef.name,
          environment: isHealthcare ? 'DEMO' : 'PRODUCTION',
          productEditionCode: editionCode,
          enabledModules: getEditionBaseModules(editionCode),
          currencyCode: 'LKR',
          timezone: 'Asia/Colombo',
          databaseRef: `base_${editionCode}_workspace`,
          isDemo: isHealthcare,
        };
        req.tenantDb = this.poolManager.getClient(
          `base_${editionCode}_workspace`,
          env.DEFAULT_TENANT_DATABASE_URL,
        );
        return true;
      }

      req.tenant = {
        tenantId: `demo-${editionCode}-tenant`,
        subdomain: `demo-${editionCode}`,
        businessName: businessNames[editionCode] ?? `${editionDef.name} (Demo)`,
        environment: 'DEMO',
        productEditionCode: editionCode,
        enabledModules: editionDef.defaultModules,
        currencyCode: 'LKR',
        timezone: 'Asia/Colombo',
        databaseRef: `demo_${editionCode}_sandbox`,
        isDemo: true,
      };
      req.tenantDb = this.poolManager.getClient(
        `demo_${editionCode}_sandbox`,
        env.DEFAULT_TENANT_DATABASE_URL,
      );
      return true;
    }

    throw new ForbiddenException({
      code: 'TENANT_NOT_FOUND',
      message: 'Workspace could not be resolved from this hostname.',
    });
  }

  private extractSubdomain(req: TenantScopedRequest): string | null {
    const rawHost = (req.headers['x-forwarded-host'] as string | undefined) ?? req.hostname ?? '';
    const host = rawHost.split(':')[0]?.toLowerCase().trim() ?? '';
    const env = getEnv();
    const rootDomain = env.ALLOWED_ROOT_DOMAIN.toLowerCase();
    if (host.endsWith(`.${rootDomain}`)) {
      const sub = host.slice(0, -(rootDomain.length + 1));
      if (/^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/.test(sub)) {
        return sub;
      }
    }
    // In non-production localhost dev, allow resolving a real Control-Plane provisioned Client
    // via X-Nexora-Client-Subdomain (never accepted in production where Host header is authoritative).
    if (env.NODE_ENV !== 'production' && (host === 'localhost' || host === '127.0.0.1')) {
      const devSub = String(req.headers['x-nexora-client-subdomain'] ?? '')
        .toLowerCase()
        .trim();
      if (/^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/.test(devSub)) {
        return devSub;
      }
    }
    return null;
  }
}
