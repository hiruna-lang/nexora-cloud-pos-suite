# Developer Contribution & Release Guide — Nexora Cloud POS Suite

## 1. Local Setup
1. Install Node.js 20.18+ LTS (or Node 22/24), `pnpm@10.6.5`, and Docker Desktop (or PostgreSQL 16+).
2. Copy `.env.example` to `.env` and populate local PostgreSQL URLs and development secrets.
3. Run:
   ```bash
   pnpm install
   pnpm db:generate
   ```
4. If PostgreSQL is running (via `docker compose up -d postgres-control postgres-tenant`):
   ```bash
   pnpm db:migrate
   pnpm db:seed
   ```

## 2. Adding a New Industry Edition Module
1. Register or update the product definition in `packages/configuration/src/index.ts`. Keep `readinessStatus` strictly accurate (`IN_DEVELOPMENT` → `TESTING` → `AVAILABLE` only after E2E acceptance passes).
2. Add industry-specific permissions to `packages/permissions/src/index.ts` and filter relevant roles in `getRolesForProductEdition()`.
3. Add validated Zod contracts to `packages/validation/src/index.ts`.
4. Add Prisma models to `database/tenant-schema/prisma/schema.prisma` with version-controlled migrations and composite indexes.
5. Create `apps/api/src/modules/industries/<industry>/` guarded with `@RequireModules(...)` and `@RequirePermissions(...)`.
6. Lazy-load the React feature pages inside `apps/pos-web/src/App.tsx`.
7. Add unit, concurrency, security isolation, and E2E acceptance tests before promoting to `AVAILABLE`.

## 3. Release & Semantic Versioning Policy
- Follow `MAJOR.MINOR.PATCH` semantic versioning.
- Branch flow: `feature/*` → PR into `develop` (must pass CI lint, strict typecheck, tests, and builds) → `staging` verification → tagged release on `main`.
- Never deploy untested or destructive database changes without explicit human approval and verified off-server backups.
