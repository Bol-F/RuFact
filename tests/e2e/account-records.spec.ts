import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { accountCopy } from "#src/modules/account/copy/account-copy.ts";
import { activityCopy } from "#src/modules/activity/copy/activity-copy.ts";
import { comeBack, holdSignIn, mockAccount, signedInAs, signedInHere, telegramReturn, untilQuiet } from "./helpers/admin";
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
  await expect(page.getByRole("heading", { name: accountCopy.uz.myAccount })).toBeVisible();
  await expect(page.getByRole("button", { name: accountCopy.uz.turnOn })).toHaveCount(0);
  await page.getByRole("button", { name: copy.stop }).click();
  await expect(page.getByText(copy.removed)).toBeVisible();

  // After the account is deleted nothing of it stays on the page, although the site's own answer is the same as before.
  await page.getByRole("button", { name: copy.agree }).click();
  await expect(page.locator(".record-browsers li")).toHaveCount(1);
  await page.unroute("**/api/history");
  await page.getByRole("button", { name: copy.deleteButton }).click();
  await page.getByRole("button", { name: copy.deleteYes }).click();
  await expect(page.getByText(accountCopy.uz.deleted)).toBeVisible();
  await expect(page.locator("#account-signin")).toBeVisible();
  await expect(page.locator("#account-security, #account-records")).toHaveCount(0);

  // Whoever is signed out can come back for the rest.
  await expect(page.getByText(accountCopy.uz.signInRecords)).toBeVisible();
  await expect(page.getByText(accountCopy.uz.signInHistory)).toHaveCount(0);
});

test("a later “no” in another tab takes the mark away again", async ({ page, baseURL }) => {
  const id = somebody();
  await openAccount(page, id, baseURL!);
  const other = await page.context().newPage();
  await mockAccount(other, id, false);
  await other.goto("/account");
  await other.getByRole("button", { name: copy.agree }).click();
  await expect(other.locator(".record-browsers li")).toHaveCount(1);
  await page.getByRole("button", { name: copy.refuse }).click();
  await expect(page.getByText(copy.refused)).toBeVisible();
  // The account itself is still recorded, and the page says so with the way to stop it.
  await expect(page.getByText(copy.wholeAccount)).toBeVisible();
  expect((await page.context().cookies()).map(({ name }) => name)).not.toContain("rufact_visits");
});

test("a confirmation in another tab counts here too", async ({ page, baseURL }) => {
  const id = somebody();
  await openAccount(page, id, baseURL!, 60);
  await page.getByRole("button", { name: copy.deleteButton }).click();
  await expect(page.getByRole("heading", { name: copy.confirmTitle })).toBeVisible();
  // The other tab came back from Telegram, which gives this browser a new sign-in.
  await signedInAs(page.context(), id, baseURL!);
  await page.getByRole("button", { name: copy.deleteButton }).click();
  await expect(page.getByText(copy.deleteQuestion)).toBeVisible();
  await expect(page.getByRole("heading", { name: copy.confirmTitle })).toHaveCount(0);
});

test("a change of the history that was refused is not hidden by loading again", async ({ page, baseURL }) => {
  const id = somebody();
  await openAccount(page, id, baseURL!);
  await page.route("**/api/history", route => route.request().method() === "POST" ? route.fulfill({ status: 503, json: { error: "no" } }) : route.fallback());
  const asked = page.waitForRequest(request => request.url().endsWith("/api/history") && request.method() === "POST");
  const again = page.waitForResponse(response => response.url().endsWith("/api/history") && response.request().method() === "GET");
  await page.getByRole("button", { name: accountCopy.uz.turnOn }).click();
  expect((await asked).postDataJSON(), "the button names the account on the page").toEqual({ action: "enable", account: id });
  await again;
  await expect(page.locator(".account-error")).toHaveText(accountCopy.uz.error);
  await page.waitForLoadState("networkidle");
  await expect(page.locator(".account-error")).toBeVisible();

  // It does not stay beside something that did work.
  await page.getByRole("button", { name: accountCopy.uz.logout, exact: true }).click();
  await expect(page.locator(".account-error")).toHaveCount(0);
});

