# Deployment, Backup & Disaster Recovery Runbook — Nexora Cloud POS Suite

## 1. Hostinger Ubuntu LTS VPS Hardening Checklist
1. Disable SSH password authentication and root SSH login; enforce ED25519 SSH keys only.
2. Enable `ufw` firewall: allow ONLY `22/tcp` (or custom restricted SSH), `80/tcp`, and `443/tcp`. Block ports `5432`, `5433`, and `4000` from external interfaces.
3. Install Docker Engine, Docker Compose plugin, Nginx, and Certbot (Let's Encrypt wildcard/domain certificates).
4. Populate `.env` with 64-hex random secrets for `SESSION_SECRET`, `CSRF_SECRET`, and `CREDENTIALS_ENCRYPTION_KEY`. Never commit `.env` to Git.
5. Configure bounded connection limits (`TENANT_POOL_MAX_CACHED_CLIENTS`, `TENANT_POOL_CONNECTIONS_PER_TENANT`) appropriate to the active VPS tier (KVM 1 → KVM 2/4 based on measured CPU/RAM/DB connection telemetry).

## 2. Safe Deployment & Rollback Procedure
1. Never deploy untested changes directly to live clients. Promote `develop` → `staging` → tagged semantic release (`vX.Y.Z`).
2. Run an encrypted pre-deployment database backup for affected clients.
3. Apply backward-compatible Prisma migrations (`pnpm db:migrate`).
4. Roll forward container image and verify `GET /api/v1/health` returns HTTP 200.
5. Roll out client-by-client during non-peak cashier windows.

## 3. Automated Off-Server Encrypted Backups & Restore Drills
- Schedule `infrastructure/backup/encrypted-backup.sh` via systemd timer / cron every 15 minutes (WAL/incremental or scheduled dump) for commercial workloads to target RPO ≤ 15 min / RTO ≤ 2 hours.
- Verify integrity monthly by decrypting a backup artifact into an isolated staging PostgreSQL container, validating SHA-256 checksum, running `pg_restore`, and logging `restoreVerifiedAt` in Control-Plane `backup_jobs`.
- **Never claim achieved RPO/RTO to clients until a timed restore drill has been recorded.**

## 4. Shalom Foods Existing Project Evaluation Protocol
- No Shalom Foods codebase was present in this workspace during Phase 0.
- When supplied:
  1. Clone read-only into an isolated inspection directory (never modify live production code/data).
  2. Audit schema, KOT templates, service charges, and report queries.
  3. Port reusable logic into `apps/api/src/modules/industries/restaurant/` behind automated tests.
  4. Draft a verified backup + dry-run migration plan and obtain explicit owner approval before migrating any live data.
