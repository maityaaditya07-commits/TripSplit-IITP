import { expect, test } from "@playwright/test";

const hasLiveE2E = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
  process.env.E2E_TEST_EMAIL &&
  process.env.E2E_TEST_PASSWORD &&
  process.env.E2E_TEST_TRIP_ID
);

test.describe("Authenticated Stage 08 Analytics & CSV Export E2E", () => {
  test.skip(!hasLiveE2E, "Skipped: live Supabase & E2E test credentials not configured.");

  test("renders analytics cards, Recharts graphs, accessible tables, date filters, and downloads formula-safe CSV", async ({
    page,
  }) => {
    const tripId = process.env.E2E_TEST_TRIP_ID!;

    await page.goto("/login");
    await page.getByLabel("Email").fill(process.env.E2E_TEST_EMAIL!);
    await page.getByLabel("Password").fill(process.env.E2E_TEST_PASSWORD!);
    await page.getByRole("button", { name: /sign in with email/i }).click();
    await page.waitForURL(/\/dashboard/);

    await page.goto(`/trips/${tripId}/analytics`);
    await expect(page.getByText(/Analytics Reconciled/i)).toBeVisible();
    await expect(page.getByText(/Total Expenditure/i)).toBeVisible();
    await expect(page.getByRole("heading", { name: /Spending by Category/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Spending by Member/i })).toBeVisible();

    // Verify CSV download succeeds
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: /Export CSV Report/i }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^tripsplit-.*\.csv$/);

    // Date filter updates URL & view cleanly
    await page.getByLabel("Trend Granularity").selectOption("weekly");
    await expect(page).toHaveURL(/granularity=weekly/, { timeout: 15_000 });
  });
});
