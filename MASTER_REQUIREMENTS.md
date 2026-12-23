# MASTER_REQUIREMENTS.md — Nexora Cloud POS Suite

> **Authoritative Project Specification** for **Nexora Digital Solutions, Sri Lanka**.  
> All architectural decisions, feature priorities, security controls, database boundaries, UI/UX rules, and acceptance criteria derive from this specification.

---

## 1. Role & Commercial Mandate

Design and develop a commercially viable, production-oriented, scalable cloud-based POS and business management platform (**Nexora Cloud POS Suite**) for **Nexora Digital Solutions, Sri Lanka**.

- Real commercial software intended for paying customers — never a portfolio mockup, university assignment, or temporary prototype.
- Every implemented feature must have real business logic, validation, database integration, security, error handling, and automated testing.
- Strictly forbid decorative functionality, non-working buttons, placeholder pages pretending to be live modules, fake analytics, mock authentication, or simulated successful transactions.

### Business Model
- Develop reusable software products once in a single modular monolith.
- Demonstrate products online through working isolated sandboxes.
- Generate temporary expiring private trial accounts.
- Configure existing products for new customers without duplicating source repositories.
- Deploy customer systems to cloud infrastructure, provide audited remote support, manage versioned updates centrally, and collect initial software + annual hosting/maintenance fees.

### Shalom Foods Legacy Policy
- Inspect existing Shalom Foods Restaurant POS source code (when supplied) before integrating reusable components.
- Never overwrite, delete, damage, or migrate existing working systems without explicit approval, verified backups, and a migration plan.

---

## 2. Main Project Objectives (15 Commercial Products + Platform)

