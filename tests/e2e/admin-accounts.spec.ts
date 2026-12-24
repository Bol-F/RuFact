import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type BrowserContext } from "@playwright/test";
import { accountsCopy } from "#src/modules/admin/copy/accounts-copy.ts";
import { ACCOUNTS_ADMIN_IDS, openReady, signedInAs, signInWithTelegram, TEST_VISITOR_ID } from "./helpers/admin";

const copy = accountsCopy.uz;
const METHODS = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"] as const;
const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";
const NO_KEY = "A".repeat(43);
const fromSite = (baseURL: string) => ({ origin: baseURL, "sec-fetch-site": "same-origin" });

// A new confirmation closes the panel that was open before, so these tests must not overlap.
test.describe.configure({ mode: "serial" });

const adminId = () => ACCOUNTS_ADMIN_IDS[test.info().project.name.startsWith("mobile") ? "mobile" : "desktop"];

/** The test server keeps its memory between tests, so each test brings people of its own. */
const somebody = () => 500_000_000 + Math.floor(Math.random() * 90_000_000);

/** Somebody who has ticked the box signs in on a phone and opens the chat page. */
async function visitor(browser: Browser, name: string, baseURL: string) {
  const id = somebody();
  const context = await browser.newContext({ baseURL, userAgent: ANDROID });
  await signInWithTelegram(context, id, name, baseURL);
  const answer = await context.request.post("/api/visit", { headers: fromSite(baseURL), data: { page: "/chat", locale: "ru", model: "Galaxy A54" } });
  expect(answer.status()).toBe(200);
  return { id, name, context };
}

/** The person deletes the account a moment after confirming it. */
async function deleteAccount(person: { id: number; context: BrowserContext }, baseURL: string) {
  expect((await person.context.request.post("/api/account", { headers: fromSite(baseURL), data: { action: "delete", id: person.id } })).status()).toBe(200);
}
const stillSignedIn = async (context: BrowserContext) => (await (await context.request.get("/api/account")).json() as { signedIn: boolean }).signedIn;

test("strangers, ordinary accounts and the admin’s old sign-in see nobody’s records", async ({ page, context, browser, baseURL }) => {
  const person = await visitor(browser, "Zulfiya Sinova", baseURL!);
  for (const [who, id, page404, api] of [["signed out", null, 404, 404], ["signed in", TEST_VISITOR_ID, 404, 404], ["admin, not confirmed", adminId(), 200, 401]] as const) {
    if (id) await signedInAs(context, id, baseURL!);
    for (const path of ["/admin", `/admin/accounts/${NO_KEY}`, "/admin/accounts/x"]) {
      const response = await page.goto(path);
      expect(response?.status(), `${who}, ${path}`).toBe(page404);
      const text = await response!.text();
      expect(text, `${who}, ${path}`).not.toMatch(/Zulfiya|admin-people|admin-facts/u);
      if (page404 === 404) expect(text, `${who}, ${path}`).not.toMatch(/Panel bo‘limlari|Boshqaruv paneli|Telegram orqali tasdiqlang/u);
    }
    for (const method of METHODS) {
      const answer = await context.request.fetch("/api/admin/accounts", {
        method, headers: { ...fromSite(baseURL!), "content-type": "application/json" }, data: method === "GET" || method === "HEAD" ? undefined : { action: "end-all", account: NO_KEY },
      });
      expect(answer.status(), `${who}, ${method}`).toBe(api);
      if (api === 404) expect(await answer.text(), `${who}, ${method}`).toBe("");
    }
  }
  expect(await stillSignedIn(person.context)).toBe(true);
  await person.context.close();
});

