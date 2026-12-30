import { Injectable } from '@nestjs/common';
import { Algorithm, hash, verify } from '@node-rs/argon2';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { getEnv } from '../config/env';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export interface AdminPosLaunchPayload {
  editionCode: string;
  adminUserId: string;
  adminEmail: string;
  profile: 'base';
  expiresAt: number;
}

@Injectable()
export class CryptoService {
  private readonly adminPosLaunchTokens = new Map<string, AdminPosLaunchPayload>();

  issueAdminPosLaunchToken(params: {
    editionCode: string;
    adminUserId: string;
    adminEmail: string;
    profile?: 'base';
    ttlMs?: number;
  }): string {
    const now = Date.now();
    for (const [k, v] of this.adminPosLaunchTokens.entries()) {
      if (v.expiresAt <= now) {
        this.adminPosLaunchTokens.delete(k);
      }
    }
    const token = this.generateOpaqueToken(24);
    this.adminPosLaunchTokens.set(token, {
      editionCode: params.editionCode,
      adminUserId: params.adminUserId,
      adminEmail: params.adminEmail.toLowerCase(),
      profile: params.profile ?? 'base',
      expiresAt: now + (params.ttlMs ?? 60_000),
    });
    return token;
  }

  consumeAdminPosLaunchToken(rawToken: string): AdminPosLaunchPayload | null {
    const key = rawToken.trim();
    const payload = this.adminPosLaunchTokens.get(key);
    if (!payload) return null;
    this.adminPosLaunchTokens.delete(key);
    if (payload.expiresAt <= Date.now()) return null;
    return payload;
  }
  async hashSecret(plain: string): Promise<string> {
    return hash(plain, {
      algorithm: Algorithm.Argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });
  }

  async verifySecret(hashed: string, plain: string): Promise<boolean> {
    try {
      return await verify(hashed, plain);
    } catch {
      return false;
    }
  }

  generateOpaqueToken(bytes = 32): string {
    return randomBytes(bytes).toString('hex');
  }

  sha256Hex(value: string): string {
    return createHash('sha256').update(value, 'utf8').digest('hex');
  }

  constantTimeEquals(a: string, b: string): boolean {
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length !== bufB.length) return false;
    return timingSafeEqual(bufA, bufB);
  }

  /** AES-256-GCM authenticated encryption for stored tenant DB URIs & TOTP secrets. */
  encryptAtRest(plaintext: string): string {
    const keyHex = getEnv().CREDENTIALS_ENCRYPTION_KEY;
    const key = Buffer.from(keyHex.slice(0, 64), 'hex');
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('hex')}.${tag.toString('hex')}.${encrypted.toString('hex')}`;
  }

  decryptAtRest(ciphertext: string): string {
    const parts = ciphertext.split('.');
    if (parts.length !== 3) {
      throw new Error('Malformed encrypted payload');
    }
    const [ivHex, tagHex, dataHex] = parts as [string, string, string];
    const keyHex = getEnv().CREDENTIALS_ENCRYPTION_KEY;
    const key = Buffer.from(keyHex.slice(0, 64), 'hex');
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  }

  /** Generate RFC 6238 Base32 TOTP secret. */
  generateTotpSecret(): string {
    const bytes = randomBytes(20);
    let bits = '';
    for (const byte of bytes) {
      bits += byte.toString(2).padStart(8, '0');
    }
    let output = '';
    for (let i = 0; i < bits.length; i += 5) {
      const chunk = bits.slice(i, i + 5).padEnd(5, '0');
      output += BASE32_ALPHABET[parseInt(chunk, 2)] ?? '';
    }
    return output;
  }

  /** Compute 6-digit RFC 6238 TOTP code for a given Base32 secret and unix timestamp. */
  computeTotp(base32Secret: string, epochMs = Date.now(), stepSeconds = 30): string {
    const key = this.decodeBase32(base32Secret);
    const counter = Math.floor(epochMs / 1000 / stepSeconds);
    const counterBuf = Buffer.alloc(8);
    counterBuf.writeBigUInt64BE(BigInt(counter));
    const hmac = createHmac('sha1', key).update(counterBuf).digest();
    const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
    const binary =
      (((hmac[offset] ?? 0) & 0x7f) << 24) |
      (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
      (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
      ((hmac[offset + 3] ?? 0) & 0xff);
    return String(binary % 1_000_000).padStart(6, '0');
  }

  /** Verify 6-digit TOTP with +/- 1 step clock-skew tolerance. */
  verifyTotp(base32Secret: string, candidateCode: string, epochMs = Date.now()): boolean {
    if (!/^\d{6}$/.test(candidateCode)) return false;
    for (const skew of [-1, 0, 1]) {
      const expected = this.computeTotp(base32Secret, epochMs + skew * 30_000);
      if (this.constantTimeEquals(expected, candidateCode)) {
        return true;
      }
    }
    return false;
  }

  private decodeBase32(input: string): Buffer {
    const clean = input.replace(/=+$/, '').toUpperCase();
    let bits = '';
    for (const ch of clean) {
      const idx = BASE32_ALPHABET.indexOf(ch);
      if (idx < 0) throw new Error('Invalid Base32 character');
      bits += idx.toString(2).padStart(5, '0');
    }
    const bytes: number[] = [];
    for (let i = 0; i + 8 <= bits.length; i += 8) {
      bytes.push(parseInt(bits.slice(i, i + 8), 2));
    }
    return Buffer.from(bytes);
  }
}
