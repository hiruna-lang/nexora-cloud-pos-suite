# Isara Page Register

Pages allocated to Isara in *Page-Wise Development Allocation*. Last updated 2026-12-29.

`TESTING` means built and covered by automated tests where practical, but not yet accepted on staging.
Nothing is `VERIFIED`: that needs staging, and the hardware or accountant checks the allocation asks for.
`IN_PROGRESS` means part of the page's scope is missing; the last column says what.

| Page | Screen | API | Main records | Status | Missing or waiting |
| --- | --- | --- | --- | --- | --- |
| `SA-09` | Plans & Pricing | `/control-plane/commercial/offerings` | CommercialOffering, OfferingPriceVersion | `TESTING` | — |
| `SA-10` | Plans & Pricing | `/control-plane/commercial/offerings` | CommercialOffering | `TESTING` | Quota enforcement at run time belongs to the activation work (Hiruna) |
| `SA-11` | Leads & Private Trials | `/control-plane` leads | Lead, LeadActivity | `TESTING` | — |
| `SA-12` | Quotations | `/control-plane/commercial/quotations` | CommercialQuotation | `TESTING` | — |
| `SA-13` | Subscriptions & Contracts | `/control-plane` contracts | Contract | `IN_PROGRESS` | Signed files are held as a reference only: no file storage is chosen |
| `SA-14` | Subscriptions & Contracts | `/control-plane/commercial/subscriptions` | Subscription, SubscriptionEvent | `TESTING` | Effective activation policy is Hiruna's |
| `SA-15` | Nexora Invoices & Pay | `/control-plane` invoices, payments, credits | NexoraInvoice, NexoraPayment, NexoraCreditNote | `TESTING` | Payments are entered by hand; no provider events |
| `SA-16` | Leads & Private Trials | `/control-plane` trials | DemoAccount | `TESTING` | — |
| `SA-17` | Commercial Reports | commercial reports, CSV | (reads the above) | `TESTING` | — |
| `POS-10` | `/pos` | `/sales/quote`, `/sales/checkout` | Sale, SaleLine, Payment | `TESTING` | Deposits exist only in layaway, cakes, salon and trade advances. Split is two methods |
| `POS-11` | `/sales` | `/sales`, `/returns` | SaleReturn, CreditNote | `TESTING` | — |
| `POS-12` | `/products` | `/products` | Product, ProductVariant | `TESTING` | — |
| `POS-13` | `/retail/import`, `/products` | `/retail/import/*`, `/products/scheduled-prices` | ScheduledPrice | `TESTING` | Trade orders do not use scheduled prices |
| `POS-14` | `/inventory` | `/inventory` | InventoryBalance, StockMovement, InventoryBatch | `TESTING` | — |
| `POS-15` | `/inventory` | transfers, counts | StockTransfer, StockCount | `TESTING` | — |
| `POS-16` | `/purchasing` | `/purchasing` | PurchaseOrder, GoodsReceipt, SupplierPayment | `TESTING` | Purchase orders have no branch, so every branch sees them |
| `POS-17` | `/customers` | `/customers`, `/retail/loyalty` | Customer, CustomerPayment, LoyaltyTransaction | `TESTING` | — |
| `POS-18` | `/shifts` | `/shifts` | RegisterShift, RegisterShiftEntry | `TESTING` | — |
| `POS-19` | `/expenses` | `/expenses` | Expense, RecurringExpense | `IN_PROGRESS` | Attachments are a reference only: no file storage is chosen |
| `POS-20` | `/finance` | `/finance` | (reads sales, purchases, expenses) | `TESTING` | Definitions need an accountant's review |
| `POS-21` | `/reports` | `/reports` | (read only) | `IN_PROGRESS` | Scheduled reports are not built: they need an email provider (POS-26) |
| `POS-22` | `/finance` builder tab | `/finance/report-builder`, `/finance/saved-reports` | SavedReport | `TESTING` | — |
| `POS-23` | `/settings` | `/documents` | DocumentTemplate | `TESTING` | — |
| `POS-27` | `/finance` settlement tab | `/finance` settlements | SettlementBatch, SettlementLine | `IN_PROGRESS` | Works on manual statements. Provider events wait for POS-25 |
| `RET-01` | `/retail/promotions` | `/retail/promotions`, vouchers | Promotion, GiftVoucher | `TESTING` | — |
| `RET-02` | `/customers`, `/products` | `/retail/loyalty/adjust`, `/retail/customer-prices` | CustomerPrice | `TESTING` | — |
| `RET-03` | none | none | none | `NOT_STARTED` | Needs the POS-26 connector contract |
| `FAS-01` | `/fashion/matrix` | `/fashion` | FashionCollection | `TESTING` | — |
| `FAS-02` | `/fashion/exchanges` | `/fashion` exchanges, layaway | VariantExchange, ProductReservation | `TESTING` | — |
| `FAS-03` | `/fashion/matrix`, `/inventory` | `/fashion` reports, transfers | (shared) | `IN_PROGRESS` | Allocation uses ordinary transfers; there is no replenishment screen |
| `SUP-01` | `/supermarket/lane`, `/supermarket/ops` | `/supermarket` PLU, pack-convert, void-sale | (shared) | `TESTING` | — |
| `SUP-02` | `/supermarket/ops` | `/supermarket` batches, shrinkage, reorder | ShrinkageRecord | `TESTING` | — |
| `SUP-03` | `/supermarket/ops` | `/supermarket/reports` | (read only) | `TESTING` | Staging load benchmark is still to run |
| `HDW-01` | `/trade/orders`, `/products` | `/trade/price-tiers` | PriceTier | `TESTING` | No site-specific price |
| `HDW-02` | `/trade/accounts` | `/trade/projects` | ProjectAccount | `IN_PROGRESS` | A payment or cleared cheque lowers the customer balance but not the project balance |
| `HDW-03` | `/trade/orders` | `/trade/quotations`, `/trade/orders` | Quotation, SalesOrder | `IN_PROGRESS` | Quotations have no revisions. If stock is short nothing is reserved, but dispatch still releases a reservation |
| `HDW-04` | `/trade/orders`, `/trade/accounts` | `/trade/deliveries`, `/trade/warranties`, picking list | DeliveryNote, WarrantyRecord | `IN_PROGRESS` | Invoicing marks a delivery as delivered; there is no separate acknowledgement |
| `HDW-05` | `/trade/accounts` | `/trade/reports/profitability` | (read only) | `IN_PROGRESS` | See the HDW-02 balance gap |
| `WHO-01` | `/products`, `/trade/accounts` | price tiers, customer prices | PriceTier, CustomerPrice | `TESTING` | — |
| `WHO-02` | `/trade/orders` | orders, backorders, deliveries | SalesOrder | `IN_PROGRESS` | See the HDW-03 reservation gap |
| `WHO-03` | `/trade/orders` | picking list, deliveries | DeliveryNote | `IN_PROGRESS` | Shipment states are dispatched and delivered only |
| `WHO-04` | `/trade/accounts` | cheques, advances, commissions | ChequeRecord, CustomerAdvance | `TESTING` | Commission rate can be sent by API but not from the invoice screen |
| `BKS-01` | `/bookshop/catalogue` | `/bookshop/books` | BookMetadata | `TESTING` | — |
| `BKS-02` | `/bookshop/catalogue` | booklists | SchoolBooklist | `IN_PROGRESS` | Preorders and institutional quotations are not built |
| `BKS-03` | `/bookshop/consignment` | consignment receive, sell, return | ConsignmentStock | `TESTING` | Checkout does not sell from consignment: sold copies are recorded by hand |
| `BKS-04` | `/bookshop/consignment` | consignment settle, summary | ConsignmentStock | `IN_PROGRESS` | No printable statement for each publisher |
| `COS-01` | `/cosmetics/ops` | `/cosmetics/catalogue` | CosmeticsSpec | `TESTING` | — |
| `COS-02` | `/cosmetics/ops` | `/cosmetics/testers` | CosmeticsTesterStock | `TESTING` | — |
| `COS-03` | `/cosmetics/ops` | `/cosmetics/beauty-profiles` | CustomerBeautyProfile | `IN_PROGRESS` | Replenishment campaigns need the POS-26 messaging provider |
| `COS-04` | `/cosmetics/ops` | `/cosmetics/reports/analytics` | (read only) | `TESTING` | — |

## Known limits that cross pages

- Lists of cheques, advances, projects, warranties and consignments are not limited to the user's branches.
- Requests that name some industry records only by their own ID (for example reservations, batches or
  consignments) are not covered by `BranchScopeGuard`.
- Card and LankaQR payments stay `MANUAL_EXTERNAL` until POS-25 is live.
