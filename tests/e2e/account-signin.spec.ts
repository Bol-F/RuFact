import { expect, test } from "@playwright/test";

test("sign-in data from Telegram never stays in the address bar, whatever the account state", async ({ page }) => {
  await page.goto("/account?id=42&first_name=Test&auth_date=1&hash=" + "0".repeat(64));
  await expect(page).toHaveURL(/\/account$/u);
});
