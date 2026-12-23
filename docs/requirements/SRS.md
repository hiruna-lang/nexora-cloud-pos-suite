# Software Requirements Specification (SRS) — Nexora Cloud POS Suite

**Document Version**: 1.0  
**Owner**: Nexora Digital Solutions, Sri Lanka  
**Scope**: Enterprise Cloud-Based POS & Business Management Platform (15 Industry Editions + Super Admin Control Centre + Public Demo Portal)

---

## 1. Purpose & Business Context

Nexora Cloud POS Suite enables Nexora Digital Solutions to build reusable cloud POS software once, demonstrate working editions online, issue expiring trial accounts, onboard and provision commercial clients into isolated databases, maintain versioned software updates centrally, and provide audited remote support without duplicating source repositories per client.

## 2. System Actors & Roles

| Domain | Roles |
| --- | --- |
| **Nexora Control Plane** | `NEXORA_SUPER_ADMIN`, `NEXORA_SUPPORT_ENGINEER`, `NEXORA_BILLING_ADMIN`, `NEXORA_DEVELOPER` |
| **Universal Commercial POS** | `BUSINESS_OWNER`, `BUSINESS_ADMIN`, `BRANCH_MANAGER`, `CASHIER`, `SALESPERSON`, `STOREKEEPER`, `ACCOUNTANT`, `AUDITOR` |
| **Restaurant & Café** | `WAITER`, `KITCHEN_STAFF` |
| **Salon & Spa** | `SALON_EMPLOYEE`, `RECEPTIONIST` |
| **Pharmacy & Clinic (Healthcare)** | `DOCTOR`, `PHARMACIST`, `AUTHORISED_DISPENSER`, `RECEPTIONIST` |

Only roles permitted for a tenant's active `ProductEdition` are displayed in user management and allowed during role assignment.

## 3. Functional Requirements Summary

### 3.1 Platform & Control Plane (`CP-*`)
- **CP-01 Multi-Tenant Routing**: Resolve tenant by validated hostname/subdomain; bind sessions to tenant; reject cross-tenant access.
- **CP-02 Super Admin Dashboard**: Real DB aggregates for clients, active/expiring demos, contract renewals, outstanding Nexora invoices, ARR, server telemetry, failed backups, open tickets, recent audit logs.
- **CP-03 Product Registry**: Manage all 15 POS products, modules, pricing, versions, demo visibility, and commercial readiness gates (cannot mark `AVAILABLE` without passing tests).
- **CP-04 Client Management**: Full CRM/operational record per client with search, filter, sort, pagination, and CSV export.
- **CP-05 13-Step Assisted Client Onboarding**: Register business → product → branding/locale → branches/terminals/limits → modules → commercial contract → isolated DB provisioning + migrations → subdomain assignment → approved deployment template → admin invitation → health check → installation/training → activation.
- **CP-06 Public Demo Portal & Private Trials**: Honest showcase of all 15 products, live isolated sandbox per available product, time-limited private trials (1/7/14/custom days), demo receipt watermarks, auto-expiry & cleanup, trial-to-paid clean provisioning.
- **CP-07 Subscriptions & Nexora Billing**: One-time setup/software/customisation/hardware fees, annual hosting & maintenance, renewal tracking, grace periods, payment receipts, status lifecycle without deleting client data on expiry.
- **CP-08 Audited Remote Support**: Ticket tracking + time-limited, read-only-by-default `SupportAccessGrant` with automatic expiry and audit logging.
- **CP-09 Releases, Backups & Monitoring**: Semantic versions, client version tracking, staged rollout tracking, automated encrypted off-server backup job records, server health telemetry.

### 3.2 Universal POS Core (`CORE-*`)
- **CORE-01 Auth, RBAC, MFA & Cashier PIN**: Argon2id passwords, HttpOnly cookie sessions, CSRF protection, rate limiting, TOTP MFA for privileged roles, quick terminal cashier PIN unlock, session revocation, branch-scoped permissions.
- **CORE-02 Business, Branches, Warehouses & Terminals**: Company branding, LKR/Asia/Colombo defaults, effective-dated tax rules, service charges, sequential invoice numbering, receipt profiles.
- **CORE-03 Product Catalogue**: Products, variants, multiple barcodes, categories, brands, UoM & base-unit conversions, price lists, stock/non-stock/service/bundle/batch/serial/expiry flags, CSV bulk import with column mapping & validation preview.
- **CORE-04 Keyboard-First POS Billing**: Barcode focus, instant search, category tabs, favourites, quantity/unit edits, line & invoice discounts, authorised price override, hold/resume bills, split/partial/credit payments, cash change, receipt print/reprint, keyboard shortcuts.
- **CORE-05 Payment Recording**: Cash, Card (manual external), Bank Transfer, LankaQR (manual external), Credit, Cheque, Gift Voucher, Store Credit, Mixed, Advance, Refund — with duplicate prevention and clear distinction from electronically verified gateway payments.
- **CORE-06 Cash Register & Shifts**: Open float, cash-in/out, petty cash/expenses, cash drops, expected vs actual reconciliation, manager shortage/overage approval, X report, immutable Z closing report.
- **CORE-07 Returns, Refunds & Exchanges**: Original invoice lookup, full/partial returns, over-refund prevention, manager approval, restockable vs damaged classification, linked credit note / reversal without deleting original invoice.
- **CORE-08 Auditable Stock Movement Ledger**: Opening, GRN, sales deduction, sales return, supplier return, transfers (dispatch/receive), adjustments (approved), physical counts, weighted average costing, negative-stock prevention by default, row-level concurrency locking.
- **CORE-09 Purchasing & Suppliers**: Suppliers, purchase orders with approval, partial receiving via idempotent GRNs (no duplicate stock addition), supplier invoices, partial settlements, debit notes, statements.
- **CORE-10 Customers & Credit**: Customer profiles, groups, custom pricing, credit limits, statements, ageing, loyalty points, store credit, gift vouchers (strictly separate from healthcare patient records).
- **CORE-11 Pricing & Promotions**: Retail/wholesale lists, fixed/percentage/quantity/bundle/time promotions, deterministic stacking rules, server-side authoritative calculation.
- **CORE-12 Financial Summaries & Reports**: Daily/weekly/monthly/annual sales, by product/category/cashier/branch/payment, gross profit & COGS, stock valuation, low/expiring stock, cash register summaries, expenses, audit log — server-paginated with CSV/printable exports.
- **CORE-13 Printing & Hardware**: 58mm/80mm thermal receipts, A4 invoices, kitchen/bar tickets, Sinhala/Tamil UTF-8 & raster-print bridge contract, department routing, reprint tracking, non-blocking print queue (printer failure never duplicates a sale).

