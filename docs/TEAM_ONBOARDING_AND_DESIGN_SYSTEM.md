# Team Onboarding, Tech Stack & UI Design System Guide

Welcome to the **Nexora Cloud POS Suite** engineering team (**Nexora Digital Solutions, Sri Lanka**). This document gives human developers and AI coding agents in VS Code an immediate, complete mental model of the codebase, languages, color palette, UI components, and 4-person Git workflow.

> **Mandatory Reading Order for Humans & AI Agents**:
> 1. [AGENTS.md](../AGENTS.md) — Non-negotiable engineering, financial, multi-tenant, and security rules.
> 2. [PROJECT_STATUS.md](../PROJECT_STATUS.md) — What is already built, tested, and running right now.
> 3. [MASTER_REQUIREMENTS.md](../MASTER_REQUIREMENTS.md) — Full commercial specification for all 15 POS products.

---

## 1. What Is This System? (Mental Model)

Nexora Cloud POS Suite is **one centralized modular-monolith monorepo** (`pnpm` workspaces) that powers:
1. **15 Industry POS Products** from **one shared React app** (`apps/pos-web`) + **one modular NestJS API** (`apps/api`) shaped dynamically by `@nexora/configuration` and backend RBAC permissions — **never duplicate apps or fork the repo per client or per industry**:
   - `01` Restaurant POS (`restaurant`)
   - `02` Retail POS (`retail`)
   - `03` Clothing & Fashion POS (`fashion`)
   - `04` Supermarket POS (`supermarket`)
   - `05` Hardware POS (`hardware`)
   - `06` Mobile & Electronics POS (`mobile`)
   - `07` Wholesale POS (`wholesale`)
   - `08` Bakery POS (`bakery`)
   - `09` Café & Fast Food POS (`cafe`)
   - `10` Salon & Spa POS (`salon`)
   - `11` Pharmacy POS (`pharmacy` — *isolated healthcare boundary, gated on SLMC/NMRA sign-off*)
   - `12` Auto Parts POS (`auto-parts`)
   - `13` Bookshop POS (`bookshop`)
   - `14` Cosmetics POS (`cosmetics`)
   - `15` Clinic & Dispensary (`clinic` — *isolated healthcare boundary, gated on SLMC/NMRA/PDPA sign-off*)
2. **Nexora Super Admin Control Centre** (`apps/super-admin`) — Internal SaaS control plane (clients, 13-step onboarding, subscriptions, invoices, backups, deployments, zero-backdoor support grants).
3. **Public POS Demo Portal** (`apps/demo-portal`) — Public product catalog, private trial requests, and sandbox launcher.
4. **Local Loopback ESC/POS Print Bridge** (`apps/print-bridge`) — `127.0.0.1:9100` hardware print service.

---

## 2. Languages, Frameworks & Tooling

| Layer | Technology | Rules |
| --- | --- | --- |
| **Language** | **TypeScript 5.8 (`strict: true`)** | Used 100% across frontend, backend, shared packages, database seeds, and tests. Avoid `any`. |
| **Package Manager** | **pnpm 10 (`pnpm-workspace.yaml`)** | Always use `pnpm` (never `npm install` or `yarn`). |
| **Frontend Apps** | **React 19 + Vite 6 + React Router 7** | Route-based `React.lazy()` code splitting per industry module. |
| **Styling & Icons** | **Tailwind CSS 3.4 + `@nexora/ui` + `lucide-react`** | Zero decorative animations. Never install Framer Motion or heavy UI kits. |
| **Data Fetching & Validation** | **TanStack Query v5 + Zod** | Shared schemas live in `@nexora/validation`. |
| **Backend API** | **NestJS 11 + Socket.IO + Swagger/OpenAPI** | Guard every endpoint with `@RequirePermissions(...)` and `@RequireModules(...)`. |
| **Database & ORM** | **PostgreSQL 16 (Docker) + Prisma 6.5** | Two schemas: `database/control-plane` (`:5432`) and `database/tenant-schema` (`:5433`). |
| **Financial Math** | **`@nexora/money` (`BigInt` minor units)** | **NEVER** use JS floats (`number * 0.18`) for money, tax, discounts, or COGS. Store LKR in minor units (cents, e.g. LKR `1,250.00` = `125000n`) and quantities in PostgreSQL `NUMERIC(18,4)`. |
| **Regional Defaults** | **Sri Lanka (`LKR`, `Asia/Colombo`, `DD/MM/YYYY`)** | Store timestamps in UTC in PostgreSQL; format for display via `@nexora/utilities`. English, Sinhala (`si-LK`), and Tamil (`ta-LK`) UTF-8 support. |
| **Testing** | **Vitest + Jest (Live PG 16) + Playwright (Chrome) + k6** | Integration tests run against real Docker PostgreSQL 16, not fake mocks. |

---

## 3. Enterprise Color Theme & UI Design System

Nexora Cloud POS Suite looks like a **fast, serious, high-contrast commercial ERP/POS terminal** — never an AI-generated marketing template.

### Official Color Palette (Tailwind Tokens & Hex)

