import { expect, test } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("sign-in data from Telegram never stays in the address bar, whatever the account state", async ({ page }) => {
  await page.goto("/account?id=42&first_name=Test&auth_date=1&hash=" + "0".repeat(64));
  await expect(page).toHaveURL(/\/account$/u);
});

test("after signing in, the header shows the chosen avatar instead of the sign-in button", async ({ page }, testInfo) => {
  // The test server has history switched off: mark the page as the live site is marked and mock the account.
  await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => { document.documentElement.dataset.account = "on"; }));
  await page.route("**/api/history", route => route.fulfill({ json: { available: true, signedIn: true, enabled: false, checks: [], chats: [] } }));
  await page.goto("/account");
  await page.locator('label[title="Tulki"], label[title="Fox"], label[title="Лиса"]').first().click();
  await expect(page.locator('input[name="avatar-animal"][value="fox"]')).toBeChecked();
  await expect(page.locator("header .avatar-picture:visible").first()).toBeVisible();
  await expect(page.getByRole("link", { name: /^(Kirish|Sign in|Войти)$/u })).toHaveCount(0);
  await page.reload();
  await expect(page.locator('input[name="avatar-animal"][value="fox"]')).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.screenshot({ path: join(tmpdir(), `rufact-avatar-${testInfo.project.name}.png`), fullPage: true });
});
