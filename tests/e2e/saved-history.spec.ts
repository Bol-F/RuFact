import { expect, test, type Page } from "@playwright/test";
import { accountCopy } from "../../src/modules/account/copy/account-copy.ts";
import { analysisFixture } from "./helpers/analysis";
import { changeLanguage } from "./helpers/language";

/** A browser that saves to the account, and a server that answers each save with the next status, then with the last one. */
async function savingAccount(page: Page, answers: number[]) {
  let saves = 0;
  await page.addInitScript(() => { if (!sessionStorage.getItem("prepared")) { sessionStorage.setItem("prepared", "1"); localStorage.setItem("rufact.cloud-history", "1"); } });
  await page.route("**/api/history", route => route.fulfill({ status: answers[Math.min(saves++, answers.length - 1)], json: {} }));
  await page.route("**/api/analyze", route => route.fulfill({ json: analysisFixture() }));
  await page.route("**/api/chat", route => route.fulfill({ json: { status: "complete", text: "Matnni maydonga yozing.", sources: [] } }));
  return () => saves;
}

async function check(page: Page, saves: () => number, text: string) {
  const before = saves();
  await page.locator("#analysis-text").fill(text);
  await page.locator(".analyzer-submit").click();
  await expect.poll(saves).toBe(before + 1);
}

test("the check page stops promising to keep a text once today's saves are used up, in every language", async ({ page }) => {
  const saves = await savingAccount(page, [200, 429, 429, 200, 401]);
  const notice = page.getByTestId("analyzer-source-notice");
  await page.goto("/");
  await expect(notice).toContainText(accountCopy.uz.checkNote);
  await check(page, saves, "Shahar bog‘i ta’mirdan keyin ochildi");
  await expect(notice).toContainText(accountCopy.uz.checkNote);
  await check(page, saves, "Yangi maktab kuzda ochiladi");
  await expect(notice).toContainText(accountCopy.uz.fullNote);
  await expect(notice).not.toContainText(accountCopy.uz.checkNote);
  // Still known after a reload, before the next check.
  await page.reload();
  for (const locale of ["ru", "en", "uz"] as const) {
    await changeLanguage(page, locale);
    await expect(notice).toContainText(accountCopy[locale].fullNote);
  }
  await check(page, saves, "Yangi ko‘prik qurildi");
  await expect(notice).toContainText(accountCopy.uz.fullNote);
  // The server takes texts again: a new day began there.
  await check(page, saves, "Yangi yo‘l ochildi");
  await expect(notice).toContainText(accountCopy.uz.checkNote);
  // Signed out elsewhere: nothing is saved, and nothing is promised.
  await check(page, saves, "Yangi kutubxona ochildi");
  await expect(notice).not.toContainText(accountCopy.uz.checkNote);
  await expect(notice).not.toContainText(accountCopy.uz.fullNote);
});

test("yesterday's used-up saves say nothing about today", async ({ page }) => {
  await savingAccount(page, [200]);
  await page.addInitScript(() => localStorage.setItem("rufact.cloud-history-full", new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)));
  await page.goto("/");
  await expect(page.getByTestId("analyzer-source-notice")).toContainText(accountCopy.uz.checkNote);
});

test("the chat says so too", async ({ page }) => {
  const saves = await savingAccount(page, [429]);
  await page.goto("/chat");
  const details = page.locator(".chat-privacy");
  await details.locator("summary").click();
  await expect(details).toContainText(accountCopy.uz.chatNote);
  await details.locator("summary").click();
  await page.locator(".chat-workspace textarea").fill("Matnni qanday tekshiraman?");
  // On a phone, Enter only begins a new line.
  await page.locator('.chat-workspace button[type="submit"]').click();
  await expect.poll(saves).toBe(1);
  await details.locator("summary").click();
  await expect(details).toContainText(accountCopy.uz.fullNote);
  await expect(details).not.toContainText(accountCopy.uz.chatNote);
});