test("a page left open does nothing to the account that has signed in since then", async ({ page, baseURL }) => {
  const [first, second] = [somebody(), somebody()];
  await openAccount(page, first, baseURL!);
  await signedInAs(page.context(), second, baseURL!);
  const reloaded = page.waitForEvent("load");
  await page.getByRole("button", { name: copy.agree }).click();
  await reloaded;
  await expect(page.getByText(accountCopy.uz.otherAccount)).toBeVisible();
  const { id, account } = await page.context().request.get("/api/account").then(response => response.json());
  expect([id, account]).toEqual([second, null]);
});

test("an old page leaves the mark of whoever signed in and agreed since then", async ({ page, baseURL }) => {
  const [first, second] = [somebody(), somebody()];
  await openAccount(page, first, baseURL!);
  await page.getByRole("button", { name: copy.agree }).click();
  await expect(page.getByRole("button", { name: copy.stop })).toBeVisible();
  await signedInAs(page.context(), second, baseURL!);
  const headers = { origin: baseURL!, "sec-fetch-site": "same-origin" };
  expect((await page.context().request.post("/api/account", { headers, data: { action: "agree", id: second, version: 1, page: "/account", locale: "uz" } })).status()).toBe(200);
  const reloaded = page.waitForEvent("load");
  await page.getByRole("button", { name: copy.stop }).click();
  await reloaded;
  expect((await page.context().cookies()).map(({ name }) => name)).toContain("rufact_visits");
  await expect(page.locator(".record-browsers li")).toHaveCount(1);
});

for (const [answer, button] of [["yes", copy.agree], ["no", copy.refuse]] as const) {
  test(`“${answer}” on an old page changes nothing for whoever has signed in and answered since then`, async ({ page, baseURL }) => {
    const [first, second] = [somebody(), somebody()];
    await openAccount(page, first, baseURL!);
    await signedInAs(page.context(), second, baseURL!);
    const headers = { origin: baseURL!, "sec-fetch-site": "same-origin" };
    if (answer === "no") expect((await page.context().request.post("/api/account", { headers, data: { action: "agree", id: second, version: 1, page: "/account", locale: "uz" } })).status()).toBe(200);
    else await page.evaluate(() => localStorage.setItem("rufact.visits-refused", "1"));

    const reloaded = page.waitForEvent("load");
    await page.getByRole("button", { name: button }).click();
    await reloaded;
    await expect(page.getByText(accountCopy.uz.otherAccount)).toBeVisible();
    await expect(page.getByText(`${accountCopy.uz.id} ${second}`)).toBeVisible();
    await expect(page.getByText(String(first))).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem("rufact.visits-refused"))).toBe(answer === "yes" ? "1" : null);
    expect((await page.context().cookies()).some(({ name }) => name === "rufact_visits")).toBe(answer === "no");
    await expect(page.locator(".record-browsers li")).toHaveCount(answer === "no" ? 1 : 0);
  });
}

test("a “no” that cannot be checked says so and is not remembered", async ({ page, baseURL }) => {
  const id = somebody();
  await openAccount(page, id, baseURL!);
  const headers = { origin: baseURL!, "sec-fetch-site": "same-origin" };
  expect((await page.context().request.post("/api/account", { headers, data: { action: "agree", id, version: 1, page: "/account", locale: "uz" } })).status()).toBe(200);
  await page.route("**/api/account", route => route.fulfill({ status: 503, json: { error: "silent" } }));
  await page.getByRole("button", { name: copy.refuse }).click();
  await expect(page.getByRole("alert").filter({ hasText: copy.errors.other })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("rufact.visits-refused"))).toBeNull();
  await page.unroute("**/api/account");
  await page.getByRole("button", { name: copy.refuse }).click();
  await expect(page.getByText(copy.refused)).toBeVisible();
  expect((await page.context().cookies()).map(({ name }) => name)).not.toContain("rufact_visits");
});

