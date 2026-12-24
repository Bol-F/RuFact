import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { analysisFixture } from "./helpers/analysis";
import { mockHoliday } from "./helpers/holidays";

const LOCALES = ["uz", "ru", "en"] as const;
const missing = { uz: "Sahifa topilmadi", ru: "Страница не найдена", en: "Page not found" };
const failed = { uz: "Sahifa ochilmadi", ru: "Страница не открылась", en: "This page did not open" };
const again = { uz: "Qayta urinish", ru: "Попробовать снова", en: "Try again" };
const names = { uz: "O‘zbekcha", ru: "Русский", en: "English" };

const visitIn = (page: Page, locale: string, theme = "light") => page.addInitScript(([language, colours]) => {
  localStorage.setItem("rufact.locale.v1", language);
  localStorage.setItem("rufact.preferences.v1", JSON.stringify({ version: 1, font: "original", textSize: "normal", theme: colours, topic: "general" }));
}, [locale, theme]);
const ready = (page: Page) => expect(page.locator("[data-profile-trigger]:visible").first()).toBeEnabled();
/** The page draws itself anew when the language changes, and meets whatever was broken before. */
async function changeHeaderLanguage(page: Page, locale: keyof typeof names) {
  await page.locator("header [data-language-trigger]:visible").click();
  await page.getByRole("menuitemradio", { name: names[locale], exact: true }).click();
}
/** Breaks what only the settings page draws with, so that page fails while the header still works. */
const breakSettings = (page: Page) => page.evaluate(() => {
  const works = Intl.DateTimeFormat;
  Intl.DateTimeFormat = function () { throw new Error("Broken by the test"); } as unknown as typeof works;
  (window as unknown as { repair: () => void }).repair = () => { Intl.DateTimeFormat = works; };
});
const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);

for (const locale of LOCALES) {
  test(`an unknown address says so in ${locale}, inside the site, and leads to the check page`, async ({ page }) => {
    await visitIn(page, locale);
    const response = await page.goto("/no-such-page");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1, name: missing[locale] })).toBeVisible();
    await expect(page).toHaveTitle(/Sahifa topilmadi/u);
    await expect(page.locator('meta[name="robots"][content="noindex"]').first()).toBeAttached();
    await ready(page);
    await expect(page.locator(".site-footer")).toBeVisible();
    await page.setViewportSize({ width: 320, height: 640 });
    expect(await wide(page)).toBe(false);
    await page.locator('main a[href="/"]').click();
    await expect(page.locator("#analysis-text")).toBeVisible();
  });

  test(`a page that fails says so in ${locale} without asking for more files, and can be tried again`, async ({ page }) => {
    await visitIn(page, locale === "uz" ? "ru" : "uz");
    await page.goto("/profile");
    await ready(page);
    await page.route("**/_next/**", route => route.abort());
    await breakSettings(page);
    await changeHeaderLanguage(page, locale);
    await expect(page.getByRole("alert").getByRole("heading", { level: 1, name: failed[locale] })).toBeVisible();
    await expect(page.locator(".site-header")).toBeVisible();
    await expect(page.locator(".site-footer")).toBeVisible();
    await page.setViewportSize({ width: 320, height: 640 });
    expect(await wide(page)).toBe(false);

    await page.unroute("**/_next/**");
    await page.evaluate(() => (window as unknown as { repair: () => void }).repair());
    await page.getByRole("button", { name: again[locale], exact: true }).click();
    await expect(page.getByTestId("profile-settings")).toBeVisible();
    await expect(page.getByRole("heading", { name: failed[locale] })).toHaveCount(0);
  });

  test(`when even the header fails, a bare page says so in ${locale} and can be loaded again`, async ({ page }) => {
    await visitIn(page, locale === "uz" ? "ru" : "uz");
    await page.goto("/");
    await ready(page);
    await page.route("**/_next/**", route => route.abort());
    await page.locator("header [data-language-trigger]:visible").click();
    await page.evaluate(() => Object.defineProperty(document.documentElement, "dataset", { get() { throw new Error("Broken by the test"); } }));
    await page.getByRole("menuitemradio", { name: names[locale], exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: failed[locale] })).toBeVisible();
    await expect(page.locator(".site-header")).toHaveCount(0);
    await expect(page.locator("html")).toHaveAttribute("lang", new RegExp(`^${locale}`, "u"));
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations).toEqual([]);
    await page.setViewportSize({ width: 320, height: 640 });
    expect(await wide(page)).toBe(false);
    await page.unroute("**/_next/**");
    // By keyboard, because the development server lays its own error panel over the page.
    await page.getByRole("button", { name: again[locale], exact: true }).press("Enter");
    await expect(page.locator("#analysis-text")).toBeVisible();
  });
}

