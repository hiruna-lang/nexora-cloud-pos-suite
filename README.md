# Nexora Cloud POS Suite

Enterprise cloud-based Point of Sale & Business Management Platform engineered for **Nexora Digital Solutions, Sri Lanka**.

## Overview

Nexora Cloud POS Suite is a single-codebase, multi-client modular monolith supporting **15 commercial industry POS products**, a **Nexora Super Admin Control Centre**, and a **Public POS Demo Portal**.

### Architecture Highlights
- **Modular Monolith Monorepo** (`pnpm` workspaces) with strict domain boundaries across shared packages, core backend modules, and industry modules.
- **Database-Per-Client Isolation** with a dedicated Control-Plane PostgreSQL database, isolated Commercial Client PostgreSQL databases, an independently isolated Demo environment, and a dedicated Healthcare security boundary.
- **Financial & Stock Integrity**: Deterministic minor-unit arithmetic (`@nexora/money`), server-side authoritative totals, PostgreSQL ACID transactions with row-level locking, immutable posted ledgers, and idempotent checkout/GRN/KOT workflows.
- **Sri Lankan Defaults**: `LKR` currency, `Asia/Colombo` timezone display with UTC database storage, `DD/MM/YYYY` formatting, effective-dated VAT/tax rules, configurable service charges, and English/Sinhala/Tamil UTF-8 i18n readiness.
- **Zero-Fluff Enterprise UI**: Compact dark-navy navigation (`#0f172a`), crisp white workspaces (`#ffffff`), restrained blue accents (`#1d4ed8`), `tabular-nums` financial figures, keyboard-first cashier controls, no decorative animations.

## Team Onboarding, Tech Stack & AI Agent Setup (VS Code)

New teammates opening this repository in **VS Code** (with GitHub Copilot, Antigravity, Cursor, or Claude Code) get full project context automatically:

- **Start Here (Humans & AI)**: [Team Onboarding, Tech Stack & UI Design System](./docs/TEAM_ONBOARDING_AND_DESIGN_SYSTEM.md) — full language/framework versions, exact Tailwind & Hex color palette, `@nexora/ui` component props, 15-edition architecture, and 4-developer Git/Prisma rules.
- **Auto-Loaded AI Rules**:
  - `AGENTS.md` — Antigravity / Codex / Windsurf / general AI agents
  - `.github/copilot-instructions.md` — GitHub Copilot in VS Code
  - `CLAUDE.md` & `.cursorrules` — Claude Code & Cursor
- **Core Stack**: TypeScript 5.8 (`strict`), React 19, Vite 6, Tailwind CSS 3.4, `@nexora/ui`, Lucide Icons, NestJS 11, Socket.IO, Prisma 6.5, PostgreSQL 16 (Docker), Zod, Vitest, Jest, Playwright (`pnpm@10.6.5` workspaces).
- **Color Theme Summary**: Sidebar & Primary CTA `slate-900` (`#0f172a`) • Active Nav & Secondary CTA `blue-700` (`#1d4ed8`) • Focus Ring `blue-600` (`#2563eb`) • Canvas `slate-100` (`#f1f5f9`) • Cards/Tables `white` + `border-slate-200` (`#e2e8f0`) • Status Badges `emerald` / `amber` / `red` / `blue` (`tabular-nums` on all numbers; **zero** Framer Motion or decorative animations).

## Repository Structure

