# CLAUDE.md — Nexora Cloud POS Suite

Read and follow these authoritative repository documents before modifying any code:

1. **[AGENTS.md](./AGENTS.md)** — Non-negotiable engineering, financial (`@nexora/money` minor-unit `BigInt`), multi-tenant isolation, RBAC/entitlements, security, Sri Lankan regional defaults (`LKR`, `Asia/Colombo`, `DD/MM/YYYY`), and mandatory verification protocol.
2. **[docs/TEAM_ONBOARDING_AND_DESIGN_SYSTEM.md](./docs/TEAM_ONBOARDING_AND_DESIGN_SYSTEM.md)** — Complete tech stack (TypeScript 5.8 strict, React 19, Vite 6, Tailwind CSS 3.4, NestJS 11, Prisma 6.5, Docker PostgreSQL 16), official enterprise color palette (`slate-900` `#0f172a`, `blue-700` `#1d4ed8`, `slate-100` `#f1f5f9`, `white` cards, `tabular-nums`, zero animations), `@nexora/ui` prop contracts (`Badge` & `Alert` use `tone=`, `Button` uses `variant=`), and 4-developer Git workflow.
3. **[PROJECT_STATUS.md](./PROJECT_STATUS.md)** — Live development, testing, and readiness status across all 15 POS products, Super Admin Control Centre, and Demo Portal.
4. **[MASTER_REQUIREMENTS.md](./MASTER_REQUIREMENTS.md)** — Complete commercial specification.

After every implementation change, run:
```bash
pnpm lint
pnpm typecheck
pnpm test:packages
pnpm build
```
