# AGENTS.md — Nexora Cloud POS Suite Engineering Standards

This file is the authoritative operational contract for AI coding agents and human software engineers working on the **Nexora Cloud POS Suite** repository for **Nexora Digital Solutions, Sri Lanka**. Read [MASTER_REQUIREMENTS.md](./MASTER_REQUIREMENTS.md) completely and treat it as the authoritative project specification.

## 1. Repository Purpose & Commercial Mandate

Nexora Cloud POS Suite is a commercial, cloud-first, multi-client modular monolith supporting 15 industry POS products, a Nexora Super Admin Control Centre, and a Public POS Demo Portal. Every merged change must be production-oriented, secure, auditable, and testable.

## 2. Non-Negotiable Engineering Rules

1. **Inspect before changing**: Read existing files and verify behaviour before modifying code. Never overwrite working client systems (including any future Shalom Foods source import) without explicit approval, verified backups, and a migration plan.
2. **No fake functionality**: Never create decorative buttons, placeholder pages pretending to be live modules, mock authentication, `localStorage` primary databases, or hard-coded financial analytics. Mark unfinished industry modules explicitly as `IN_DEVELOPMENT` or `PLANNED` in the Product Registry.
3. **Decimal / minor-unit financial integrity**: Never use IEEE-754 floating-point arithmetic (`number` floats) for authoritative totals, taxes, discounts, service charges, cash change, refunds, or COGS. Use `@nexora/money` (integer minor units / exact decimal strings) and PostgreSQL `NUMERIC` columns. Always recalculate final prices, discounts, and taxes on the server.
4. **Immutable posted ledger**: Never delete completed invoices, posted sales, register closing Z-reports, stock movements, or clinical records. Corrections must be recorded via linked reversal, return, credit note, adjustment, or amendment records with full audit history.
5. **Strict multi-tenant & healthcare isolation**:
   - Resolve tenants strictly server-side from validated hostnames, control-plane metadata, and authenticated user memberships.
   - Never trust a `tenantId` or `branchId` submitted in request headers/bodies without server-side authorisation.
   - Enforce bounded PostgreSQL connection pools via `TenantConnectionManager`.
   - Keep Demo, Commercial Production, and Healthcare Production environments isolated with separate credentials and databases.
6. **Backend-enforced permissions & feature entitlements**: Hiding UI navigation items is never sufficient access control. Every API endpoint must declare required permission(s) and product/module feature entitlements enforced by NestJS guards.
7. **Idempotency & concurrency control**: Critical write operations (checkout, payment recording, GRN receiving, KOT submission, stock adjustments, appointment booking, serialised device sales) must require idempotency keys and atomic PostgreSQL transactions with row-level locking or optimistic version checks.
8. **Enterprise UI discipline**:
   - Clean dark-navy/charcoal left navigation (`bg-slate-900` `#0f172a`), active nav & secondary accent (`bg-blue-700` `#1d4ed8`), focus rings (`ring-blue-600`), light workspace canvas (`bg-slate-100` `#f1f5f9`), crisp white working surfaces (`bg-white border-slate-200`), readable tabular financial figures (`tabular-nums`), monospace identifiers (`font-mono`), keyboard-first POS workflows. See [docs/TEAM_ONBOARDING_AND_DESIGN_SYSTEM.md](./docs/TEAM_ONBOARDING_AND_DESIGN_SYSTEM.md) for the full color token table and `@nexora/ui` component prop contract (`Badge`/`Alert` use `tone=`, `Button` uses `variant=`).
   - Strictly forbid decorative page animations, parallax, glassmorphism, neon gradients, animated counters, Framer Motion on operational screens, or unnecessary emojis.
9. **Security & privacy**:
   - Follow OWASP ASVS. Use Argon2id for passwords, HttpOnly/Secure/SameSite session cookies with CSRF protection, strict CORS, CSP/Helmet headers, rate limiting, and parameterized Prisma queries.
   - Never log credentials, session secrets, payment tokens, device unlock passcodes, or healthcare patient PHI.
   - Never store full card PANs or CVVs. Never expose raw shell execution from Super Admin.
   - Support access must use time-limited, purpose-documented, audited `SupportAccessGrant` records — never hidden backdoors or master passwords.
10. **Sri Lankan defaults & honest compliance**:
    - Default currency `LKR`, timezone `Asia/Colombo`, UTC database storage, `DD/MM/YYYY` display format, UTF-8 support for English, Sinhala, and Tamil.
    - Never hard-code statutory tax rates; use effective-dated `TaxRule` records.
    - Never auto-prescribe, auto-diagnose, or claim external payment gateway / regulatory approval before verified integration.

## 3. Monorepo Layout & Boundaries

- `apps/api` — NestJS modular monolith API + Socket.IO real-time gateways + OpenAPI/Swagger.
- `apps/pos-web` — Shared React + Vite commercial POS & Backoffice web application dynamically shaped by `@nexora/configuration` and backend permissions.
- `apps/super-admin` — Nexora internal Control Centre web application (restricted to Nexora staff).
- `apps/demo-portal` — Public product showcase, instant sandbox launcher, and private trial request portal.
- `packages/money` — Authoritative minor-unit monetary engine, tax/discount/service-charge/rounding/COGS calculators.
- `packages/types` — Shared TypeScript domain contracts, enums, and DTO interfaces.
- `packages/permissions` — RBAC role definitions, permission matrix, and industry role filters.
- `packages/configuration` — Product Edition Registry for all 15 commercial POS products (modules, routes, readiness flags, Sri Lankan defaults).
- `packages/validation` — Shared Zod schemas for API and frontend validation.
- `packages/printing` — 58mm/80mm thermal receipt, A4 invoice, and KOT/BOT document formatters & local print bridge contract.
- `packages/utilities` — Date/time (`Asia/Colombo`), LKR formatters, ISBN-10/13 validator, weight/price barcode parsers, idempotency helpers.
- `packages/ui` — Enterprise zero-animation React component library (Tailwind + Radix primitives).
- `database/control-plane` — Prisma schema, migrations, and seeds for Nexora control-plane DB.
- `database/tenant-schema` — Prisma schema, migrations, and seeds for isolated tenant DBs.
- `infrastructure/` — Dockerfiles, Compose stacks, Nginx reverse-proxy templates, encrypted backup scripts, and monitoring configs.
- `docs/` — Architecture, SRS, Feature Traceability Matrix, ER Diagrams, Data Dictionary, Deployment & Operations guides.

## 4. Verification Protocol (Mandatory After Every Task)

After every meaningful implementation increment:
1. Run lint checks (`pnpm lint`).
2. Run strict TypeScript type checking (`pnpm typecheck`).
3. Run automated unit/integration/security tests (`pnpm test`).
4. Run production builds (`pnpm build`).
5. Fix all implementation failures without disabling security checks or hiding failing tests.
6. Update `PROJECT_STATUS.md` and `docs/requirements/FEATURE_TRACEABILITY_MATRIX.md` with honest verification status.
7. Document blockers (missing credentials, hardware, PostgreSQL/Docker availability, or regulatory review) explicitly rather than simulating success.

## 5. Approval Gates

Stop and request explicit human approval before:
- Destructive database migrations or data deletions
- Modifying or migrating existing Shalom Foods production systems
- Integrating paid third-party services or credentials
- Executing production VPS deployments or live database restores
