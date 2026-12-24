import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const text = "Toshkent poytaxt";
const gear = (page: Page) => page.locator("[data-profile-trigger]:visible").first();
const lostWindow = (page: Page) => page.getByTestId("profile-lost");

/** Opens the check page and types a text. From then on no file of the site arrives, until `repair`. */
async function typeThenLoseFiles(page: Page, answer: "no connection" | "old release") {
  let lost = 0, broken = false;
  await page.route("**/_next/**", route => {
    if (!broken) return route.fallback();
    lost += 1;
    return answer === "no connection" ? route.abort() : route.fulfill({ status: 404, contentType: "text/html", body: "" });
  });
  await page.goto("/");
  await expect(gear(page)).toBeEnabled();
  await page.locator("#analysis-text").fill(text);
  broken = true;
  return { lost: () => lost, repair: () => { broken = false; } };
}

for (const answer of ["no connection", "old release"] as const) {
  test(`${answer}: when the settings cannot be loaded, the page keeps its text and offers the full page`, async ({ page, context }) => {
    const files = await typeThenLoseFiles(page, answer);
    await gear(page).click();
    await expect(lostWindow(page)).toBeVisible();
    expect(files.lost()).toBeGreaterThan(0);
    const opened = context.waitForEvent("page");
    await lostWindow(page).getByRole("link").click();
    const settings = await opened;
    await expect(settings).toHaveURL(/\/profile$/u);
    await expect(settings.getByTestId("profile-settings")).toBeVisible();
    await settings.close();

    await page.keyboard.press("Escape");
    await expect(lostWindow(page)).toHaveCount(0);
    await expect(gear(page)).toBeFocused();
    await expect(page.locator("#analysis-text")).toHaveValue(text);

    // The gear asks again each time, so it works as soon as the files are back.
    await gear(page).click();
    await expect(lostWindow(page)).toBeVisible();
    await lostWindow(page).getByRole("button").click();
    files.repair();
    await gear(page).click();
    await expect(page.getByTestId("profile-dialog")).toBeVisible();
    await expect(page.locator("#analysis-text")).toHaveValue(text);
  });

  test(`${answer}: a panda that cannot be loaded is left out, and the page keeps its text`, async ({ page }) => {
    const files = await typeThenLoseFiles(page, answer);
    // Switched on in another tab: this one hears of it through the browser's storage.
    await page.evaluate(() => {
      localStorage.setItem("rufact.mascot", JSON.stringify({ on: true }));
      window.dispatchEvent(new StorageEvent("storage", { key: "rufact.mascot" }));
    });
    await expect.poll(files.lost).toBeGreaterThan(0);
    // The browser asks for a lost file once more before it gives up.
    await page.waitForTimeout(1_500);
    await expect(page.locator("#analysis-text")).toHaveValue(text);
    await expect(page.locator(".site-header")).toBeVisible();
    await expect(page.locator(".mascot")).toHaveCount(0);
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`the window in place of the settings is readable in every language in the ${theme} theme`, async ({ page }) => {
    await page.addInitScript(value => {
      localStorage.setItem("rufact.preferences.v1", JSON.stringify({ version: 1, font: "original", textSize: "larger", theme: value, topic: "general" }));
    }, theme);
    await typeThenLoseFiles(page, "no connection");
    for (const [name, title] of [["O‘zbekcha", "Sozlamalar ochilmadi"], ["Русский", "Настройки не открылись"], ["English", "Settings did not open"]]) {
      await page.locator("header [data-language-trigger]:visible").click();
      await page.getByRole("menuitemradio", { name, exact: true }).click();
      await gear(page).click();
      await expect(page.getByRole("dialog", { name: title })).toBeVisible();
      const { violations } = await new AxeBuilder({ page }).include('[data-testid="profile-lost"]').analyze();
      expect(violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.keyboard.press("Escape");
    }
  });
}
