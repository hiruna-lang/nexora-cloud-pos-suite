# Shalinda implementation audit

Baseline cddf254. Each ID identifies both the assigned page and feature. This is source inspection. No runtime or authorization pass is implied. I means EXISTING_BUT_INCOMPLETE / IN_PROGRESS, D means EXISTING_BUT_DEFECTIVE / IN_PROGRESS and N means NOT_IMPLEMENTED / NOT_STARTED for the requested workflow. A dash means no dedicated implementation located.

|ID|Workflow|UI|API and storage found|Baseline|Remaining acceptance work|
|---|---|---|---|---|---|
|SA-18|Servers|A|servers ServerNode|I|Validate telemetry freshness and alerts|
|SA-19|Allocation|—|ServerNode|N|Capacity checks and audited assignment|
|SA-20|Provisioning|—|Deployment|N|Durable jobs and retry safety|
|SA-21|Recovery|A|backups BackupJob|I|Verify off-site restore evidence|
|SA-22|Releases|A|releases SoftwareRelease, Deployment|I|Migration preflight and rollout checks|
|SA-23|Terminals|—|—|N|Enrollment and revocation|
|SA-24|Tickets|S|support/tickets SupportTicket|I|Test escalation and grant boundaries|
|SA-25|Integration health|—|—|N|Redacted provider checks|
|SA-26|Incidents|—|—|N|Maintenance lifecycle|
|POS-24|Hardware|P|printing/profiles, jobs, test PrinterProfile, PrintJob|I|Bridge and physical device matrix|
|POS-25|Payment configuration|—|Payment records only|N|Provider events and reconciliation handoff|
|POS-26|Notifications|—|—|N|Tenant configuration and delivery receipts|
|ELE-01|Intake|M|mobile/serials/receive InventorySerial|I|Concurrent intake and reservation tests|
|ELE-02|Warranty and trade|M|mobile/warranties, trade-ins, installments WarrantyRecord, TradeInRecord, InstallmentPlan|I|Complete claims and installment UI|
|ELE-03|Repairs|R|mobile/repairs RepairJobCard|I|Validate transitions and branch access|
|ELE-04|Parts|R|mobile/repairs/:jobId/parts and reports/profitability RepairPartUsage|I|Verify reversals and actual costs|
|AUT-01|Fitment|F|auto-parts/search, specs, fitments AutoPartSpec, VehicleFitment|D|Prefilled evidence, invalid years ignored, supplier import absent|
|AUT-02|Bins|F|auto-parts/specs AutoPartSpec.shelfBin|I|Location history and special orders|
|AUT-03|Deposits|F|auto-parts/core-exchanges CoreExchangeRecord|I|Check return races and ledger linkage|
|AUT-04|Reports|—|auto-parts/reports/analytics AutoPartSpec and sale lines|I|Exact totals and report UI|

UI source keys under apps/

- A and S use super-admin/src/components/OpsAndSupportSection.tsx at / with infrastructure and support section state. API prefix control-plane in api/src/modules/tenants/control-plane.controller.ts.
- P uses pos-web/src/pages/PrintingPage.tsx at /printing.
- M and R use pos-web/src/pages/mobile/MobileModulesPage.tsx at /mobile/devices and /mobile/repairs.
- F uses pos-web/src/pages/auto-parts/AutoPartsModulesPage.tsx at /auto-parts/fitment.

Tenant controllers and services under apps/api/src/modules/printing and industries/{mobile,auto-parts} use tenant storage. Check permission denial, wrong branch, missing entitlement, validation and retry errors for every operation before sign-off. Existing mobile-autoparts-bookshop-cosmetics.integration.spec.ts is a starting point for PostgreSQL coverage. No page has browser sign-off in this audit.

## First increment on shalinda

- SA-18 and SA-22 remove sample telemetry and release information. Enter actual tier and optional migration tag. SA-24 requires explicit client selection. These are manual entry forms.
- SA-21 uses POST control-plane/backups. Send isEncrypted=true, scope, storageTarget and a client UUID only for TENANT_DB. Omitted status now means RUNNING. VERIFIED requires a positive byte count and SHA-256. Existing callers must supply this evidence. POST control-plane/backups/:backupId/verify-restore records one operator attestation, guarded by artifact status and evidence. Both writes include transactional admin audit logs. No automatic remote verification.
- POS-24 uses POST printing/test with previewOnly=true. This returns a null job and an encoding request ID. Browser previews do not dispatch or enqueue. The local HTTP bridge must use localhost or 127.0.0.1. Existing profiles with custom URL paths require review. The queue and profiles are limited to authorized branches. Only failed jobs can be retried.
- ELE-01 through ELE-03 remove implicit first-record choices and sample transaction data. Enter purchase cost, condition, appraisal and deposit explicitly as applicable. Repair serial input is optional.
- AUT-01 uses GET auto-parts/search with optional query, make, model, engineCode, grade and four-digit year (1950?2040). Invalid filters fail validation. Fitment creation and audit commit together. Supply the actual catalogue citation manually.
- No schema changes, new routes or entitlement changes. No change to demo publication.

## First increment verification

Install frozen dependencies with pnpm 10.6.5, generate both clients with pnpm db:generate, then run pnpm build before pnpm typecheck, pnpm lint and pnpm test on a fresh checkout. Shared package imports use build output. All four passed including 34 Vitest and 20 Jest tests with 19 database tests skipped in the default run. Includes existing guard tests. Playwright discovered 15 tests and skipped all with live mode off. Docker Desktop started but the official postgres:16-alpine image download stalled across two attempts. No database migrations or seeds ran. Compose configuration parsed with temporary inputs and --no-env-resolution. Full configuration requires a local .env. No browser verification or k6 results.

