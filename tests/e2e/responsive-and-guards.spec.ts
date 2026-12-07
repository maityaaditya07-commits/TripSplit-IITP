import { expect, test } from "@playwright/test";

const VIEWPORTS = [
  { name: "mobile-320", width: 320, height: 800 },
  { name: "mobile-360", width: 360, height: 800 },
  { name: "mobile-375", width: 375, height: 812 },
  { name: "mobile-390", width: 390, height: 844 },
  { name: "tablet-768", width: 768, height: 1024 },
  { name: "laptop-1024", width: 1024, height: 768 },
  { name: "desktop-1440", width: 1440, height: 900 },
] as const;

const ROUTES_TO_CHECK = [
  "/",
  "/dashboard",
  "/trips",
  "/trips/new",
  "/login",
  "/trips/11111111-1111-4111-8111-111111111111/itinerary",
  "/trips/11111111-1111-4111-8111-111111111111/expenses",
  "/trips/11111111-1111-4111-8111-111111111111/balances",
  "/trips/11111111-1111-4111-8111-111111111111/settlements",
  "/trips/11111111-1111-4111-8111-111111111111/analytics",
] as const;

test.describe("Responsive layout, SEO isolation, and bundle safety", () => {
  for (const vp of VIEWPORTS) {
    test(`zero horizontal overflow across core routes at ${vp.name} (${vp.width}px)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      for (const route of ROUTES_TO_CHECK) {
        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        page.on("console", (msg) => {
          if (msg.type() === "error") consoleErrors.push(msg.text());
        });
        page.on("pageerror", (err) => pageErrors.push(err.message));

        const response = await page.goto(route, { waitUntil: "domcontentloaded" });
        expect(response?.status()).toBe(200);

        const metrics = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(metrics.scrollWidth, `Overflow on ${route} at ${vp.width}px`).toBeLessThanOrEqual(
          metrics.innerWidth
        );
        expect(consoleErrors, `Console errors on ${route}`).toEqual([]);
        expect(pageErrors, `Page errors on ${route}`).toEqual([]);
      }
    });
  }

  test("does not load Leaflet map assets on unrelated landing or dashboard routes", async ({
    page,
  }) => {
    const requestedUrls: string[] = [];
    page.on("request", (req) => requestedUrls.push(req.url()));

    await page.goto("/", { waitUntil: "networkidle" });
    await page.goto("/dashboard", { waitUntil: "networkidle" });

    const leafletAssets = requestedUrls.filter(
      (url) => url.includes("leaflet") || url.includes("openstreetmap.org")
    );
    expect(leafletAssets).toEqual([]);
  });

  test("private itinerary, balances, settlements, and analytics routes set noindex robots metadata", async ({
    page,
  }) => {
    for (const route of [
      "/trips/11111111-1111-4111-8111-111111111111/itinerary",
      "/trips/11111111-1111-4111-8111-111111111111/balances",
      "/trips/11111111-1111-4111-8111-111111111111/settlements",
      "/trips/11111111-1111-4111-8111-111111111111/analytics",
    ]) {
      await page.goto(route, {
        waitUntil: "domcontentloaded",
      });
      const robotsMeta = page.locator('meta[name="robots"]');
      await expect(robotsMeta).toHaveAttribute("content", /noindex/i);
    }
  });
});