### 3.3 Industry Editions (`IND-01` through `IND-15`)
- **IND-01 Restaurant POS (Priority #1)**: Floor plans, dining areas, tables (capacity/occupancy/reservations/transfer/merge with concurrency versioning), dine-in/takeaway/delivery orders, modifiers/portions/add-ons/combos/courses, open running table bills, idempotent KOT/BOT printing & department routing, Socket.IO Kitchen Display System (preparing/ready/served + timers), cancellation tickets with approval, split/merge bills, service charge & tips, recipes/BOM/yield/costing/wastage with single-deduction stock policy.
- **IND-02 Retail POS**: Continuous barcode checkout, multi-price lists, promotions, bulk CSV import.
- **IND-03 Clothing & Fashion POS**: Variant matrices (size/colour/style/material), variant-level stock & exchanges, collections, markdowns, layaway, sell-through & ageing.
- **IND-04 Supermarket POS**: High-speed multi-lane checkout, PLU, weight/price-embedded barcodes, pack/unit conversions, FEFO expiry batches, virtualised 50k+ catalogue search, shrinkage.
- **IND-05 Hardware POS**: Base-unit fractional billing, contractor/project accounts, quotation → sales order → partial delivery → invoice, yard stock.
- **IND-06 Mobile & Electronics POS**: Unique IMEI/dual-IMEI/serial tracking (no double sale), warranty records/claims, technician repair job cards (no plaintext unlock codes), trade-ins.
- **IND-07 Wholesale POS**: Tiered B2B pricing, MOQ, picking/packing lists, delivery notes without double stock deduction, cheque tracking & ageing.
- **IND-08 Bakery POS**: BOM raw-material consumption into finished production batches (no double deduction on sale), custom cake orders & deposits, shelf-life & wastage.
- **IND-09 Café & Fast Food POS**: Streamlined counter UI reusing Restaurant engine without forced tables, drink customisations, customer collection queue.
- **IND-10 Salon & Spa POS**: Service catalogue/durations, staff schedules, chair/room double-booking prevention, packages/memberships, commissions with refund reversals, optional consumables.
- **IND-11 Pharmacy POS (Healthcare Gate)**: Generic/brand/strength/dosage, strict batch FEFO, hard-block expired/quarantined/recalled medicine, prescription verification, authorised dispensing, label printing, zero AI prescribing.
- **IND-12 Auto Parts POS**: OEM/interchange part numbers, verified vehicle fitment lookup, bin locations, refundable core deposits, workshop accounts.
- **IND-13 Bookshop POS**: ISBN-10/13 validation, book metadata, school booklist bundles, publisher consignment ownership & settlement.
- **IND-14 Cosmetics POS**: Shade/fragrance/PAO variants, FEFO batches, segregated non-sellable tester/sample stock, consultant commissions.
- **IND-15 Clinic & Dispensary (Healthcare Gate)**: Isolated healthcare environment, patient consent/demographics/allergies, privacy-safe queue, doctor-only consultation & signed amendments, doctor-authored prescriptions, partial dispensing, clinic billing, restricted reception/cashier/dispenser RBAC, purpose-limited audited support.

## 4. Non-Functional Requirements
- **Monetary Precision**: Integer minor units (cents) or exact PostgreSQL `NUMERIC(18,4)` — zero floating-point drift.
- **Sri Lankan Localisation**: `LKR`, `Asia/Colombo`, `DD/MM/YYYY`, UTF-8 English/Sinhala/Tamil, Sri Lankan phone patterns, configurable effective-dated VAT.
- **Performance Targets** (verified via benchmark suite before claiming compliance): Cart UI < 100ms, Search p95 < 300ms, Billing API p95 < 500ms, Checkout < 1.5s E2E, LCP ≤ 2.5s, INP ≤ 200ms, CLS ≤ 0.1.
- **Backup & Recovery**: Automated encrypted off-server backups targeting RPO ≤ 15 min / RTO ≤ 2 hours once validated via restore drills.