| Surface / Role | Tailwind Class | Hex | Where to Use |
| --- | --- | --- | --- |
| **Left Sidebar & Primary Button** | `bg-slate-900` / `text-white` | `#0f172a` | Main POS left navigation bar (`w-56`), primary submit/action buttons, active table headers |
| **Sidebar Border / Hover** | `border-slate-800` / `hover:bg-slate-800` | `#1e293b` | Navigation dividers and subtle hover state on dark sidebar |
| **Control-Plane Auth Backdrop** | `bg-slate-950` | `#020617` | Super Admin sign-in background |
| **Active Nav Item & Secondary CTA** | `bg-blue-700` / `hover:bg-blue-800` | `#1d4ed8` | Currently active sidebar route, secondary action buttons |
| **Keyboard Focus Ring** | `focus-visible:ring-blue-600` | `#2563eb` | Visible accessibility & barcode/keyboard navigation ring on every interactive control |
| **Workspace Canvas** | `bg-slate-100` | `#f1f5f9` | Main background behind cards and working panels |
| **Cards, Modals & Data Tables** | `bg-white` + `border-slate-200` | `#ffffff` / `#e2e8f0` | All operational surfaces, forms, receipts, and tables |
| **Table Sub-Header** | `bg-slate-50` + `text-slate-600` | `#f8fafc` / `#475569` | Compact `text-xs` table headers |
| **Primary / Muted Text** | `text-slate-900` / `text-slate-500` | `#0f172a` / `#64748b` | High-contrast body labels and compact helper captions |
| **Success / Paid / In-Stock** | `emerald-50` / `text-emerald-800` / `border-emerald-200` | `#ecfdf5` / `#065f46` | `<Badge tone="success">`, profit figures (`text-emerald-700`) |
| **Warning / Pending / Demo** | `amber-50` / `text-amber-800` / `border-amber-200` | `#fffbeb` / `#92400e` | `<Badge tone="warning">`, `<Alert tone="warning">`, demo/regulatory banners |
| **Danger / Void / Error** | `bg-red-700` or `red-50` / `text-red-800` | `#b91c1c` / `#991b1b` | `<Button variant="danger">`, `<Badge tone="danger">`, `<Alert tone="danger">` |
| **Info / Highlight** | `blue-50` / `text-blue-800` / `border-blue-200` | `#eff6ff` / `#1e40af` | `<Badge tone="info">`, `<Alert tone="info">` |

### `@nexora/ui` Component Prop Cheat-Sheet (Avoid Common Mistakes!)
Always import shared primitives from `@nexora/ui` (`packages/ui/src/index.tsx`):
- **`<Button variant="primary | secondary | outline | danger | ghost" size="sm | md | lg | touch" />`** (uses `variant`)
- **`<Badge tone="neutral | success | warning | danger | info" />`** (uses **`tone`**, *not* `variant`)
- **`<Alert tone="info | success | warning | danger" title="..." />`** (uses **`tone`**, *not* `variant`)
- **`<Card>`, `<CardHeader>`, `<CardTitle>`, `<CardContent>`**
- **`<Input error="..." />`, `<Label required />`, `<Modal open={...} onClose={...} title="..." />`, `<DataTable ... />`**

### Typography & Strict UI Prohibitions
- Always put **`tabular-nums`** on every price, currency total, tax, stock quantity, date, and invoice column so numbers align vertically.
- Use **`font-mono`** for SKU codes, barcodes, IMEIs, ISBNs, invoice numbers, and batch numbers.
- **STRICTLY FORBIDDEN**: Framer Motion, page transitions, animated counters, glassmorphism (`backdrop-blur` cards), neon/purple gradients, oversized marketing cards, decorative illustrations, or emojis in operational UI.

---

## 4. Local Ports & Seeded Dev Credentials

| Service | Local URL | Dev Login |
| --- | --- | --- |
| **Commercial POS Web** (all 15 editions via `?edition=<code>&mode=demo`) | `http://localhost:5173` | *(Use your local `SEED_DEMO_EMAIL` / `SEED_DEMO_PASSWORD` from `.env`, default PIN `1234`)* |
| **Super Admin Control Centre** | `http://localhost:5174` | *(Use your local `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` from `.env`)* |
| **Public POS Demo Portal** | `http://localhost:5175` | Public (no login) |
| **NestJS API & Swagger Docs** | `http://localhost:4000/api/docs` | Health: `/api/v1/health` |
| **Local ESC/POS Print Bridge** | `http://127.0.0.1:9100/health` | Loopback only |
| **Docker PostgreSQL 16** | Control `:5432` / Tenant `:5433` | Prisma Studio: `:5556` (Control) / `:5555` (Tenant) |

---

## 5. 4-Person Team Git & Database Workflow

To avoid merge conflicts and broken migrations when 4 developers work in parallel:
1. **Never push directly to `main` once collaborating**: Create short-lived feature branches:
   ```bash
   git checkout -b feat/<your-name>-<feature-name>
   ```
2. **Pull `main` before creating a Prisma migration**:
   - All schema changes in `database/tenant-schema/prisma/schema.prisma` or `database/control-plane/prisma/schema.prisma` **must be additive** (never drop or rename existing columns without team approval).
   - Commit the generated SQL folder under `prisma/migrations/<timestamp>_<name>/migration.sql` (UTF-8 without BOM).
3. **Where code belongs**:
   - Shared permissions → `packages/permissions/src/index.ts`
   - Shared Zod request schemas → `packages/validation/src/index.ts`
   - 15-Product navigation & module registry → `packages/configuration/src/index.ts`
   - Industry backend logic → `apps/api/src/modules/industries/<industry>/`
   - Lazy-loaded POS UI screen → `apps/pos-web/src/pages/<industry>/` (wired with `React.lazy` in `apps/pos-web/src/App.tsx`)
4. **Mandatory pre-PR verification** (every developer & AI agent MUST run all 4 before opening a Pull Request):
   ```bash
   pnpm lint
   pnpm typecheck
   pnpm test:packages
   pnpm build
   ```
