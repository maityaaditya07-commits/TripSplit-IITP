import { expect, test } from "@playwright/test";

const hasLiveE2E = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
  process.env.E2E_TEST_EMAIL &&
  process.env.E2E_TEST_PASSWORD &&
  process.env.E2E_TEST_TRIP_ID
);

test.describe("Authenticated Stage 06 Balances & Debt Simplification E2E", () => {
  test.skip(!hasLiveE2E, "Skipped: live Supabase & E2E test credentials not configured.");

  test("opens trip balances, inspects breakdown, views suggested repayments cleanly, and verifies reload persistence", async ({
    page,
  }) => {
    const tripId = process.env.E2E_TEST_TRIP_ID!;

    await page.goto("/login");
    await page.getByLabel("Email").fill(process.env.E2E_TEST_EMAIL!);
    await page.getByLabel("Password").fill(process.env.E2E_TEST_PASSWORD!);
    await page.getByRole("button", { name: /sign in with email/i }).click();
    await page.waitForURL(/\/dashboard/);

    await page.goto(`/trips/${tripId}/balances`);
    await expect(page.getByText(/Financially Reconciled/i)).toBeVisible();
    await expect(page.getByText(/Total Trip Spending/i)).toBeVisible();
    await expect(page.getByRole("heading", { name: /Individual Member Balances/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Suggested Repayments/i })).toBeVisible();

    const inspectButton = page.getByRole("button", { name: /^Inspect$/i }).first();
    await inspectButton.click();
    await expect(page.getByText(/Balance formula:/i)).toBeVisible();

    await page.reload();
    await expect(page.getByText(/Financially Reconciled/i)).toBeVisible();
    await expect(page.getByRole("heading", { name: /Suggested Repayments/i })).toBeVisible();

    // Confirm Stage 07 Settlement ledger loads cleanly without creating spurious settlements
    await page.goto(`/trips/${tripId}/settlements`);
    await expect(page.getByRole("heading", { name: /Outstanding Balances/i })).toBeVisible();
  });
});
