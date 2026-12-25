# Cashier, Waiter & Kitchen Staff Operational Manual — Nexora Cloud POS Suite

## 1. Browser & Terminal Requirements
- Supported browsers: Latest Chrome, Edge, or Firefox on desktop POS terminals, laptops, or tablets (`1024×768` minimum up to `1920×1080`).
- The top-header indicator reports browser network availability only; it does not confirm that the
  Nexora API or database is healthy.
- **Critical rule**: Never treat a sale as confirmed if the browser shows a connectivity error. Wait until the server returns an invoice number and receipt preview.

## 2. Opening & Closing a Cash Register Shift
1. Navigate to **Cash Register** (`/shifts`).
2. Enter the counted **Opening Cash Float** in LKR and click **Open Register Shift**.
3. Record mid-shift petty cash expenses, cash drops, or cash-in/out entries immediately.
4. At end of shift, count physical drawer cash, enter **Counted Actual Cash**, and click **Close Shift & Lock Z-Report**.
5. Closed Z-reports are permanently immutable; any shortage or overage is logged for branch manager review.

## 3. Keyboard-First POS Billing Shortcuts (`/pos`)
| Key | Action |
| --- | --- |
| `F2` | Focus barcode scanner input immediately |
| `Enter` (in barcode input) | Add scanned SKU/barcode to active bill |
| `F8` | Open Payment Settlement modal |
| `Esc` | Close active modal dialog |

### Recording Card & LankaQR Payments
Until an integrated acquiring gateway is enabled on your workspace, Card and LankaQR payments are logged as **Manual External Confirmation**. Always verify the POS card terminal approval slip or LankaQR merchant notification *before* clicking **Confirm & Complete Sale**, and enter the approval reference number.

## 4. Restaurant POS Workflow (Product 01)
1. **Open a Table Order**: Go to **Floor Plan & Tables** (`/restaurant/tables`), click **Open Table Order** on an available table, enter guest count, pick menu items, add modifiers/prep notes, and save.
2. **Send KOT / BOT**: Click **Send KOT** on the occupied table. Food items route automatically to `KITCHEN` tickets and drinks route to `BAR` tickets (BOT). Re-clicking after a network blip is protected by idempotency keys and will never duplicate kitchen tickets.
3. **Kitchen Display System (KDS)**: Kitchen staff open **Kitchen Display (KDS)** (`/restaurant/kds`), tap **Start Prep** → **Mark Ready** → **Served**. Tickets exceeding 15 minutes highlight with a red border.
4. **Split Bill & Settlement**: Use **Split** to compute exact minor-unit shares (`BY_EQUAL_PARTS` or `BY_ITEMS`) including VAT and configured service charge, then settle through the POS register to close the order and release the table.
