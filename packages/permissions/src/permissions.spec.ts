import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROLE_PERMISSIONS,
  getRolesForProductEdition,
  hasAllPermissions,
  PERMISSIONS,
  requiresMfa,
  ROLE_CODES,
} from './index';

describe('@nexora/permissions', () => {
  it('filters industry-relevant roles accurately', () => {
    const restaurantRoles = getRolesForProductEdition('restaurant');
    expect(restaurantRoles).toContain(ROLE_CODES.WAITER);
    expect(restaurantRoles).toContain(ROLE_CODES.KITCHEN_STAFF);
    expect(restaurantRoles).not.toContain(ROLE_CODES.DOCTOR);
    expect(restaurantRoles).not.toContain(ROLE_CODES.PHARMACIST);

    const clinicRoles = getRolesForProductEdition('clinic');
    expect(clinicRoles).toContain(ROLE_CODES.DOCTOR);
    expect(clinicRoles).toContain(ROLE_CODES.AUTHORISED_DISPENSER);
    expect(clinicRoles).not.toContain(ROLE_CODES.WAITER);
  });

  it('enforces MFA on privileged and clinical roles', () => {
    expect(requiresMfa([ROLE_CODES.NEXORA_SUPER_ADMIN])).toBe(true);
    expect(requiresMfa([ROLE_CODES.BUSINESS_OWNER])).toBe(true);
    expect(requiresMfa([ROLE_CODES.DOCTOR])).toBe(true);
    expect(requiresMfa([ROLE_CODES.CASHIER])).toBe(false);
  });

  it('restricts cashier from price overrides and refund approvals', () => {
    const cashierPerms = DEFAULT_ROLE_PERMISSIONS[ROLE_CODES.CASHIER];
    expect(hasAllPermissions(cashierPerms, [PERMISSIONS.POS_SELL])).toBe(true);
    expect(hasAllPermissions(cashierPerms, [PERMISSIONS.POS_PRICE_OVERRIDE])).toBe(false);
    expect(hasAllPermissions(cashierPerms, [PERMISSIONS.SALES_RETURN_APPROVE])).toBe(false);
  });
});
