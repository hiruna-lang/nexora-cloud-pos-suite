# Database Data Dictionary — Nexora Cloud POS Suite

## Naming & Precision Conventions

| Convention | Standard |
| --- | --- |
| Primary Keys | `UUID` (`@id @default(uuid())`) |
| Monetary Columns | `BIGINT` minor units (e.g., LKR cents: `100` = `LKR 1.00`) suffixed `Minor` **plus** `currencyCode` (`LKR` default) to eliminate IEEE-754 floating-point drift completely, or `NUMERIC(18,4)` for unit costs/rates |
| Stock Quantities | `NUMERIC(18,4)` to support fractional weights (kg, litres, metres, recipes) |
| Tax / Discount Rates | `INTEGER` basis points (`1800` = `18.00%`) or `NUMERIC(8,4)` |
| Timestamps | `TIMESTAMPTZ` stored strictly in UTC; rendered in `Asia/Colombo` (`DD/MM/YYYY`) on UI/receipts |
| Immutability | `Sale`, `Invoice`, `Payment`, `StockMovement`, `RegisterShift` (after `CLOSED`), `KitchenTicket`, and `AuditEvent` are append-only/immutable once posted |
| Master Archival | `Product`, `ProductVariant`, `Category`, `Customer`, `Supplier`, `User`, `Branch` use `isActive` / `archivedAt` rather than hard delete |

---

## 1. Control-Plane Tables (`database/control-plane`)

| Table | Purpose | Key Constraints & Indexes |
| --- | --- | --- |
| `product_editions` | Registry of all 15 POS products, default modules, readiness state (`PLANNED`, `IN_DEVELOPMENT`, `TESTING`, `AVAILABLE`), demo publish flag | `UNIQUE(code)`, `INDEX(readinessStatus)` |
| `clients` | Commercial customers, business metadata, subdomain, isolated DB reference (`databaseRef`, encrypted connection URI), environment (`PRODUCTION`, `HEALTHCARE`), limits (branches/terminals/users), status | `UNIQUE(referenceCode)`, `UNIQUE(subdomain)`, `INDEX(status, productEditionId)` |
| `leads` | Inbound prospects from Demo Portal / sales team with explicit marketing consent flag | `INDEX(status, createdAt)` |
| `subscriptions` | Active commercial agreements: setup fee, annual hosting/maintenance fee, renewal dates, grace period, branch/terminal quotas | `INDEX(clientId, status, renewalDate)` |
| `contracts` | Contract documents, signed timestamps, commercial terms | `INDEX(clientId)` |
| `nexora_invoices` & `nexora_payments` | Nexora's own SaaS invoices and received client payments | `UNIQUE(invoiceNumber)`, `INDEX(clientId, status)` |
| `demo_accounts` | Instant sandboxes & time-limited private trials (1/7/14/custom days), expiry timestamp, usage limits, revocation status, no-index flag | `UNIQUE(subdomain)`, `INDEX(status, expiresAt)` |
| `servers` | Hostinger VPS nodes, environment role (`COMMERCIAL`, `DEMO`, `HEALTHCARE`), latest telemetry (CPU/RAM/disk/DB connections) | `UNIQUE(hostname)` |
| `software_releases` | Semantic version releases, release notes, migration tag, approval state | `UNIQUE(version)` |
| `deployments` | Client provisioning & upgrade execution records (allowlisted template ID, status, retries, health check result) | `INDEX(clientId, status, createdAt)` |
| `backup_jobs` | Automated encrypted off-server backup run logs, checksum, size, encryption status, restore-verification date | `INDEX(clientId, status, startedAt)` |
| `support_tickets` | Client remote support requests, priority, assignee, resolution | `UNIQUE(ticketNumber)`, `INDEX(clientId, status)` |
| `support_access_grants` | Time-limited, purpose-documented, read-only-by-default remote access tokens approved for support engineers | `INDEX(clientId, engineerId, expiresAt)` |
| `admin_users`, `admin_sessions`, `admin_audit_logs` | Nexora internal staff auth (Argon2id + mandatory TOTP MFA) and immutable administrative audit trail | `UNIQUE(email)`, `UNIQUE(tokenHash)`, `INDEX(createdAt)` |

---

## 2. Tenant Tables (`database/tenant-schema`)

