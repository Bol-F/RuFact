import { expect, test } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("sign-in data from Telegram never stays in the address bar, whatever the account state", async ({ page }) => {
  await page.goto("/account?id=42&first_name=Test&auth_date=1&hash=" + "0".repeat(64));
  await expect(page).toHaveURL(/\/account$/u);
});

test("after signing in, the header shows the account's avatar instead of the sign-in button", async ({ page }, testInfo) => {
  // The test server has history switched off: mark the page as the live site is marked and mock the account.
  await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => { document.documentElement.dataset.account = "on"; }));
  await page.route("**/api/history", route => route.fulfill({ json: { available: true, signedIn: true, avatar: "teal.8.sharp.double.star.gold-ivory", enabled: false, checks: [], chats: [] } }));
  await page.goto("/account");
  await expect(page.locator(".avatar-card .avatar-picture")).toBeVisible();
  await expect(page.locator("header .avatar-picture:visible")).toBeVisible();
  await expect(page.locator(".avatar-card input, .avatar-card button")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^(Kirish|Sign in|Войти)$/u })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.screenshot({ path: join(tmpdir(), `rufact-avatar-${testInfo.project.name}.png`) });
});
