# GitHub Copilot Instructions — Nexora Cloud POS Suite

You are working on **Nexora Cloud POS Suite** for **Nexora Digital Solutions, Sri Lanka** — a commercial, multi-client modular-monolith SaaS POS & business management monorepo (`pnpm` workspaces) supporting **15 industry POS products** and an internal **Super Admin Control Centre** (for provisioning paid client and temporary demo subdomains + credentials).

## 1. Mandatory Context Files (Read Before Making Changes)
1. `AGENTS.md` — Authoritative engineering, security, financial, multi-tenant, and verification rules.
2. `docs/TEAM_ONBOARDING_AND_DESIGN_SYSTEM.md` — Languages, architecture mental model, exact Tailwind color theme tokens, `@nexora/ui` component props, and 4-developer Git workflow.
3. `PROJECT_STATUS.md` — Current verified implementation status across all 15 POS products.
4. `MASTER_REQUIREMENTS.md` — Complete commercial specification.

## 2. Core Stack & Architecture
- **Monorepo**: `pnpm@10.6.5` workspaces (`apps/api`, `apps/pos-web`, `apps/super-admin`, `apps/print-bridge`, `packages/*`, `database/*`).
- **Frontend**: React 19, TypeScript 5.8 (`strict: true`), Vite 6, Tailwind CSS 3.4, `@nexora/ui`, `lucide-react`, React Router 7 (`React.lazy` per industry module), TanStack Query v5, Zod.
- **Backend**: NestJS 11 modular monolith, REST + OpenAPI/Swagger, Socket.IO, Argon2id, HttpOnly cookie sessions + CSRF, strict server-side tenant resolution (`TenantResolutionGuard`), RBAC + feature entitlement guards (`@RequirePermissions`, `@RequireModules`).
- **Database**: PostgreSQL 16 (Docker Compose: Control-Plane on `127.0.0.1:5432`, Tenant DB on `127.0.0.1:5433`) + Prisma 6.5 with version-controlled SQL migrations.

## 3. Non-Negotiable Coding Rules
- **Single reusable codebase**: Never duplicate apps for the 15 POS products. Shape menus/workflows via `@nexora/configuration` and backend module entitlements.
- **Exact money & stock math**: Never use floating-point numbers for money, tax, discounts, or COGS. Use `@nexora/money` (`BigInt` minor units, e.g., LKR cents) and PostgreSQL `NUMERIC(18,4)`. Always recalculate totals on the server.
- **Immutable ledgers & concurrency**: Never delete posted sales, invoices, Z-reports, stock movements, or clinical records; use linked reversals/amendments. Use idempotency keys (`IdempotencyService`) and PostgreSQL transactions (`SELECT ... FOR UPDATE` / advisory locks) for critical writes.
- **Enterprise UI & Color Theme**:
  - Dark-navy/charcoal left sidebar & primary buttons (`bg-slate-900`, `#0f172a`), active nav & secondary buttons (`bg-blue-700`, `#1d4ed8`), focus rings (`ring-blue-600`), light workspace canvas (`bg-slate-100`), crisp white cards/tables (`bg-white border-slate-200`), `tabular-nums` on all numeric/financial columns, `font-mono` on SKUs/barcodes/IMEIs/ISBNs/invoices.
  - `@nexora/ui` props: `<Button variant="..." />`, `<Badge tone="..." />`, `<Alert tone="..." />` (`Badge` and `Alert` use `tone`, NOT `variant`).
  - **Zero decorative animations**: Never add Framer Motion, page transitions, animated counters, glassmorphism, neon gradients, fake placeholder buttons, or hardcoded mock analytics.
- **Healthcare safety**: Keep Pharmacy (`11`) and Clinic (`15`) isolated from commercial retail production; never auto-diagnose, auto-prescribe, or allow unsupervised drug substitutions; never log patient PHI or plaintext device passcodes.

## 4. Mandatory Verification After Changes
Run and ensure zero errors before completing any task:
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test:packages`
- `pnpm build`
