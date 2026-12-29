import { describe, expect, it } from 'vitest';
import {
  upsertPrinterProfileSchema,
  recordBackupJobSchema,
  autoPartSearchSchema,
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

describe('auto part search', () => {
  it.each(['1949','2041','2020.5','2e3','', ['2020']])('rejects invalid year %j', year => {
    expect(autoPartSearchSchema.safeParse({year}).success).toBe(false);
  });
  it('keeps engine and year filters together', () => {
    expect(autoPartSearchSchema.parse({year:'1950', engineCode:' ABC '})).toEqual({year:'1950',engineCode:'ABC'});
    expect(autoPartSearchSchema.safeParse({tenantId:'other'}).success).toBe(false);
  });
});

describe('encrypted backup evidence', () => {
  const base = {scope:'CONTROL_PLANE', storageTarget:'s3://example/test.age', isEncrypted:true};
  it('never assumes a verified artifact', () => {
    expect(recordBackupJobSchema.parse(base).status).toBe('RUNNING');
    expect(recordBackupJobSchema.safeParse({...base,status:'VERIFIED'}).success).toBe(false);
    expect(recordBackupJobSchema.safeParse({...base,isEncrypted:false}).success).toBe(false);
    expect(recordBackupJobSchema.safeParse({...base,scope:'TENANT_DB'}).success).toBe(false);
    expect(recordBackupJobSchema.safeParse({...base,status:'VERIFIED',checksumSha256:'a'.repeat(64),sizeBytes:3}).success).toBe(true);
  });
});

it('limits bridge URLs to loopback origins', () => {
  const schema = upsertPrinterProfileSchema.shape.bridgeUrl;
  expect(schema.safeParse('http://localhost:9100').success).toBe(true);
  expect(schema.safeParse('http://127.0.0.1:9100').success).toBe(true);
  expect(schema.safeParse('http://localhost.example.org').success).toBe(false);
  expect(schema.safeParse('http://localhost@other.example.org').success).toBe(false);
  expect(schema.safeParse('invalid').success).toBe(false);
});
