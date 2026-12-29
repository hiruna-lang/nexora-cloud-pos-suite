import { describe, expect, it } from 'vitest';
import { DEFAULT_ROLE_PERMISSIONS, ROLE_CODES } from '@nexora/permissions';
import {
  ALL_PRODUCT_EDITIONS,
  getVisibleNavigation,
  PRODUCT_REGISTRY,
  resolveEffectiveConfig,
  validateModuleCombination,
} from './index';

describe('@nexora/configuration', () => {
  it('registers all 15 commercial POS products in order', () => {
    expect(ALL_PRODUCT_EDITIONS).toHaveLength(15);
    expect(ALL_PRODUCT_EDITIONS[0]?.code).toBe('restaurant');
    expect(ALL_PRODUCT_EDITIONS[14]?.code).toBe('clinic');
  });

  it('marks pharmacy and clinic as requiring the dedicated healthcare boundary', () => {
    expect(PRODUCT_REGISTRY.pharmacy.requiresHealthcareBoundary).toBe(true);
    expect(PRODUCT_REGISTRY.clinic.requiresHealthcareBoundary).toBe(true);
    expect(PRODUCT_REGISTRY.restaurant.requiresHealthcareBoundary).toBe(false);
  });

  it('filters navigation strictly by enabled modules and user permissions', () => {
    const kitchenNav = getVisibleNavigation(
      'restaurant',
      PRODUCT_REGISTRY.restaurant.defaultModules,
      DEFAULT_ROLE_PERMISSIONS[ROLE_CODES.KITCHEN_STAFF],
    );
    expect(kitchenNav.map((n) => n.id)).toEqual(['restaurant-kds']);

    const waiterNav = getVisibleNavigation(
      'restaurant',
      PRODUCT_REGISTRY.restaurant.defaultModules,
      DEFAULT_ROLE_PERMISSIONS[ROLE_CODES.WAITER],
    );
    expect(waiterNav.map((n) => n.id)).toContain('restaurant-tables');
    expect(waiterNav.map((n) => n.id)).not.toContain('reports');
  });

  it('SA-04: rejects incompatible hybrids, missing module dependencies, and commercial healthcare activation', () => {
    const hybrid = validateModuleCombination({
      editionCode: 'restaurant',
      environment: 'DEMO',
      modules: ['core.pos', 'restaurant.tables', 'clinic.patients'],
    });
    expect(hybrid.valid).toBe(false);
    expect(hybrid.errors.some((e) => /Incompatible hybrid/i.test(e))).toBe(true);

    const missingDep = validateModuleCombination({
      editionCode: 'restaurant',
      environment: 'PRODUCTION',
      modules: ['core.pos', 'restaurant.kds'],
    });
    expect(missingDep.valid).toBe(false);
    expect(missingDep.errors.some((e) => /requires dependency "restaurant\.kot"/i.test(e))).toBe(true);

    const healthcareProd = validateModuleCombination({
      editionCode: 'clinic',
      environment: 'PRODUCTION',
      modules: PRODUCT_REGISTRY.clinic.defaultModules,
    });
    expect(healthcareProd.valid).toBe(false);
    expect(healthcareProd.errors.some((e) => /commercial PRODUCTION/i.test(e))).toBe(true);
  });

  it('SA-05 / POS-04: resolves distinct routes and settings for two same-edition tenants', () => {
    const ownerPerms = DEFAULT_ROLE_PERMISSIONS[ROLE_CODES.BUSINESS_OWNER];
    const tenantA = resolveEffectiveConfig({
      editionCode: 'restaurant',
      environment: 'PRODUCTION',
      revision: 2,
      planLimits: { branchLimit: 3, terminalLimit: 6, userLimit: 25 },
      tenantEnabledModules: ['core.pos', 'core.catalogue', 'restaurant.tables'],
      tenantSettings: { defaultServiceChargeBps: 1000, receiptPaperWidth: '80mm' },
      branchOverride: { branchId: 'b1', serviceChargeBps: 1200 },
      userPermissions: ownerPerms,
    });
    const tenantB = resolveEffectiveConfig({
      editionCode: 'restaurant',
      environment: 'PRODUCTION',
      revision: 4,
      planLimits: { branchLimit: 1, terminalLimit: 2, userLimit: 10 },
      tenantEnabledModules: PRODUCT_REGISTRY.restaurant.defaultModules,
      tenantSettings: { defaultServiceChargeBps: 500, receiptPaperWidth: '58mm' },
      userPermissions: ownerPerms,
    });

    expect(tenantA.visibleNavPaths).toContain('/restaurant/tables');
    expect(tenantA.visibleNavPaths).not.toContain('/restaurant/kds');
    expect(tenantA.visibleNavPaths).not.toContain('/restaurant/recipes');
    expect(tenantA.effectiveSettings.serviceChargeBps).toBe(1200);

    expect(tenantB.visibleNavPaths).toContain('/restaurant/kds');
    expect(tenantB.visibleNavPaths).toContain('/restaurant/recipes');
    expect(tenantB.effectiveSettings.serviceChargeBps).toBe(500);
    expect(tenantB.effectiveSettings.receiptPaperWidth).toBe('58mm');
  });
});
