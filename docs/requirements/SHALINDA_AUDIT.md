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

## Changes on shalinda

- SA-18 and SA-22 remove sample telemetry and release information. Enter actual tier and optional migration tag. SA-24 requires explicit client selection. These are manual entry forms.
- SA-21 uses POST control-plane/backups. Send isEncrypted=true, scope, storageTarget and a client UUID only for TENANT_DB. Omitted status now means RUNNING. VERIFIED requires a positive byte count and SHA-256. Existing callers must supply this evidence. POST control-plane/backups/:backupId/verify-restore records one operator attestation, guarded by artifact status and evidence. Both writes include transactional admin audit logs. No automatic remote verification.
- POS-24 uses POST printing/test with previewOnly=true. This returns a null job and an encoding request ID. Browser previews do not dispatch or enqueue. The local HTTP bridge must use localhost or 127.0.0.1. Existing profiles with custom URL paths require review. The queue and profiles are limited to authorized branches. Only failed jobs can be retried.
- ELE-01 through ELE-03 remove implicit first-record choices and sample transaction data. Enter purchase cost, condition, appraisal and deposit explicitly as applicable. Repair serial input is optional.
- AUT-01 uses GET auto-parts/search with optional query, make, model, engineCode, grade and four-digit year (1950?2040). Invalid filters fail validation. Fitment creation and audit commit together. Supply the actual catalogue citation manually.
- No schema changes, new routes or entitlement changes. No change to demo publication.

## Operations and verification

Install frozen dependencies with pnpm 10.6.5, generate both clients with pnpm db:generate, then run pnpm build before pnpm typecheck, pnpm lint and pnpm test on a fresh checkout. Shared package imports use build output. All four passed including 34 Vitest and 20 Jest tests with 19 database tests skipped in the default run. Includes existing guard tests. Playwright discovered 15 tests and skipped all with live mode off. Docker Desktop started but the official postgres:16-alpine image download stalled across two attempts. No database migrations or seeds ran. Compose configuration parsed with temporary inputs and --no-env-resolution. Full configuration requires a local .env. No browser verification or k6 results.

Run bash infrastructure/backup/check-backup.sh for a local file-handling regression (passed with stub commands). For an approved drill, retrieve both encrypted object and checksum from off-server storage into an isolated directory. Check sha256sum -c on the sidecar and compare against independently recorded evidence before decryption. Use isolated credentials and a disposable matching database with operator approval. Validate ledger counts and application reads, record elapsed time and data loss, then attest only a successful drill. Never enter signed URLs or credentials in storageTarget.

External gates remain open for physical devices, Hostinger TLS and recovery, storage, SMS, SMTP, WhatsApp and approved merchant/LankaQR integration. Keep manual payment recording separate from gateway settlement. Coordinate lifecycle and grants with Hiruna, stock and reconciliation with Isara and browser acceptance with Kaveen. No commercial readiness claim.
