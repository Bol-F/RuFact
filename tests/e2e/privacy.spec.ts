import { expect, test } from "@playwright/test";
import { changeLanguage } from "./helpers/language";

test("the page about data opens from the footer and speaks every language", async ({ page }) => {
  await page.goto("/support");
  await page.locator('footer a[href="/privacy"]').click();
  await expect(page.getByRole("heading", { level: 1, name: "Maxfiylik siyosati" })).toBeVisible();
  await expect(page.locator("#records")).toContainText("Test Operator");
  await expect(page.locator("#contact").getByRole("link")).toHaveAttribute("href", "mailto:privacy@rufact.example");

  for (const [locale, title, country] of [["ru", "Политика конфиденциальности", "Германия"], ["en", "Privacy policy", "Germany"]] as const) {
    await changeLanguage(page, locale);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.locator("#contact")).toContainText(country);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), locale).toBe(true);
  }

  // Every entry of the contents leads to its section.
  const contents = page.locator(".privacy-page nav a");
  const sections = page.locator(".privacy-text section");
  await expect(contents).toHaveCount(await sections.count());
  for (const target of await contents.evaluateAll(links => links.map(link => link.getAttribute("href")!))) await expect(page.locator(target)).toHaveCount(1);
  await contents.last().click();
  await expect(sections.last()).toBeInViewport();
});

test("the band at the top reaches both edges of the window at every width", async ({ page }) => {
  for (const width of [360, 768, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/privacy");
    const { left, right } = await page.locator(".page-band").evaluate(band => {
      const box = band.getBoundingClientRect(), before = getComputedStyle(band, "::before");
      const start = box.left + Number.parseFloat(before.left) + Number.parseFloat(before.marginLeft);
      return { left: start, right: start + Number.parseFloat(before.width) };
    });
    expect(left, `left, ${width}`).toBeLessThanOrEqual(0);
    expect(right, `right, ${width}`).toBeGreaterThanOrEqual(await page.evaluate(() => document.documentElement.clientWidth));
  }
});
