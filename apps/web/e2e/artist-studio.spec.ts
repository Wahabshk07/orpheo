import { expect, test } from "@playwright/test";

const artistURL = process.env.PLAYWRIGHT_ARTIST_URL ?? "http://127.0.0.1:3001";

async function mockPortalSession(
  page: import("@playwright/test").Page,
  portalRole: string | null,
) {
  await page.route("**/api/bff/auth/refresh", (route) =>
    route.fulfill({
      status: portalRole ? 200 : 401,
      contentType: "application/json",
      body: JSON.stringify(portalRole
        ? { accessToken: "browser-test-token", portalRole }
        : { code: "UNAUTHORIZED", message: "Authentication required" }),
    }),
  );
}

test.describe("Artist Studio access gate", () => {
  test("redirects unauthenticated visitors to sign in before loading the DAW", async ({ page }) => {
    await mockPortalSession(page, null);

    await page.goto(`${artistURL}/studio/music`);

    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByText("MULTITRACK SESSION")).toHaveCount(0);
  });

  test("keeps applicants in the application workflow", async ({ page }) => {
    await mockPortalSession(page, "APPLICANT");

    await page.goto(`${artistURL}/studio/music`);

    await expect(page).toHaveURL(/\/application-pending$/);
    await expect(page.getByText("MULTITRACK SESSION")).toHaveCount(0);
  });

  test("routes operators away from the artist workspace", async ({ page }) => {
    await mockPortalSession(page, "OPERATOR");

    await page.goto(`${artistURL}/studio/music`);

    await expect(page).toHaveURL(/\/operator$/);
    await expect(page.getByText("MULTITRACK SESSION")).toHaveCount(0);
  });

  test("does not initialize the DAW when the backend denies artist access", async ({ page }) => {
    await mockPortalSession(page, "ARTIST");
    await page.route("**/api/bff/artists/me", (route) =>
      route.fulfill({
        status: 403,
        contentType: "application/json",
        body: JSON.stringify({
          code: "NOT_AN_ARTIST_YET",
          message: "Your account does not have Artist Studio access yet.",
        }),
      }),
    );

    await page.goto(`${artistURL}/studio/music`);

    await expect(page.locator('p[role="alert"]')).toContainText("does not have Artist Studio access yet");
    await expect(page.getByText("MULTITRACK SESSION")).toHaveCount(0);
  });
  test("loads the authorized browser DAW and serves its self-hosted effect assets", async ({ page }) => {
    await mockPortalSession(page, "ARTIST");
    await page.route("**/api/bff/artists/me", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: "artist-test", stageName: "Test Artist" }) }),
    );

    await page.goto(`${artistURL}/studio/music`);

    await expect(page.getByRole("heading", { name: "Music studio" })).toBeVisible();
    await expect(page.getByText("MULTITRACK SESSION")).toBeVisible();
    await expect(page.getByRole("button", { name: "Enable microphone" })).toBeVisible();

    const effectAsset = await page.request.get(`${artistURL}/studio-wams/toneflix/eq.js`);
    expect(effectAsset.ok()).toBeTruthy();
    expect(effectAsset.headers()["content-type"]).toContain("javascript");
  });

});
