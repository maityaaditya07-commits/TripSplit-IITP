# TripSplit — Cumulative Known Issues Register

Issues are preserved chronologically across Stages 01–09. Status taxonomy strictly follows:

- `Resolved — verified with evidence`
- `Resolved locally — code fixed, live verification still pending`
- `Blocked — requires credentials or external access`
- `Open — unresolved`
- `Deferred — intentionally not implemented, with explicit reason`

---

### ISSUE-001 — Live execution and verification of migrations `0001`–`0005`

- **Discovery Stage:** Stage 02 (carried forward through Stage 09; applies alongside `0006` and `0007`)
- **Affected Stages:** Stages 02–09
- **Severity:** High
- **Current Status:** `Blocked — requires credentials or external access`
- **Description:** Migrations `0001`–`0005` (and `0006`–`0007`) passed full static SQL/security audit (`tests/integration/stage09-hardening.test.ts`), but live execution against a hosted Supabase PostgreSQL instance remains unexecuted.
- **Evidence:** `.env.local` is absent (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` unset); live Vitest blocks skip via `describe.skipIf(!hasLiveSupabase)`.
- **Recommended Resolution / Dependencies:** Provision Supabase project, populate `.env.local`, apply `0001`–`0007` sequentially, and execute `npm run test`.

### ISSUE-002 — Authenticated itinerary E2E verification

- **Discovery Stage:** Stage 04 (carried forward through Stage 09)
- **Affected Stages:** Stage 04, Stage 09
- **Severity:** Medium
- **Current Status:** `Blocked — requires credentials or external access`
- **Description:** Authenticated Playwright itinerary CRUD, reorder, leg edit, and concurrency checks (`tests/e2e/itinerary.spec.ts`) cannot execute without live auth/trip env vars.
- **Evidence:** `tests/e2e/itinerary.spec.ts` skipped via `test.skip(!hasLiveE2E)`.
- **Recommended Resolution / Dependencies:** Provide `.env.local` + `E2E_TEST_EMAIL`, `E2E_TEST_PASSWORD`, `E2E_TEST_TRIP_ID` and run `npm run test:e2e`.

### ISSUE-003 — Realtime publication & event delivery for Stage 03 and 04 tables

- **Discovery Stage:** Stage 03 / Stage 04 (carried forward through Stage 09)
- **Affected Stages:** Stages 03, 04, 09
- **Severity:** Medium
- **Current Status:** `Open — unresolved`
- **Description:** `hooks/use-trip-realtime.ts` subscribes to `trips`, `trip_members`, `membership_periods`, `trip_invites`, `activity_logs`, `trip_stops`, `trip_legs`, and handles cleanup cleanly, but live publication configuration and cross-session event delivery under RLS remain unverified.
- **Evidence:** Code audit of `hooks/use-trip-realtime.ts`; no hosted Supabase project connected.
- **Recommended Resolution / Dependencies:** Enable Realtime replication on those 7 tables in Supabase Dashboard → Database → Publications (`supabase_realtime`) and verify concurrent two-browser updates.

### ISSUE-004 — Production suitability review of Nominatim geocoding provider

- **Discovery Stage:** Stage 04 (hardened in Stage 09)
- **Affected Stages:** Stage 04, Stage 09
- **Severity:** Low
- **Current Status:** `Open — unresolved`
- **Description:** Public OpenStreetMap Nominatim is rate-limited (1 req/sec) and unsuitable for high-traffic production SaaS workloads. Stage 09 hardened `services/geocoding.provider.ts` with a 5-min TTL cache (max 100 entries), 1,100ms outbound throttle, OSM attribution, and `isProductionSuitable: false` guard while degrading cleanly to manual coordinates.
- **Evidence:** Updated `services/geocoding.provider.ts` and verified unit tests in `tests/unit/stage09-ownership-and-providers.test.ts`.
- **Recommended Resolution / Dependencies:** Select an SLA-backed commercial geocoder (Mapbox, Geoapify, Google Places, or self-hosted Nominatim) and supply its server-side API key before scaling beyond low-volume traffic.

### ISSUE-005 — Real road routing (`SchematicRoutingProvider`)

- **Discovery Stage:** Stage 04 (audited in Stage 09)
- **Affected Stages:** Stage 04, Stage 09
- **Severity:** Low
- **Current Status:** `Deferred — intentionally not implemented, with explicit reason`
- **Description:** Map connections remain explicitly labeled schematic straight-line polylines (`isRealRoadRoute: false`, `distanceMeters: null`, `durationMinutes: null`) behind `RoutingProvider` in `services/routing.provider.ts`. Real road geometry/ETA is deferred because no external routing API key/backend (e.g., OpenRouteService or hosted OSRM) is provisioned.
- **Evidence:** `services/routing.provider.ts` (`SchematicRoutingProvider.isProductionRoadRouting = false`, `requiredConfiguration` field) and `tests/unit/stage09-ownership-and-providers.test.ts`.
- **Recommended Resolution / Dependencies:** Provision server-only `OPENROUTESERVICE_API_KEY` (or OSRM URL) and plug an adapter into `RoutingProvider` post-MVP.

### ISSUE-006 — Expense category alignment (`0001` vs. `0005` & legacy categories)

- **Discovery Stage:** Stage 05 (re-audited in Stage 08 & Stage 09)
- **Affected Stages:** Stages 05, 08, 09
- **Severity:** Medium
- **Current Status:** `Resolved locally — code fixed, live verification still pending`
- **Description:** Migration `0005` expands `expenses_category_check` to support all 7 canonical categories (`accommodation`, `transport`, `food`, `activities`, `shopping`, `fuel`, `miscellaneous`) plus legacy `'stay'` and `'other'`, preserved cleanly in UI badges, `analytics.engine.ts`, and CSV exports.
- **Evidence:** `0005_stage05_expenses_and_atomic_splits.sql`, `tests/unit/analytics.engine.test.ts`, `tests/integration/stage05-expenses.test.ts`; live DB application pending under `ISSUE-001`.
- **Recommended Resolution / Dependencies:** Apply `0005` on live Supabase (`ISSUE-001`).

### ISSUE-007 — Live Stage 05 expense/split RPC and RLS verification

- **Discovery Stage:** Stage 05 (carried forward through Stage 09)
- **Affected Stages:** Stage 05, Stage 09
- **Severity:** High
- **Current Status:** `Blocked — requires credentials or external access`
- **Description:** `create_expense_with_splits`, `update_expense_with_splits`, `void_expense`, and RLS on `expenses` / `expense_splits` require live hosted PostgreSQL execution.
- **Evidence:** `tests/integration/stage05-expenses.test.ts` live suite skipped without `.env.local`.
- **Recommended Resolution / Dependencies:** Apply `0005` and run `npm run test` with `.env.local` configured.

### ISSUE-008 — Authenticated Stage 05 expense E2E verification

- **Discovery Stage:** Stage 05 (carried forward through Stage 09)
- **Affected Stages:** Stage 05, Stage 09
- **Severity:** Medium
- **Current Status:** `Blocked — requires credentials or external access`
- **Description:** Playwright CRUD/persistence/eligibility test (`tests/e2e/expenses.spec.ts`) blocked by missing live credentials.
- **Evidence:** `tests/e2e/expenses.spec.ts` skipped via `test.skip(!hasLiveE2E)`.
- **Recommended Resolution / Dependencies:** Configure `.env.local` + `E2E_TEST_*` variables and execute `npm run test:e2e`.

### ISSUE-009 — Stage 05 expense Realtime publication & delivery

- **Discovery Stage:** Stage 05 (carried forward through Stage 09)
- **Affected Stages:** Stage 05, Stage 09
- **Severity:** Medium
- **Current Status:** `Open — unresolved`
- **Description:** `expenses` and `expense_splits` Realtime publication must be enabled on hosted Supabase and verified across two live authenticated browser tabs.
- **Evidence:** `hooks/use-trip-realtime.ts` listener verified in source; no hosted DB available.
- **Recommended Resolution / Dependencies:** Enable Realtime on `expenses` and `expense_splits` in Supabase Dashboard.

### ISSUE-010 — Live Stage 06 balance, reconciliation & RLS verification

- **Discovery Stage:** Stage 06 (carried forward through Stage 09)
- **Affected Stages:** Stage 06, Stage 09
- **Severity:** High
- **Current Status:** `Blocked — requires credentials or external access`
- **Description:** Live `getTripBalancesWorkspaceService` queries and RLS enforcement remain unexecuted against hosted Supabase.
- **Evidence:** `tests/integration/stage06-balances.test.ts` live block skipped without `.env.local`.
- **Recommended Resolution / Dependencies:** Populate `.env.local`, apply migrations, and execute `npm run test`.

### ISSUE-011 — Authenticated Stage 06 balances E2E verification

- **Discovery Stage:** Stage 06 (carried forward through Stage 09)
- **Affected Stages:** Stage 06, Stage 09
- **Severity:** Medium
- **Current Status:** `Blocked — requires credentials or external access`
- **Description:** Live E2E walkthrough (`tests/e2e/balances.spec.ts`) skipped without live Supabase & E2E credentials.
- **Evidence:** `tests/e2e/balances.spec.ts` skipped via `test.skip(!hasLiveE2E)`.
- **Recommended Resolution / Dependencies:** Provide `E2E_TEST_*` env vars and run `npm run test:e2e`.

### ISSUE-012 — Next.js 16 dev-mode `instant-unrendered-segment` diagnostic on guarded trip routes

- **Discovery Stage:** Stage 06 (fixed & verified in Stage 09)
- **Affected Stages:** Stages 03–09
- **Severity:** Low
- **Current Status:** `Resolved — verified with evidence`
- **Description:** Next.js 16 `cacheComponents` / `partialPrefetching` emitted `instant-unrendered-segment` warnings in dev server logs when `app/(dashboard)/trips/[tripId]/layout.tsx` withheld `{children}` on unconfigured/restricted access.
- **Evidence:** Added `export const instant = false;` across guarded dynamic segments (`layout.tsx`, `page.tsx`, `overview`, `members`, `itinerary`, `expenses`, `balances`, `settlements`, `analytics`) per Next.js 16 route segment docs while preserving fail-closed `{children}` withholding and `<Suspense>` fallbacks. Started live `next dev`, visited all 5 guarded routes (`/itinerary`, `/expenses`, `/balances`, `/settlements`, `/analytics`), and observed 0 `instant-unrendered-segment` errors in server stdout and HTTP `200` on every route.
- **Recommended Resolution / Dependencies:** Complete.

### ISSUE-013 — Live migration `0006` settlement RPCs, concurrency, idempotency & audit rollback

- **Discovery Stage:** Stage 07 (carried forward through Stage 09)
- **Affected Stages:** Stage 07, Stage 09
- **Severity:** High
- **Current Status:** `Blocked — requires credentials or external access`
- **Description:** Live PostgreSQL verification of `record_settlement`, `confirm_settlement`, `dispute_settlement`, `cancel_settlement`, `FOR UPDATE` locking, idempotency deduplication, and atomic `activity_logs` rollback awaits hosted Supabase.
- **Evidence:** `tests/integration/stage07-settlements.test.ts` live block skipped without `.env.local`.
- **Recommended Resolution / Dependencies:** Apply `0006_stage07_settlement_lifecycle.sql` and run live integration tests.

### ISSUE-014 — Live settlement RLS & cross-trip isolation

- **Discovery Stage:** Stage 07 (carried forward through Stage 09)
- **Affected Stages:** Stage 07, Stage 09
- **Severity:** Medium
- **Current Status:** `Blocked — requires credentials or external access`
- **Description:** Live RLS enforcement for `settlements` (`settlements_select_member` and no direct client writes) awaits hosted DB verification.
- **Evidence:** `tests/integration/stage07-settlements.test.ts` live check skipped without `.env.local`.
- **Recommended Resolution / Dependencies:** Run live RLS checks with `.env.local` configured.

### ISSUE-015 — Multi-user authenticated Stage 07 settlement E2E verification

- **Discovery Stage:** Stage 07 (carried forward through Stage 09)
- **Affected Stages:** Stage 07, Stage 09
- **Severity:** Medium
- **Current Status:** `Blocked — requires credentials or external access`
- **Description:** Live two-user browser confirmation/dispute/cancel flow (`tests/e2e/settlements.spec.ts`) blocked without live credentials.
- **Evidence:** `tests/e2e/settlements.spec.ts` skipped via `test.skip(!hasLiveE2E)`.
- **Recommended Resolution / Dependencies:** Provide live E2E payer + receiver credentials and run Playwright E2E.

### ISSUE-016 — Live Supabase Realtime publication for `public.settlements`

- **Discovery Stage:** Stage 07 (carried forward through Stage 09)
- **Affected Stages:** Stage 07, Stage 09
- **Severity:** Medium
- **Current Status:** `Open — unresolved`
- **Description:** `hooks/use-trip-realtime.ts` subscribes to `public.settlements`, but Supabase Realtime replication must be enabled on `public.settlements` and tested across live sessions.
- **Evidence:** Code audit of `hooks/use-trip-realtime.ts`; no hosted Supabase project connected.
- **Recommended Resolution / Dependencies:** Enable Realtime replication on `public.settlements` in Supabase Dashboard.

### ISSUE-017 — Trip ownership transfer workflow

- **Discovery Stage:** Stage 03 (audited Stage 08; implemented Stage 09)
- **Affected Stages:** Stages 03, 09
- **Severity:** Medium
- **Current Status:** `Resolved locally — code fixed, live verification still pending`
- **Description:** Implemented atomic trip ownership transfer via `0007_stage09_ownership_transfer_and_hardening.sql` (`prevent_trip_owner_change` transaction-local GUC `app.allow_owner_transfer`, row-locked `transfer_trip_ownership` RPC, `'trip.ownership_transferred'` audit log, promoting recipient to `'admin'` and transitioning former owner to `'member'`), `transferTripOwnershipSchema`, `transferTripOwnershipService`, `transferTripOwnershipAction`, and `"Make Owner"` UI + confirmation dialog in `components/members/members-manager.tsx`.
- **Evidence:** Tested cleanly in `tests/unit/stage09-ownership-and-providers.test.ts` and `tests/integration/stage09-hardening.test.ts`; live PostgreSQL execution pending `.env.local` (`ISSUE-001`).
- **Recommended Resolution / Dependencies:** Apply migration `0007` to hosted Supabase and execute live RPC test.

### ISSUE-018 — Live Stage 08 analytics & CSV export verification

- **Discovery Stage:** Stage 08 (carried forward through Stage 09)
- **Affected Stages:** Stage 08, Stage 09
- **Severity:** High
- **Current Status:** `Blocked — requires credentials or external access`
- **Description:** Live DB queries in `getTripAnalyticsWorkspaceService` and `/api/trips/[tripId]/analytics/export` await live hosted Supabase verification.
- **Evidence:** `tests/integration/stage08-analytics.test.ts` live block skipped without `.env.local`.
- **Recommended Resolution / Dependencies:** Configure `.env.local`, seed data, and run `npm run test`.

### ISSUE-019 — Authenticated Stage 08 analytics & CSV download E2E

- **Discovery Stage:** Stage 08 (carried forward through Stage 09)
- **Affected Stages:** Stage 08, Stage 09
- **Severity:** Medium
- **Current Status:** `Blocked — requires credentials or external access`
- **Description:** Authenticated E2E tests in `tests/e2e/analytics.spec.ts` (Recharts charts, CSV download inspection, unauthorized denial) require live credentials.
- **Evidence:** `tests/e2e/analytics.spec.ts` skipped via `test.skip(!hasLiveE2E)`.
- **Recommended Resolution / Dependencies:** Configure live E2E env vars and execute `npm run test:e2e`.

### ISSUE-020 — Per-trip budget tracking

- **Discovery Stage:** Stage 08 (confirmed & documented in Stage 09)
- **Affected Stages:** Stage 08, Stage 09
- **Severity:** Low
- **Current Status:** `Deferred — intentionally not implemented, with explicit reason`
- **Description:** Schema migrations `0001`–`0007` contain no budget fields, and TripSplit's primary specification focuses on multi-stop itineraries, membership-period splits, balances, settlements, and analytics/CSV reporting. Adding synthetic or unrequested budget schema/UI would expand scope unnecessarily; UI explicitly communicates that per-trip budgets are not configured.
- **Evidence:** Audited `0001`–`0007` and `components/analytics/analytics-workspace.tsx`.
- **Recommended Resolution / Dependencies:** Revisit post-MVP by adding optional nullable `budget_minor BIGINT` scoped to `trips.base_currency` if prioritized.

### ISSUE-021 — Incomplete Next.js cache revalidation after expense/settlement mutations

- **Discovery Stage:** Stage 09 audit
- **Affected Stages:** Stages 05, 06, 07, 08, 09
- **Severity:** Medium
- **Current Status:** `Resolved — verified with evidence`
- **Description:** `app/(dashboard)/trips/[tripId]/expenses/actions.ts` previously revalidated only `/expenses` and `/overview` (omitting `/balances`, `/settlements`, `/analytics`), and `settlements/actions.ts` omitted `/analytics`, risking stale Server Component cache after mutations.
- **Evidence:** Updated `expenses/actions.ts` (`createExpenseAction`, `updateExpenseAction`, `voidExpenseAction`) and `settlements/actions.ts` (`revalidateFinancialTripPaths`), verified via `tests/integration/stage09-hardening.test.ts` and `next build`.
- **Recommended Resolution / Dependencies:** Complete.

### ISSUE-022 — `ZodError` mapped to `500 INTERNAL_ERROR` inside `mapDatabaseError`

- **Discovery Stage:** Stage 09 audit
- **Affected Stages:** Stages 02–09
- **Severity:** Medium
- **Current Status:** `Resolved — verified with evidence`
- **Description:** Centralized error mapper `lib/errors/db-error.ts` (`mapDatabaseError`) previously did not handle `ZodError` instances directly, causing Server Actions whose underlying services throw `ZodError` to fall back to `500 INTERNAL_ERROR` instead of clean `400 VALIDATION_ERROR`.
- **Evidence:** Updated `lib/errors/db-error.ts` to map `ZodError` to `AppError("VALIDATION_ERROR", firstIssueMessage, 400)`; verified in `tests/unit/stage09-ownership-and-providers.test.ts`.
- **Recommended Resolution / Dependencies:** Complete.

### ISSUE-023 — In-memory OTP rate limiter non-distributed across serverless instances

- **Discovery Stage:** Stage 09 audit (reviewing `lib/security/rate-limit.ts`)
- **Affected Stages:** Stage 02, Stage 09
- **Severity:** Low
- **Current Status:** `Open — unresolved`
- **Description:** `MemoryRateLimiter` in `lib/security/rate-limit.ts` uses a process-local `Map` (`otpSendLimiter`, `otpVerifyLimiter`), which provides defense-in-depth on single instances but does not share counters across concurrent stateless serverless workers (e.g. Vercel Edge/Node lambdas). Supabase Auth's built-in SMS rate limiting remains the primary enforcement layer.
- **Evidence:** Code audit of `lib/security/rate-limit.ts` lines 22–75.
- **Recommended Resolution / Dependencies:** Keep Supabase Dashboard SMS rate limits & CAPTCHA/cooldown configured, and optionally back `MemoryRateLimiter` with Redis/Upstash if deploying high-volume OTP traffic.

### ISSUE-024 — Repository has zero Git commits (all workspace files currently untracked)

- **Discovery Stage:** Stage 08 / Stage 09 repository audit
- **Affected Stages:** Stage 09
- **Severity:** Medium
- **Current Status:** `Open — unresolved`
- **Description:** `git status -sb` reports branch `main` with `No commits yet` and zero configured remotes (`git-tracked files: 0 B`), meaning local workspace source files (`1.566 MB`) lack commit history recovery until an initial commit is recorded by the repository owner.
- **Evidence:** Observed `git status -sb` (`## No commits yet on main`) and `npm run audit:size`.
- **Recommended Resolution / Dependencies:** Verify `.env.local` is ignored cleanly by `.gitignore` and create a safe initial Git commit (`git add . && git commit -m "chore: initial TripSplit Stages 01-09 verified baseline"`).

---

## Carried Architectural Notes

- **Membership-Period Boundary Semantics:** `0001_initial_schema.sql` enforces half-open `[joined_at, left_at)` overlap exclusion so a member can leave and rejoin cleanly without overlap collisions, while `is_user_eligible_at` (`0002`) and `isUserEligibleInPeriods` (`engines/membership-eligibility.ts`) evaluate inclusive `[joinedAt, leftAt]` eligibility.
- **External Model 503 Errors:** Earlier transient `503` capacity responses were external Gemini/Antigravity availability incidents rather than TripSplit defects.
