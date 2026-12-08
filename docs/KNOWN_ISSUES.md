# TripSplit — Cumulative Known Issues Register

Issues are preserved chronologically across Stages 01–09. Status taxonomy strictly follows:

- `Resolved — verified with evidence`
- `Resolved locally — code fixed, live verification still pending`
- `Blocked — requires credentials or external access`
- `Open — unresolved`
- `Deferred — intentionally not implemented, with explicit reason`

---

### ISSUE-001 — Live execution and verification of migrations `0001`–`0009`

- **Discovery Stage:** Stage 02 (resolved after live recovery & acceptance audit)
- **Affected Stages:** Stages 02–09
- **Severity:** High
- **Current Status:** `Resolved — verified with evidence`
- **Description:** Migrations `0001`–`0008` plus `0009_grant_authenticated_and_service_role_least_privilege.sql` were pushed to `mxwapgqpvhiplrelndbr` via `supabase db push --remote`, and all 11 tables, 35 functions, 14 triggers, RLS policies, and Modules 1–7 were verified with live authenticated sessions.
- **Evidence:** `supabase migration list --remote`, `pg_tables`/`pg_policies`/`pg_proc`/`pg_trigger` checks, and live Modules 1–7 end-to-end acceptance run (`CLEANUP_COMPLETE:true`).
- **Recommended Resolution / Dependencies:** Complete.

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

- **Discovery Stage:** Stage 09 audit (re-audited post-optimization)
- **Affected Stages:** Stage 02, Stage 09
- **Severity:** Low
- **Current Status:** `Open — unresolved`
- **Description:** `MemoryRateLimiter` in `lib/security/rate-limit.ts` uses a bounded process-local `Map` (`otpSendLimiter`, `otpVerifyLimiter`) behind `RateLimiterAdapter`. It provides bounded defense-in-depth on single instances but is not connected to Redis/Upstash and does not share counters across concurrent Vercel serverless instances. Supabase Auth's built-in SMS rate limiting remains the primary global enforcement layer.
- **Evidence:** Code audit of `lib/security/rate-limit.ts` (`MemoryRateLimiter`, `RateLimiterAdapter`) and `tests/unit/realtime-and-rate-limit.test.ts`.
- **Recommended Resolution / Dependencies:** Keep Supabase Dashboard SMS rate limits & CAPTCHA/cooldown configured, and implement an Upstash Redis REST adapter (`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`) behind `RateLimiterAdapter` for globally consistent rate limiting.

### ISSUE-024 — Uncommitted local hardening & optimization changes on `main`

- **Discovery Stage:** Stage 08 / Stage 09 repository audit (updated at Pre-Deployment Handoff)
- **Affected Stages:** Stage 09, Pre-Deploy
- **Severity:** Medium
- **Current Status:** `Open — unresolved`
- **Description:** Repository remote `origin` (`TripSplit-IITP.git`) and initial commits exist (`191` Git-tracked files, `1.376 MB`), but migration `0008`, optimization edits, and updated docs/tests remain uncommitted in the local working tree on `main`.
- **Evidence:** `git status --short`, `git remote -v`, and `npm run audit:size` (`1.655 MB` workspace source across `200` files).
- **Recommended Resolution / Dependencies:** Review `git status` / `git diff` (confirming `.env.local` is ignored) and commit/push when ready to deploy.

### ISSUE-025 — Direct `trips` update & custom GUC (`app.allow_owner_transfer`) hardening

- **Discovery Stage:** Pre-deployment security audit (post-Stage 09)
- **Affected Stages:** Stages 02–09
- **Severity:** High
- **Current Status:** `Resolved — verified with evidence`
- **Description:** In `0007`, `prevent_trip_owner_change()` relied on the custom PostgreSQL GUC `app.allow_owner_transfer`, which is `USERSET` at the SQL level, and `trips_update_admin` (`0002`) allowed direct table `UPDATE` on `trips` without column-level privilege restrictions or an archived/currency trigger guard.
- **Evidence:** Applied `0008_predeploy_security_hardening.sql` and `0009_grant_authenticated_and_service_role_least_privilege.sql` on `mxwapgqpvhiplrelndbr`; verified `transfer_trip_ownership` succeeds while direct `created_by`/`base_currency` updates and direct `trip_members`/`expenses` writes are blocked.
- **Recommended Resolution / Dependencies:** Complete.

