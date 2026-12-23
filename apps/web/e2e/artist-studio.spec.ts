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

test.describe("Artist Portal onboarding and applicant workflow", () => {
  test("submits registration and shows the sign-in confirmation without creating a client session", async ({ page }) => {
    await page.route("**/api/bff/auth/register", (route) =>
      route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ success: true, verificationRequired: true }) }),
    );

    await page.goto(`${artistURL}/register`);
    await page.getByLabel("Your name").fill("Test Artist");
    await page.getByLabel("Email address").fill("artist@example.test");
    await page.getByLabel("Password").fill("StrongPass123!");
    await page.getByRole("button", { name: "Continue to artist profile" }).click();
    await page.getByLabel("Artist / stage name").fill("Test Artist");
    await page.getByLabel("City").fill("Lahore");
    await page.getByRole("button", { name: "Pop" }).click();
    await page.getByRole("button", { name: "Submit application" }).click();

    await expect(page.getByRole("heading", { name: "You’re on your way." })).toBeVisible();
    await expect(page.getByRole("link", { name: "Continue to sign in" })).toHaveAttribute("href", "/login");
  });

  test("shows an actionable error when registration cannot be submitted", async ({ page }) => {
    await page.route("**/api/bff/auth/register", (route) =>
      route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({ code: "EMAIL_ALREADY_REGISTERED", message: "An account with this email already exists. Sign in to continue." }),
      }),
    );

    await page.goto(`${artistURL}/register`);
    await page.getByLabel("Your name").fill("Test Artist");
    await page.getByLabel("Email address").fill("artist@example.test");
    await page.getByLabel("Password").fill("StrongPass123!");
    await page.getByRole("button", { name: "Continue to artist profile" }).click();
    await page.getByLabel("Artist / stage name").fill("Test Artist");
    await page.getByLabel("City").fill("Lahore");
    await page.getByRole("button", { name: "Pop" }).click();
    await page.getByRole("button", { name: "Submit application" }).click();

    await expect(page.locator('p[role="alert"]')).toContainText("An account with this email already exists");
  });

  test("lets an applicant respond to an operator information request", async ({ page }) => {
    await mockPortalSession(page, "APPLICANT");
    await page.route("**/api/bff/artists/application", async (route) => {
      if (route.request().method() === "POST") {
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: "application-test",
          status: "INFORMATION_REQUESTED",
          submittedAt: "2026-12-20T12:00:00.000Z",
          operatorNote: "Please share a link to your recent work.",
          reviews: [],
        }),
      });
    });

    await page.goto(`${artistURL}/application-pending`);
    await expect(page.getByRole("heading", { name: "We need a little more information." })).toBeVisible();
    await page.getByLabel("Your response").fill("Here is a link to my recent work.");
    await page.getByRole("button", { name: "Send response" }).click();

    await expect(page.getByRole("status")).toContainText("Your response has been sent");
  });
});
