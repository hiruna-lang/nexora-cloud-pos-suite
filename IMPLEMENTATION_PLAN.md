# IMPLEMENTATION_PLAN.md — Nexora Cloud POS Suite

## Execution Strategy

Nexora Cloud POS Suite is developed in disciplined, dependency-ordered phases using a single modular-monolith monorepo. Each phase must compile cleanly, pass strict TypeScript checks, pass automated tests, and update `PROJECT_STATUS.md` and the Feature Traceability Matrix before moving forward.

---

## Phase 0 — Workspace Inspection & Master Architecture (Current)
- [x] Inspect workspace (`c:\Users\hirun\OneDrive\Desktop\pos new`) and local toolchain (`node v24.3.0`, `npm 11.4.2`, `corepack`, `git 2.50.0`).
- [x] Confirm whether Shalom Foods or prior Nexora code exists in workspace (confirmed empty workspace; Shalom Foods code not yet supplied; safe read-only integration policy documented).
- [x] Author `AGENTS.md`, `IMPLEMENTATION_PLAN.md`, `PROJECT_STATUS.md`, `README.md`, `.env.example`.
- [x] Author master architecture docs (`docs/architecture/SYSTEM_ARCHITECTURE.md`, `docs/architecture/MULTI_TENANCY_AND_ISOLATION.md`, `docs/architecture/SECURITY_ARCHITECTURE.md`).
- [x] Author Software Requirements Specification (`docs/requirements/SRS.md`).
- [x] Author complete Feature Traceability Matrix (`docs/requirements/FEATURE_TRACEABILITY_MATRIX.md`).
- [x] Author ER diagrams and Database Dictionary (`docs/database/ER_DIAGRAM.md`, `docs/database/DATA_DICTIONARY.md`).

## Phase 1 — Monorepo & Application Foundation
- Configure `pnpm` workspace, shared `tsconfig.base.json`, ESLint, Prettier, Vitest, Jest.
- Implement shared packages:
  - `@nexora/types`, `@nexora/money`, `@nexora/permissions`, `@nexora/configuration`, `@nexora/validation`, `@nexora/utilities`, `@nexora/printing`, `@nexora/ui`.
- Design and generate Prisma schemas & initial SQL migrations for:
  - `database/control-plane` (clients, products, subscriptions, contracts, demo accounts, deployments, servers, backups, releases, support tickets, time-limited support access grants, audit logs).
  - `database/tenant-schema` (branches, warehouses, terminals, users, roles, sessions, MFA, catalogue, variants, barcodes, units, price lists, tax rules, inventory ledger, purchasing/GRNs, customers, shifts, sales, invoices, payments, returns, expenses, print jobs, outbox, idempotency, audit, plus Restaurant POS entities).
- Implement NestJS API foundation (`apps/api`):
  - Strict env validation, structured JSON logging (with PII/secret redaction), Helmet, CORS, rate limiting, global Zod/DTO validation, global error filter, OpenAPI/Swagger, health/readiness endpoints.
  - Bounded `TenantConnectionManager` with LRU pool eviction and per-tenant connection caps.
  - Argon2id password service, HttpOnly cookie sessions + CSRF token guard, TOTP MFA for privileged roles, quick cashier PIN unlock, RBAC + FeatureEntitlement guards, strict server-side TenantResolution guard.
  - Idempotency interceptor/service backed by `IdempotencyRecord`.
  - Branch, Warehouse, Terminal, User & Role management modules.

## Phase 2 — Universal POS Core (End-to-End Verified)
- Product Catalogue (products, variants, multiple barcodes, categories, brands, UoM & conversions, price lists, effective-dated tax rules, CSV bulk import validation preview).
- Suppliers, Purchase Orders, and idempotent Goods Received Notes (GRNs).
- Customers & Credit Accounts.
- Auditable Stock Movement Ledger (`InventoryBalance` + `StockMovement` with weighted average costing, atomic transactions, row-level locking, negative stock prevention by default, adjustments, transfers).
- Cash Register & Shift Management (open float, cash-in/out/drop, expected vs actual reconciliation, shortage/overage approval, immutable X/Z closing records).
- Sales & Checkout Engine:
  - Server-side authoritative pricing, line/invoice discounts, tax-inclusive/exclusive calculation, service charges, cash rounding.
  - Atomic transaction writing `Sale`, `SaleLine`, `Invoice`, `Payment`, `PaymentAllocation`, `StockMovement`, `InventoryBalance`, `RegisterShiftEntry`, `OutboxEvent`, `IdempotencyRecord`, `AuditEvent`.
  - Hold/resume pending carts, split/partial/credit payments, LankaQR/card manual recording clearly distinguished from verified gateway transactions.
- Returns, Refunds & Exchanges (linked reversals, quantity guard against double-refunding, restockable vs damaged routing, credit notes).
- Core Operational Reports & CSV exports (daily sales, product/category/cashier/payment breakdown, stock valuation, low stock, register summary).
- Receipt Printing Engine (58mm/80mm thermal HTML/ESC-POS builder, A4 invoice, reprint counter, demo watermark, local print bridge protocol).

