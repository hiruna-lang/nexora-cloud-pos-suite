# System Architecture — Nexora Cloud POS Suite

## 1. Architectural Style: Cloud-First Modular Monolith

Nexora Cloud POS Suite uses a **modular monolith** hosted in a single `pnpm` monorepo rather than 15 duplicated codebases or premature microservices.

### Why Modular Monolith?
- **Single source of truth** across all 15 commercial POS editions — bug fixes, tax logic, security patches, and ledger safeguards apply everywhere immediately.
- **Low infrastructure overhead** — runs efficiently on a commercial Hostinger KVM 1 VPS initially, scaling cleanly to KVM 2/4 or dedicated database/demo hosts as measured load grows.
- **Strict domain boundaries** — shared packages enforce financial accuracy, validation, RBAC, and edition configuration while backend modules isolate core POS domains from industry-specific extensions (`apps/api/src/modules/industries/*`).
- **Dynamic edition composition** — the Product Configuration Registry (`@nexora/configuration`) determines menus, workflows, roles, and modules per tenant edition; the backend enforces every entitlement independently via NestJS guards.

## 2. High-Level Topology

```mermaid
flowchart TB
  subgraph Clients["Client Devices (Cloud Browser Only)"]
    POS["POS Terminals / Tablets / Desktops"]
    KDS["Kitchen Display Screens"]
    ADMIN["Nexora Super Admin Staff"]
    PROSPECT["Public Demo Visitors"]
  end

  subgraph Edge["Nginx Reverse Proxy + Let's Encrypt TLS"]
    NGINX["HTTPS Termination, Rate Limiting, Security Headers, Hostname Routing"]
  end

  subgraph Frontend["Static Vite Production Bundles"]
    POSWEB["apps/pos-web (Commercial POS)"]
    SUPER["apps/super-admin (Control Centre)"]
    DEMO["apps/demo-portal (Public Showcase)"]
  end

  subgraph Backend["NestJS Modular Monolith (apps/api)"]
    AUTH["Auth, Sessions, MFA, CSRF, RBAC"]
    TENANT_RES["Server-Side Tenant Resolution + Entitlement Guard"]
    CORE["Universal POS Core (Catalogue, Inventory Ledger, Sales, Shifts, Purchasing, Returns, Reports)"]
    IND["Industry Modules (Restaurant, Retail, Fashion, Supermarket, ..., Healthcare)"]
    CONTROL["Control Plane API (Clients, Products, Subscriptions, Onboarding, Demo, Support Grants)"]
    WS["Socket.IO Real-Time Gateway (Tenant-Scoped KDS & Order Status)"]
    POOL["Bounded TenantConnectionManager (LRU Pool Eviction)"]
  end

  subgraph Data["Isolated PostgreSQL Environments"]
    CPDB[("Control-Plane DB")]
    TDB1[("Client A DB (Commercial)")]
    TDB2[("Client B DB (Commercial)")]
    DEMODB[("Isolated Demo Sandbox DB")]
    HCDB[("Separate Healthcare Prod DB (Clinic / Pharmacy)")]
  end

  subgraph LocalHW["Client Premises (Optional Local Bridge)"]
    BRIDGE["Local ESC/POS Print Bridge (Browser -> Localhost Only)"]
    PRINTER["58mm/80mm Thermal / Kitchen / Label Printers"]
  end

  POS --> NGINX
  KDS --> NGINX
  ADMIN --> NGINX
  PROSPECT --> NGINX

  NGINX --> POSWEB
  NGINX --> SUPER
  NGINX --> DEMO
  NGINX --> AUTH

  AUTH --> TENANT_RES
  TENANT_RES --> CORE
  TENANT_RES --> IND
  TENANT_RES --> CONTROL
  TENANT_RES --> WS

  CONTROL --> CPDB
  CORE --> POOL
  IND --> POOL
  WS --> POOL

  POOL --> TDB1
  POOL --> TDB2
  POOL --> DEMODB
  POOL --> HCDB

  POS -.-> BRIDGE
  BRIDGE --> PRINTER
```

## 3. Core Architectural Invariants

1. **Cloud-Authoritative Data**: No local database server at client premises. Connectivity loss is explicitly surfaced in the UI; an unconfirmed checkout is never reported as completed.
2. **Future Emergency Offline Readiness**: Idempotency keys (`IdempotencyRecord`), immutable outbox events (`OutboxEvent`), and server-assigned monotonic invoice sequences are built in from Day 1 so offline queuing can only be enabled later once duplicate prevention, conflict resolution, and stock reconciliation are rigorously tested.
3. **Zero-Trust Pricing**: The frontend renders interactive cart totals using `@nexora/money` for responsiveness (< 100ms local interaction), but the backend recomputes every line item, discount, tax, service charge, rounding adjustment, and change figure from authoritative database records inside a PostgreSQL transaction.
4. **Local Hardware Boundary**: The cloud server never connects into private client LANs. Printing uses browser print sheets (58mm/80mm/A4) or a client-side local print bridge over `127.0.0.1` receiving signed/structured print jobs from the browser.
5. **Shalom Foods Legacy Integration Policy**: No Shalom Foods repository was present in this workspace. When provided, it will be inspected read-only to extract proven restaurant business rules (menu layouts, KOT formatting, service charges) without modifying or migrating the live Shalom Foods system until explicit client approval, verified backups, and a migration plan exist.

## 4. Performance Engineering Principles

- **Route & Edition Code Splitting**: `apps/pos-web` lazy-loads industry routes (`Restaurant`, `Retail`, etc.) so cashiers only download assets for their enabled edition.
- **No Unbounded Client Tables**: All transaction histories, audit trails, reports, and large catalogues (50,000+ variants) use server-side pagination, filtering, and indexed SQL search.
- **No N+1 Queries**: Prisma queries select explicit fields and batch lookups inside transactions.
- **Bounded Connection Pooling**: `TenantConnectionManager` caps active Prisma pools and per-tenant connections so a 1-vCPU/4GB KVM VPS never exhausts PostgreSQL `max_connections`.
- **Measured Performance Discipline**: Engineering targets (cart < 100ms, product search p95 < 300ms, billing API p95 < 500ms, checkout < 1.5s E2E, LCP ≤ 2.5s, INP ≤ 200ms, CLS ≤ 0.1) are benchmarked via k6 and browser profiling before making speed claims.
