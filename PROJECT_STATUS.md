# PROJECT_STATUS.md — Nexora Cloud POS Suite

**Last Updated**: 2026-12-23  
**Current Execution Stage**: **All 15 Commercial POS Product Editions Implemented & Verified in Isolated Dev/Test on Docker PostgreSQL 16 and Real Google Chrome** (`13` Commercial Editions in `TESTING` + `2` Healthcare Editions — Pharmacy & Clinic — Implemented in Isolated Fictional-Patient Dev Mode and `BLOCKED` from Commercial Production/Real PHI pending SLMC/NMRA/PDPA Review), plus **Universal POS Core**, **Super Admin Control Centre**, and **Public Demo Portal**.

---

## 1. Environment & Database Persistence (Docker PostgreSQL 16)

| Component | Status | Actual Localhost / Path |
| --- | --- | --- |
| **PostgreSQL Runtime** | Running (`docker compose`, `postgres:16-alpine`, strict UTF-8, `embedded-postgres` removed, pre-cleanup backup retained at `C:\Users\hirun\.nexora-pos-backups\pre-cleanup-2026-12-23\`) | Control: `127.0.0.1:5432` (`posnew_pg_control_data`, `44.54 MiB` RAM), Tenant: `127.0.0.1:5433` (`posnew_pg_tenant_data`, `153.9 MiB` RAM) |
| **Control-Plane DB** | Versioned SQL Migration (`20261223000000_init`) Deployed & Seeded | `nexora_control_plane` (Prisma Studio: `http://localhost:5556`) |
| **Tenant Demo DB** | 5 Versioned SQL Migrations Deployed (`20261223000000_init`, `20261223000100_retail_fashion`, `20261223000200_supermarket_hardware_wholesale`, `20261223000300_mobile_autoparts_bookshop_cosmetics`, `20261223000400_bakery_cafe_salon_healthcare`) | `nexora_tenant_demo_restaurant` (Prisma Studio: `http://localhost:5555`) |
| **NestJS API & Swagger** | Running | `http://localhost:4000/api/docs` (`/api/v1/health`) |
| **Commercial POS Web** | Running (multi-edition isolated localhost demo via `?edition=<code_name>&mode=demo`) | `http://localhost:5173/` |
| **Super Admin Control Centre** | Running | `http://localhost:5174/` |
| **Public Demo Portal** | Running | `http://localhost:5175/` |
| **Local ESC/POS Print Bridge** | Running (Loopback Only) | `http://127.0.0.1:9100/health` |

---

## 2. Automated Verification Summary (2026-12-23)

| Verification Gate | Command | Result | Coverage |
| --- | --- | --- | --- |
| **ESLint** | `pnpm lint` | **PASSED** (`0` errors, `0` warnings) | All 15 workspace packages & apps |
| **Strict TypeScript** | `pnpm typecheck` | **PASSED** (`15/15` workspaces) | `strict: true` everywhere |
| **Unit Tests (Vitest)** | `pnpm test:packages` | **PASSED** (`7/7` files, **`25/25`** tests) | `money`, `permissions`, `utilities`, `validation`, `configuration`, `printing`, `print-bridge` |
| **Live Docker PG 16 Integration, Security & Concurrency (Jest)** | `TEST_TENANT_DATABASE_URL=... TEST_CONTROL_DATABASE_URL=... pnpm --filter @nexora/api test -- --runInBand` | **PASSED** (`10/10` suites, **`35/35`** tests, `0` failed) | Crypto/TOTP/PHI redaction; tenant/CSRF/entitlement guards; hardened OOXML `.xlsx` adversarial parser (`xlsx-parser.spec.ts` — ZIP traversal, zip-bomb ratio, XXE DOCTYPE/ENTITY, oversized XML, unsupported compression, valid parse); Universal Core + configurable `loyaltyEarnPerMinor`; Control Plane; all 15 industry editions including concurrent dual-IMEI sale lock, concurrent salon chair double-booking lock, single-deduction Bakery BOM, segregated Bookshop consignment & Cosmetics tester stock, and Healthcare boundary/FEFO/no-substitution/PHI-free audit guards |
| **Playwright Real Chrome Acceptance** | `RUN_LIVE_E2E=1 pnpm exec playwright test tests/e2e/restaurant-workflow.spec.ts` | **PASSED** (**`15/15`** browser tests in `29.4s`, `0` failed) | Demo Portal, Super Admin Control Centre, and all 15 industry POS editions (Restaurant + SI/TA i18n, Retail, Fashion, Supermarket, Hardware, Wholesale, Mobile, Auto Parts, Bookshop, Cosmetics, Bakery, Café, Salon, Pharmacy dev sandbox, Clinic dev sandbox) |
| **Production Builds** | `pnpm build` | **PASSED** (`15/15` workspaces) | `pos-web` core `26.22 kB` gzip + vendor `67.41 kB` gzip; lazy industry chunks: `Cafe` `1.80 kB`, `Healthcare` `2.17 kB`, `Salon` `2.31 kB`, `Cosmetics` `2.41 kB`, `Supermarket` `2.94 kB`, `AutoParts` `2.97 kB`, `Bakery` `3.02 kB`, `Trade` `3.04 kB`, `Bookshop` `3.06 kB`, `Retail` `3.72 kB`, `Fashion` `3.74 kB`, `Mobile` `3.88 kB`, `FloorPlan` `5.19 kB` |
| **Local API Concurrency Probe (Dev Host)** | 400 concurrent requests (10 simulated cashiers) against live NestJS API + Docker PG 16 | **MEASURED** (`0` errors) | `/health`: p50 `12.6ms`, p95 `31.2ms`, p99 `37.5ms` (`626 req/s`); `/public/demo-portal/catalog`: p50 `21.4ms`, p95 `32.1ms`, p99 `44.2ms` (`446 req/s`); `/branches`: p50 `45.7ms`, p95 `59.3ms`, p99 `63.0ms` (`208 req/s`); `/products?page=1&pageSize=25`: p50 `100.7ms`, p95 `139.4ms`, p99 `168.9ms` (`97 req/s`). **Note**: Local dev baseline only — `k6` is not installed locally and Hostinger KVM 1 capacity is **NOT YET CERTIFIED** until `tests/performance/checkout-load.k6.js` runs on an actual staging KVM 1 VPS. |

---

## 3. Per-Product Honest Readiness Report (All 15 Products)

| # | Product | Migration | Backend & Lazy Frontend | Automated Tests (PG + Chrome) | Demo Readiness | Production Readiness | Hardware / External / Regulatory Blockers |
| --- | --- | --- | --- | --- | --- | --- | --- |
| — | **Universal POS Core** | Deployed (5 SQL migrations) | Complete (incl. configurable `loyaltyEarnPerMinor`, `isSoldOut` lock, `deductOnSale` flag) | **All Passed / 0 Failed** | Ready (Sandbox) | `TESTING` | Physical 58/80mm printer test; Card/LankaQR merchant gateway (`MANUAL_EXTERNAL`); staging KVM 1 k6 & off-server backup restore drill |
| — | **Super Admin & Demo Portal** | Deployed (`control-plane init`) | Complete (15-product readiness gate, 13-step onboarding, subscriptions, contracts, invoices/payments, VPS telemetry, backups, releases, tickets, `SupportAccessGrant`, MFA, private trials & clean conversion) | **Passed / 0 Failed** | Ready (Internal) | `TESTING` | Live Hostinger VPS provisioning templates, SMTP/email delivery config, off-server backup restore drill |
| **01** | **Restaurant POS** | `init` | Floor plan, reservations (`409` conflict guard), KOT/BOT, Socket.IO KDS, split/merge bills, recipes, wastage, analytics | **Passed / 0 Failed** | `TESTING` (`demoPublished: false`) | `TESTING` | Physical kitchen/thermal printer routing test; staging k6 benchmark |
| **02** | **Retail POS** | `retail_fashion` | Hardened CSV + `.xlsx` importer, barcode labels, checkout promos/BOGO/bundles/coupons, gift vouchers, configurable loyalty + reversal, customer pricing | **Passed / 0 Failed** | `TESTING` (`demoPublished: false`) | `TESTING` | Dedicated isolated retail demo DB; physical barcode scanner & label printer validation |
| **03** | **Clothing & Fashion POS** | `retail_fashion` | Collections/markdowns, Size×Colour variant stock matrix, atomic exchanges (+ price diff), layaway deposit/cancel/settle, commissions + reversal, sell-through | **Passed / 0 Failed** | `TESTING` (`demoPublished: false`) | `TESTING` | Dedicated isolated fashion demo DB; physical garment label printer test |
| **04** | **Supermarket POS** | `supermarket_hardware_wholesale` | High-speed lane, PLU, weight/price scale barcodes, strict FEFO batch selection blocking expired/quarantined stock, pack break, shrinkage, reorder, manager void, dept/hourly/cashier reports | **Passed / 0 Failed** | `TESTING` (`demoPublished: false`) | `TESTING` | Direct USB/RS-232 weighing-scale hardware bridge test; 50k SKU / multi-lane staging k6 benchmark |
| **05** | **Hardware POS** | `supermarket_hardware_wholesale` | Fractional base-unit conversions, contractor/project accounts, trade tiers, Quotation → SO → Partial Delivery → Backorder → Single-Deduction Invoice, advances, cheques, warranties | **Passed / 0 Failed** | `TESTING` (`demoPublished: false`) | `TESTING` | Dedicated hardware demo DB; A4 invoice & delivery note print testing |
| **06** | **Mobile & Electronics POS** | `mobile_autoparts_bookshop_cosmetics` | Dual-IMEI intake, row-locked concurrent single-sale IMEI protection, warranty claims & HTML certificates, trade-ins, installments, repair job cards blocking plaintext passcodes, spare parts consumption & repair profitability | **Passed / 0 Failed** | `TESTING` (`demoPublished: false`) | `TESTING` | Dedicated mobile demo DB; IMEI barcode scanner & warranty certificate printer test |
| **07** | **Wholesale POS** | `supermarket_hardware_wholesale` | Wholesale tiers, customer pricing, PO refs, stock reservations, partial dispatch, backorders, single stock deduction, settlements, cheques, sales rep commissions, customer profitability | **Passed / 0 Failed** | `TESTING` (`demoPublished: false`) | `TESTING` | Dedicated wholesale demo DB; picking/packing slip print verification |
| **08** | **Bakery POS** | `bakery_cafe_salon_healthcare` | Atomic BOM production batches consuming raw materials once (`deductOnSale: false` preventing double-deduction on retail sales), yield/loss costing, shelf-life batches, custom cake orders & calendar | **Passed / 0 Failed** | `TESTING` (`demoPublished: false`) | `TESTING` | Dedicated bakery demo DB; counter printer & outlet transfer SOP validation |
| **09** | **Café & Fast Food POS** | `bakery_cafe_salon_healthcare` | Table-free quick counter queue, drink size/ice/sugar preferences, customer collection board, instant sold-out checkout lock, packaging inventory, peak-hour & prep-time analytics | **Passed / 0 Failed** | `TESTING` (`demoPublished: false`) | `TESTING` | Dedicated café demo DB; dual-screen customer collection monitor & cup-label printer check |
| **10** | **Salon & Spa POS** | `bakery_cafe_salon_healthcare` | Transactional `pg_advisory_xact_lock` chair/room/stylist double-booking guard, staff-specific pricing, service-only zero retail stock deduction (optional consumables), packages, deposits, tips & reversible commissions | **Passed / 0 Failed** | `TESTING` (`demoPublished: false`) | `TESTING` | Dedicated salon demo DB; approved SMS/WhatsApp reminder provider integration |
| **11** | **Pharmacy POS** | `bakery_cafe_salon_healthcare` | Medicine catalogue (generic/brand/strength/NMRA/schedule/MRP), strict FEFO blocking expired/recalled/quarantined batches, Rx verification, zero unsupervised drug substitution, partial dispensing, batch recall trace, medication labels | **Passed (Dev Sandbox) / 0 Failed** | **Never Public w/ Real PHI** (`IN_DEVELOPMENT`, `demoPublished: false`) | **`BLOCKED`** | **Mandatory regulatory gate**: SLMC/NMRA pharmacist & regulatory review + dedicated healthcare VPS ([HEALTHCARE_CLINICAL_QUESTIONNAIRE.md](./docs/requirements/HEALTHCARE_CLINICAL_QUESTIONNAIRE.md)) |
| **12** | **Auto Parts POS** | `mobile_autoparts_bookshop_cosmetics` | OEM/manufacturer/interchange numbers, verified vehicle make/model/year/engine compatibility (requiring `verifiedSource`), shelf bins, refundable battery/core deposits, slow-moving & profitability reports + Trade B2B workshop accounts | **Passed / 0 Failed** | `TESTING` (`demoPublished: false`) | `TESTING` | Dedicated auto-parts demo DB; verified supplier EPC fitment import |
| **13** | **Bookshop POS** | `mobile_autoparts_bookshop_cosmetics` | Strict ISBN-10/13 check-digit validation + auto-barcode linking, author/publisher/grade search, school booklists, segregated publisher consignment ledger (never mixing with owned `InventoryBalance`), returns & settlements | **Passed / 0 Failed** | `TESTING` (`demoPublished: false`) | `TESTING` | Dedicated bookshop demo DB; institutional invoice print testing |
| **14** | **Cosmetics POS** | `mobile_autoparts_bookshop_cosmetics` | Shade/hex/fragrance/skin-type/PAO metadata, customer beauty profiles, segregated non-sellable tester & sample stock + consumption reports, brand/shade profitability + Fashion variants & Supermarket FEFO | **Passed / 0 Failed** | `TESTING` (`demoPublished: false`) | `TESTING` | Dedicated cosmetics demo DB; shade label printing verification |
| **15** | **Clinic & Dispensary Management** | `bakery_cafe_salon_healthcare` | Isolated `ClinicPatient` (fictional dev-only flag + duplicate check), privacy-safe token-only waiting queue, doctor-only signed immutable encounters + append-only amendments, doctor-authored Rx, partial dispensary dispensing, PHI-free audit logs, commercial `PRODUCTION` boundary block | **Passed (Dev Sandbox) / 0 Failed** | **Never Public w/ Real PHI** (`IN_DEVELOPMENT`, `demoPublished: false`) | **`BLOCKED`** | **Mandatory clinical & privacy gate**: Participating SLMC doctor, NMRA pharmacist, and Sri Lanka PDPA specialist sign-off + separate healthcare production infrastructure |

---

## 4. External Gates Required Before Commercial Launch
1. **Staging Hostinger KVM 1 VPS Load & Resource Certification**: Install `k6` and execute `tests/performance/checkout-load.k6.js` with representative 50k-variant / 1M-sale-line datasets to measure true VPS CPU/RAM/PostgreSQL connection saturation before selling multi-tenant slots.
2. **Encrypted Off-Server Backup & Clean Restore Drill**: Execute `infrastructure/backup/` scripts against staging PostgreSQL and prove full point-in-time recovery.
3. **Physical POS Hardware Matrix**: Validate 58mm/80mm USB/LAN ESC/POS receipt printers, kitchen printers, cash drawers, barcode label printers, HID barcode scanners, and weighing scales via `apps/print-bridge`.
4. **Sri Lankan Payment Gateway & Notification Providers**: Integrate and webhook-verify approved Card/LankaQR merchant providers and opt-in SMS/SMTP services (until then, external card/QR payments remain transparently recorded as `MANUAL_EXTERNAL`).
5. **Healthcare Clinical, Pharmacy & PDPA Sign-Off**: Complete all sign-offs in `docs/requirements/HEALTHCARE_CLINICAL_QUESTIONNAIRE.md` before accepting any real patient record in Pharmacy POS or Clinic & Dispensary Management.

## Shalinda ? 29/12/2026 ? IN_PROGRESS

See [20-page audit and remaining work](docs/requirements/SHALINDA_AUDIT.md). SA-18/21/22/24, POS-24, ELE-01/02/03 and AUT-01 received targeted fixes. Lint, type checking, builds and 54 non-database tests passed. PostgreSQL 16 image download stalled. Database and browser acceptance, physical hardware, provider and recovery gates remain open. No readiness changes.

### Shalinda control-plane increment ? 29/12/2026

SA-18, SA-19, SA-20 and SA-26 remain IN_PROGRESS. See SHALINDA_AUDIT.md for scope. PostgreSQL 16 is running with seven migrations applied across both databases. Lint, typecheck, build, 34 Vitest, 40 Jest including live database tests, and 16 live Playwright checks passed. A parallel retail test observed 17 instead of 35 loyalty points during a temporary shared rate change. Live Jest suites now run serially with concurrent operations inside tests preserved. No live provisioning, deployment or recovery claim.

### Shalinda industry and recovery increment ? 29/12/2026

- ELE-02 IN_PROGRESS at /mobile/devices. MobileModulesPage and mobile.controller/service use WarrantyRecord and Sale for branch-scoped GET mobile/warranties, GET mobile/warranties/:id/certificate and POST mobile/warranties/:id/claim. Claims lock the warranty. Replacement stock must match variant and sale branch. Certificate preview and claims are available with permission. Replacement selection, trade-in settlement and installment schedule UI remain open.
- AUT-03 IN_PROGRESS at /auto-parts/fitment. POST auto-parts/core-exchanges/:id/return conditionally updates HELD within the store credit transaction. Concurrent retry coverage checks a single credit. Deposit capture and cash settlement reconciliation remain open.
- AUT-04 IN_PROGRESS at /auto-parts/fitment. PartsReport.tsx calls GET auto-parts/reports/analytics with branch, page and 7?365 day filters. AutoPartSpec, InventoryBalance and completed sale lines drive quantity, cost and slow stock figures. Quantity fields now use decimal strings. Line margin excludes return adjustments and is not net profit. Large-dataset benchmarks remain open.
- No tenant migration was required. Lint, typecheck, build, 34 Vitest and 40 live Jest tests passed. All 16 Playwright tests passed after adding explicit column scopes. The local check-development-restore.sh drill streamed custom dumps into a new isolated PostgreSQL 16 instance on tmpfs and matched selected table counts for both databases. No off-site, encrypted recovery, WAL or RTO claim.

### Shalinda payment settings increment ? 29/12/2026

POS-25 IN_PROGRESS. Tenant migration 20261229000200_branch_payment_methods adds Branch.paymentMethods and paymentVersion, initially retaining every existing method. /settings uses BranchPayments.tsx and GET branches. PATCH branches/:branchId/payment-methods requires core.pos, settings.update, branch membership and a current version. /pos filters the existing checkout choices. The shared branch policy in apps/api/src/modules/branches/payment-policy.ts locks settings for checkout and mobile serialized-device sales. No external gateway authorization, webhook verification, automated settlement or electronic refund support is claimed.

Both development databases are healthy. All eight migrations applied, including this additive migration. Lint, strict type checking, builds, 34 Vitest, 42 Jest including PostgreSQL integration, and 16 live Chrome tests passed. New tests cover competing saves, audit count, validation, disabled split tender and settings visibility. The Compose port variables replace the temporary override. CI now starts both local databases on its existing triggers. YAML, shell syntax and backup regression passed locally. Hosted execution remains unverified.

### SA-23 and POS-24 ? TESTING

Control-plane migration 20261229000300_managed_devices adds ManagedDevice and DeviceActivity. Super Admin DevicesSection.tsx at / uses GET control-plane/devices and POST control-plane/devices/:id/revoke with deployment permission. POS /printing uses DevicePairing.tsx and the printing module's devices.controller.ts and devices.service.ts. GET/POST printing/devices, POST pair, heartbeat and :id/revoke require core.printing, authorized branches and print execution or printer management permissions. Existing Terminal and PrinterProfile records remain tenant-local. See docs/deployment/HARDWARE_COMPATIBILITY.md for limitations. An expired registration must be revoked before replacement.

Existing PostgreSQL 16 services restarted with preserved data. Prisma generation, migrations, fictional seeds, lint, type checking, builds, 37 Vitest, 43 Jest and 17 Chrome tests passed. Pairing and revocation have live software coverage. Physical routing, full device driver support and hardware certification remain open.

### SA-23 and POS-24 credential rotation (TESTING)

POS /printing calls POST printing/devices/rotate with core.printing, printer management permission, authorized branch and current HttpOnly cookie. ManagedDevice digest replacement and DeviceActivity audit are atomic. Pairing expiry remains unchanged. No schema change. Local lint, type checking, production build, 37 Vitest, 43 Jest and 17 live browser tests passed. PostgreSQL coverage includes concurrent replacement, replay, tenant and branch isolation and revocation. Protected physical dispatch and staging acceptance remain open.
