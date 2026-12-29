# Device pairing and compatibility

Use the POS printing page at /printing. A printer manager registers an existing branch terminal, optionally links an active profile, and gives the single-use 10-minute code directly to the operator. Pair on the target signed-in browser. The credential is an HttpOnly cookie scoped to device endpoints for 30 days. Revoke before reissuing a code, including after expiry. One current record per tenant terminal is enforced in PostgreSQL. A browser stores one active cookie per host. Revocation stops device checks. It does not invalidate a user's independent staff session or disable the entire register.

The Devices & Terminals section at / in Super Admin supports ID lookup, recent activity and central revocation. Last seen is updated on pairing or an explicit diagnostic. It does not establish printer availability. No healthcare data or credentials belong in device names.

|Equipment|Current software evidence|Hardware gate|
|---|---|---|
|Browser POS|Chrome pairing, cookie check, central revocation and denied heartbeat|Test each workstation|
|58mm and 80mm thermal|English, Sinhala and Tamil UTF-8 encoding tests and HTML previews|Check printer fonts, raster support, cut and paper width|
|LAN ESC/POS|TCP dispatch restricted to operator-approved destinations|Verify printer, cabling and acknowledgement|
|Kitchen and bar|Existing profile and station settings|Verify actual ticket routing|
|Cash drawer|ESC/POS pulse encoding test|Verify cable pinout and pulse|
|Barcode label, HID scanner, scale, second display, USB, serial|No new hardware driver certified|Device-specific integration and acceptance required|

Run the bridge locally on loopback. Set PRINT_BRIDGE_TARGETS to a comma-separated list of exact host:port pairs on the workstation. An empty list denies physical TCP dispatch. Browser POSTs require JSON and an approved origin (http://localhost:5173 or a single HTTPS subdomain of nexorapos.lk). The bridge accepts at most 1 MiB per request. /health reports bridge version. A preview uses dry-run encoding only. The workstation allowlist is independent of the cloud pairing cookie. Do not open a public port.

### Rotate a device credential

On the paired browser, sign in as a printer manager, select the registered branch in /printing and choose Rotate device credential. Check paired browser confirms the replacement. Rotation invalidates the previous token immediately and preserves the original 30-day limit. If the response is lost and diagnostics fail, revoke that registration and pair again. For a lost device, revoke centrally instead. Rotation requires the current cookie and does not terminate staff sessions.
