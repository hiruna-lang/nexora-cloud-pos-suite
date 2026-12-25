# Kaveen / D — UI and customer experience audit

**Audit date:** 25 December 2026  
**Scope:** D01–D10 assignment requirements: Public Demo Portal, POS presentation shell, shared UI
package, available APIs, customer resources, and browser acceptance coverage. Findings below are
based on repository code and tests inspected for this review; this is not a claim that every POS
screen has completed owner-led manual review.

## Evidence and changes

| Area | Observed evidence | Result |
| --- | --- | --- |
| Public catalogue | `apps/api/src/modules/demo-accounts/demo-portal.controller.ts` returns the 15-product catalogue, readiness, demo publication gate, approved descriptions, features, and launch URL. | Portal loads and validates the API response and uses its descriptions and feature list. When the API is unavailable, product and trial content is withheld and a retryable error is shown; no bundled catalogue is presented as current commercial data. |
| Product discovery | The former portal rendered all products without search or category selection. | Added feature/name search, business-category filtering, visible result count, reset state, and API-backed edition detail routes. The finder explicitly avoids claiming edition/module compatibility. |
| Publication and healthcare boundaries | Backend marks a demo available only when it is published and `AVAILABLE`; healthcare editions require a separate boundary. | Only API-published demos with a configured, same-origin safe URL can launch. Healthcare products have no public-demo or private-trial action and show the fictional-data/review restriction. |
| Comparison and questionnaire | The public catalogue contract has no plan, add-on, price, or compatibility fields. | Visitors can compare up to three API-listed editions by catalogue-listed features and filter possible catalogue matches by category/features. No prices or plans are fabricated; "Not listed" is not represented as a product limitation, and the questionnaire explicitly says its matches are not compatibility/module recommendations. |
| Trial request | Shared `requestPrivateTrialSchema` validates durations from 1–30 days; API returns a receipt, not an activated trial. | Form offers 1/7/14-day presets plus a validated custom duration, inline errors, consent, retryable service errors, and a one-time success state that does not imply activation. Submit and close controls are disabled while a request is in flight to reduce accidental repeat requests. |
| Trial invitation | API validates SHA-256 invite tokens and reports expiry/revocation through its response. | Portal displays validation/loading/error/expiry and expiry-in-Asia/Colombo states; workspace links are restricted to the configured POS origin. Healthcare invites warn against entering real patient data. |
| Help and service status | No public service-status endpoint was found under `apps/api/src`. | Added searchable customer help with a clear no-results state, covering trial requests/expiry, privacy boundaries, shortcuts, printer setup, conversion, and support. A live status/maintenance view remains blocked until Shalinda provides an authorized public status contract; no synthetic status is shown. |
| POS responsive shell | `apps/pos-web/src/components/AppShell.tsx` had a fixed-width sidebar, which consumed too much space on narrow screens; its green status badge described `navigator.onLine` as cloud connectivity. | Navigation becomes horizontally scrollable on small screens; account and logout remain available there. Locale preference persists locally; no business data is stored in browser storage. The status badge now reports network availability without claiming API health. |
| Shared dialog accessibility | `packages/ui/src/index.tsx` did not initially move/contain focus or return it to the opener. | Modal now labels its title, receives initial focus, traps keyboard tab navigation, closes on Escape, and restores focus. |
| Browser acceptance | Existing suite had broad live workflows but no deterministic portal form/discovery cases. | Added opt-in Playwright tests with fixed fictional catalog/API responses for discovery, detail/comparison, questionnaire boundaries, help search, catalogue outage, healthcare/public-demo gating, form validation/receipt, invite outcomes, and mobile layout. |

## D01–D10 requirement status

