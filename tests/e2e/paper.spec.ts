import { expect, test, type Page } from "@playwright/test";
import spot from "./fixtures/scan-spot.json";
import extreme from "./fixtures/extreme.json";
import { paperJournal, paperPerformance, paperReviews, paperState } from "./fixtures/paper";

async function mock(page: Page, state: unknown = paperState(), status = 200) {
  await page.route("**/api/scan**", (route) => route.fulfill({ json: { ...spot, scannedAt: new Date().toISOString() } }));
  await page.route("**/api/extreme**", (route) => route.fulfill({ json: extreme }));
  await page.route("**/api/paper", (route) => route.fulfill({ status, json: state }));
  await page.route("**/api/paper/performance", (route) => route.fulfill({ json: paperPerformance }));
  await page.route("**/api/paper/review", (route) => route.fulfill({ json: paperReviews }));
  await page.route("**/api/paper/journal", (route) => route.fulfill({ json: paperJournal }));
}

test("every screen carries the PAPER label", async ({ page }) => {
  await mock(page);
  for (const view of ["overview", "scanner", "positions", "performance", "more", "review", "opportunities", "journal", "holdings", "settings"]) {
    await page.goto(`/#/${view}`);
    await expect(page.locator(".paper-badge")).toBeVisible();
    await expect(page.locator(".paper-badge")).toBeInViewport();
  }
});

test("overview shows equity, limits and why a profile is blocked", async ({ page }) => {
  await mock(page);
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Paper account" })).toContainText("Strategies not validated");
  const c = page.getByRole("article", { name: "Profile C" });
  await expect(c).toContainText("Entries blocked");
  await expect(c).toContainText("3 losses in a row");
  await expect(page.getByRole("article", { name: "Profile B" })).toContainText("400.20 USDT");
  await expect(page.getByRole("region", { name: "Last scanner cycle" })).toContainText("Setup 58");
});

test("a stopped worker and missing paper data are said plainly", async ({ page }) => {
  await mock(page, { ...paperState(), heartbeat: Date.now() - 600_000 });
  await page.goto("/#/positions");
  await expect(page.getByRole("alert").filter({ hasText: "worker stopped" })).toContainText("10m ago");
  await page.goto("/#/overview");
  await expect(page.getByRole("article", { name: "Profile A" })).toContainText("Not running");
  await page.unrouteAll();
  await mock(page, { error: "The paper worker has not run yet: no database" }, 503);
  await page.goto("/");
  await page.reload();
  await expect(page.getByRole("region", { name: "Paper account" })).toContainText("has not run yet");
});

test("positions show levels, liquidation and recovered fills", async ({ page }) => {
  await mock(page);
  await page.goto("/#/positions");
  await expect(page.locator(".card")).toHaveCount(2);
  await expect(page.locator(".card").first()).toContainText("RECOVERED");
  await expect(page.locator(".card").nth(1)).toContainText("Liquidation (est.)");
});

test("journal filters and links to the CSV", async ({ page }) => {
  await mock(page);
  await page.goto("/#/journal");
  await expect(page.locator(".journal-rows li")).toHaveCount(3);
  await page.getByRole("button", { name: "Entered" }).click();
  await expect(page.locator(".journal-rows li")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "CSV" })).toHaveAttribute("href", "/api/paper/journal?format=csv");
});

test("performance warns that few trades prove nothing", async ({ page }) => {
  await mock(page);
  await page.goto("/#/performance");
  await expect(page.getByRole("region", { name: /Paper results/ })).toContainText("12 closed trades");
  await expect(page.getByRole("img", { name: /Paper equity per profile/ })).toBeVisible();
});

test("commands need two steps and the token, which is never stored", async ({ page }) => {
  await mock(page);
  const sent: Array<{ body: unknown; auth: string | undefined }> = [];
  await page.route("**/api/paper", (route) => {
    if (route.request().method() !== "POST") return route.fulfill({ json: paperState() });
    sent.push({ body: route.request().postDataJSON(), auth: route.request().headers().authorization });
    return route.fulfill({ status: 202, json: { id: 2 } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Kill switch →" }).click();
  await page.getByRole("button", { name: "Block new entries", exact: true }).click();
  const confirm = page.getByRole("button", { name: "Confirm: Block new entries" });
  await expect(confirm).toBeDisabled();
  expect(sent).toEqual([]);
  await page.getByLabel("Operator token").fill("secret-token-123456");
  await confirm.click();
  await expect(page.getByText(/queued/)).toBeVisible();
  expect(sent).toEqual([{ body: { command: "KILL", params: {} }, auth: "Bearer secret-token-123456" }]);
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain("secret-token");

  await page.getByText("Edit settings").click();
  await page.getByLabel("Leverage").fill("1");
  await page.getByRole("button", { name: "Review changes" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("leverage 2 → 1");
  await page.getByRole("button", { name: /^Confirm/ }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect((sent[1].body as { params: { config: { leverage: number; capital: object } } }).params.config).toMatchObject({ leverage: 1, capital: { spot: 200 } });
});

test("paper screens fit every viewport with 44px buttons", async ({ page }) => {
  test.setTimeout(120_000);
  await mock(page);
  for (const width of [320, 360, 390, 430, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    for (const view of ["overview", "positions", "performance", "review", "journal", "settings"]) {
      await page.goto(`/#/${view}`);
      await expect(page.locator("#main .section").first()).toBeVisible();
      await page.getByText("Edit settings").click({ timeout: 300 }).catch(() => undefined);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${width} ${view}`).toBeLessThanOrEqual(0);
      expect(await page.locator("button:visible").evaluateAll((buttons) => buttons.filter((button) => button.getBoundingClientRect().height < 44).map((button) => button.textContent)), `${width} ${view}`).toEqual([]);
    }
  }
});

test("daily review shows what needs attention and copies the report", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await mock(page);
  await page.goto("/#/review");
  await expect(page.getByText("The app ran 81% of the day.")).toBeVisible();
  await expect(page.getByRole("row", { name: /ENAUSDT/ })).toContainText("Target");
  await page.getByRole("button", { name: "Copy report" }).click();
  await expect(page.getByText("Copied. Paste it into the Claude chat.")).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(JSON.parse(text).reviews[0].day).toBe("2026-12-27");
});