test("when only the account's own requests are used up, a confirmation still opens the page", async ({ page, baseURL }) => {
  const id = somebody();
  await signedInAs(page.context(), id, baseURL!, 60);
  await mockAccount(page, id, false);
  await page.route("**/api/account", route => route.fulfill({ status: 429, json: { error: "busy" } }));
  await page.goto("/account");
  const security = page.locator("section", { has: page.locator("#account-security") });
  await expect(security.getByRole("alert")).toHaveText(copy.errors.busy);
  await expect(security.locator(".record-confirm a")).toBeVisible();
  expect((await new AxeBuilder({ page }).include("main").analyze()).violations).toEqual([]);

  // Back from another Telegram account, then from the right one.
  const start = () => page.evaluate(() => localStorage.setItem("rufact.signin-started", `${Date.now()}|one-time-code|confirm`));
  await start();
  await page.goto(`/account?${telegramReturn(id + 1, "Zebuniso")}&n=one-time-code`);
  await expect(page.getByText(copy.otherAccount("Zebuniso", id))).toBeVisible();
  await expect(page.locator("#account-security")).toBeFocused();
  expect(await signedInHere(page.context())).toBe(id);
  await start();
  page.on("response", response => { if (response.url().endsWith("/api/auth/telegram") && response.ok()) void page.unroute("**/api/account"); });
  await page.goto(`/account?${telegramReturn(id, "Sinovchi")}&n=one-time-code`);
  await expect(page.getByText(copy.confirmed)).toBeVisible();
  await expect(page.getByRole("button", { name: copy.deleteButton })).toBeVisible();
  await expect(page.locator("#account-security")).toBeFocused();
});

test("signing out works at once while a sign-in is under way, and ends that one too", async ({ page, baseURL }) => {
  const id = somebody(), texts = accountCopy.uz;
  await openAccount(page, id, baseURL!, 60);
  await page.evaluate(() => localStorage.setItem("rufact.signin-started", `${Date.now()}|one-time-code|confirm`));
  // The first read after signing out still finds an account, as if it had left with the late sign-in's cookie.
  let signOuts = 0;
  page.on("response", response => { if (response.url().endsWith("/api/auth/logout")) signOuts += 1; });
  await page.route("**/api/history", route => route.fulfill({ json: { available: true, enabled: false, checks: [], chats: [], ...(signOuts < 2 ? { signedIn: true, id } : { signedIn: false }) } }));
  const answerSignIn = await holdSignIn(page);
  const asked = page.waitForRequest("**/api/auth/telegram");
  await page.goto(`/account?${telegramReturn(id, "Sinovchi")}&n=one-time-code`);
  await asked;
  await page.getByRole("button", { name: texts.logout, exact: true }).click();
  await expect.poll(() => signedInHere(page.context()), "the sign-in has no answer yet").toBeNull();
  expect(signOuts).toBe(1);

  await untilQuiet(page, async () => expect((await answerSignIn()).status()).toBe(200));
  expect(signOuts).toBeGreaterThan(1);
  expect(await signedInHere(page.context())).toBeNull();
  await expect(page.getByRole("heading", { name: texts.signInTitle })).toBeVisible();
  await expect(page.getByText(String(id))).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("rufact.signed-in"))).toBeNull();
});

test("a sign-in that fails after signing out leaves whoever has signed in since then alone", async ({ page, baseURL }) => {
  const [first, next] = [somebody(), somebody()];
  await openAccount(page, first, baseURL!, 60);
  await page.evaluate(() => localStorage.setItem("rufact.signin-started", `${Date.now()}|one-time-code|confirm`));
  let fail = () => {};
  const held = new Promise<void>(resolve => { fail = resolve; });
  await page.route("**/api/auth/telegram", async route => { await held; await route.fulfill({ status: 503, json: { error: "silent" } }); });
  const asked = page.waitForRequest("**/api/auth/telegram");
  await page.goto(`/account?${telegramReturn(first, "Sinovchi")}&n=one-time-code`);
  await asked;
  await page.getByRole("button", { name: accountCopy.uz.logout, exact: true }).click();
  await expect.poll(() => signedInHere(page.context())).toBeNull();
  // As if in another tab.
  await signedInAs(page.context(), next, baseURL!);
  await untilQuiet(page, async () => { const answered = page.waitForResponse("**/api/auth/telegram"); fail(); await answered; });
  expect(await signedInHere(page.context())).toBe(next);
});