test("the admin finds a person, sees the visits and signs them out in one browser and then everywhere", async ({ page, context, browser, baseURL }) => {
  const person = await visitor(browser, `Dilnoza ${somebody()}`, baseURL!);
  await signInWithTelegram(context, adminId(), "Sinovchi", baseURL!);
  await page.goto("/admin/holidays");
  await page.getByRole("navigation", { name: copy.sections }).getByRole("link", { name: copy.accounts }).click();
  await expect(page.getByRole("heading", { level: 1, name: copy.accounts })).toBeVisible();

  const people = page.locator(".admin-people li"), search = page.getByRole("searchbox", { name: copy.find });
  await search.fill("nobody at all");
  await expect(page.getByText(copy.noMatch)).toBeVisible();
  await expect(people).toHaveCount(0);
  await search.fill(String(person.id));
  await expect(people).toHaveCount(1);
  await expect(people).toContainText([`ID ${person.id}`]);
  await expect(people).toContainText([copy.free]);
  await people.getByRole("link", { name: person.name }).click();

  await expect(page.getByRole("heading", { level: 1, name: person.name })).toBeVisible();
  // Visits and actions stand in one list, the newest first.
  const activity = page.locator("section", { has: page.locator("#admin-activity") }).locator("li");
  await expect(activity).toHaveCount(2);
  await expect(activity.first()).toContainText("Tashrif: AI chat, RU");
  await expect(activity.first()).toContainText("Galaxy A54, Android, Chrome 143");
  await expect(activity.last()).toContainText("Kirish");
  const cookies = page.locator("section", { has: page.locator("#admin-cookies") });
  for (const name of ["rufact_session", "rufact_agreed", "rufact_visits"]) await expect(cookies).toContainText(name);
  await expect(cookies).not.toContainText("rufact_admin");

  const browsers = page.locator("section", { has: page.locator("#admin-browsers") });
  await expect(browsers.locator("li")).toHaveCount(1);
  expect(await stillSignedIn(person.context)).toBe(true);
  await browsers.locator("li").getByRole("button").click();
  await expect(browsers.getByRole("status")).toContainText(copy.endedOne);
  await expect(page.locator("#admin-browsers")).toBeFocused();
  await expect(browsers).toContainText(copy.noBrowsers);
  expect(await stillSignedIn(person.context)).toBe(false);

  // A sign-in that is in no list ends as well, but only after the question.
  await signedInAs(person.context, person.id, baseURL!);
  expect(await stillSignedIn(person.context)).toBe(true);
  await browsers.getByRole("button", { name: copy.endAll }).click();
  await expect(browsers.getByRole("button", { name: copy.cancel })).toBeFocused();
  await page.keyboard.press("Enter");
  expect(await stillSignedIn(person.context)).toBe(true);
  await browsers.getByRole("button", { name: copy.endAll }).click();
  await browsers.getByRole("button", { name: copy.endAllYes }).click();
  await expect(browsers.getByRole("status")).toContainText(copy.endedAll);
  expect(await stillSignedIn(person.context)).toBe(false);

  await page.getByRole("link", { name: copy.all }).click();
  await expect(page.locator(".admin-log li").first(), "the opening is written down").toContainText(person.name);
  await page.getByRole("navigation", { name: copy.sections }).getByRole("link", { name: copy.holidays }).click();
  await expect(page.locator(".admin-log li").first()).toContainText("Hamma joyda hisobdan chiqarildi");
  await expect(page.locator(".admin-log"), "the log names nobody").not.toContainText(person.name);
  await person.context.close();
});

test("the admin’s own account has no buttons, and a deleted account stays for 30 days or until it is erased", async ({ page, context, browser, baseURL }) => {
  const person = await visitor(browser, `Otabek ${somebody()}`, baseURL!);
  await signInWithTelegram(context, adminId(), "Sinovchi", baseURL!);
  await openReady(page, "/admin");
  const search = page.getByRole("searchbox", { name: copy.find });
  await search.fill(String(adminId()));
  await page.locator(".admin-people li a").click();
  await expect(page.getByText(copy.own)).toBeVisible();
  await expect(page.locator(".admin-account button")).toHaveCount(0);
  await expect(page.locator("section", { has: page.locator("#admin-cookies") })).toContainText("rufact_admin");

  await openReady(page, "/admin");
  await search.fill(String(person.id));
  const address = await page.locator(".admin-people li a").getAttribute("href");
  await openReady(page, address!);
  await expect(page.getByRole("heading", { level: 1, name: person.name })).toBeVisible();
  await deleteAccount(person, baseURL!);
  await page.getByRole("button", { name: copy.endAll }).click();
  await page.getByRole("button", { name: copy.endAllYes }).click();
  await expect(page.locator("#admin-browsers ~ [role=alert]"), "the open page is older than the deletion").toContainText(copy.stale);

  // The list and the page say when the records go. There is nobody left to sign out.
  await openReady(page, "/admin");
  await search.fill(String(person.id));
  await expect(page.locator(".admin-people .admin-note")).toContainText("Hisobini o‘chirgan");
  await page.locator(".admin-people li a").click();
  await expect(page.getByRole("heading", { level: 1, name: person.name })).toBeVisible();
  await expect(page.locator(".admin-note")).toContainText("Yozuvlar yo‘qoladi");
  await expect(page.locator("section", { has: page.locator("#admin-activity") }).locator("li")).toHaveCount(2);
  await expect(page.locator("#admin-checks, #admin-chats"), "saved texts are gone at once").toHaveCount(0);
  await expect(page.getByRole("button", { name: copy.endAll })).toHaveCount(0);
  await page.getByRole("button", { name: copy.erase }).click();
  await expect(page.getByRole("button", { name: copy.cancel })).toBeFocused();
  await page.getByRole("button", { name: copy.cancel }).click();
  await expect(page.getByRole("button", { name: copy.erase })).toBeFocused();
  await page.getByRole("button", { name: copy.erase }).click();
  await page.getByRole("button", { name: copy.eraseYes }).click();
  await expect(page).toHaveURL(/\/admin$/u);
  await openReady(page, address!);
  await expect(page.getByRole("heading", { level: 1, name: copy.missing })).toBeVisible();
  await expect(page.locator("body")).not.toContainText(person.name);
  await openReady(page, "/admin");
  await expect(page.locator(".admin-log li").first(), "the line stays, without a name").toContainText(copy.notListed);
  await person.context.close();
});

