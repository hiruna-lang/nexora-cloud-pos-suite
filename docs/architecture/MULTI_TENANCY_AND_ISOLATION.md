# Multi-Tenancy, Data Isolation & Environment Boundaries

## 1. Environment Segregation

Nexora Cloud POS Suite enforces four strict environment boundaries:

| Environment | Database Hosting | Credentials | Purpose |
| --- | --- | --- | --- |
| **Control Plane** | Dedicated `nexora_control_plane` DB | Control-plane DB role only | Clients, products, contracts, subscriptions, releases, deployments, servers, backups, support tickets, support access grants |
| **Commercial Production** | One isolated PostgreSQL database per paying client | Unique per-client PostgreSQL role with privileges restricted strictly to that client's DB | Paying commercial POS tenants (Products 01–10, 12–14) |
| **Demo & Private Trial** | Separate PostgreSQL instance/credentials (`nexora_demo_*`) | Restricted demo DB role; zero grants on control-plane or production DBs | Public instant sandboxes and time-limited private trials |
| **Healthcare Production** | Dedicated hardened PostgreSQL host & separate API deployment (`Clinic` & `Pharmacy`) | Isolated healthcare DB roles + encrypted storage + clinical audit logging | Products 11 (Pharmacy) and 15 (Clinic & Dispensary) |

## 2. Server-Side Tenant Resolution Flow

The API **never** trusts a `tenantId` sent by browser JavaScript, query strings, or request payloads.

```mermaid
sequenceDiagram
  participant Client as Browser (client-a.nexorapos.lk)
  participant Nginx as Nginx Proxy
  participant Guard as TenantResolutionGuard
  participant CP as Control-Plane DB
  participant Auth as SessionGuard
  participant Pool as TenantConnectionManager
  participant TDB as Client A PostgreSQL DB

  Client->>Nginx: HTTPS Request + HttpOnly Session Cookie
  Nginx->>Guard: Forward validated Host header (strip client spoofing headers)
  Guard->>CP: Resolve subdomain -> TenantRecord (status, edition, encrypted DB ref, entitlements)
  alt Tenant suspended / unknown / expired trial
    Guard-->>Client: 403 Forbidden (safe generic message)
  end
  Guard->>Auth: Validate session token hash & confirm session.tenantId === resolvedTenant.id
  alt Session belongs to another tenant
    Auth-->>Client: 403 Forbidden + Security Audit Alert
  end
  Auth->>Pool: Acquire bounded PrismaClient for resolvedTenant.databaseRef
  Pool->>TDB: Execute query scoped strictly to Client A DB + user's authorised branches
  TDB-->>Client: Response
```

### Key Safeguards
- **Subdomain binding**: Nginx overwrites `X-Forwarded-Host` from `$host` so clients cannot spoof host headers.
- **Session pinning**: Every authenticated session is cryptographically bound to `(tenantId, userId, environment)`. Replaying a Demo or Client-A session cookie against Client-B's host immediately fails with `403 Forbidden` and writes a security audit event.
- **WebSocket isolation**: Socket.IO handshakes validate the same Host + HttpOnly session cookie, join only room `tenant:{tenantId}:branch:{branchId}:{channel}`, and reject any client-emitted room join for another tenant.
- **File & Export scoping**: Uploaded assets (product images, logos, contracts) and generated CSV exports are stored under tenant-isolated prefixes and served only after server-side ownership & permission verification.
- **Bounded Connection Pool**: `TenantConnectionManager` maintains an LRU cache (`TENANT_POOL_MAX_CACHED_CLIENTS`, default 25) with explicit `connection_limit` per tenant (`TENANT_POOL_CONNECTIONS_PER_TENANT`, default 5) and idle eviction (`TENANT_POOL_IDLE_TTL_MS`, default 5 min), guaranteeing PostgreSQL never runs out of connections.

## 3. Demo & Trial Isolation Rules
- Demo databases cannot query commercial production databases (enforced by PostgreSQL role separation and network isolation).
- Demo receipts automatically embed a non-removable `DEMONSTRATION DOCUMENT — NOT A VALID TAX INVOICE` banner.
- External payment webhooks, live SMS, and live email providers are hard-disabled when `tenant.environment === 'DEMO'`.
- Expired trials are rejected server-side at `TenantResolutionGuard` and purged via scheduled retention jobs without ever touching production records.
- Converting a trial to a paid client provisions a clean production database from versioned migrations and transfers only approved master configuration — never arbitrary demo sales transactions.
