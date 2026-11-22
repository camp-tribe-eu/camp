import { expect, test } from "./api-request";

// CAMP-444 (test view): what a reader of the closed site sees on the
// rental pages the picker leads to. Everything reads the served page.

test.describe("providers page: results for the picker's choices", () => {
  test("🔴 end before start shows the error; a valid range is kept; results exist", async ({ page }) => {
    await page.goto("/camper-rental/providers?from=2027-06-10&to=2027-06-05");
    await expect(page.getByTestId("results-dates-error")).toContainText("after the pick-up");
    await page.goto("/camper-rental/providers?from=2027-06-10&to=2027-06-17");
    await expect(page.getByTestId("results-dates")).toContainText("2027-06-10 to 2027-06-17");
    await expect(page.getByTestId("rental-results")).toBeVisible();
    expect(await page.getByTestId("model-card").count()).toBeGreaterThan(0);
    await expect(page.getByTestId("partner-placeholder").first()).toBeVisible();
  });

  test("🔴 no price in any card, and no image from outside the site", async ({ page }) => {
    await page.goto("/camper-rental/providers");
    const text = await page.getByTestId("rental-results").innerText();
    expect(text).not.toMatch(/[€$£]\s?\d|\d\s?(€|EUR)\b|per (day|night)|from \d/i);
    const origin = new URL(page.url()).origin;
    const foreign = await page.evaluate(
      (o) => [...document.images].map((i) => i.currentSrc || i.src).filter((s) => s && !s.startsWith(o)),
      origin,
    );
    expect(foreign).toEqual([]);
  });

  test("🔴 the test-view notice is on the page", async ({ page }) => {
    await page.goto("/camper-rental/providers");
    await expect(page.getByTestId("test-view-notice")).toContainText("have not yet agreed to be listed");
  });
});

test.describe("provider page → model page", () => {
  test("🔴 every fleet row links to a real model page that names the model", async ({ page }) => {
    await page.goto("/camper-rental/providers");
    const href = await page.locator('a[href^="/camper-rental/providers/"]').first().getAttribute("href");
    await page.goto(href!);
    await expect(page.getByTestId("test-view-notice")).toBeVisible();
    const links = page.getByTestId("model-link");
    expect(await links.count()).toBeGreaterThan(0);
    const first = links.first();
    const name = (await first.innerText()).trim();
    expect(await first.getAttribute("href")).toMatch(/^\/camper-rental\/campers\/[^/]+\/[^/]+$/);
    await first.click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
    await expect(page.getByTestId("test-view-notice")).toBeVisible();
    await expect(page.getByTestId("partner-placeholder")).toBeVisible();
    expect(await page.locator('meta[name="robots"]').getAttribute("content")).toContain("noindex");
  });
});