| Requirement | Status | Evidence and remaining gap |
| --- | --- | --- |
| **D01 — Portal audit and dynamic catalogue** | `PARTIAL — OWNER CONTRACTS` | Portal validates and consumes the public catalogue API; Control-Plane readiness and publication gates are respected. The API supplies descriptions from database overrides or the static edition registry, features from the registry, and has no public plan contract. On API outage, the client withholds catalogue/trial content and provides retry instead of presenting bundled registry content as live. Isara/Hiruna's approved commercial/readiness contracts are not exposed. |
| **D02 — Product discovery** | `PARTIAL — OWNER CONTRACTS` | Searchable/category-filtered catalogue, API-backed edition detail pages, comparison of listed features, and a questionnaire that filters only exact API-listed categories/features are implemented. The questionnaire does not claim compatibility. Approved plan data, price estimates, and compatibility/module rules are unavailable from the current contract and are intentionally not invented. |
| **D03 — Lead and demo journey** | `PARTIAL` | Consent-based private-trial request, field validation, pending/success/error/unknown states, and safe invite expiry handling exist. The public POST creates a lead without an idempotency/deduplication contract; no appointment request or customer-facing renewal link is present. Super Admin creates approved trial records/invites and supports extension; actual tenant provisioning is a separate owner workflow. |
| **D04 — Isolated demo experience** | `PARTIAL — OWNER DEPENDENCY` | Control Plane supports private-trial records/invites, extension, revocation, and overdue expiry sweeps. No customer-facing guided scenarios/walkthroughs or fixture reset workflow is present; the reviewed tenant seed is Restaurant-specific and the trial-creation service does not establish per-trial fixture seeding. `TenantResolutionGuard` passes all DemoAccount contexts the configured `DEMO_TENANT_DATABASE_URL` (or default); the per-trial `databaseRef` is used as a pool-cache key, so per-trial database isolation is not evidenced by this path. Hiruna must confirm/provide the authorized tenant-fixture, isolation, and reset lifecycle; the portal does not fabricate tenants or publish unapproved demos. |
| **D05 — Customer resources** | `PARTIAL` | Searchable customer help is available for trial request/expiry, privacy boundaries, shortcuts, printer setup, conversion, and support; the Restaurant cashier/waiter manual documents F2/Enter/F8/Esc, and the separate Admin guide has onboarding and printer setup instructions. Cross-edition training, a customer-facing onboarding checklist, full conversion/support workflows, and live maintenance/status remain incomplete or depend on Shalinda's authorized status API. |
| **D06 — Shared UI audit** | `PARTIAL` | Shared buttons, inputs, alerts, dialogs, basic table, empty state, labelled search, retryable error state, and bounded pagination are available. Portal modal focus handling is present. No owner-coordinated, screen-by-screen POS audit or evidence set for duplicate flows, labels, contrast, and checkout steps has been completed. |
| **D07 — Dynamic presentation** | `PARTIAL` | `/auth/me` supplies permission/module-filtered navigation and tenant terminology; backend endpoints retain authorization. Visible navigation is grouped, and direct authenticated routes absent from server-provided navigation redirect to an allowed route. Optional-field and approved-branding contracts are not surfaced in the bootstrap/UI; UI route filtering does not replace backend authorization. |
| **D08 — Responsive workflow interfaces** | `IN_PROGRESS` | Existing domain pages cover restaurant tables/KDS, inventory, salon appointments, and other POS workflows. The recent shell change improves narrow navigation, but there is no recorded end-to-end responsive workflow audit across waiter/table-side, stock count, manager dashboard, displays, booking, and receipts. Later customer/B2B portals remain dependent on domain APIs. |
| **D09 — Browser acceptance coverage** | `PARTIAL` | Twelve deterministic Demo Portal tests cover catalogue discovery/outage, detail/comparison, questionnaire disclaimer, help search, trial validation/error/unknown outcomes, expiry/safe URLs, modal focus, and a 375px viewport. The separate 15-test live suite exercises broad edition smoke workflows, but does not establish the requested checkout/returns/inventory, role/config variation, mobile POS, and full recovery matrix. Smoke coverage is not full acceptance. |
| **D10 — Accessibility and localization** | `PARTIAL` | The POS shell offers English/Sinhala/Tamil selection and some translated navigation labels; portal and most product content remain English-only. Automated checks cover modal focus and selected language labels, not manual contrast, screen-reader announcements, touch targets, responsive tables, all translated strings, currency/date, or receipt previews with Shalinda. |

