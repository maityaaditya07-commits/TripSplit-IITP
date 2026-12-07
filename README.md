# TripSplit

**Collaborative Group Trip Planner with Multi-Stop Routes and Fair Expense Settlement**

TripSplit replaces scattered group chats and spreadsheets with a unified travel-fintech workspace: plan multi-stop itineraries with per-leg transport modes, handle late joiners and early departures accurately, track group balances, confirm settlements with audit trails, and export reconciled CSV reports.

---

## Current Status: Stage 09 — Comprehensive Issue Resolution & Hardening Complete Locally

Implemented and locally verified across Stages 01–09:

- **Next.js 16 App Router + TypeScript (strict) + Tailwind CSS v4 + Motion + Recharts**
- **PostgreSQL Relational Schema & Hardening (`supabase/migrations/0001`–`0007`):** 11 normalized tables (`profiles`, `trips`, `trip_members`, `membership_periods`, `trip_invites`, `trip_stops`, `trip_legs`, `expenses`, `expense_splits`, `settlements`, `activity_logs`), default-deny RLS, fixed `search_path` `SECURITY DEFINER` RPCs, integer minor-unit (`BIGINT`) money columns, atomic splits, row-locked settlements, and atomic trip ownership transfer (`0007`).
- **Supabase SSR & Multi-Provider Auth:** Google OAuth (`/auth/callback`), Mobile E.164 OTP, Email/Password (`/auth/confirm`), Next.js 16 `proxy.ts` session refresh.
- **Dashboard, Trips, Collaboration & Ownership Transfer (Stages 03 & 09):** Non-overlapping historical membership periods, SHA-256 invites, owner transfer (`transfer_trip_ownership`).
- **Multi-Stop Itineraries & Leaflet/OSM Maps (Stage 04):** Per-leg modes, schematic route display, throttled & TTL-cached Nominatim lookup with manual coordinate fallback.
- **Integer Minor-Unit Expenses, Balances, Settlements & Analytics (Stages 05–08):** Float-free parsing, deterministic equal/exact splitting, zero-sum balance reconciliation, deterministic greedy repayment suggestions, receiver confirmation/dispute/cancellation lifecycle, Recharts analytics, and formula-safe CSV export.

---

## Required Environment Variables (`.env.local`)

Copy the template without committing secrets (`.env*` is ignored by `.gitignore`, keeping `.env.example` tracked):

```bash
cp .env.example .env.local
```

| Variable Name                          | Scope                              | Purpose                                                                                               |
| :------------------------------------- | :--------------------------------- | :---------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | Public (Client & Server)           | Your Supabase project URL (`https://<ref>.supabase.co`).                                              |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public (Client & Server)           | Supabase anon / publishable key (`sb_publishable_...`). Enforces RLS for user sessions.               |
| `NEXT_PUBLIC_APP_URL`                  | Public (Client & Server)           | Base app URL (`http://localhost:3000` locally or production Vercel URL) for callbacks & invites.      |
| `SUPABASE_SERVICE_ROLE_KEY`            | **Secret (Server-only)**           | Admin service-role key for trusted admin/verification scripts only. Never prefix with `NEXT_PUBLIC_`. |
| `GEMINI_API_KEY`                       | **Secret (Server-only, Optional)** | Reserved for optional future AI itinerary tips (financial logic never uses AI).                       |

### Optional E2E Test Variables (Local/CI Test Runner Only)

| Variable Name       | Scope                 | Purpose                                                                                                                |
| :------------------ | :-------------------- | :--------------------------------------------------------------------------------------------------------------------- |
| `E2E_TEST_EMAIL`    | Local test secret     | Test user email for Playwright authenticated suites (`expenses`, `balances`, `settlements`, `analytics`, `itinerary`). |
| `E2E_TEST_PASSWORD` | Local test secret     | Password for `E2E_TEST_EMAIL`.                                                                                         |
| `E2E_TEST_TRIP_ID`  | Local test identifier | UUID of a seeded trip where `E2E_TEST_EMAIL` is an active member.                                                      |

---

## Supabase Migrations, Auth & Realtime Setup

1. **Apply SQL migrations in exact order** via Supabase SQL Editor or Supabase CLI (`npx supabase db push`):
   1. `supabase/migrations/0001_initial_schema.sql`
   2. `supabase/migrations/0002_rls_and_security_functions.sql`
   3. `supabase/migrations/0003_stage03_trip_lifecycle_and_owner_guards.sql`
   4. `supabase/migrations/0004_stage04_itinerary_atomic_rpcs.sql`
   5. `supabase/migrations/0005_stage05_expenses_and_atomic_splits.sql`
   6. `supabase/migrations/0006_stage07_settlement_lifecycle.sql`
   7. `supabase/migrations/0007_stage09_ownership_transfer_and_hardening.sql`

2. **Enable Supabase Realtime Publication (`supabase_realtime`)** in Supabase Dashboard → Database → Publications:
   Add: `trips`, `trip_members`, `membership_periods`, `trip_invites`, `activity_logs`, `trip_stops`, `trip_legs`, `expenses`, `expense_splits`, `settlements`.

3. **Configure Google OAuth & Phone OTP (Supabase Dashboard → Authentication → Providers):**
   - **Google:** Add `https://<project-ref>.supabase.co/auth/v1/callback` in Google Cloud Console and `http://localhost:3000/auth/callback` (+ production domain) in Supabase Redirect URLs.
   - **Phone OTP (India `+91`):** Connect Twilio/MSG91/Vonage with registered TRAI DLT **Principal Entity ID**, **Sender ID**, and **OTP Template ID**.

4. **Safe Initial Git Commit (Recommended):**

```bash
git status            # Confirm .env.local is NOT listed
git add .
git commit -m "chore: initial TripSplit Stages 01-09 verified baseline"
```

---

## Verification Scripts

```bash
npm run typecheck     # TypeScript strict check
npm run lint          # ESLint check
npm run format:check  # Prettier formatting check
npm run test          # Vitest unit + security + financial regression tests
npm run test:e2e      # Playwright responsive, guard & live authenticated E2E
npm run audit:size    # Verify workspace / Git-tracked footprint < 10 MB
npm run build         # Production Next.js build
```
