# Hiruna — Page-Wise Development Allocation & Implementation Register

**Owner**: **Hiruna**  
**Source Specification**: `Nexora_Page_Wise_Development_Allocation.pdf` (26 Dec 2026) & `MASTER_REQUIREMENTS.md`  
**Last Updated**: 2026-12-29  
**Ownership Mandate**: Super Admin client & configuration (`SA-01`–`SA-08`), Common POS settings/access/governance/offline sync (`POS-01`–`POS-09`), Service & Healthcare industry pages (`REST-01`–`REST-08`, `BAK-01`–`BAK-05`, `CAF-01`–`CAF-04`, `SAL-01`–`SAL-04`, `PHA-01`–`PHA-02`, `CLN-01`–`CLN-03` fictional sandbox only), plus shared configuration/security/offline engineering foundations.

> **Strict Boundary Adherence**: Zero duplication or overwrite of **Isara's** commercial billing/inventory/purchasing/retail/trade pages (`SA-09`–`SA-17`, `POS-10`–`POS-23`, `POS-27`, `RET-*`, `FAS-*`, `SUP-*`, `HDW-*`, `WHO-*`, `BKS-*`, `COS-*`), **Shalinda's** operational infrastructure/hardware/electronics/auto-parts pages (`SA-18`–`SA-26`, `POS-24`–`POS-26`, `ELE-*`, `AUT-*`), or **Kaveen's** Demo Portal & shared UX presentation pages (`DEMO-01`–`DEMO-09`, `UX-01`–`UX-09`).

---

## 1. Additive Database Migrations Delivered by Hiruna

| Database | Migration Name | Models & Columns Added | Status |
| --- | --- | --- | --- |
| **Control-Plane DB (`:5432`)** | `20261229000100_hiruna_config_governance` | `Client.idempotencyKey`, `Client.onboardingDraftJson`, `Client.activeConfigRevision`, `Client.archivedAt`, `ClientConfigRevision`, `TenantGovernanceRequest` | Deployed on Docker PG 16 |
| **Tenant DB (`:5433`)** | `20261229000100_hiruna_pos_governance_offline_service` | `TenantPolicyRule`, `ApprovalRequest`, `CustomFieldDefinition`, `OfflineSyncRecord`, `TenantDataExportRequest`, `TableReservation.isWaitlisted`, `RestaurantOrder.fulfillmentStatus` / `deliveryAddress` / `customerContact`, `SalonAppointment.recurrenceGroupId` / `recurrenceRule` | Deployed on Docker PG 16 |

---

## 2. Super Admin: Client & Configuration (`SA-01` – `SA-08`)

App: `apps/super-admin` (`http://localhost:5174`) + `apps/api/src/modules/tenants/control-plane.*` + `packages/configuration`