1. Restaurant POS *(Priority #1)*
2. Retail POS
3. Clothing & Fashion POS
4. Supermarket POS
5. Hardware POS
6. Mobile & Electronics POS
7. Wholesale POS
8. Bakery POS
9. Café & Fast Food POS
10. Salon & Spa POS
11. Pharmacy POS *(Dedicated Healthcare Boundary + Regulatory Gate)*
12. Auto Parts POS
13. Bookshop POS
14. Cosmetics POS
15. Clinic & Dispensary Management System *(Dedicated Healthcare Boundary + Clinical/Regulatory Gate)*

Plus Platform Infrastructure:
- Nexora Super Admin Control Centre
- Public POS Demo Portal & Temporary Private Trial Management
- Assisted 13-Step Client Onboarding & Deployment Management
- Subscription, Contract & Nexora Billing Management
- Audited Remote Technical Support Management (`SupportAccessGrant`)
- Automated Encrypted Off-Server Database Backups, Server Monitoring & Software Version Management

---

## 3. Mandatory Technology Stack

- **Frontend**: React.js, TypeScript (`strict`), Vite, Tailwind CSS, shadcn/ui-style accessible primitives, Lucide icons, React Router, TanStack Query, TanStack Table, Zustand (only where needed), React Hook Form, Zod.
- **Backend**: Node.js LTS, NestJS, TypeScript, REST API, OpenAPI/Swagger, Socket.IO (real-time KDS/workflows only), secure HttpOnly cookie sessions + CSRF, Argon2id password hashing, durable outbox/background jobs.
- **Database**: Supported stable PostgreSQL, Prisma ORM, version-controlled migrations, relational constraints, ACID transactions, row-level locking, composite indexes, bounded connection pools, minor-unit / `NUMERIC` decimal financial calculations.
- **Ops & Testing**: `pnpm` workspaces, Git/GitHub, Docker, Docker Compose, Nginx, Ubuntu LTS, Hostinger VPS, GitHub Actions, Let's Encrypt SSL, encrypted off-server backups, Vitest, Jest, Playwright, real PostgreSQL integration tests, k6 load testing.

---

## 4. Cloud-First & Multi-Client Isolation Requirements

- Strictly cloud-first browser access (desktop POS, laptops, tablets, touchscreens, mobile management). No local client-premise DB server.
- Clearly display connectivity failures; never confirm an unconfirmed sale.
- Four strictly segregated database boundaries:
  1. Central **Control-Plane DB** (clients, products, contracts, subscriptions, releases, deployments, servers, backups, support tickets/grants, admin audit logs).
  2. Separate **Commercial Client DBs** with least-privilege per-client PostgreSQL credentials.
  3. Isolated **Demo & Trial Environment** with watermarked receipts, disabled live payments/SMS/email, usage limits, and auto-expiry cleanup.
  4. Separately secured **Healthcare Production Environment** (Products 11 & 15).
- Server-side tenant resolution strictly from validated hostnames + authenticated memberships — NEVER trust client-supplied `tenantId`.
- Bounded `TenantConnectionManager` (never create unlimited PostgreSQL pools).
- Backend-enforced RBAC permissions AND product feature entitlements on every endpoint.

---

## 5. Financial, Stock & Operational Integrity

- Never use floating-point arithmetic (`number` floats) for authoritative financial totals, taxes, discounts, service charges, cash change, refunds, or COGS. Use minor-unit integer / exact decimal calculations (`@nexora/money`) and server-side recalculation.
- Immutable posted ledger: never delete completed invoices, posted sales, closed Z-reports, stock movements, or clinical records; reverse via linked returns, credit notes, adjustments, or audited amendments.
- Idempotency keys (`IdempotencyRecord`) + atomic PostgreSQL transactions + row-level locking (`SELECT ... FOR UPDATE`) or optimistic version checks on all critical writes (checkout, payments, GRN, KOT dispatch, stock adjustments, table edits, appointments, serialised sales).
- Distinguish manually recorded Card / LankaQR / Bank payments (`MANUAL_EXTERNAL`) from electronically verified gateway transactions until certified gateway integration is tested.
- Prevent negative inventory by default; never permit negative stock for regulated medicines or uniquely serialised items.
- Single-deduction inventory policy for recipes/production batches so ingredients are never deducted twice.

---

## 6. UI/UX, Performance, Security & Sri Lankan Standards

- **UI/UX**: Enterprise commercial layout — compact dark-navy/charcoal sidebar, white content surfaces, restrained accents, `tabular-nums`, keyboard-first POS operation (`1024×768` to `1920×1080`), visible focus rings. Strictly zero decorative animations, Framer Motion on operational screens, glassmorphism, neon gradients, parallax, animated counters, or fake analytics.
- **Performance Targets** *(engineering targets verified via k6 & profiling, never claimed unmeasured)*: Local cart < 100ms, Search p95 < 300ms, Billing API p95 < 500ms, Checkout < 1.5s E2E, LCP ≤ 2.5s, INP ≤ 200ms, CLS ≤ 0.1. Test against 50,000 variants / 1,000,000 sale lines in staging.
- **Security (OWASP ASVS)**: HTTPS/HSTS, Argon2id, mandatory TOTP MFA for privileged & clinical roles, HttpOnly/SameSite/Secure cookies + CSRF, strict CORS, Helmet/CSP, rate limiting & login lockout, SQLi/XSS/CSV-injection prevention, PHI & secret log redaction, zero hidden master passwords (time-limited audited `SupportAccessGrant` only), no public DB ports, no raw shell execution from Super Admin.
- **Sri Lankan Defaults**: `LKR`, `Asia/Colombo` display with UTC DB storage, `DD/MM/YYYY`, configurable effective-dated VAT & service charges, UTF-8 English / Sinhala / Tamil support, local phone formats, honest statutory compliance disclaimers.

---

## 7. Phased Execution & Quality Gates

- **Phase 0**: Workspace inspection, Architecture, SRS, ER Diagrams, Data Dictionary, Traceability Matrix, Governance Docs.
- **Phase 1**: Monorepo, Shared Packages, Control-Plane & Tenant Schemas, Auth/RBAC/Tenancy/Security Foundation.
- **Phase 2**: Universal POS Core (Catalogue, Purchasing/GRN, Inventory Ledger, Shifts, Checkout, Payments, Returns, Reports, Printing).
- **Phase 3**: Product 01 — Restaurant POS (Floor Plan, Tables, Modifiers, KOT/BOT, Socket.IO KDS, Split Bill, Recipes/Wastage).
- **Phase 4**: Super Admin Control Centre & Public Demo Portal (Live Restaurant Sandbox + Private Trials + Assisted Onboarding).
- **Phase 5**: Retail Product Family (Products 02–07, 12–14).
- **Phase 6**: Food & Service Expansion (Products 08–10).
- **Phase 7**: Healthcare Products (Products 11 & 15) — Requires clinician/pharmacist/privacy/regulatory sign-off before live patient data.
- **Phase 8–9**: Production Hardening, Automated Encrypted Off-Server Backups (RPO ≤ 15m / RTO ≤ 2h verified via restore drills), Security/Load Benchmarks, Staged Semantic Releases.

**Mandatory Gate After Every Task**: Run `pnpm lint`, `pnpm typecheck`, automated tests (`pnpm test`), and production builds (`pnpm build`), fix all failures without disabling security checks, and update `PROJECT_STATUS.md` and `FEATURE_TRACEABILITY_MATRIX.md` honestly. Stop for explicit approval before destructive DB changes, paid external services, Shalom Foods production changes, or live VPS deployments.
