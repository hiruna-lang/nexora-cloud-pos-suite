# Database Entity-Relationship Diagrams — Nexora Cloud POS Suite

The platform separates data into two distinct Prisma schemas:
1. **Control-Plane Schema** (`database/control-plane/schema.prisma`) — Nexora central SaaS operations.
2. **Tenant Schema** (`database/tenant-schema/schema.prisma`) — Deployed once per isolated commercial client or demo database.

---

## 1. Control-Plane ER Diagram

```mermaid
erDiagram
  PRODUCT_EDITION ||--o{ CLIENT : "selected by"
  PRODUCT_EDITION ||--o{ DEMO_ACCOUNT : "demonstrates"
  PRODUCT_EDITION ||--o{ SOFTWARE_RELEASE : "versions"
  CLIENT ||--o{ SUBSCRIPTION : "has"
  CLIENT ||--o{ CONTRACT : "governed by"
  CLIENT ||--o{ NEXORA_INVOICE : "billed"
  NEXORA_INVOICE ||--o{ NEXORA_PAYMENT : "settled by"
  CLIENT ||--o{ DEPLOYMENT : "runs"
  SERVER ||--o{ DEPLOYMENT : "hosts"
  CLIENT ||--o{ BACKUP_JOB : "backed up by"
  CLIENT ||--o{ SUPPORT_TICKET : "raises"
  CLIENT ||--o{ SUPPORT_ACCESS_GRANT : "authorises"
  SUPPORT_TICKET ||--o{ SUPPORT_ACCESS_GRANT : "justifies"
  LEAD ||--o| DEMO_ACCOUNT : "requests"
  LEAD ||--o| CLIENT : "converts to"
  ADMIN_USER ||--o{ ADMIN_AUDIT_LOG : "records"
  ADMIN_USER ||--o{ SUPPORT_ACCESS_GRANT : "granted to"
```

---

## 2. Tenant Schema — Universal POS Core ER Diagram

```mermaid
erDiagram
  TENANT_SETTINGS ||--o{ BRANCH : "operates"
  BRANCH ||--o{ WAREHOUSE : "stores in"
  BRANCH ||--o{ TERMINAL : "operates"
  BRANCH ||--o{ REGISTER_SHIFT : "opens"
  TERMINAL ||--o{ REGISTER_SHIFT : "hosts"
  USER ||--o{ USER_ROLE : "assigned"
  ROLE ||--o{ USER_ROLE : "grants"
  ROLE ||--o{ ROLE_PERMISSION : "contains"
  USER ||--o{ USER_BRANCH : "scoped to"
  BRANCH ||--o{ USER_BRANCH : "authorises"
  USER ||--o{ SESSION : "authenticates"

  CATEGORY ||--o{ PRODUCT : "groups"
  BRAND ||--o{ PRODUCT : "brands"
  UNIT_OF_MEASURE ||--o{ PRODUCT : "base unit"
  TAX_RULE ||--o{ PRODUCT : "taxed by"
  PRODUCT ||--o{ PRODUCT_VARIANT : "has variants"
  PRODUCT_VARIANT ||--o{ PRODUCT_BARCODE : "identified by"
  PRODUCT_VARIANT ||--o{ INVENTORY_BALANCE : "stocked at"
  WAREHOUSE ||--o{ INVENTORY_BALANCE : "holds"
  PRODUCT_VARIANT ||--o{ STOCK_MOVEMENT : "ledger"
  WAREHOUSE ||--o{ STOCK_MOVEMENT : "movement at"

  SUPPLIER ||--o{ PURCHASE_ORDER : "receives"
  PURCHASE_ORDER ||--o{ PURCHASE_ORDER_LINE : "lines"
  PURCHASE_ORDER ||--o{ GOODS_RECEIPT : "fulfilled by"
  GOODS_RECEIPT ||--o{ GOODS_RECEIPT_LINE : "received items"

  CUSTOMER ||--o{ SALE : "purchases"
  BRANCH ||--o{ SALE : "transacts"
  REGISTER_SHIFT ||--o{ SALE : "recorded in"
  SALE ||--o{ SALE_LINE : "contains"
  SALE ||--o| INVOICE : "issues"
  SALE ||--o{ PAYMENT : "paid by"
  SALE ||--o{ SALE_RETURN : "reversed by"
  SALE_RETURN ||--o{ SALE_RETURN_LINE : "returned qty"
  SALE_RETURN ||--o| CREDIT_NOTE : "issues"

  IDEMPOTENCY_RECORD {
    string id PK
    string key UK
    string scope
    string requestHash
    int responseStatus
    json responseBody
    datetime expiresAt
  }
  OUTBOX_EVENT {
    string id PK
    string aggregateType
    string aggregateId
    string eventType
    json payload
    string status
    int attempts
  }
```

---

## 3. Tenant Schema — Product 01: Restaurant POS Extension ER Diagram

```mermaid
erDiagram
  BRANCH ||--o{ DINING_AREA : "contains"
  DINING_AREA ||--o{ RESTAURANT_TABLE : "lays out"
  RESTAURANT_TABLE ||--o{ RESTAURANT_ORDER : "hosts"
  RESTAURANT_ORDER ||--o{ RESTAURANT_ORDER_ITEM : "includes"
  PRODUCT_VARIANT ||--o{ RESTAURANT_ORDER_ITEM : "menu item"
  MODIFIER_GROUP ||--o{ MENU_MODIFIER : "options"
  RESTAURANT_ORDER_ITEM ||--o{ ORDER_ITEM_MODIFIER : "customised by"
  RESTAURANT_ORDER ||--o{ KITCHEN_TICKET : "dispatches"
  KITCHEN_TICKET ||--o{ KITCHEN_TICKET_ITEM : "prepares"
  RESTAURANT_ORDER ||--o{ SALE : "settled via (supports split bills)"
  PRODUCT_VARIANT ||--o| RECIPE : "defined by"
  RECIPE ||--o{ RECIPE_INGREDIENT : "consumes"
  PRODUCT_VARIANT ||--o{ RECIPE_INGREDIENT : "ingredient SKU"
  BRANCH ||--o{ FOOD_WASTAGE : "logs"
```
