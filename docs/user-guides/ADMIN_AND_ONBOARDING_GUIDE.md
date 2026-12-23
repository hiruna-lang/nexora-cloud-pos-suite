# Nexora Super Admin, Client Onboarding & Hardware Guide

## 1. 13-Step Assisted Client Onboarding Checklist
1. Register the client business in **Super Admin → Clients → + Onboard Client**.
2. Select the target POS Product Edition (only `AVAILABLE` products for commercial go-live).
3. Configure business branding, LKR currency, `Asia/Colombo` timezone, tax registration number, and receipt header/footer.
4. Define branch, warehouse, terminal, and user quotas per signed contract.
5. Verify enabled feature modules in the tenant record.
6. Record setup fee, annual hosting/maintenance fees, and renewal date in Subscriptions.
7. Provision an isolated PostgreSQL database and dedicated least-privilege DB role; apply versioned Prisma migrations (`pnpm db:migrate`).
8. Assign and validate the client subdomain (`<client>.nexorapos.lk`) + Let's Encrypt HTTPS certificate.
9. Queue deployment using an allowlisted template (`commercial-shared-api-isolated-db-v1` or `healthcare-dedicated-node-v1`). Never execute raw shell commands from the admin portal.
10. Issue a secure initial administrator setup invite (enforce Argon2id password + TOTP MFA).
11. Verify `GET /api/v1/health` and tenant login isolation checks.
12. Test 58mm/80mm thermal receipt printing, kitchen printer routing, and barcode scanner input on client premises.
13. Flip client status from `TESTING` to `ACTIVE`.

## 2. Local Hardware & Thermal Printer Configuration
- **USB / HID Barcode Scanners**: Configure scanner in HID Keyboard Wedge mode with trailing `Enter` (`CR`) suffix. Works out-of-the-box with `F2` barcode focus.
- **58mm / 80mm Thermal Receipt & Kitchen Printers**:
  - Browser printing works directly with OS thermal printer drivers via the formatted 58mm/80mm receipt view (supports English, Sinhala, and Tamil UTF-8 fonts).
  - For silent direct ESC/POS printing or cash-drawer kick pulses, install an approved local print bridge listening strictly on `127.0.0.1` implementing the `LocalPrintBridgeJob` JSON contract (`@nexora/printing`). For Sinhala/Tamil scripts on ESC/POS devices lacking native Unicode codepages, enable `renderMode: "HTML_RASTER"`.

## 3. Audited Remote Technical Support Policy
- Never share or create hidden master passwords.
- Every support intervention must link to a `SupportTicket` and obtain a time-limited, read-only-by-default `SupportAccessGrant` (15–240 minutes).
- Healthcare clients (Pharmacy & Clinic) require explicit clinical governance approval and restrict support engineers from accessing patient PHI unless documented and audited.