test("an account that was deleted leaves no older error beside the good news", async ({ page, baseURL }) => {
  const id = somebody();
  await openAccount(page, id, baseURL!, 60);
  await page.evaluate(() => localStorage.setItem("rufact.signin-started", `${Date.now()}|one-time-code|confirm`));
  // The account cannot be read right after the confirmation.
  let silent = false;
  page.on("response", response => { if (response.url().endsWith("/api/auth/telegram") && response.ok()) silent = true; });
  let failedReads = 0;
  await page.route("**/api/account", route => {
    if (!silent) return route.fallback();
    failedReads += 1;
    return route.fulfill({ status: 503, json: { error: "silent" } });
  });
  let signOut = () => {};
  const held = new Promise<void>(resolve => { signOut = resolve; });
  await page.route("**/api/auth/logout", async route => { await held; await route.fallback(); });
  await comeBack(page, `/account?${telegramReturn(id, "Sinovchi")}&n=one-time-code`);
  expect(failedReads).toBeGreaterThan(0);
  silent = false;
  await page.getByRole("button", { name: copy.deleteButton }).click();
  await page.getByRole("button", { name: copy.deleteYes }).click();
  await expect(page.getByText(accountCopy.uz.deleted)).toBeVisible();
  await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
  signOut();
  await expect.poll(() => signedInHere(page.context())).toBeNull();
});

test("signing out on a used-up day says so when the page cannot load again", async ({ page, baseURL }) => {
  const id = somebody();
  await signedInAs(page.context(), id, baseURL!);
  await page.route("**/api/history", route => route.fulfill({ status: 429, json: { error: "Too many requests", available: true, id } }));
  await page.goto("/account");
  await expect(page.locator("#account-used-up")).toBeVisible();
  await page.route("**/api/history", route => route.abort());
  await page.getByRole("button", { name: accountCopy.uz.logout, exact: true }).click();
  await expect(page.locator(".account-error")).toHaveText(accountCopy.uz.error);
  await expect(page.locator("#account-used-up")).toHaveCount(0);
  expect(await signedInHere(page.context())).toBeNull();
});

