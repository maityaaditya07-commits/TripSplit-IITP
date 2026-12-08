import { expect, test } from "@playwright/test";

const hasLiveE2E = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
  process.env.E2E_TEST_EMAIL &&
  process.env.E2E_TEST_PASSWORD &&
  process.env.E2E_TEST_TRIP_ID
);

test.describe("Authenticated multi-stop itinerary & Leaflet map journey", () => {
  test.skip(!hasLiveE2E, "Skipped: live Supabase & E2E test credentials not configured.");

  test("adds, edits, reorders stops, updates transport leg, deletes stop, and persists across reload", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const tripId = process.env.E2E_TEST_TRIP_ID!;

    await page.goto("/login");
    await page.getByLabel("Email").fill(process.env.E2E_TEST_EMAIL!);
    await page.getByLabel("Password").fill(process.env.E2E_TEST_PASSWORD!);
    await page.getByRole("button", { name: /sign in with email/i }).click();
    await page.waitForURL(/\/dashboard/);

    await page.goto(`/trips/${tripId}/itinerary`);
    await expect(page.getByRole("button", { name: /add stop/i })).toBeVisible();

    // Add Stop 1: Jaipur
    await page.getByRole("button", { name: /add stop/i }).click();
    const stopDialog1 = page.getByRole("dialog");
    await stopDialog1.getByLabel(/stop name/i).fill("Jaipur");
    await stopDialog1.getByRole("button", { name: /advanced options/i }).click();
    await stopDialog1.getByLabel(/latitude/i).fill("26.9124");
    await stopDialog1.getByLabel(/longitude/i).fill("75.7873");
    await stopDialog1.getByRole("button", { name: /^add stop$/i }).click();
    await expect(page.getByText("Jaipur", { exact: true })).toBeVisible({ timeout: 15_000 });

    // Add Stop 2: Udaipur
    await page.getByRole("button", { name: /add stop/i }).click();
    const stopDialog2 = page.getByRole("dialog");
    await stopDialog2.getByLabel(/stop name/i).fill("Udaipur");
    await stopDialog2.getByRole("button", { name: /advanced options/i }).click();
    await stopDialog2.getByLabel(/latitude/i).fill("24.5854");
    await stopDialog2.getByLabel(/longitude/i).fill("73.7125");
    await stopDialog2.getByRole("button", { name: /^add stop$/i }).click();
    await expect(page.getByText("Udaipur", { exact: true })).toBeVisible({ timeout: 15_000 });

    // Verify Leaflet numbered markers
    await expect(page.locator(".tripsplit-numbered-marker")).toHaveCount(2);

    // Edit Stop 1
    await page.getByRole("button", { name: /edit jaipur/i }).click();
    await page.getByLabel(/stop name/i).fill("Jaipur Pink City");
    await page.getByRole("button", { name: /save stop/i }).click();
    await expect(page.getByRole("button", { name: "Jaipur Pink City", exact: true })).toBeVisible({
      timeout: 15_000,
    });

    // Reorder stops (move Udaipur up)
    await page.getByRole("button", { name: /move udaipur up/i }).click();
    await expect(page.getByRole("button", { name: /select stop 1: udaipur/i })).toBeVisible({
      timeout: 15_000,
    });
    await page.reload();
    await expect(page.getByRole("button", { name: /select stop 1: udaipur/i })).toBeVisible({
      timeout: 15_000,
    });

    // Change transport leg mode to Train
    await page
      .getByRole("button", { name: /^mode$/i })
      .first()
      .click();
    await page.getByLabel(/travel mode/i).selectOption("train");
    await page.getByRole("button", { name: /save leg/i }).click();
    await expect(page.getByText(/train:/i)).toBeVisible({ timeout: 15_000 });

    // Delete Udaipur
    await page.getByRole("button", { name: /delete udaipur/i }).click();
    await page.getByRole("button", { name: /delete stop/i }).click();
    await expect(page.getByRole("button", { name: "Udaipur", exact: true })).toHaveCount(0, {
      timeout: 15_000,
    });
    await page.reload();
    await expect(page.getByRole("button", { name: "Udaipur", exact: true })).toHaveCount(0);
  });
});