test("on a page that failed, links to that page and the settings button load it anew", async ({ page, context }) => {
  await visitIn(page, "ru");
  await page.route("**/api/analyze", route => route.fulfill({ json: analysisFixture() }));
  /** The time of a finished check is the only thing the main page draws with this. */
  async function failMainPage() {
    await page.goto("/");
    await ready(page);
    await breakSettings(page);
    await page.locator("#analysis-text").fill("Городской парк открылся после реконструкции.");
    await page.locator(".analyzer-submit").click();
    await expect(page.getByRole("heading", { level: 1, name: failed.ru })).toBeVisible();
  }
  for (const [link, address] of [[".site-header .brand", /\/$/u], ['.site-footer a[href="/#questions"]', /\/#questions$/u]] as const) {
    await failMainPage();
    await page.locator(link).click();
    await expect(page.locator("#analysis-text")).toBeVisible();
    await expect(page.getByRole("heading", { name: failed.ru })).toHaveCount(0);
    await expect(page).toHaveURL(address);
  }
  // A new tab stays the browser's own business, and other pages open without a full load.
  await failMainPage();
  const opened = context.waitForEvent("page");
  await page.locator(".site-header .brand").click({ modifiers: ["ControlOrMeta"] });
  await (await opened).close();
  await expect(page.getByRole("heading", { level: 1, name: failed.ru })).toBeVisible();
  await page.evaluate(() => { (window as unknown as { kept: boolean }).kept = true; });
  await page.locator('.site-footer a[href="/support"]').click();
  await expect(page).toHaveURL(/\/support$/u, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: failed.ru })).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true);

  await page.goto("/profile");
  await ready(page);
  await breakSettings(page);
  await changeHeaderLanguage(page, "uz");
  await expect(page.getByRole("heading", { level: 1, name: failed.uz })).toBeVisible();
  await page.locator("[data-profile-trigger]:visible").first().click();
  await expect(page.getByTestId("profile-settings")).toBeVisible();
});

test("during a holiday the decoration keeps its place when a page fails and when it comes back", async ({ page }) => {
  const room = () => page.locator(".holiday").evaluate(layer => layer.getAttribute("style"));
  await mockHoliday(page, "snow");
  await page.goto("/profile");
  await ready(page);
  await expect.poll(room).toMatch(/--band/u);
  const before = await room();
  await breakSettings(page);
  await changeHeaderLanguage(page, "ru");
  await expect(page.getByRole("heading", { level: 1, name: failed.ru })).toBeVisible();
  const [header, band] = await page.evaluate(() => [".site-header", ".error-band"].map(part => Math.round(document.querySelector(part)!.getBoundingClientRect().bottom + scrollY)));
  await expect.poll(room).toContain(`--top: ${header}px; --band: ${band}px`);
  await page.evaluate(() => (window as unknown as { repair: () => void }).repair());
  await page.getByRole("button", { name: again.ru }).click();
  await expect(page.getByTestId("profile-settings")).toBeVisible();
  await expect.poll(room).toBe(before);
});

for (const theme of ["light", "dark"] as const) {
  test(`the page that failed passes automated accessibility checks in the ${theme} theme`, async ({ page }) => {
    await visitIn(page, "uz", theme);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/profile");
    await ready(page);
    await breakSettings(page);
    await changeHeaderLanguage(page, "ru");
    await expect(page.getByRole("heading", { level: 1, name: failed.ru })).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).exclude("nextjs-portal").analyze();
    expect(violations).toEqual([]);
  });
}
