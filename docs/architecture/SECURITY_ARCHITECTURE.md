# Security Architecture — Nexora Cloud POS Suite

Aligned with **OWASP ASVS Level 2** (with Level 3 controls on authentication, tenant isolation, and healthcare PHI boundaries).

## 1. Authentication & Session Security
- **Password Hashing**: Argon2id (`type: argon2id`, `memoryCost: 65536` KiB, `timeCost: 3`, `parallelism: 1`). Never plaintext, MD5, SHA-256, or weak bcrypt rounds.
- **Session Tokens**: 256-bit cryptographically random session tokens generated with `crypto.randomBytes(32)`. Only the SHA-256 digest is persisted in PostgreSQL (`Session.tokenHash`).
- **Cookie Flags**: `HttpOnly`, `Secure` (enabled in production HTTPS), `SameSite=Lax` (or `Strict` for Super Admin), explicit path and domain.
- **CSRF Protection**: Double-submit / synchronizer CSRF token validated on every state-changing HTTP request (`POST`, `PUT`, `PATCH`, `DELETE`) paired with strict `Origin` / `Referer` allowlist verification.
- **Brute-Force & Rate Limiting**: Sliding-window rate limits per IP and per `(tenant, email)` account with exponential lockout after `AUTH_LOGIN_MAX_ATTEMPTS` (default 5 failures → 15 min lock).
- **Multi-Factor Authentication (MFA)**: TOTP (RFC 6238) mandatory for `NEXORA_SUPER_ADMIN`, `NEXORA_SUPPORT_ENGINEER`, `BUSINESS_OWNER`, `DOCTOR`, and `PHARMACIST` roles, with encrypted TOTP secret storage and single-use hashed recovery codes.
- **Quick Cashier PIN Unlock**: Allowed *only* on an already authenticated, registered terminal session to switch cashier attribution rapidly without weakening account-level login security; PINs are hashed with Argon2id and rate-limited.
- **Session Revocation**: Immediate server-side invalidation on logout, password reset, user deactivation, role downgrade, or administrator force-revoke.

## 2. Authorization & Object-Level Access Control (BOLA/BFLA Prevention)
- **Three-Layer Guard Chain**:
  1. `TenantResolutionGuard` — resolves active tenant & product edition from trusted host.
  2. `SessionAuthGuard` — verifies active session, tenant binding, and MFA status.
  3. `PermissionAndEntitlementGuard` — enforces both `@RequirePermissions(...)` and `@RequireModules(...)` against the tenant's active `FeatureEntitlement` set AND the user's branch assignments.
- **Branch Scoping**: Users restricted to Branch A cannot read/write stock, shifts, sales, or tables belonging to Branch B even if they supply Branch B's UUID.
- **Price & Refund Authority**: Only users holding `sales.price_override` or `sales.refund.approve` can override prices below normal selling price or approve returns above threshold; every override is logged in `AuditEvent`.

## 3. Transport, Headers & Input Validation
- **TLS 1.2/1.3 everywhere** via Nginx + Let's Encrypt with HSTS (`max-age=31536000; includeSubDomains`).
- **Security Headers (Helmet + Nginx)**: Strict `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`.
- **Strict Input Validation**: Shared `@nexora/validation` Zod schemas strip unknown properties (`strict()` / whitelist parsing) and enforce numeric bounds, UTF-8 text hygiene, and UUID formats.
- **SQL Injection & XSS Prevention**: All database queries use parameterized Prisma ORM calls; raw SQL (when used for advisory locks or complex reporting) strictly uses tagged-template parameterized bindings (`Prisma.sql`). React JSX escapes rendered text by default; printable HTML sanitizes all dynamic strings.
- **File Uploads**: Allowlisted MIME types + magic-byte inspection, strict size limits (2 MB images, 10 MB CSV/PDF), randomized storage keys, served with `Content-Disposition: attachment` for downloads.

## 4. Audited Remote Technical Support (Zero Hidden Backdoors)
- Nexora staff have **zero** standing master password or silent impersonation access into client databases.
- To troubleshoot a client issue, support opens a `SupportAccessGrant` request linked to a `SupportTicket`, specifying:
  - Target `clientId`
  - Documented reason
  - Scope (`READ_ONLY` by default; elevated write requires explicit client approval)
  - Expiry window (e.g., 1–4 hours, auto-revoked on expiry)
- Every query or action executed under a support grant records the Nexora engineer's identity, grant ID, client ID, and timestamp in both Control-Plane and Tenant audit logs.
- Healthcare support access additionally prohibits clinical PHI access without explicit clinic administrator approval and purpose logging.

## 5. Secrets, Logging & Redaction
- Never commit `.env`, private keys, or database passwords.
- Structured JSON logs automatically redact `password`, `pin`, `token`, `cookie`, `authorization`, `totpSecret`, `cardNumber`, `cvv`, and healthcare patient fields (`nic`, `diagnosis`, `clinicalNotes`, `allergies`).
- Production PostgreSQL ports (`5432`, `5433`) bind exclusively to private Docker bridge networks / `127.0.0.1` — never exposed to the public internet.
