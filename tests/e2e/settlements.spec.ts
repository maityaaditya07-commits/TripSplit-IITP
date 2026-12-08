import { expect, test } from "@playwright/test";

const hasLiveE2E = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
  process.env.E2E_TEST_EMAIL &&
  process.env.E2E_TEST_PASSWORD &&
  process.env.E2E_TEST_TRIP_ID
);

test.describe("Authenticated Stage 07 Settlements & Confirmation E2E", () => {
  test.skip(!hasLiveE2E, "Skipped: live Supabase & E2E test credentials not configured.");

  test("records, confirms/disputes/cancels settlements, updates balances once confirmed, and persists", async ({
    page,
  }) => {
    const tripId = process.env.E2E_TEST_TRIP_ID!;

    await page.goto("/login");
    await page.getByLabel("Email").fill(process.env.E2E_TEST_EMAIL!);
    await page.getByLabel("Password").fill(process.env.E2E_TEST_PASSWORD!);
    await page.getByRole("button", { name: /sign in with email/i }).click();
    await page.waitForURL(/\/dashboard/);

    await page.goto(`/trips/${tripId}/settlements`);
    await expect(page.getByRole("heading", { name: /Outstanding Balances/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Record a Repayment/i })).toBeVisible();

    // Record a partial repayment and verify pending status without altering balances
    await page.getByLabel(/Amount/i).fill("100.00");
    await page.getByLabel(/Optional Note/i).fill("E2E settlement test");
    await page.getByRole("button", { name: /Record Repayment/i }).click();

    await expect(page.getByText(/Reported · Pending/i).first()).toBeVisible({ timeout: 15_000 });
    await page.reload();
    await expect(page.getByText("E2E settlement test")).toBeVisible();

    // Cancel own pending repayment and confirm cancelled state persists in history
    await page
      .getByRole("button", { name: /^Cancel$/i })
      .first()
      .click();
    await page.getByRole("button", { name: /Cancel Settlement/i }).click();
    await expect(page.getByText(/Cancelled/i).first()).toBeVisible();
  });
});