### ISSUE-026 — Unbounded financial queries (>1,000 rows), repeated auth lookups, and analytics `Intl` allocation

- **Discovery Stage:** Comprehensive Code Quality & Performance Audit
- **Affected Stages:** Stages 03–09
- **Severity:** High
- **Current Status:** `Resolved locally — code fixed, live verification still pending`
- **Description:** Unpaginated PostgREST queries in `balances.service.ts`, `analytics.service.ts`, `expenses.service.ts`, and `trips.service.ts` risked truncation at PostgREST's 1,000-row limit; `expenses.service.ts` serialized `.in("id", participantExpenseIds)` URLs; `authorization.ts` repeated `auth.getUser()` and `trip_members` lookups per render; `analytics.engine.ts` recreated `Intl.DateTimeFormat` per expense; `MemoryRateLimiter` lacked key pruning/adapter; and `SettlementsWorkspace` re-rendered on dispute textarea typing.
- **Evidence:** Implemented `lib/supabase/pagination.ts` (`fetchAllByKeyset`, `fetchAllPaginated`, `chunkIds`), `includeBreakdown: false` in `engines/balance.engine.ts` & `engines/analytics.engine.ts` (reducing 500k-split peak heap delta from `167.31 MB` to `132.79 MB` with `0 MB` retained leak), PostgREST `!inner` join participant filter, `React.cache()` in `lib/auth/authorization.ts`, bounded LRU timezone formatter cache + UTC fast path in `engines/analytics.engine.ts`, pre-parsed timestamps in `balance.engine.ts` / `membership-eligibility.ts`, 500ms Realtime debounce + reconnect handling in `hooks/use-trip-realtime.ts`, bounded `MemoryRateLimiter` + `RateLimiterAdapter` in `lib/security/rate-limit.ts`, `LazyMotion` (`domMax`), `DisputeSettlementDialog`, and dead-code removal. Verified via `tests/unit/pagination-and-filters.test.ts`, `tests/unit/auth-deduplication.test.ts`, `tests/unit/realtime-and-rate-limit.test.ts`, `tests/unit/balance.engine.test.ts`, and GC-normalized benchmarks.
- **Recommended Resolution / Dependencies:** Execute live Supabase `npm run test` & `npm run test:e2e` once `0001`–`0008` are applied.

### ISSUE-027 — Cross-table PostgREST pagination lacks repeatable-read snapshot isolation

- **Discovery Stage:** Post-Optimization Audit
- **Affected Stages:** Stages 06, 07, 08, 09
- **Severity:** Low
- **Current Status:** `Deferred — intentionally not implemented, with explicit reason`
- **Description:** `fetchAllByKeyset` prevents within-table offset-shift skips and `O(offset)` scans, but `balances.service.ts` and `analytics.service.ts` still hydrate `expenses`, `expense_splits`, and `settlements` over separate PostgREST HTTP requests without a single PostgreSQL `REPEATABLE READ` snapshot. If an expense/split/settlement mutation commits between those reads, a transient cross-table mismatch is possible.
- **Evidence:** Audit of `lib/supabase/pagination.ts`, `services/balances.service.ts`, and `services/analytics.service.ts`.
- **Recommended Resolution / Dependencies:** Existing `create_expense_with_splits` / `update_expense_with_splits` RPCs write expenses and splits atomically, and `balance.engine.ts` fails closed with `ReconciliationError` on any mismatch. For trips exceeding ~10k–50k expenses or strict snapshot guarantees, move balance/analytics aggregation into a `READ ONLY` / `REPEATABLE READ` PostgreSQL RPC.

---

## Carried Architectural Notes

- **Membership-Period Boundary Semantics:** `0001_initial_schema.sql` enforces half-open `[joined_at, left_at)` overlap exclusion so a member can leave and rejoin cleanly without overlap collisions, while `is_user_eligible_at` (`0002`) and `isUserEligibleInPeriods` (`engines/membership-eligibility.ts`) evaluate inclusive `[joinedAt, leftAt]` eligibility.
- **External Model 503 Errors:** Earlier transient `503` capacity responses were external Gemini/Antigravity availability incidents rather than TripSplit defects.