test("a failure is shown and nothing changes on the page", async ({ page, context, browser, baseURL }) => {
  const person = await visitor(browser, `Kamola ${somebody()}`, baseURL!);
  await signInWithTelegram(context, adminId(), "Sinovchi", baseURL!);
  await openReady(page, "/admin");
  await page.getByRole("searchbox", { name: copy.find }).fill(String(person.id));
  await page.locator(".admin-people li a").click();
  const browsers = page.locator("section", { has: page.locator("#admin-browsers") });
  for (const [answer, words] of [
    [{ status: 503, json: { error: "unavailable" } }, "Ma’lumotlar bazasi javob bermayapti"],
    [{ status: 401, json: { error: "confirm" } }, "Telegram orqali qayta tasdiqlang"],
    [{ status: 404, body: "" }, "Hisob sahifasida qayta kiring"],
    [null, copy.failed],
  ] as const) {
    await page.route("**/api/admin/accounts", route => answer ? route.fulfill(answer) : route.abort());
    await browsers.locator("li").getByRole("button").click();
    await expect(browsers.getByRole("alert")).toContainText(words);
    await expect(browsers.locator("li")).toHaveCount(1);
  }
  expect(await stillSignedIn(person.context)).toBe(true);
  await person.context.close();
});

test("both pages pass automated accessibility checks in every language and both themes", async ({ page, context, browser, baseURL }) => {
  const person = await visitor(browser, `Abdurahmon ${"uzun".repeat(12)}`, baseURL!);
  await signInWithTelegram(context, adminId(), "Sinovchi", baseURL!);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openReady(page, "/admin");
  await page.getByRole("searchbox", { name: copy.find }).fill(String(person.id));
  const address = await page.locator(".admin-people li a").getAttribute("href");
  for (const [locale, theme] of [["uz", "light"], ["ru", "dark"], ["en", "light"]] as const) {
    await page.addInitScript(([language, colours]) => {
      localStorage.setItem("rufact.locale.v1", language);
      localStorage.setItem("rufact.preferences.v1", JSON.stringify({ version: 1, font: "original", textSize: "normal", theme: colours, topic: "general" }));
    }, [locale, theme] as const);
    for (const [path, heading] of [["/admin", accountsCopy[locale].accounts], [address!, accountsCopy[locale].cookies]] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0].target.join(" ")}`), `${path}, ${locale}, ${theme}`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${path}, ${locale}`).toBe(true);
    }
  }
  await person.context.close();
});

for (const way of ["through a link of the site", "by typing an address", "without leaving the page"] as const) {
  test(`after signing out, going back shows nobody’s records: left ${way}`, async ({ page, context, browser, baseURL }) => {
    const person = await visitor(browser, `Malika ${somebody()}`, baseURL!);
    await signInWithTelegram(context, adminId(), "Sinovchi", baseURL!);
    await openReady(page, "/admin");
    await page.getByRole("searchbox", { name: copy.find }).fill(String(person.id));
    await page.locator(".admin-people li a").click();
    await expect(page.getByRole("heading", { level: 1, name: person.name })).toBeVisible();
    if (way === "by typing an address") await page.goto("/model");
    if (way === "through a link of the site") {
      // The same document stays open, so Next still has the person's page in its memory.
      await page.evaluate(() => { document.documentElement.dataset.sameDocument = "yes"; });
      await page.locator("footer").getByRole("link", { name: "API", exact: true }).click();
      await expect(page).toHaveURL(/\/api-docs$/u);
      await expect(page.locator("html")).toHaveAttribute("data-same-document", "yes");
    }
    expect((await context.request.post("/api/auth/logout", { headers: fromSite(baseURL!) })).ok()).toBe(true);
    // Playwright switches off the browser's memory of whole pages, so its event has to be made here.
    if (way === "without leaving the page") await expect(async () => {
      await page.evaluate(() => { window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })); });
      await expect(page.locator("body")).not.toContainText(person.name, { timeout: 1_000 });
    }).toPass();
    else await page.goBack();
    await expect(page).toHaveURL(/\/admin\/accounts\//u);
    await expect(page.locator(".admin-facts")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText(person.name);
    await person.context.close();
  });
}