```text
nexora-cloud-pos/
├── apps/
│   ├── api/            # NestJS REST API, OpenAPI/Swagger, Socket.IO (KDS/Realtime)
│   ├── pos-web/        # Shared Commercial POS & Backoffice Web App (React + Vite)
│   ├── super-admin/    # Nexora Super Admin Control Centre (React + Vite)
│   └── demo-portal/    # Public POS Product Showcase & Sandbox Portal (React + Vite)
├── packages/
│   ├── money/          # Authoritative decimal/minor-unit financial calculator
│   ├── types/          # Shared TypeScript domain contracts & enums
│   ├── permissions/    # RBAC roles, permission codes & industry role maps
│   ├── configuration/  # 15-Product Edition Registry, modules & menus
│   ├── validation/     # Shared Zod validation schemas
│   ├── printing/       # 58mm/80mm thermal, A4 invoice & KOT/BOT formatters
│   ├── utilities/      # LKR/date formatters, ISBN, barcode parsers, idempotency
│   └── ui/             # Enterprise zero-animation React UI components
├── database/
│   ├── control-plane/  # Control-plane Prisma schema, migrations & seeds
│   └── tenant-schema/  # Isolated tenant Prisma schema, migrations & seeds
├── infrastructure/     # Dockerfiles, Nginx configs, backup scripts, monitoring
├── tests/              # Unit, integration, security, E2E, and k6 performance tests
└── docs/               # Architecture, SRS, ER Diagrams, Traceability Matrix, Guides
```

## Quick Start (Development)

1. Copy `.env.example` to `.env` and set secure local PostgreSQL credentials and session secrets (never commit `.env`). If ports `5432` or `5433` are already in use, choose unused loopback ports in `CONTROL_DB_PORT` and `TENANT_DB_PORT` and update the corresponding database URLs to match.
2. Start the isolated Docker PostgreSQL 16 databases (`postgres-control` on `127.0.0.1:5432`, `postgres-tenant` on `127.0.0.1:5433`):
   ```bash
   docker compose up -d postgres-control postgres-tenant
   ```
3. Install dependencies:
   ```bash
   pnpm install
   ```
4. Generate Prisma clients, apply version-controlled SQL migrations, and seed development data:
   ```bash
   pnpm db:generate
   pnpm db:migrate
   pnpm db:seed
   ```
5. Run checks and development servers:
   ```bash
   pnpm lint
   pnpm typecheck
   pnpm test:packages
   pnpm build
   pnpm dev:api     # http://localhost:4000/api/docs
   pnpm dev:pos     # http://localhost:5173
   pnpm dev:admin   # http://localhost:5174
   pnpm dev:demo    # http://localhost:5175
   ```

### Inspecting Databases Locally
- **Tenant DB (Prisma Studio):** `pnpm --filter @nexora/db-tenant exec prisma studio --schema=./prisma/schema.prisma --port 5555`
- **Control-Plane DB (Prisma Studio):** `pnpm --filter @nexora/db-control exec prisma studio --schema=./prisma/schema.prisma --port 5556`
- **psql via Docker:** `docker compose exec postgres-tenant psql -U nexora_tenant_dev -d nexora_tenant_demo_restaurant -c "\dt"`

## Key Documentation

- [Team Onboarding, Tech Stack & UI Design System](./docs/TEAM_ONBOARDING_AND_DESIGN_SYSTEM.md) — **Start here for new team members**
- [MASTER_REQUIREMENTS.md](./MASTER_REQUIREMENTS.md) — Complete authoritative project specification
- [AGENTS.md](./AGENTS.md) — Engineering & security standards
- [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) — Phased execution roadmap
- [PROJECT_STATUS.md](./PROJECT_STATUS.md) — Honest implementation status & blockers
- [System Architecture](./docs/architecture/SYSTEM_ARCHITECTURE.md)
- [Multi-Tenancy & Isolation](./docs/architecture/MULTI_TENANCY_AND_ISOLATION.md)
- [Security Architecture](./docs/architecture/SECURITY_ARCHITECTURE.md)
- [Software Requirements Specification](./docs/requirements/SRS.md)
- [Feature Traceability Matrix](./docs/requirements/FEATURE_TRACEABILITY_MATRIX.md)
- [Database ER Diagram](./docs/database/ER_DIAGRAM.md)
- [Database Data Dictionary](./docs/database/DATA_DICTIONARY.md)
