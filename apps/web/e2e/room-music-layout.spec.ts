import { expect, test } from "@playwright/test";

// A YouTube-length (100 character) title: long enough to exceed every column if the layout lets it.
const longTitle = "Extremely Long Official Music Video Title (Remastered) [Full Album] | Live Session 2026 - Visualizer!";

test("a very long track title does not make the room music page scroll sideways", async ({ page }) => {
  await page.goto("/register");
  await page.getByLabel("Display name").fill("Layout Listener");
  await page.getByLabel("Email address").fill(`layout-${crypto.randomUUID()}@example.com`);
  await page.getByLabel("Password", { exact: true }).fill("Orpheo-browser-test-2026");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL("/");

  await page.goto("/rooms/new");
  await page.getByPlaceholder("e.g. Late night frequencies").fill("Long title room");
  await page.getByRole("button", { name: "Create listening room" }).click();
  await expect(page).toHaveURL(/\/rooms\/[0-9a-f-]+$/);
  await page.goto(`${page.url()}/music`);

  await page.getByPlaceholder("Track title").fill(longTitle);
  await page.getByLabel("Audio file").setInputFiles({
    name: "sample.mp3",
    mimeType: "audio/mpeg",
    buffer: Buffer.from("ID3playwright-test-audio"),
  });
  await page.getByLabel(/I own this audio/).check({ force: true });
  await page.getByRole("button", { name: "Upload audio" }).click();
  await page.getByRole("button", { name: `Add ${longTitle} to queue` }).click();
  await expect(page.getByRole("button", { name: `Remove ${longTitle}` })).toBeVisible();

  // The full title stays available even though it is visually truncated (library row and queue row).
  await expect(page.getByTitle(longTitle, { exact: true })).toHaveCount(2);

  // Below ~386px the shared signed-in header overflows on its own, independent of titles.
  for (const width of [390, page.viewportSize()!.width, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(0);
  }
});