| Page ID | Logical Screen | Actual Route / Component | API Endpoints | Prisma Models | Handoff / Boundary | Status | Blockers / Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `SA-01` | Platform overview | `apps/super-admin/src/App.tsx` (`overview` tab) | `GET /control-plane/overview` | `Client`, `ProductEdition`, `DemoAccount`, `NexoraInvoice`, `ServerNode`, `BackupJob`, `SupportTicket` | Shell & route guards owned by Hiruna; consumes Isara commercial & Shalinda operational summaries | `VERIFIED` | None (internal) |
| `SA-02` | Clients / Client detail | `apps/super-admin/src/App.tsx` (`clients` tab) + `ClientConfigManagerModal` | `GET /control-plane/clients`, `POST /control-plane/clients/:id/lifecycle`, `GET /control-plane/clients/export.csv` | `Client`, `AdminAuditLog` | Validated lifecycle (`ACTIVE` requires Step >= 10 and non-healthcare; `CANCELLED` sets `archivedAt` preserving data) | `VERIFIED` | None (internal) |
| `SA-03` | Onboarding wizard | `apps/super-admin/src/App.tsx` (Register Client & 13-Step Modal) | `POST /control-plane/clients`, `PATCH /control-plane/clients/:id/onboarding` | `Client` (`idempotencyKey`, `onboardingDraftJson`, `onboardingStep`) | Retrying with same `idempotencyKey` replays existing client; Shalinda runs infrastructure provisioning jobs (`SA-20`) | `VERIFIED` | Live VPS provisioning jobs owned by Shalinda (`SA-20`) |
| `SA-04` | Edition & module registry | `ClientConfigAndGovernanceSection.tsx` → `ModuleRegistryAndReadinessSection` (`products` tab) | `GET /control-plane/module-registry`, `POST /control-plane/module-registry/validate` | `ProductEdition` + `@nexora/configuration` (`MODULE_REGISTRY`, `validateModuleCombination`) | Deny-by-default dependency & incompatibility matrix; rejects commercial healthcare hybrids | `VERIFIED` | None |
| `SA-05` | Client configuration | `ClientConfigAndGovernanceSection.tsx` → `ClientConfigManagerModal` | `GET /control-plane/clients/:id/config`, `POST .../config/preview`, `POST .../config/revisions`, `POST .../config/rollback/:revision` | `Client`, `ClientConfigRevision`, `AdminAuditLog` | Proven in live PG test: two same-edition tenants resolve distinct `visibleNavPaths`; rollback atomically restores earlier revision | `VERIFIED` | None |
| `SA-06` | Readiness / activation | `ClientConfigAndGovernanceSection.tsx` → `ModuleRegistryAndReadinessSection` (`products` tab) | `GET /control-plane/readiness-gate`, `PATCH /control-plane/products/:id` | `ProductEdition`, `ServerNode`, `BackupJob` | Preserves `demoPublished: false` on non-`AVAILABLE` products and permanent Healthcare regulatory block; surfaces Shalinda backup/server evidence | `VERIFIED` | Staging k6, physical hardware, and off-server backup drills owned by Shalinda before switching any edition to `AVAILABLE` |
| `SA-07` | Admin users & access | `apps/super-admin/src/App.tsx` (`admins` & `support` tabs) + `GovernanceAndSessionsSection` | `GET/POST /control-plane/admins`, `PATCH /control-plane/admins/:id/status`, `POST .../mfa/enroll\|confirm`, `GET /control-plane/admin-sessions`, `POST /control-plane/admin-sessions/:id/revoke`, `POST /control-plane/support/grants` | `AdminUser`, `AdminSession`, `SupportAccessGrant`, `AdminAuditLog` | Zero backdoors; time-limited support grants block `LIMITED_WRITE` on healthcare; session revocation audited | `VERIFIED` | None |
| `SA-08` | Audit / governance | `apps/super-admin/src/App.tsx` (`admins` tab) + `GovernanceAndSessionsSection` | `GET /control-plane/audit-logs`, `GET/POST /control-plane/governance-requests`, `PATCH /control-plane/governance-requests/:id/decision` | `AdminAuditLog`, `TenantGovernanceRequest` | Searchable redacted audit history (masks `password`, `secret`, `token`, `encryptedDbUri`, `totp`, `pan`, `cvv`) + export/retention/offboarding approval workflow | `VERIFIED` | None |

---

## 3. Common POS Pages: Settings, Access, Governance & Offline Sync (`POS-01` – `POS-09`)

App: `apps/pos-web` (`http://localhost:5173`) + `apps/api/src/modules/branches/*`, `users/*`, `authentication/*`, `offline-sync/*`

