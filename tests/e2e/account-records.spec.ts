import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { activityCopy } from "#src/modules/activity/copy/activity-copy.ts";
import { mockAccount, signedInAs, telegramReturn } from "./helpers/admin";
import { changeLanguage } from "./helpers/language";

const copy = activityCopy.uz;
/** The test server keeps its memory between tests, so each test brings a person of its own. */
const somebody = () => 600_000_000 + Math.floor(Math.random() * 90_000_000);

async function openAccount(page: Page, id: number, baseURL: string, minutesAgo = 0) {
  await signedInAs(page.context(), id, baseURL, minutesAgo);
  await mockAccount(page, id, false);
  await page.goto("/account");
  await expect(page.locator("#account-security")).toBeVisible();
}

function visitsSentFrom(page: Page) {
  const sent: string[] = [];
  page.on("request", request => { if (new URL(request.url()).pathname === "/api/visit") sent.push(request.postData() ?? ""); });
  return sent;
}

/** As if the last page had been opened an hour ago. */
const anHourLater = (page: Page) => page.evaluate(() => localStorage.setItem("rufact.last-page", String(Date.now() - 3_600_000)));

test("the question names what is stored, who sees it and for how long, and nothing is stored before the answer", async ({ page, baseURL }) => {
  const sent = visitsSentFrom(page);
  await openAccount(page, somebody(), baseURL!);
  const section = page.locator("section", { has: page.locator("#account-records") });
  await expect(section.getByRole("heading", { name: copy.question })).toBeVisible();
  for (const words of ["IP manzilingiz", "Test Operator", "Germaniya", "30 kundan", "12 oy", "Matnlarning o‘zi hech qachon"]) await expect(section).toContainText(words);
  await expect(section.getByRole("link", { name: copy.more })).toHaveAttribute("href", "/privacy");

  // Neither answer may look like the right one.
  const looks = await Promise.all([copy.agree, copy.refuse].map(name => section.getByRole("button", { name }).evaluate(button => {
    const { backgroundColor, color, borderColor, fontSize, fontWeight, height } = getComputedStyle(button);
    return { backgroundColor, color, borderColor, fontSize, fontWeight, height };
  })));
  expect(looks[0]).toEqual(looks[1]);

  await page.goto("/model");
  await page.waitForLoadState("networkidle");
  expect(sent).toEqual([]);
  expect((await page.context().cookies()).map(({ name }) => name)).not.toContain("rufact_visits");
});

test("agreeing shows the records at once, later visits are sent once, and stopping deletes everything", async ({ page, baseURL }) => {
  const sent = visitsSentFrom(page);
  await openAccount(page, somebody(), baseURL!);
  await page.getByRole("button", { name: copy.agree }).click();
  await expect(page.getByRole("heading", { name: copy.browsers })).toBeVisible();
  await expect(page.locator("#account-records")).toBeFocused();
  await expect(page.locator(".record-browsers li")).toHaveCount(1);
  await expect(page.locator(".record-browsers li")).toContainText(copy.thisBrowser);
  await page.getByText(copy.visits).click();
  await expect(page.locator(".record-list li")).toHaveCount(1);
  await expect(page.locator(".record-list li")).toContainText("Hisob, UZ");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  expect((await new AxeBuilder({ page }).include("main").analyze()).violations).toEqual([]);

  await changeLanguage(page, "ru");
  await anHourLater(page);
  const answer = page.waitForResponse("**/api/visit");
  await page.goto("/model");
  expect((await answer).status()).toBe(200);
  await page.goto("/plans");
  await page.waitForLoadState("networkidle");
  expect(sent.map(body => { const { page: opened, locale } = JSON.parse(body); return { opened, locale }; })).toEqual([{ opened: "/model", locale: "ru" }]);

  await page.goto("/account");
  await page.getByRole("button", { name: activityCopy.ru.stop }).click();
  await expect(page.getByText(activityCopy.ru.removed)).toBeVisible();
  await expect(page.getByRole("heading", { name: activityCopy.ru.browsers })).toHaveCount(0);
  await anHourLater(page);
  await page.goto("/model");
  await page.waitForLoadState("networkidle");
  expect(sent).toHaveLength(1);
});

test("“no” is remembered in this browser and can be changed", async ({ page, baseURL }) => {
  await openAccount(page, somebody(), baseURL!);
  await page.getByRole("button", { name: copy.refuse }).click();
  await expect(page.getByText(copy.refused)).toBeVisible();
  await page.reload();
  await expect(page.getByText(copy.refused)).toBeVisible();
  await expect(page.getByRole("button", { name: copy.agree })).toHaveCount(0);
  await page.getByRole("button", { name: copy.askAgain }).click();
  await expect(page.getByRole("button", { name: copy.agree })).toBeVisible();
});

test("another browser of the same account asks for itself, and can be signed out from the first", async ({ page, browser, baseURL }) => {
  const id = somebody();
  const context = await browser.newContext();
  const other = await context.newPage();
  await openAccount(other, id, baseURL!);
  await other.getByRole("button", { name: copy.agree }).click();
  await expect(other.locator(".record-browsers li")).toHaveCount(1);

  const sent = visitsSentFrom(page);
  await openAccount(page, id, baseURL!);
  await expect(page.getByText(copy.otherBrowser)).toBeVisible();
  await expect(page.locator(".record-browsers li")).toHaveCount(1);
  await page.locator(".record-browsers").getByRole("button").click();
  await expect(page.getByText(copy.endedOne)).toBeVisible();
  await expect(page.locator(".record-browsers li")).toHaveCount(0);
  expect((await context.request.get("/api/account").then(response => response.json()))).toEqual({ signedIn: false });
  expect(sent).toEqual([]);
  await context.close();
});

test("an older sign-in sees shortened addresses and has to confirm with Telegram before deleting the account", async ({ page, browser, baseURL }) => {
  const id = somebody();
  await openAccount(page, id, baseURL!, 60);
  await page.getByRole("button", { name: copy.agree }).click();
  await page.getByRole("button", { name: copy.deleteButton }).click();
  await expect(page.getByRole("heading", { name: copy.confirmTitle })).toBeVisible();
  await expect(page.locator("#account-security")).toBeFocused();
  await expect(page.locator(".record-confirm a")).toHaveAttribute("href", "https://t.me/rufact_playwright_bot?start=login");
  await page.getByRole("button", { name: copy.endOthers }).click();
  await expect(page.getByRole("heading", { name: copy.confirmTitle })).toBeVisible();

  // Telegram's button brings the person back. The code of this browser is missing here, so the page asks once more.
  await page.goto(`/account?${telegramReturn(id, "Sinovchi")}`);
  await page.getByRole("button", { name: "Sinovchi sifatida kirish" }).click();
  await expect(page.getByText(copy.confirmed)).toBeVisible();
  await expect(page).toHaveURL(/\/account$/u);

  const context = await browser.newContext();
  await signedInAs(context, id, baseURL!);
  await page.getByRole("button", { name: copy.endOthers }).click();
  await expect(page.getByText(copy.endedOthers)).toBeVisible();
  expect(await context.request.get("/api/account").then(response => response.json())).toEqual({ signedIn: false });
  await context.close();

  await page.getByRole("button", { name: copy.deleteButton }).click();
  await expect(page.getByRole("button", { name: copy.cancel })).toBeFocused();
  await page.getByRole("button", { name: copy.deleteYes }).click();
  await expect(page.getByText("Hisob o‘chirildi")).toBeVisible();
  const names = (await page.context().cookies()).map(({ name }) => name);
  expect(names).not.toContain("rufact_session");
  expect(names).not.toContain("rufact_visits");
});