**Acceptance summary:** Visitors can discover products, compare API-listed features, see possible
catalogue matches without an unsupported compatibility claim, search customer help, and submit a
valid consent-based trial request. Unpublished/healthcare editions are not presented as available.
Approved plan comparison/pricing, appointment requests, compatibility recommendations, and a guided
authorized fixture remain unavailable. Control Plane supports trial expiry/extension, but customer
renewal links, fixture reset and the full D09/D10 browser/accessibility acceptance matrix remain open.
Trial access is available only after the separately owned authorization/provisioning process. This
review records evidence in this document; it does not create or assign cross-team issue-tracker items.

## Cross-scope engineering baseline

The onboarding guide specifies React 19 and TypeScript 5.8, while the current frontend workspace
manifests use React 18.3.1 and TypeScript 5.7.3. This is a repository-wide version-alignment issue,
not a D-only UI change; confirm the team's baseline before upgrading dependencies.

## Outstanding D-workstream items

These are real integration or verification gaps, not completed features:

1. Isara must publish approved versioned plan/price data and a server-side duplicate-submission
   policy for public leads. A lost response followed by retry can still create duplicate lead records
   because the current API contract has no idempotency key.
2. Hiruna and Isara must define supported hybrid-edition/module recommendations before the finder
   can recommend combinations. Current category filtering does not infer compatibility.
3. Hiruna must provide authorized isolated demo fixture/reset/expiry contracts for guided scenarios.
   The portal must not create fixtures or imply provisioning on its own.
4. Shalinda must provide a safe public service-status/maintenance contract before a live status view
   can be built.
5. Complete a screen-by-screen review of the POS and Super Admin customer-facing routes with their
   domain owners. This change only improves the shared POS navigation shell and modal primitive.
6. Add broader Playwright coverage for trial expiry/recovery, mobile POS workflows, configured role
   variations, and EN/SI/TA content after deterministic fixtures and expected business outcomes are
   agreed. The Demo Portal UI currently remains English-only; publish and review Sinhala/Tamil
   customer-facing translations before claiming full regional language support.
7. Manually verify keyboard use, contrast, screen-reader announcements, common tablet dimensions,
   language-specific content, and receipt previews. Automated smoke tests are not accessibility or
   localization certification.

## Verification state

The browser tests in `tests/e2e/demo-portal.spec.ts` are deterministic and require the Demo Portal
Vite server and `RUN_DEMO_PORTAL_E2E=1` (or `RUN_LIVE_E2E=1`). This increment passed workspace
lint, all-workspace typecheck, all-workspace production build, `31/31` package/unit tests, and `12/12`
focused portal browser tests. Direct Corepack recursive commands were used for typecheck/build because
the shell did not expose a `pnpm` executable to nested scripts. The browser suite verifies that a
network failure reports an unknown submission outcome and blocks immediate resubmission.

On 2026-12-25, a local full-stack smoke check passed after installing Docker Desktop/WSL: two
isolated PostgreSQL 16 containers ran on loopback ports `5434` and `5435` (the existing host
PostgreSQL service on `5432` was left untouched), versioned control-plane and tenant migrations
were applied, and the control-plane seed completed. The built NestJS API and Demo Portal returned
HTTP `200` for API health, the live product catalogue, and the portal; the browser CORS preflight
returned `204`. With explicit approval, one test-only trial request returned HTTP `201` and was
verified as exactly one local lead; no email was sent. This verifies the local request path, not
production delivery or any customer-specific submission.

API Jest reported `17` passed and `18` skipped; integration suites requiring approved test database
URLs were not run because those variables were not set. The work remains `TESTING`, not
`VERIFIED`, because the full D-scope and human acceptance gates listed above remain open.