## Phase 3 — Product 01: Restaurant POS (First Commercial Product)
- Evaluate Shalom Foods source code once provided (non-destructive inspection before integrating any reusable components).
- Implement backend `industries/restaurant` module:
  - Dining Areas & Tables (floor plan coordinates, capacity, occupancy, reservations, table transfer, table merge, optimistic concurrency version guard).
  - Menu modifiers, portion sizes, add-ons, combo items, sold-out/availability toggles.
  - Dine-in / Takeaway / Delivery orders, waiter assignments, course ordering, running open table bills.
  - Kitchen Order Tickets (KOT) & Bar Order Tickets (BOT) with idempotency keys, delta additional-item KOTs, cancellation tickets with manager approval, department printer routing.
  - Real-time Kitchen Display System (KDS) over tenant-scoped Socket.IO namespaces (`order:kot_created`, `kot:status_updated`, preparation timers).
  - Bill splitting (by item or equal/custom amount), bill merging, service charge, waiter tips, closing table upon checkout.
  - Recipes, Ingredients, yield costing, wastage, and single-deduction inventory policy (configurable: deduct on sale OR on kitchen preparation, never both).
- Build full Restaurant POS UI inside `apps/pos-web` (Floor Plan, Table Order Entry, Modifier Drawer, KOT dispatch, KDS board, Split Bill & Settlement, Recipe & Wastage Manager).

## Phase 4 — Nexora Super Admin Control Centre & Public Demo Portal
- Implement Control-Plane API modules (`tenants`, `subscriptions`, `demo-accounts`, `deployments`, `support-access`, `audit`, `servers`, `backups`, `releases`).
- Build `apps/super-admin` connected to real control-plane endpoints:
  - Overview dashboard (real DB aggregates), POS Product Registry, Client Directory (search/filter/sort/paginate/CSV), 13-step Assisted Client Onboarding & Provisioning wizard (allowlisted templates, zero raw shell access), Subscriptions/Contracts/Nexora Invoices, Demo & Private Trial management, Support Tickets & Time-Limited Support Access Grants, Activity Logs.
- Build `apps/demo-portal`:
  - Catalogue of all 15 POS products with transparent status (`Live Demo Available` only for verified products; `In Development` for unbuilt industries), instant isolated Restaurant POS sandbox launch, Private Trial request form (explicit opt-in consent), Guided Demo booking.

## Phase 5 — Retail Product Family (Products 02–07, 12–14)
- Product 02: Retail POS (high-speed continuous barcode checkout, bulk spreadsheet import, promotions, vouchers).
- Product 03: Clothing & Fashion POS (parent/variant size-colour-style matrix, variant-level inventory & exchanges, collections, sell-through & ageing).
- Product 04: Supermarket POS (PLU, weighted/price-embedded barcode parser, FEFO batches, multi-lane scale support, virtualised 50k+ catalogue search, shrinkage).
- Product 05: Hardware POS (base-unit conversion engine, fractional quantities, contractor/project accounts, quotation → sales order → partial delivery → invoice).
- Product 06: Mobile & Electronics POS (unique IMEI/dual-IMEI/serial tracking preventing double-sale, warranty claims, technician repair job cards without plaintext unlock codes).
- Product 07: Wholesale POS (tiered B2B pricing, MOQ, picking/packing lists, delivery notes without double stock deduction, cheque & ageing).
- Product 12: Auto Parts POS (OEM/interchange numbers, verified vehicle fitment lookup, bin locations, core deposits, workshop accounts).
- Product 13: Bookshop POS (ISBN-10/13 validation, book metadata, school bundles, publisher consignment stock ownership & settlement).
- Product 14: Cosmetics POS (shade/fragrance/PAO tracking, FEFO batches, segregated tester/sample stock, consultant commissions).

## Phase 6 — Food & Service Expansion (Products 08–10)
- Product 08: Bakery POS (production batches, BOM raw-material consumption → finished goods without double deduction, custom cake orders & deposits, daily shelf-life wastage).
- Product 09: Café & Fast Food POS (counter-service streamlined UI reusing Restaurant engine without mandatory tables, drink customisations, customer collection queue display).
- Product 10: Salon & Spa POS (service durations, staff schedules, chair/room double-booking prevention, packages/memberships, service commissions with refund reversal, optional consumable deduction).

## Phase 7 — Healthcare Products (Products 11 & 15) — Dedicated Security Boundary
- Gather clinician/pharmacist/regulatory sign-off before enabling real patient data.
- Provision separate healthcare production infrastructure and strict PHI audit/encryption boundaries.
- Product 11: Pharmacy POS (generic/brand/strength/dosage, strict batch FEFO, hard-block expired/quarantined/recalled stock, prescription verification, authorised dispensing, label printing, zero AI prescribing/auto-substitution).
- Product 15: Clinic & Dispensary Management System (separate patient records with consent, privacy-safe queue, doctor-only consultation workspace, signed amendments, doctor-authored prescriptions, partial dispensing, clinic billing, restricted reception/cashier/dispenser RBAC, purpose-limited audited support access).

## Phase 8 — Production Readiness, Verification & Rollout
- Hardened Hostinger KVM VPS Docker Compose + Nginx + Let's Encrypt SSL + firewall + SSH hardening.
- Automated encrypted off-server backups (PostgreSQL `pg_dump` + age/GPG encryption + remote object storage) + documented restore drills verifying RPO/RTO.
- Lightweight Prometheus/cAdvisor/health monitoring & certificate/backup alerting.
- Full test suite: unit, PostgreSQL integration, concurrency (double-checkout, last-item race, duplicate KOT, concurrent table edit), OWASP security isolation, Playwright E2E, and k6 load tests against 50k variants / 1M sale lines.
- Complete manuals (Administrator, Cashier, Onboarding, Hardware, Demo Setup, Developer Guide, Release & Rollback runbooks).

## Phase 9 — Commercial Operation & Iterative Scaling
- Staged client-by-client semantic-version releases, telemetry-driven tuning, and capacity scaling (KVM 1 → KVM 2/4 or dedicated DB/demo nodes) backed by measured resource metrics.
