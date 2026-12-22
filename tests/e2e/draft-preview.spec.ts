import { expect, test } from "@playwright/test";
import { changeLanguage } from "./helpers/language";

test("draft statistics update locally across languages without any decorative images", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", request => {
    if (/\/artwork\/|\/api\/(?:analyze|chat)\b/.test(decodeURIComponent(request.url()))) requests.push(request.url());
  });
  await page.route("**/api/analyze", route => route.abort());
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator("[data-profile-trigger]:visible").first()).toBeEnabled();
  const input = page.locator("main textarea").first();
  const values = page.locator(".draft-stats dd");
  await expect(values).toHaveText(["0", "0", "—"]);
  const text = "O‘zbekiston bo‘ylab\n\nДобрый день!";
  await input.fill(text);
  await expect(values).toHaveText(["4", "2", "≈ 2 soniya"]);
  for (const locale of ["ru", "en"] as const) {
    await changeLanguage(page, locale);
    await expect(input).toHaveValue(text);
    await expect(values).toHaveText(["4", "2", locale === "ru" ? "≈ 2 сек." : "≈ 2 sec"]);
  }
  await input.fill("news ".repeat(210));
  await expect(values).toHaveText(["210", "1", "≈ 2 min"]);
  await expect(page.locator(".analysis-result [data-verdict-label]")).toHaveCount(0);
  await input.clear();
  await expect(values).toHaveText(["0", "0", "—"]);
  const question = page.locator(".site-faq summary").first();
  await question.click();
  await expect(page.locator(".site-faq details[open] p")).toBeVisible();
  await expect(page.locator(".hero-artwork")).toHaveCount(0);
  // The navy band belongs to the top of the page. A second one in the middle looks like another page starting there.
  await expect(page.locator(".home .page-band")).toHaveCount(0);
  expect(requests).toEqual([]);
});
