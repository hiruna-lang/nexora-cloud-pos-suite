import { CryptoService } from './crypto.service';
import { redactSensitiveData } from '../logging/structured-logger';

describe('CryptoService & Log Redaction', () => {
  const crypto = new CryptoService();

  it('hashes and verifies passwords using Argon2id', async () => {
    const hashed = await crypto.hashSecret('Nexora#Secure2026!');
    expect(hashed.startsWith('$argon2id$')).toBe(true);
    await expect(crypto.verifySecret(hashed, 'Nexora#Secure2026!')).resolves.toBe(true);
    await expect(crypto.verifySecret(hashed, 'WrongPassword')).resolves.toBe(false);
  });

  it('encrypts and decrypts tenant DB URIs using AES-256-GCM', () => {
    const uri = 'postgresql://tenant_a:super_secret@db:5432/tenant_a';
    const enc = crypto.encryptAtRest(uri);
    expect(enc).not.toContain('super_secret');
    expect(crypto.decryptAtRest(enc)).toBe(uri);
  });

  it('generates and validates RFC 6238 6-digit TOTP codes', () => {
    const secret = crypto.generateTotpSecret();
    const now = Date.now();
    const code = crypto.computeTotp(secret, now);
    expect(code).toMatch(/^\d{6}$/);
    expect(crypto.verifyTotp(secret, code, now)).toBe(true);
    expect(crypto.verifyTotp(secret, '000000', now)).toBe(false);
  });

  it('redacts passwords, PINs, tokens, card numbers, and clinical PHI from structured logs', () => {
    const safe = redactSensitiveData({
      email: 'doctor@clinic.lk',
      password: 'plain-password',
      cashierPin: '1234',
      cardNumber: '4111111111111111',
      patient: {
        name: 'Fictional',
        diagnosis: 'Sensitive clinical text',
        allergies: 'Penicillin',
      },
    }) as Record<string, unknown>;

    expect(safe['password']).toBe('[REDACTED]');
    expect(safe['cashierPin']).toBe('[REDACTED]');
    expect(safe['cardNumber']).toBe('[REDACTED]');
    expect((safe['patient'] as Record<string, unknown>)['diagnosis']).toBe('[REDACTED]');
    expect((safe['patient'] as Record<string, unknown>)['allergies']).toBe('[REDACTED]');
  });
});