| Table | Purpose | Key Constraints & Indexes |
| --- | --- | --- |
| `tenant_settings` | Single-row tenant profile: business name, branding, tax reg no, LKR currency, `Asia/Colombo` timezone, active `productEditionCode`, `enabledModules[]`, `allowNegativeStock`, `ingredientDeductionMode` | Single authoritative config row |
| `branches`, `warehouses`, `terminals` | Physical branches, stock warehouses, POS registers | `UNIQUE(code)`, `INDEX(branchId)` |
| `users`, `roles`, `permissions`, `user_roles`, `role_permissions`, `user_branches` | Argon2id password + optional Argon2id cashier PIN, TOTP MFA secret, branch-scoped RBAC | `UNIQUE(email)`, `UNIQUE(code)` |
| `sessions` | Hashed session tokens (`tokenHash`), tenant binding, expiry, idle timeout, revocation timestamp | `UNIQUE(tokenHash)`, `INDEX(userId, revokedAt)` |
| `tax_rules` | Effective-dated VAT/tax rates (`effectiveFrom`, `effectiveTo`, `isInclusive`, `rateBps`) | `INDEX(code, effectiveFrom)` |
| `categories`, `brands`, `units_of_measure`, `unit_conversions` | Catalogue taxonomy and consistent base-unit conversion factors | `UNIQUE(code)` |
| `products`, `product_variants`, `product_barcodes`, `price_lists`, `product_prices` | Master catalogue, variant SKU/attributes, multi-barcode lookup, retail/wholesale/branch price lists | `UNIQUE(sku)`, `UNIQUE(barcode)`, `INDEX(name)` |
| `inventory_balances` | Authoritative on-hand, reserved, and weighted-average unit cost per `(warehouseId, variantId)` | `UNIQUE(warehouseId, variantId)`, `CHECK(quantityOnHand >= 0 OR allowNegative)` enforced transactionally |
| `stock_movements` | Immutable append-only stock ledger (`OPENING`, `GRN`, `SALE`, `SALE_RETURN`, `SUPPLIER_RETURN`, `TRANSFER_OUT`, `TRANSFER_IN`, `ADJUSTMENT`, `WASTAGE`, `RECIPE_CONSUMPTION`) | `INDEX(warehouseId, variantId, createdAt)` |
| `suppliers`, `purchase_orders`, `purchase_order_lines`, `goods_receipts`, `goods_receipt_lines` | Procurement workflow with `UNIQUE(idempotencyKey)` on `goods_receipts` preventing duplicate stock additions | `UNIQUE(poNumber)`, `UNIQUE(grnNumber)`, `UNIQUE(idempotencyKey)` |
| `customers`, `customer_credit_ledgers` | Customer directory, credit limits, loyalty balance, receivable ledger | `UNIQUE(code)`, `INDEX(phone)` |
| `register_shifts`, `register_shift_entries` | Open float, cash-in/out/drop, expected vs actual cash, variance approval, immutable `CLOSED` Z-report snapshot | `INDEX(terminalId, status)`, `INDEX(branchId, openedAt)` |
| `sales`, `sale_lines`, `invoices`, `payments`, `payment_allocations` | Immutable completed sales & held carts; server-computed minor-unit subtotals, discounts, tax, service charge, rounding, COGS; `paymentVerificationMode` (`MANUAL_EXTERNAL`, `CASH`, `VERIFIED_GATEWAY`) | `UNIQUE(saleNumber)`, `UNIQUE(invoiceNumber)`, `INDEX(branchId, completedAt)` |
| `sale_returns`, `sale_return_lines`, `credit_notes` | Linked reversals referencing original `saleLineId`, enforcing returned quantity ≤ sold quantity − previously returned quantity | `UNIQUE(returnNumber)`, `INDEX(originalSaleId)` |
| `expenses` | Operational register/branch cash expenses by category | `INDEX(branchId, incurredAt)` |
| `dining_areas`, `restaurant_tables` | Restaurant floor plan coordinates, capacity, status (`AVAILABLE`, `OCCUPIED`, `RESERVED`, `CLEANING`), optimistic concurrency `version` | `UNIQUE(branchId, code)`, `INDEX(diningAreaId)` |
| `modifier_groups`, `menu_modifiers`, `restaurant_orders`, `restaurant_order_items`, `order_item_modifiers` | Dine-in/takeaway/delivery orders, courses, waiter assignment, modifiers, optimistic `version` | `UNIQUE(orderNumber)`, `INDEX(tableId, status)` |
| `kitchen_tickets`, `kitchen_ticket_items` | KOT/BOT station tickets (`KITCHEN`, `BAR`, `DESSERT`), `UNIQUE(idempotencyKey)`, status (`PENDING`, `PREPARING`, `READY`, `SERVED`, `CANCELLED`), prep timestamps | `UNIQUE(ticketNumber)`, `UNIQUE(idempotencyKey)`, `INDEX(branchId, station, status)` |
| `recipes`, `recipe_ingredients`, `food_wastages` | BOM ingredient quantities, yield %, calculated recipe cost, wastage log | `UNIQUE(variantId)` on `recipes` |
| `table_reservations` | Restaurant booking calendar (`CONFIRMED`, `SEATED`, `COMPLETED`, `CANCELLED`, `NO_SHOW`) with transactional time-window overlap prevention | `INDEX(tableId, reservedFrom, reservedTo)`, `INDEX(branchId, reservedFrom)` |
| `printer_profiles` | Per-branch Receipt / Kitchen / Bar / Dessert / A4 printer configs (`BROWSER`, `LOCAL_BRIDGE_ESCPOS`, `LOCAL_BRIDGE_RASTER`, `127.0.0.1` bridge URL, drawer kick) | `INDEX(branchId, role, isActive)` |
| `stock_transfers`, `stock_transfer_lines` | Branch/warehouse stock transfer dispatch (`TRANSFER_OUT`) and receiving (`TRANSFER_IN`) with idempotency | `UNIQUE(transferNumber)`, `UNIQUE(idempotencyKey)` |
| `stock_counts`, `stock_count_lines` | Physical & cycle stock counts storing `systemQty`, `countedQty`, `discrepancyQty`, and manager approval (`approvedById`) | `UNIQUE(countNumber)`, `INDEX(warehouseId, status)` |
| `supplier_payments`, `customer_payments` | Idempotent AP supplier settlements and AR customer credit payment allocations | `UNIQUE(paymentNumber)`, `UNIQUE(idempotencyKey)` |
| `print_jobs`, `outbox_events`, `idempotency_records`, `audit_events` | Durable print queue with failure/retry tracking, transactional outbox, request deduplication, immutable audit trail | `UNIQUE(scope, key)` on `idempotency_records`, `INDEX(createdAt)` on `audit_events` |
