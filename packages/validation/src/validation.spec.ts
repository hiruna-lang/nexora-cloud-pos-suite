import { describe, expect, it } from 'vitest';
import {
  checkoutSaleSchema,
  createClientSchema,
  loginSchema,
  requestPrivateTrialSchema,
  sriLankaPhoneSchema,
} from './index';

describe('@nexora/validation', () => {
  it('validates Sri Lankan phone formats cleanly', () => {
    expect(sriLankaPhoneSchema.safeParse('0771234567').success).toBe(true);
    expect(sriLankaPhoneSchema.safeParse('+94112345678').success).toBe(true);
    expect(sriLankaPhoneSchema.safeParse('12345').success).toBe(false);
  });

  it('rejects unknown fields on strict schemas (prevents mass-assignment tampering)', () => {
    const res = loginSchema.safeParse({
      email: 'cashier@demo.nexorapos.lk',
      password: 'Password#2026',
      tenantId: 'injected-tenant-id',
    });
    expect(res.success).toBe(false);
  });

  it('requires explicit privacy consent for public trial requests', () => {
    const denied = requestPrivateTrialSchema.safeParse({
      businessName: 'Kandy Spice House',
      contactName: 'Ruwan',
      contactEmail: 'ruwan@example.lk',
      contactPhone: '0771234567',
      productEditionCode: 'restaurant',
      durationDays: 7,
      marketingOptIn: false,
      consentAccepted: false,
    });
    expect(denied.success).toBe(false);
  });

  it('validates checkout and client creation payloads', () => {
    const validClient = createClientSchema.safeParse({
      businessName: 'Galle Fort Bistro',
      businessCategory: 'Hospitality',
      contactName: 'Amal',
      contactEmail: 'amal@gallefortbistro.lk',
      contactPhone: '0772223344',
      address: '12 Church St, Galle Fort',
      productEditionCode: 'restaurant',
      subdomain: 'galle-fort-bistro',
    });
    expect(validClient.success).toBe(true);

    const badCheckout = checkoutSaleSchema.safeParse({
      idempotencyKey: 'short',
      lines: [],
    });
    expect(badCheckout.success).toBe(false);
  });
});