| Page ID | Logical Screen | Actual Route / Component | API Endpoints | Prisma Models | Handoff / Boundary | Status | Blockers / Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POS-01` | Business settings | `/settings` (`POS-01 Business` tab in `SettingsAndGovernancePage`) | `GET /branches`, `PATCH /branches/tenant-settings` | `TenantSettings`, `AuditEvent` | Business identity, EN/SI/TA locale, Sri Lanka defaults (`LKR`, `Asia/Colombo`), receipt width/footer, loyalty earn rate | `VERIFIED` | None |
| `POS-02` | Branches & registers | `/settings` (`POS-02 Branches & Registers` tab in `SettingsAndGovernancePage`) | `GET /branches`, `POST /branches`, `PATCH /branches/:branchId/config`, `POST /branches/:branchId/terminals` | `Branch`, `Warehouse`, `Terminal`, `UserBranch`, `AuditEvent` | Server enforces purchased `branchLimit` and `terminalLimit` (`403 ENTITLEMENT_LIMIT_EXCEEDED`); auto-creates default warehouse & branch membership | `VERIFIED` | None |
| `POS-03` | Employees / roles | `/users-audit` (`UsersAndAuditPage`) | `GET/POST /users`, `PATCH /users/:id/status`, `GET/PATCH /users/roles/:id/permissions`, `POST /users/:id/revoke-sessions` | `User`, `Role`, `UserRole`, `UserBranch`, `Session` | Backend `PermissionsGuard` denies API bypass; session revocation verified | `VERIFIED` | None |
| `POS-04` | Modules & preferences | `/settings` (`POS-04 Modules & Config` tab in `SettingsAndGovernancePage`) | `GET /branches/effective-config` | `Client` (control), `TenantSettings`, `TenantPolicyRule`, `Branch`, `CustomFieldDefinition` | Hierarchical cascade (`platform -> edition -> plan -> tenant -> branch -> terminal`) resolved server-side; zero client-side override | `VERIFIED` | None |
| `POS-05` | Business rules & approvals | `/settings` (`POS-05 Rules & Approvals` tab in `SettingsAndGovernancePage`) | `GET/PUT /branches/policy-rules`, `GET/POST /branches/approvals`, `PATCH /branches/approvals/:id/review` | `TenantPolicyRule`, `ApprovalRequest`, `AuditEvent` | Versioned policy history; blocks negative stock & offline cash on Healthcare editions; approvals record `policyVersion` & reviewing actor | `VERIFIED` | Isara enforces domain financial/stock invariants during checkout/returns |
| `POS-06` | Custom fields | `/settings` (`POS-06 Custom Fields` tab in `SettingsAndGovernancePage`) | `GET/POST /branches/custom-fields` | `CustomFieldDefinition`, `AuditEvent` | Validated `snake_case` keys; server blocks reserved financial, security & clinical keys (`grand_total`, `doctor_diagnosis`, `password`, etc.) | `VERIFIED` | None |
| `POS-07` | Account / security | `/users-audit` (`UsersAndAuditPage` — MFA, Password Change & Session Controls) | `POST /auth/change-password`, `POST /auth/mfa/enroll\|confirm`, `POST /auth/logout` | `User`, `Session`, `AuditEvent` | Argon2id, HttpOnly/SameSite cookies, CSRF token enforcement, TOTP MFA, failed-login lockout | `VERIFIED` | None |
| `POS-08` | Offline sync centre | `/offline-sync` (`OfflineSyncCentrePage` + `apps/pos-web/src/lib/offlineQueue.ts`) | `GET /offline-sync/policy`, `GET /offline-sync/records`, `POST /offline-sync/replay`, `POST /offline-sync/records/:id/discard` | `OfflineSyncRecord`, `TenantPolicyRule`, `Sale`, `AuditEvent` | Real browser **IndexedDB** outbox (`nexora_offline_cash_queue_v1`); **CASH-only**; device/idempotency replay protection (zero duplicate sales); bounded stock conflict capture; **HARD BLOCK** on Healthcare (`HEALTHCARE_OFFLINE_PROHIBITED`) & online Card/QR | `VERIFIED` | Physical power-loss/field soak testing on client POS hardware recommended in M3 pilot |
| `POS-09` | Business audit / export | `/settings` (`POS-09 Audit Exports` tab in `SettingsAndGovernancePage`) | `GET/POST /branches/audit-exports` | `TenantDataExportRequest`, `AuditEvent` | Role & tenant-scoped CSV generation with secret/PHI field redaction & masked customer phones, logged in DB | `VERIFIED` | None |

---

## 4. Service & Healthcare Industry Pages (`REST`, `BAK`, `CAF`, `SAL`, `PHA`, `CLN`)

### Restaurant POS (`REST-01` – `REST-08`) — Edition 01 (`TESTING`)

| Page ID | Logical Screen | Actual Route / Component | API Endpoints | Prisma Models | Status | Notes / Blockers |
| --- | --- | --- | --- | --- | --- | --- |
| `REST-01` | Floor plan / tables | `/restaurant/tables` (`FloorPlanPage`) | `GET /restaurant/floor-plan`, `POST /restaurant/orders/:id/transfer` | `DiningArea`, `RestaurantTable`, `RestaurantOrder` | `TESTING` | Verified in PG & Chrome; pending M3 pilot hardware/k6 |
| `REST-02` | Dine-in order | `/restaurant/tables` (`FloorPlanPage` Order Drawer) | `POST /restaurant/orders`, `POST /restaurant/orders/:id/items`, `PATCH .../items/:itemId/cancel` | `RestaurantOrder`, `RestaurantOrderItem` | `TESTING` | Optimistic version checks + manager approval |
| `REST-03` | Kitchen display / routing | `/restaurant/kds` (`KdsPage`) | `GET /restaurant/kds`, `POST /restaurant/orders/:id/kot`, `PATCH /restaurant/kds/:ticketId/status` | `KitchenTicket`, `PrinterProfile`, `PrintJob` | `TESTING` | Socket.IO tenant rooms; physical kitchen printer test owned by Shalinda (`POS-24`) |
| `REST-04` | Reservations | `/restaurant/reservations` (`ReservationsPage`) | `GET/POST /restaurant/reservations`, `PATCH /restaurant/reservations/:id/status` | `TableReservation` (`isWaitlisted`) | `TESTING` | Extended with transactional waitlist (`allowWaitlist`); default conflict still returns `409` |
| `REST-05` | Takeaway / delivery | `/restaurant/reservations` (`REST-05` Channel Fulfillment Card) | `GET /restaurant/orders/channels`, `PATCH /restaurant/orders/:orderId/fulfillment` | `RestaurantOrder` (`fulfillmentStatus`, `deliveryAddress`, `customerContact`) | `TESTING` | Tracks `RECEIVED -> PACKING -> OUT_FOR_DELIVERY -> DELIVERED / PICKED_UP` with audit |
| `REST-06` | Split / merge bills | `/restaurant/tables` (`FloorPlanPage` Split/Merge Modals) | `POST /restaurant/orders/:id/split`, `POST /restaurant/orders/merge` | `RestaurantOrder`, `RestaurantOrderItem` | `TESTING` | Zero double stock/recipe deduction |
| `REST-07` | Recipes / ingredients | `/restaurant/recipes` (`RecipesAndWastagePage`) | `GET/POST /restaurant/recipes`, `POST /restaurant/wastage` | `Recipe`, `RecipeIngredient`, `FoodWastage` | `TESTING` | Single-deduction policy enforced |
| `REST-08` | Restaurant reports | `/restaurant/reports` (`RestaurantReportsPage`) | `GET /restaurant/reports/waiters`, `.../table-turnover`, `.../kitchen-prep` | `RestaurantOrder`, `KitchenTicket`, `Sale` | `TESTING` | Reconciled against live PG records |

### Bakery POS (`BAK-01` – `BAK-05`) — Edition 08 (`TESTING`)

| Page ID | Logical Screen | Actual Route / Component | API Endpoints | Prisma Models | Status | Notes / Blockers |
| --- | --- | --- | --- | --- | --- | --- |
| `BAK-01` | Production planner | `/bakery/production` (`BakeryProductionPage` — `BAK-01` Planner Card) | `POST /bakery/planner/calculate` | `Recipe`, `RecipeIngredient`, `InventoryBalance` | `TESTING` | Scales BOM targets & detects shortages WITHOUT mutating stock |
| `BAK-02` | Production batches | `/bakery/production` (`BakeryProductionPage`) | `GET/POST /bakery/batches` | `ProductionBatch`, `InventoryBatch`, `StockMovement` | `TESTING` | Atomic raw consumption + `deductOnSale: false` prevents double deduction |
| `BAK-03` | Cake orders | `/bakery/cakes` (`CustomCakeOrdersPage`) | `GET/POST /bakery/cakes`, `PATCH /bakery/cakes/:id/status` | `CustomCakeOrder` | `TESTING` | Tracks custom inscription, deposits & due dates |
| `BAK-04` | Outlet / leftover stock | `/bakery/production` (`BakeryProductionPage` — `BAK-04` Leftovers Table) | `GET /bakery/leftovers` | `ProductionBatch`, `InventoryBatch` | `TESTING` | Live shelf-life batch expiry trace |
| `BAK-05` | Bakery analytics | `/bakery/production` (`BakeryProductionPage` KPI Cards) | `GET /bakery/reports/analytics` | `ProductionBatch`, `CustomCakeOrder` | `TESTING` | Yield %, loss qty, ingredient cost & cake deposits |

### Café & Fast Food POS (`CAF-01` – `CAF-04`) — Edition 09 (`TESTING`)

| Page ID | Logical Screen | Actual Route / Component | API Endpoints | Prisma Models | Status | Notes / Blockers |
| --- | --- | --- | --- | --- | --- | --- |
| `CAF-01` | Quick counter orders | `/cafe/counter` (`CafeCounterPage`) | `POST /cafe/queue`, `POST /sales/checkout` | `CafeOrderQueue`, `Sale` | `TESTING` | Table-free quick counter workflow |
| `CAF-02` | Queue / pickup | `/cafe/counter` (`CafeCounterPage` — Queue & Public Display Feed) | `GET /cafe/queue`, `GET /cafe/queue/public-display`, `PATCH /cafe/queue/:id/status` | `CafeOrderQueue` | `TESTING` | Public collection API strips `customerLabel` & `notes` (privacy-safe for Kaveen display views) |
| `CAF-03` | Menu / availability | `/cafe/counter` (`CafeCounterPage` — `CAF-03` Sold-Out Controls) | `GET /cafe/menu/availability`, `PATCH /cafe/menu/:variantId/sold-out` | `ProductVariant` (`isSoldOut`) | `TESTING` | Instant sold-out toggle enforced at checkout API |
| `CAF-04` | Café analytics | `/cafe/counter` (`CafeCounterPage` Peak-Hour & Prep KPIs) | `GET /cafe/reports/analytics` | `CafeOrderQueue`, `Sale`, `ProductVariant` | `TESTING` | Asia/Colombo peak hours, avg prep sec & packaging stock |

### Salon & Spa POS (`SAL-01` – `SAL-04`) — Edition 10 (`TESTING`)

| Page ID | Logical Screen | Actual Route / Component | API Endpoints | Prisma Models | Status | Notes / Blockers |
| --- | --- | --- | --- | --- | --- | --- |
| `SAL-01` | Appointment calendar | `/salon/appointments` (`SalonAppointmentsPage`) | `GET/POST /salon/appointments`, `POST /salon/appointments/recurring`, `GET/POST /salon/resources` | `SalonAppointment` (`recurrenceGroupId`, `recurrenceRule`), `SalonResource` | `TESTING` | Transactional `pg_advisory_xact_lock` prevents chair/room/stylist double booking across single & recurring bookings |
| `SAL-02` | Service catalogue | `/salon/appointments` (`SAL-02` Services & Packages Card) | `GET/POST /salon/services`, `GET/POST /salon/packages`, `POST /salon/packages/:id/redeem` | `SalonServiceItem`, `SalonPackage` | `TESTING` | Duration, staff pricing, packages & service-only zero retail stock policy |
| `SAL-03` | Staff schedules / commissions | `/salon/appointments` (`SAL-03` Commission Statements Card) | `GET /salon/reports/commissions`, `POST /salon/appointments/:id/checkout` | `SalesCommission`, `SalonAppointment` | `TESTING` | Reversal-aware earned vs reversed vs net staff commission totals |
| `SAL-04` | Client visits / analytics | `/salon/appointments` (KPI Cards + API) | `GET /salon/clients/:customerId/visits`, `GET /salon/reports/analytics` | `SalonAppointment`, `SalonPackage` | `TESTING` | Authorized client visit & package history + resource utilization |

### Pharmacy (`PHA-01` – `PHA-02`) & Clinic (`CLN-01` – `CLN-03`) — Isolated Fictional Sandbox ONLY (`BLOCKED`)

| Page ID | Logical Screen | Actual Route / Component | API Endpoints | Prisma Models | Status | Mandatory Release Blockers |
| --- | --- | --- | --- | --- | --- | --- |
| `PHA-01` | Medicine catalogue / batches | `/pharmacy/dispensing` (`PharmacyDispensingPage`) | `GET/POST /healthcare/pharmacy/medicines`, `PATCH /healthcare/pharmacy/batches/:batchId/status`, `GET /healthcare/pharmacy/batches/recall-trace` | `MedicineSpec`, `InventoryBatch` (`isQuarantined`, `isRecalled`) | **`BLOCKED`** | Sandbox verified incl. Quarantine button immediately blocking FEFO. **Commercial production BLOCKED** pending NMRA/SLMC pharmacist review & dedicated healthcare infra. |
| `PHA-02` | Prescription / dispensing | `/pharmacy/dispensing` (`PharmacyDispensingPage`) | `POST /healthcare/pharmacy/dispense`, `GET /healthcare/clinic/prescriptions` | `Prescription`, `PrescriptionItem`, `DispensingRecord` | **`BLOCKED`** | Sandbox verified (no unsupervised substitution, partial dispensing). **Production BLOCKED** on NMRA/SLMC/PDPA sign-off. |
| `CLN-01` | Patients / token queue | `/clinic/workspace` (`ClinicWorkspacePage`) | `GET/POST /healthcare/clinic/patients`, `POST /healthcare/clinic/appointments`, `GET /healthcare/clinic/queue/display` | `ClinicPatient` (`isFictionalDevRecord`), `ClinicAppointment` | **`BLOCKED`** | Fictional dev records only; token-only queue display exposes zero PHI. **Production BLOCKED** on SLMC/PDPA sign-off. |
| `CLN-02` | Consultations / prescriptions | `/clinic/workspace` (`ClinicWorkspacePage`) | `POST /healthcare/clinic/encounters`, `POST .../amendments`, `POST /healthcare/clinic/prescriptions`, `PATCH .../approve` | `ClinicalEncounter`, `ClinicalAmendment`, `Prescription` | **`BLOCKED`** | Doctor-only signed immutable encounters + append-only amendments + PHI-free audit logs. **Production BLOCKED** on SLMC/PDPA sign-off. |
| `CLN-03` | Patient access / referrals | `/clinic/workspace` (`CLN-03` Future Design Boundary Card) | Intentionally disabled (`PRODUCTION BLOCKED`) | None (future design only) | **`BLOCKED`** | Explicitly deferred & blocked from real patient access/referrals/lab integration until regulatory approval on dedicated healthcare infrastructure. |

---

## 5. Verification Evidence Summary (2026-12-29)

- **Static Gates**: `pnpm lint` (**0 errors, 0 warnings**), `pnpm typecheck` (**15/15** workspaces passed), `pnpm build` (**15/15** workspaces built cleanly; `pos-web` lazy `SettingsAndGovernancePages` chunk = `8.49 kB` gzip).
- **Unit Tests (Vitest)**: `pnpm test:packages` — **7/7 files, 27/27 tests passed** (including `SA-04` module incompatibility/dependency/healthcare tests and `SA-05`/`POS-04` two same-edition tenant route resolution tests in `packages/configuration/src/configuration.spec.ts`).
- **Live Docker PostgreSQL 16 Integration, Concurrency & Security Tests (Jest)**: `pnpm --filter @nexora/api test -- --runInBand` — **11/11 suites, 39/39 tests passed, 0 failed (`30.7s`)**, including `apps/api/src/integration/hiruna-allocation.integration.spec.ts`.
- **Playwright Real Chrome Acceptance**: `RUN_LIVE_E2E=1 pnpm exec playwright test tests/e2e/restaurant-workflow.spec.ts` — **15/15 real Chrome tests passed, 0 failed (`37.4s`)** against live NestJS API (`:4000`), POS Web (`:5173`), Super Admin (`:5174`), and Demo Portal (`:5175`).
