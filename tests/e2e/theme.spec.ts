import { expect, test, type Page } from "@playwright/test";

const STORAGE_KEY = "rufact.preferences.v1";
// --backdrop and --page in each theme (app/globals.css).
const BACKDROP = { light: "rgb(247, 248, 253)", dark: "rgb(12, 14, 17)" } as const;
const PAGE = { light: "rgb(247, 248, 253)", dark: "rgb(18, 20, 24)" } as const;

async function savePreferences(page: Page, preferences: Record<string, string>) {
  await page.addInitScript(([key, value]) => {
    // Only seed once, so later changes made by the page survive a reload.
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem(key, value);
      sessionStorage.setItem("seeded", "1");
    }
  }, [STORAGE_KEY, JSON.stringify({ version: 1, font: "original", textSize: "normal", topic: "general", ...preferences })] as const);
}

test("a saved dark theme and reading settings apply before any application script runs", async ({ page }) => {
  await savePreferences(page, { theme: "dark", font: "serif", textSize: "larger" });
  await page.emulateMedia({ colorScheme: "light" });
  // Without the bundles React never hydrates: whatever is on screen now is the first paint.
  await page.route("**/_next/**", route => route.request().resourceType() === "script" ? route.abort() : route.fallback());
  await page.goto("/");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expect(html).toHaveAttribute("data-font", "serif");
  await expect(html).toHaveAttribute("data-text-size", "larger");
  await expect(page.locator("body")).toHaveCSS("background-color", BACKDROP.dark);
  await expect(page.locator(".paper-shell").first()).toHaveCSS("background-color", PAGE.dark);
  await expect(page.locator("#hero-heading")).toHaveCSS("color", "rgb(231, 233, 237)");
});

async function themeControl(page: Page) {
  const menu = page.locator('header button[aria-controls="mobile-navigation"]');
  if (await menu.isVisible()) {
    // The menu button works only after hydration.
    await expect(page.locator("[data-profile-trigger]:visible").first()).toBeEnabled();
    await menu.click();
    return page.locator("#mobile-navigation [data-theme-toggle]");
  }
  return page.locator("header [data-theme-toggle]:visible");
}

test("the default theme follows the device and switches with it", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "system");
  await expect(page.locator("body")).toHaveCSS("background-color", BACKDROP.dark);
  // The control offers the opposite of what is on screen, in both states.
  const control = await themeControl(page);
  await expect(control).toHaveAccessibleName("Yorug‘ rejimni yoqish");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("body")).toHaveCSS("background-color", BACKDROP.light);
  await expect(control).toHaveAccessibleName("Qorong‘i rejimni yoqish");
});

test("the control is labelled for the theme on screen before React hydrates", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith("desktop"), "The icon control is in the desktop header");
  await savePreferences(page, { theme: "dark" });
  await page.emulateMedia({ colorScheme: "light" });
  await page.route("**/_next/**", route => route.request().resourceType() === "script" ? route.abort() : route.fallback());
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const toggles = page.locator("[data-theme-toggle]");
  await expect(toggles).toHaveCount(1);
  await expect(toggles.first()).toHaveAccessibleName("Yorug‘ rejimni yoqish");
});

test("an explicit light theme wins over a dark device setting", async ({ page }) => {
  await savePreferences(page, { theme: "light" });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator("body")).toHaveCSS("background-color", BACKDROP.light);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator("body")).toHaveCSS("background-color", BACKDROP.light);
});

test("the header theme control is labelled, keyboard operable and fits narrow phones", async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: "light" });
  if (testInfo.project.name.startsWith("mobile")) await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/");
  const menu = page.locator('header button[aria-controls="mobile-navigation"]');
  if (await menu.isVisible()) {
    await menu.click();
    const row = page.locator("#mobile-navigation [data-theme-toggle]");
    await expect(row).toHaveAccessibleName("Qorong‘i rejimni yoqish");
    // The control stays disabled until saved preferences have been read.
    await expect(row).toBeEnabled();
    await row.focus();
    await page.keyboard.press("Enter");
    await expect(row).toHaveAccessibleName("Yorug‘ rejimni yoqish");
    await page.keyboard.press("Escape");
    await expect(menu).toBeFocused();
    await expect(menu).toHaveAttribute("aria-expanded", "false");
  } else {
    const toggle = page.locator("header [data-theme-toggle]:visible");
    await expect(toggle).toHaveAccessibleName("Qorong‘i rejimni yoqish");
    await expect(toggle).toBeEnabled();
    await toggle.focus();
    await expect(toggle).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(toggle).toHaveAccessibleName("Yorug‘ rejimni yoqish");
    await expect(toggle).toBeFocused();
  }
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("body")).toHaveCSS("background-color", BACKDROP.dark);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("portal reading controls resize text without losing a draft", async ({ page }) => {
  await page.goto("/");
  const bar = page.locator(".portal-bar");
  await expect(bar.locator("time")).toHaveText(/^\d{2}:\d{2}$/);
  await expect(bar.locator(".portal-date")).toHaveText(/^\d{1,2}-[a-z]+ \d{4}-yil$/);
  const draft = "Toshkent";
  const input = page.locator("#analysis-text");
  await input.fill(draft);
  for (const size of ["larger", "normal"] as const) {
    const buttons = bar.locator(".portal-reading button");
    const button = size === "larger" ? buttons.last() : buttons.first();
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("html")).toHaveAttribute("data-text-size", size);
    await expect(input).toHaveValue(draft);
  }
  const shortcut = page.locator(".portal-help");
  if (await shortcut.isVisible()) {
    await shortcut.click();
  } else {
    await page.locator(".header-menu").click();
    await page.locator('#mobile-navigation a[href="/#questions"]').click();
  }
  await expect(page.locator("#questions")).toBeInViewport();
  await expect(input).toHaveValue(draft);
});