Run bash infrastructure/backup/check-backup.sh for a local file-handling regression (passed with stub commands). For an approved drill, retrieve both encrypted object and checksum from off-server storage into an isolated directory. Check sha256sum -c on the sidecar and compare against independently recorded evidence before decryption. Use isolated credentials and a disposable matching database with operator approval. Validate ledger counts and application reads, record elapsed time and data loss, then attest only a successful drill. Never enter signed URLs or credentials in storageTarget.

External gates remain open for physical devices, Hostinger TLS and recovery, storage, SMS, SMTP, WhatsApp and approved merchant/LankaQR integration. Keep manual payment recording separate from gateway settlement. Coordinate lifecycle and grants with Hiruna, stock and reconciliation with Isara and browser acceptance with Kaveen. No commercial readiness claim.

## Control-plane continuation from dd39ff6

SA-18, SA-19, SA-20 and SA-26 are IN_PROGRESS. The baseline table above records the original inspection. Super Admin uses section state at / in apps/super-admin/src/App.tsx. The new Operations.tsx component shares the authenticated adminFetch client with the existing infrastructure page. Deployment management permission and control-plane authentication apply to all new endpoints. No tenant database URIs are returned by these actions.

|Page|Section and API under control-plane|Persistence and behavior|Remaining work|
|---|---|---|---|
|SA-18|infrastructure, GET/POST servers|ServerNode telemetry and AdminAuditLog update together. Environment changes are refused.|Automatic telemetry collection and alerting|
|SA-19|allocation, PATCH servers/:id/limit and deployments/:id/allocation|Configured deployment slots, server environment, 15-minute heartbeat, active incident and maintenance checks. Unset capacity blocks assignment. Healthcare requires a dedicated slot.|Measured capacity, live allocation and migration runbooks|
|SA-20|jobs, GET deployments and existing POST clients/:clientId/deployments|Latest 150 jobs, search and pagination, queue key conflict checks, audit and requeue with version checks. Requeue never marks a job active.|Worker execution, migration and health probes, rollback and full history paging|
|SA-26|events, GET/POST operations, PATCH operations/:id, GET operations/:id/history|OperationalEvent and AdminAuditLog, server-side paging, status filters, impact, maintenance window checks, optimistic version and audit notes.|Notifications and operations sign-off|

Backend sources under apps/api/src/modules/tenants include operations.ts and control-plane.controller.ts and control-plane.service.ts. Migration 20261229000100_operations adds server limits and operational events. Existing server limits are unset until configured by an operator. Database serialization conflicts require a refresh and review before resubmission.

### Local verification environment

The pinned postgres:16-alpine image pulled on retry. Earlier stalls had no definitive root cause. Docker engine 29.6.2 responded with a proxy configured. Approximately 72 GB was free. Existing unrelated PostgreSQL 17 used port 15432. Dedicated Compose project nexora-shalinda-dev uses 127.0.0.1 ports 25432 and 15433 via a local override. Both databases passed health checks, two control and five tenant migrations applied, and development seeds ran. Local credentials are excluded from Git. Repeat on clean development data only.

Use the compiled API after pnpm build with pnpm --filter @nexora/api start:prod in development mode. The existing tsx watcher produced undefined Nest reflector dependencies. API port 4000 and Vite ports 5173 through 5175 were used. The HTTP JSON replacer in apps/api/src/main.ts prevents raw bigint serialization failures and emits decimal strings outside the safe integer range. Existing manual conversions elsewhere still require review.

Live Playwright passed 16/16 including tests/e2e/operations.spec.ts after correcting the server count response. The test uses the DEMO server fixture created by control-plane.integration.spec.ts. Earlier runs failed under the watcher and when allocation counts were absent. No off-site recovery or production deployment performed.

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

## Gap closure checklist from 2abc991

Open items supplement the route and storage inventory above. Production acceptance remains pending.

- [ ] SA-18, SA-19, SA-20: collect live metrics, enforce measured capacity and run resumable provisioning with isolated failure recovery.
- [ ] SA-21, SA-22: verify off-site restores, migration preflight and staged rollback with approved staging infrastructure.
- [ ] SA-23, POS-24: bind protected dispatch to the registered terminal and test offline recovery with physical devices.
- [ ] SA-24, SA-26: verify support grant expiry, escalation and maintenance notification delivery.
- [ ] SA-25, POS-26: implement organization-scoped provider configuration, consent, outbox processing and redacted delivery monitoring.
- [ ] POS-25: verify provider events, idempotent exception handling and reconciliation against merchant sandbox fixtures.
- [ ] ELE-01, ELE-02: verify reservation expiry and installment concurrency, link payments to the shared ledger.
- [ ] ELE-03, ELE-04: test repair transitions, stock reversals and actual parts costs through the browser.
- [ ] AUT-01, AUT-02: implement supplier imports, location history and special orders.
- [ ] AUT-03, AUT-04: reconcile deposits and incorporate returns in branch profitability reports.
- [ ] Cross-cutting: verify file isolation, job retries, responsive layouts and load thresholds before staging acceptance.

### SA-23 and POS-24 credential rotation (TESTING)

POS /printing calls POST printing/devices/rotate with core.printing, printer management permission, authorized branch and current HttpOnly cookie. ManagedDevice digest replacement and DeviceActivity audit are atomic. Pairing expiry remains unchanged. No schema change. Local lint, type checking, production build, 37 Vitest, 43 Jest and 17 live browser tests passed. PostgreSQL coverage includes concurrent replacement, replay, tenant and branch isolation and revocation. Protected physical dispatch and staging acceptance remain open.