test("data that came back for a confirmation signs nobody in by itself after signing out", async ({ page, baseURL }) => {
  const id = somebody();
  await signedInAs(page.context(), id, baseURL!, 60);
  await page.route("**/api/history", async route => {
    const here = await signedInHere(page.context());
    return route.fulfill({ json: { available: true, signedIn: here !== null, ...(here !== null && { id: here }), enabled: false, checks: [], chats: [] } });
  });
  const signIns: string[] = [];
  page.on("request", request => { if (request.url().endsWith("/api/auth/telegram")) signIns.push(request.postData() ?? ""); });
  const start = () => page.evaluate(() => localStorage.setItem("rufact.signin-started", `${Date.now()}|one-time-code|confirm`));
  await page.goto("/account");
  await start();
  await page.goto(`/account?${telegramReturn(id + 1, "Zebuniso")}&n=one-time-code`);
  await expect(page.getByText(copy.otherAccount("Zebuniso", id))).toBeVisible();
  await page.getByRole("button", { name: accountCopy.uz.logout, exact: true }).click();
  await expect(page.getByRole("heading", { name: accountCopy.uz.signInTitle })).toBeVisible();
  await expect(page.getByRole("button", { name: /Zebuniso/u })).toHaveCount(0);

  // Signed out meanwhile: the page asks instead of signing in without a word.
  await start();
  await page.goto(`/account?${telegramReturn(id + 1, "Zebuniso")}&n=one-time-code`);
  await expect(page.getByRole("button", { name: "Zebuniso sifatida kirish" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(signIns).toEqual([]);
  expect(await signedInHere(page.context())).toBeNull();
});

test("when the day is used up, the account page still deletes the history, signs out and lets a new sign-in in", async ({ page, baseURL }) => {
  // Signing out ends the sign-in on the server too, so a mocked history would hide that. Here only the limit is made up.
  const usedId = somebody();
  await signedInAs(page.context(), usedId, baseURL!, 60);
  const changes: unknown[] = [];
  let deletes = 503;
  await page.route("**/api/history", route => {
    if (route.request().method() === "GET") return route.fulfill({ status: 429, json: { error: "limit", available: true, id: usedId } });
    changes.push(route.request().postDataJSON());
    return route.fulfill({ status: deletes, json: deletes === 200 ? { ok: true } : { error: "silent" } });
  });
  await page.goto("/account");
  const texts = accountCopy.uz;
  await expect(page.getByRole("heading", { name: texts.usedUp })).toBeVisible();
  await expect(page.getByText(texts.usedUpText)).toBeVisible();
  await expect(page.getByText(texts.error)).toHaveCount(0);
  await expect(page.locator(".header-signin", { hasText: "Telegram" }).last()).toBeVisible();
  expect((await new AxeBuilder({ page }).include("main").analyze()).violations).toEqual([]);

  // Deleting asks first, says when it did not work, and says when it did: there is no list that could show it.
  await page.evaluate(() => localStorage.setItem("rufact.cloud-history", "1"));
  await page.getByRole("button", { name: texts.turnOff }).click();
  await page.getByRole("button", { name: texts.cancel }).click();
  await page.getByRole("button", { name: texts.turnOff }).click();
  await expect(page.getByText(texts.confirmOff)).toBeVisible();
  expect(changes).toEqual([]);
  await page.getByRole("button", { name: texts.confirm }).click();
  await expect(page.locator(".account-error")).toHaveText(texts.error);
  await expect(page.getByText(texts.historyDeleted)).toHaveCount(0);
  deletes = 200;
  await page.getByRole("button", { name: texts.turnOff }).click();
  await page.getByRole("button", { name: texts.confirm }).click();
  await expect(page.getByRole("status").filter({ hasText: texts.historyDeleted })).toBeVisible();
  await expect(page.locator(".account-error")).toHaveCount(0);
  await expect(page.getByRole("button", { name: texts.turnOff })).toHaveCount(0);
  expect(changes).toEqual(Array(2).fill({ action: "disable", account: usedId }));
  expect(await page.evaluate(() => localStorage.getItem("rufact.cloud-history"))).toBeNull();

  const signedOut = page.waitForResponse("**/api/auth/logout");
  await page.getByRole("button", { name: texts.logout }).click();
  expect((await signedOut).status()).toBe(200);
  await expect(page.getByText(texts.historyDeleted)).toHaveCount(0);
  expect((await page.context().cookies()).map(({ name }) => name)).not.toContain("rufact_session");

  // Coming back from the bot works here too.
  const id = somebody();
  await page.evaluate(() => localStorage.setItem("rufact.signin-started", `${Date.now()}|one-time-code|`));
  await page.unroute("**/api/history");
  // A sign-in that is refused says so here as well.
  await page.route("**/api/history", route => route.fulfill({ status: 429, json: { error: "limit", available: true, id } }));
  await page.route("**/api/auth/telegram", route => route.fulfill({ status: 429, json: { error: "limit" } }));
  await page.goto(`/account?${telegramReturn(id, "Zebuniso")}&n=one-time-code`);
  await expect(page.locator(".account-error")).toHaveText(texts.error);
  await expect(page.getByRole("heading", { name: texts.usedUp })).toBeVisible();
  await page.unroute("**/api/auth/telegram");
  await page.unroute("**/api/history");
  await page.evaluate(() => localStorage.setItem("rufact.signin-started", `${Date.now()}|one-time-code|`));
  let used = true;
  await page.route("**/api/history", route => route.fulfill(used ? { status: 429, json: { error: "limit" } } : { json: { available: true, signedIn: true, id, enabled: false, checks: [], chats: [] } }));
  page.on("response", response => { if (response.url().endsWith("/api/auth/telegram") && response.ok()) used = false; });
  await page.goto(`/account?${telegramReturn(id, "Zebuniso")}&n=one-time-code`);
  await expect(page.locator("#account-security")).toBeVisible();
  await expect(page.getByRole("heading", { name: texts.usedUp })).toHaveCount(0);
});

test("a deleted item leaves the list without loading the whole list again", async ({ page, baseURL }) => {
  const id = somebody();
  await signedInAs(page.context(), id, baseURL!);
  let reads = 0, works = true;
  const changes: unknown[] = [];
  const at = Date.now();
  await page.route("**/api/history", route => {
    if (route.request().method() === "POST") { changes.push(route.request().postDataJSON()); return route.fulfill({ status: works ? 200 : 503, json: {} }); }
    reads += 1;
    if (!works) return route.fulfill({ status: 503, json: {} });
    return route.fulfill({ json: { available: true, signedIn: true, id, enabled: true, checks: ["Birinchi matn", "Ikkinchi matn"].map((text, index) => ({ id: `check-${index}`, at, text })),
      chats: [{ id: "chat-0", at, turns: [{ question: "Savolim bor", answer: "Javob" }] }] } });
  });
  await page.goto("/account");
  const texts = accountCopy.uz;
  const items = (heading: string) => page.locator("section", { has: page.getByRole("heading", { name: heading }) }).getByRole("listitem");
  await expect(items(texts.checks)).toHaveCount(2);
  // The development server runs each effect twice.
  const before = reads;
  await items(texts.checks).first().getByRole("button", { name: texts.remove }).click();
  await expect(items(texts.checks)).toHaveCount(1);
  await expect(items(texts.checks)).toContainText("Ikkinchi matn");
  await items(texts.chats).getByRole("button", { name: texts.remove }).click();
  await expect(items(texts.chats)).toHaveCount(0);
  await expect(items(texts.checks)).toHaveCount(1);
  expect(changes).toEqual([{ action: "remove", kind: "check", id: "check-0", account: id }, { action: "remove", kind: "chat", id: "chat-0", account: id }]);
  expect(reads).toBe(before);

  // What was not deleted stays in the list.
  works = false;
  await items(texts.checks).first().getByRole("button", { name: texts.remove }).click();
  await expect(page.locator(".account-error")).toHaveText(texts.error);
  await expect(items(texts.checks).filter({ hasText: "Ikkinchi matn" })).toHaveCount(1);

  // An older error does not stay beside a deletion that worked.
  works = true;
  await items(texts.checks).filter({ hasText: "Ikkinchi matn" }).getByRole("button", { name: texts.remove }).click();
  await expect(items(texts.checks).filter({ hasText: "Ikkinchi matn" })).toHaveCount(0);
  await expect(page.locator(".account-error")).toHaveCount(0);
});

test("a history that was switched off is gone from the page, also when nothing can be loaded after it", async ({ page, baseURL }) => {
  const id = somebody(), texts = accountCopy.uz;
  await signedInAs(page.context(), id, baseURL!);
  let off = false;
  await page.route("**/api/history", route => {
    if (route.request().method() === "POST") { off = true; return route.fulfill({ json: {} }); }
    if (off) return route.fulfill({ status: 503, json: {} });
    return route.fulfill({ json: { available: true, signedIn: true, id, enabled: true, checks: [{ id: "check-0", at: Date.now(), text: "Birinchi matn" }], chats: [] } });
  });
  await page.goto("/account");
  await expect(page.getByText("Birinchi matn")).toBeVisible();
  await page.getByRole("button", { name: texts.turnOff }).click();
  await page.getByRole("button", { name: texts.confirm }).click();
  await expect(page.locator(".account-error")).toHaveText(texts.error);
  await expect(page.getByText("Birinchi matn")).toHaveCount(0);
  await expect(page.getByText(texts.offText)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("rufact.cloud-history"))).toBeNull();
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

  // Also when the account cannot be read again: the question never closes without a word. An older "confirmed" is gone too.
  await page.evaluate(() => localStorage.setItem("rufact.signin-started", `${Date.now()}|one-time-code|confirm`));
  await comeBack(page, `/account?${telegramReturn(id, "Sinovchi")}&n=one-time-code`);
  await expect(page.getByText(copy.confirmed)).toBeVisible();
  await signedInAs(page.context(), id, baseURL!, 60);
  await page.route("**/api/account", route => route.request().method() === "GET" ? route.fulfill({ status: 429, json: { error: "busy" } }) : route.fallback());
  await security.getByRole("button", { name: copy.deleteButton }).click();
  await security.getByRole("button", { name: copy.deleteYes }).click();
  await expect(security.getByRole("heading", { name: copy.confirmTitle })).toBeVisible();
  await expect(security.getByText(copy.deleteQuestion)).toHaveCount(0);
  await expect(page.getByText(copy.confirmed)).toHaveCount(0);
  await page.unroute("**/api/account");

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
