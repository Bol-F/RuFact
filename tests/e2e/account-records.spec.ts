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
  for (const words of ["Telegram ID", "@username", "IP manzilingiz", "Test Operator", "Germaniya", "30 kundan", "12 oy", "Matnlarning o‘zi hech qachon"]) await expect(section).toContainText(words);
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
  await expect.poll(() => page.evaluate(() => localStorage.getItem("rufact.visit-due"))).toBeNull();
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

test("a visit whose request never went out is sent by the next page, once", async ({ page, baseURL }) => {
  await openAccount(page, somebody(), baseURL!);
  await page.getByRole("button", { name: copy.agree }).click();
  await expect(page.locator(".record-browsers li")).toHaveCount(1);
  await anHourLater(page);
  await page.route("**/api/visit", route => route.abort());
  await page.goto("/model");
  await page.waitForLoadState("networkidle");
  expect(await page.evaluate(() => localStorage.getItem("rufact.visit-due"))).toBe("1");
  await page.unroute("**/api/visit");
  const answer = page.waitForResponse("**/api/visit");
  await page.goto("/plans");
  expect((await answer).status()).toBe(200);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("rufact.visit-due"))).toBeNull();
  const sent = visitsSentFrom(page);
  await page.goto("/model");
  await page.waitForLoadState("networkidle");
  expect(sent).toEqual([]);
});

test("records can be seen and deleted while the site keeps no history", async ({ page, baseURL }) => {
  const id = somebody();
  await openAccount(page, id, baseURL!);
  await page.getByRole("button", { name: copy.agree }).click();
  await expect(page.locator(".record-browsers li")).toHaveCount(1);
  await page.unroute("**/api/history");
  await mockAccount(page, id, false, false);
  await page.reload();
  await expect(page.locator("#account-security")).toBeVisible();
  await page.getByRole("button", { name: copy.stop }).click();
  await expect(page.getByText(copy.removed)).toBeVisible();
});

test("a page left open does nothing to the account that has signed in since then", async ({ page, baseURL }) => {
  const [first, second] = [somebody(), somebody()];
  await openAccount(page, first, baseURL!);
  await signedInAs(page.context(), second, baseURL!);
  const reloaded = page.waitForEvent("load");
  await page.getByRole("button", { name: copy.agree }).click();
  await reloaded;
  const { id, account } = await page.context().request.get("/api/account").then(response => response.json());
  expect([id, account]).toEqual([second, null]);
});

test("a confirmation from another Telegram account is explained", async ({ page, baseURL }) => {
  const id = somebody();
  await openAccount(page, id, baseURL!, 60);
  const back = `/account?${telegramReturn(id + 1, "Zebuniso")}&n=one-time-code`;
  // A link that somebody else made says nothing here: only this browser knows its one-time code.
  await page.goto(back);
  await expect(page.locator("#account-security")).toBeVisible();
  await expect(page.getByText("Zebuniso")).toHaveCount(0);
  await page.evaluate(() => localStorage.setItem("rufact.signin-started", `${Date.now()}|one-time-code|confirm`));
  await page.goto(back);
  await expect(page.getByText(copy.otherAccount("Zebuniso", id))).toBeVisible();
  await expect(page.locator("#account-security")).toBeFocused();
  await expect(page.locator(".record-confirm a")).toBeVisible();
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

test("after signing out and in again this browser asks once more, and says what is recorded either way", async ({ page, baseURL }) => {
  const id = somebody();
  await openAccount(page, id, baseURL!);
  await page.getByRole("button", { name: copy.agree }).click();
  await expect(page.locator(".record-browsers li")).toHaveCount(1);
  expect((await page.context().request.post("/api/auth/logout", { headers: { origin: baseURL!, "sec-fetch-site": "same-origin" } })).ok()).toBe(true);
  expect((await page.context().cookies()).map(({ name }) => name)).not.toContain("rufact_visits");

  await openAccount(page, id, baseURL!);
  await expect(page.getByText(copy.otherBrowser)).toBeVisible();
  await expect(page.getByText(copy.wholeAccount)).toBeVisible();
  await page.getByRole("button", { name: copy.refuse }).click();
  await expect(page.getByText(copy.refused)).toBeVisible();
  await expect(page.getByText(copy.wholeAccount)).toBeVisible();
});

test("when the ten minutes run out on the open page, it asks for a new confirmation and shortens the addresses", async ({ page, baseURL }) => {
  const id = somebody();
  await openAccount(page, id, baseURL!);
  await page.getByRole("button", { name: copy.agree }).click();
  await page.getByText(copy.visits).click();
  await expect(page.locator(".record-list li")).toHaveCount(1);
  await expect(page.getByText(copy.shortened)).toHaveCount(0);

  await signedInAs(page.context(), id, baseURL!, 60);
  const security = page.locator("section", { has: page.locator("#account-security") });
  await security.getByRole("button", { name: copy.deleteButton }).click();
  await security.getByRole("button", { name: copy.deleteYes }).click();
  await expect(security.getByRole("heading", { name: copy.confirmTitle })).toBeVisible();
  await expect(page.locator("#account-security")).toBeFocused();
  await expect(security.getByText(copy.deleteQuestion)).toHaveCount(0);
  await expect(page.getByText(copy.shortened)).toBeVisible();

  // The line about the addresses leads to the same confirmation.
  await page.reload();
  await expect(page.getByRole("heading", { name: copy.confirmTitle })).toHaveCount(0);
  await page.getByText(copy.visits).click();
  await page.getByRole("button", { name: copy.showFull }).click();
  await expect(page.getByRole("heading", { name: copy.confirmTitle })).toBeVisible();
  await expect(page.locator("#account-security")).toBeFocused();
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
  await expect(page.locator(".record-browsers li", { hasText: copy.thisBrowser })).not.toContainText(copy.noVisitYet);
  expect(await page.evaluate(() => localStorage.getItem("rufact.visit-due")), "the next page sends a visit of the new sign-in").toBe("1");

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
