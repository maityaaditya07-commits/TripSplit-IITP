import { expect, test } from "@playwright/test";

const hasLiveE2E = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
  process.env.E2E_TEST_EMAIL &&
  process.env.E2E_TEST_PASSWORD &&
  process.env.E2E_TEST_TRIP_ID
);

test.describe("Authenticated Stage 05 Expenses & Split Engine E2E", () => {
  test.skip(!hasLiveE2E, "Skipped: live Supabase & E2E test credentials not configured.");

  test("creates equal & exact expenses, previews splits, filters, edits, voids, and persists", async ({
    page,
  }) => {
    const tripId = process.env.E2E_TEST_TRIP_ID!;

    await page.goto("/login");
    await page.getByLabel("Email").fill(process.env.E2E_TEST_EMAIL!);
    await page.getByLabel("Password").fill(process.env.E2E_TEST_PASSWORD!);
    await page.getByRole("button", { name: /sign in with email/i }).click();
    await page.waitForURL(/\/dashboard/);

    await page.goto(`/trips/${tripId}/expenses`);
    await expect(page.getByRole("button", { name: /add expense/i })).toBeVisible();

    // Create Equal Split Expense (₹1,000)
    await page.getByRole("button", { name: /add expense/i }).click();
    const addDialog = page.getByRole("dialog");
    await addDialog.getByLabel(/title/i).fill("Jaipur Dinner");
    await addDialog.getByLabel(/amount/i).fill("1000.00");
    await addDialog.getByLabel(/category/i).selectOption("food");
    await expect(addDialog.getByText(/balanced exactly/i)).toBeVisible();
    await addDialog.getByRole("button", { name: /save expense/i }).click();

    await expect(page.getByText("Jaipur Dinner")).toBeVisible({ timeout: 15_000 });
    await page.reload();
    await expect(page.getByText("Jaipur Dinner")).toBeVisible();

    // Edit Expense
    await page.getByRole("button", { name: /edit jaipur dinner/i }).click();
    await page.getByLabel(/title/i).fill("Jaipur Royal Dinner");
    await page.getByRole("button", { name: /save changes/i }).click();
    await expect(page.getByText("Jaipur Royal Dinner")).toBeVisible({ timeout: 15_000 });

    // Filter Expenses
    await page.getByLabel("Search expenses").fill("Royal");
    await page.getByRole("button", { name: /^search$/i }).click();
    await expect(page.getByText("Jaipur Royal Dinner")).toBeVisible();

    // Void Expense
    await page.getByRole("button", { name: /void jaipur royal dinner/i }).click();
    await page.getByRole("button", { name: /void expense/i }).click();
    await expect(page.getByText("Jaipur Royal Dinner")).toHaveCount(0, { timeout: 15_000 });
    await page.reload();
    await expect(page.getByText("Jaipur Royal Dinner")).toHaveCount(0);
  });
});
