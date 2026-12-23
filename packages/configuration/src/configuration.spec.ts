import { describe, expect, it } from 'vitest';
import { DEFAULT_ROLE_PERMISSIONS, ROLE_CODES } from '@nexora/permissions';
import { ALL_PRODUCT_EDITIONS, getVisibleNavigation, PRODUCT_REGISTRY } from './index';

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
});
