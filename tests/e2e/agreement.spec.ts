import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { plansCopy } from "#src/modules/billing/copy/plans-copy.ts";
import { FREE_LIMITS, PLAN_IDS, PLANS } from "#src/modules/billing/domain/plans.ts";
import { agreementCopy } from "#src/modules/privacy/copy/agreement-copy.ts";
import { openReady, signedInHere, telegramReturn, untilQuiet } from "./helpers/admin";
import { AGREED, NOBODY_ASKED } from "./helpers/agreement";

test.use({ storageState: NOBODY_ASKED });

const copy = agreementCopy.uz;
const TEXT = "Toshkent O‘zbekistonning poytaxti hisoblanadi.";
const box = (page: Page) => page.getByRole("checkbox", { name: /Maxfiylik siyosatiga/u });
const problem = (page: Page, words: string) => page.locator(".agreement-problem").filter({ hasText: words });
const agreedCookie = async (page: Page) => (await page.context().cookies()).find(({ name }) => name === "rufact_agreed")?.value;

/** Everything the page asks the site for, except the tick itself. */
function requestsOf(page: Page) {
  const paths: string[] = [];
  page.on("request", request => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/") && pathname !== "/api/agreement") paths.push(pathname);
  });
  return paths;
}

test("the site checks nothing before the tick, keeps the text, and goes on after it", async ({ page }) => {
  const asked = requestsOf(page), texts: string[] = [];
  await page.route("**/api/analyze", route => { texts.push(route.request().postDataJSON().text); return route.fulfill({ status: 503, json: { error: "stand-in" } }); });
  await openReady(page, "/");
  await expect(page.getByText(copy.what)).toBeVisible();
  await page.locator("#analysis-text").fill(TEXT);
  await page.getByRole("button", { name: "Matnni tekshirish" }).click();
  await expect(problem(page, copy.needed)).toBeVisible();
  await expect(box(page)).toBeFocused();
  await expect(page.locator("#analysis-text")).toHaveValue(TEXT);
  expect(asked).toEqual([]);

  // The keyboard is enough: the space bar ticks the box, and the focus goes on to the button.
  await page.keyboard.press("Space");
  await expect(page.locator(".agreement")).toHaveCount(0);
  expect(await agreedCookie(page)).toBe("2");
  await expect(page.locator("#analysis-text")).toHaveValue(TEXT);
  await page.getByRole("button", { name: "Matnni tekshirish" }).click();
  await expect.poll(() => texts).toEqual([TEXT]);

  await page.reload();
  await expect(page.locator(".agreement")).toHaveCount(0);
});

test("a file chosen before the tick is read after it", async ({ page }) => {
  const asked = requestsOf(page);
  await page.route("**/api/extract", route => route.fulfill({ json: { text: TEXT, fileName: "xabar.txt", format: "text", originalCharacters: TEXT.length, truncated: false } }));
  await openReady(page, "/");
  await page.locator('input[type="file"]').setInputFiles({ name: "xabar.txt", mimeType: "text/plain", buffer: Buffer.from(TEXT) });
  await expect(problem(page, copy.needed)).toBeVisible();
  expect(asked).toEqual([]);
  await box(page).click();
  await expect(page.locator("#analysis-text")).toHaveValue(TEXT);
  expect(asked).toEqual(["/api/extract"]);
});

test("the chat waits for the tick and keeps the question", async ({ page }) => {
  const asked = requestsOf(page);
  await page.route("**/api/chat", route => route.fulfill({ json: { status: "complete", text: "Javob shu yerda.", sources: [] } }));
  await openReady(page, "/chat");
  const question = page.getByRole("textbox", { name: "Yordamchi uchun savol" });
  await question.fill("Matnni qanday tekshiraman?");
  // On a phone the Enter key makes a new line, so the button sends.
  const send = page.locator('.chat-composer button[type="submit"]');
  await send.click();
  await expect(problem(page, copy.needed)).toBeVisible();
  await expect(question).toHaveValue("Matnni qanday tekshiraman?");
  expect(asked).toEqual([]);
  await box(page).click();
  await expect(question).toBeFocused();
  await send.click();
  await expect(page.getByText("Javob shu yerda.")).toBeVisible();
  expect(asked).toEqual(["/api/chat"]);
});

test("a plan is bought only after the tick", async ({ page }) => {
  const bought: unknown[] = [];
  await page.route("**/api/plan", route => {
    if (route.request().method() === "POST") { bought.push(route.request().postDataJSON()); return route.fulfill({ json: { url: `https://t.me/$${"a".repeat(20)}` } }); }
    return route.fulfill({ json: { enabled: true, durationDays: 30, free: FREE_LIMITS, plans: PLAN_IDS.map(id => ({ id, ...PLANS[id] })), signedIn: true, current: null, limits: FREE_LIMITS } });
  });
  await openReady(page, "/plans");
  const buy = page.locator(".plans-buy").first();
  await buy.click();
  await expect(problem(page, copy.needed)).toBeVisible();
  expect(bought).toEqual([]);
  await box(page).click();
  await expect(buy).toBeFocused();
  await buy.click();
  await expect.poll(() => bought.length).toBe(1);
  await expect(page.getByText(plansCopy.uz.errorGeneric)).toHaveCount(0);
});

test("the server itself refuses everything without the tick, whatever the page does", async ({ request, baseURL }) => {
  const headers = { origin: baseURL!, "sec-fetch-site": "same-origin" };
  for (const cookie of ["", "rufact_agreed=1", "rufact_agreed=", "rufact_agreed=22", "xrufact_agreed=2"]) {
    for (const [path, data] of [["analyze", { text: TEXT }], ["chat", { messages: [{ role: "user", content: "Salom" }], locale: "uz" }], ["extract", {}], ["plan", { plan: "plus", locale: "uz" }]] as const) {
      const answer = await request.post(`/api/${path}`, { headers: { ...headers, cookie }, data });
      expect([path, cookie, answer.status(), await answer.json()]).toEqual([path, cookie, 428, { error: "agree" }]);
    }
  }
  expect((await request.post("/api/analyze", { headers: { origin: "https://elsewhere.example", cookie: "rufact_agreed=2" }, data: { text: TEXT } })).status(), "the tick opens nothing for other sites").toBe(403);
});

test("when the policy changes while the page is open, the box comes back and nothing is lost", async ({ page, context }) => {
  await context.addCookies(AGREED.cookies);
  await openReady(page, "/");
  await expect(page.locator(".agreement")).toHaveCount(0);
  await page.route("**/api/analyze", route => route.fulfill({ status: 428, json: { error: "agree" } }));
  await page.locator("#analysis-text").fill(TEXT);
  await page.getByRole("button", { name: "Matnni tekshirish" }).click();
  await expect(problem(page, copy.needed)).toBeVisible();
  await expect(page.locator("#analysis-text")).toHaveValue(TEXT);
  await expect(page.locator(".analysis-result [data-error-kind]")).toHaveCount(0);
  // The page is older than the policy that it links to.
  await page.route("**/api/agreement", route => route.fulfill({ status: 409, json: { error: "notice" } }));
  await box(page).click();
  await expect(problem(page, copy.problems.notice)).toBeVisible();
  await page.unroute("**/api/agreement");
  await box(page).click();
  await expect(page.locator(".agreement")).toHaveCount(0);
});

test("a browser that keeps no cookies is told so", async ({ page }) => {
  await openReady(page, "/");
  await page.route("**/api/agreement", route => route.fulfill({ json: { ok: true, saving: null } }));
  await box(page).click();
  await expect(problem(page, copy.problems.cookies)).toBeVisible();
  await expect(box(page)).not.toBeChecked();
});

test("a tick in one tab counts in the others, and an older agreement does not count", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "rufact_agreed", value: "1", url: baseURL! }]);
  await openReady(page, "/");
  await expect(box(page)).toBeVisible();
  const other = await context.newPage();
  await openReady(other, "/chat");
  await other.getByRole("checkbox").click();
  await expect(other.locator(".agreement")).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".agreement")).toHaveCount(0);
  await other.close();
});

test("a browser that has agreed never sees the box, not even before the page runs", async ({ browser, baseURL }) => {
  // The scripts of the page never arrive, so only the line in its head can hide the box.
  for (const [storageState, shown] of [[AGREED, false], [NOBODY_ASKED, true]] as const) {
    const context = await browser.newContext({ baseURL, storageState });
    const page = await context.newPage();
    await page.route("**/_next/static/**/*.js*", route => route.abort());
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".agreement")).toHaveCount(1);
    await expect(page.locator(".agreement")).toBeVisible({ visible: shown });
    await context.close();
  }
});

test("signing in asks first, and whoever only wants their data does not have to agree", async ({ page, baseURL }) => {
  const id = 610_000_000 + Math.floor(Math.random() * 9_000_000);
  await page.route("**/api/history", async route => {
    const here = await signedInHere(page.context());
    return route.fulfill({ json: { available: true, signedIn: here !== null, ...(here !== null && { id: here }), saving: "agree", checks: [], chats: [] } });
  });
  // The person comes back from Telegram in the browser where it began. Without the tick nothing happens by itself.
  await page.goto("/account");
  await expect(box(page)).toBeVisible();
  await page.evaluate(() => localStorage.setItem("rufact.signin-started", `${Date.now()}|one-time-code|`));
  await untilQuiet(page, () => page.goto(`/account?${telegramReturn(id, "Sinovchi")}&n=one-time-code`));
  await page.getByRole("button", { name: "Sinovchi sifatida kirish" }).click();
  await expect(problem(page, copy.needed)).toBeVisible();
  expect(await signedInHere(page.context())).toBeNull();
  await page.getByRole("button", { name: "Faqat ma’lumotlarimni o‘chirish" }).click();
  await expect(page.locator("#account-security")).toBeVisible();
  expect(await signedInHere(page.context())).toBe(id);
  expect(await agreedCookie(page)).toBeUndefined();
  expect((await page.context().request.get("/api/account").then(answer => answer.json())).account, "nothing is stored").toBeNull();

  // With the tick the way back signs in by itself, and the account starts at once.
  expect((await page.context().request.post("/api/auth/logout", { headers: { origin: baseURL!, "sec-fetch-site": "same-origin" } })).ok()).toBe(true);
  await page.evaluate(() => localStorage.setItem("rufact.signin-started", `${Date.now()}|one-time-code|`));
  await untilQuiet(page, () => page.goto(`/account?${telegramReturn(id, "Sinovchi")}&n=one-time-code`));
  await untilQuiet(page, () => box(page).first().click());
  expect(await signedInHere(page.context())).toBe(id);
  const seen = await page.context().request.get("/api/account").then(answer => answer.json());
  expect([seen.id, seen.account.current]).toEqual([id, true]);
});

test("a tick made before the way to Telegram speaks for the account, an older one in this browser does not", async ({ page, context, baseURL }) => {
  await context.route("https://t.me/**", route => route.fulfill({ body: "Telegram" }));
  await page.route("**/api/history", async route => {
    const here = await signedInHere(context);
    return route.fulfill({ json: { available: true, signedIn: here !== null, ...(here !== null && { id: here }), saving: "agree", checks: [], chats: [] } });
  });
  const start = async () => {
    const [telegram] = await Promise.all([page.waitForEvent("popup"), page.getByRole("link", { name: "Telegram ilovasida kirish" }).click()]);
    const code = new URL(telegram.url()).searchParams.get("start")!.replace("login_", "");
    await telegram.close();
    return code;
  };
  const accountHere = async () => (await context.request.get("/api/account").then(answer => answer.json())).account;

  // Somebody ticked the box here earlier, perhaps somebody else. The sign-in goes through, and the account is asked by itself.
  const [first, second] = [610_000_000, 620_000_000].map(from => from + Math.floor(Math.random() * 9_000_000));
  await context.addCookies(AGREED.cookies);
  await openReady(page, "/account");
  await expect(box(page)).toHaveCount(0);
  await untilQuiet(page, async () => { await page.goto(`/account?${telegramReturn(first, "Birinchi")}&n=${await start()}`); });
  expect(await signedInHere(context)).toBe(first);
  await expect(box(page)).toBeVisible();
  expect([await agreedCookie(page), await accountHere()]).toEqual([undefined, null]);
  await untilQuiet(page, () => box(page).click());
  await expect(box(page)).toHaveCount(0);
  expect((await accountHere()).current).toBe(true);

  // Ticked next to the button: one tick is enough.
  expect((await context.request.post("/api/auth/logout", { headers: { origin: baseURL!, "sec-fetch-site": "same-origin" } })).ok()).toBe(true);
  await openReady(page, "/account");
  await box(page).click();
  await expect(page.getByRole("link", { name: "Telegram ilovasida kirish" })).toBeFocused();
  await untilQuiet(page, async () => { await page.goto(`/account?${telegramReturn(second, "Ikkinchi")}&n=${await start()}`); });
  expect(await signedInHere(context)).toBe(second);
  await expect(box(page)).toHaveCount(0);
  expect((await context.request.get("/api/account").then(answer => answer.json())).id).toBe(second);
  expect((await accountHere()).current).toBe(true);

  // Ticked, but on a page that somebody left open: whoever comes later answers for themselves.
  expect((await context.request.post("/api/auth/logout", { headers: { origin: baseURL!, "sec-fetch-site": "same-origin" } })).ok()).toBe(true);
  await openReady(page, "/account");
  await box(page).click();
  await expect(page.getByRole("link", { name: "Telegram ilovasida kirish" })).toBeFocused();
  const mark = () => page.evaluate(() => localStorage.getItem("rufact.signin-started")!.split("|").at(-1));
  await start();
  expect(await mark()).toBe("ticked");
  await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 11 * 60_000; });
  await start();
  expect(await mark()).toBe("");
});

test("a sign-in that began somewhere else says whose account it opens", async ({ page, context }) => {
  await context.addCookies(AGREED.cookies);
  await page.route("**/api/history", route => route.fulfill({ json: { available: true, signedIn: false, saving: "agree", checks: [], chats: [] } }));
  await openReady(page, `/account?${telegramReturn(612_345_678, "Notanish")}&n=somebody-else`);
  await expect(page.getByRole("button", { name: "Notanish sifatida kirish" })).toBeVisible();
  await expect(page.getByText("ID 612345678")).toBeVisible();
  expect(await signedInHere(context)).toBeNull();
});

test("somebody who has not signed in can take the agreement back too", async ({ page, context }) => {
  await page.goto("/privacy");
  await expect(page.getByRole("button", { name: copy.takeBack.button }), "nothing to take back yet").toHaveCount(0);
  await context.addCookies(AGREED.cookies);
  await openReady(page, "/privacy");
  await page.getByRole("button", { name: copy.takeBack.button }).click();
  await page.getByRole("button", { name: copy.takeBack.yes }).click();
  await expect(page.getByText(copy.takeBack.done)).toBeVisible();
  expect(await agreedCookie(page)).toBeUndefined();
  await openReady(page, "/");
  await expect(box(page)).toBeVisible();
});

test("the box is readable in every language, both themes and on a narrow phone", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const [locale, theme] of [["uz", "light"], ["ru", "dark"], ["en", "dark"]] as const) {
    await page.addInitScript(([language, colours]) => {
      localStorage.setItem("rufact.locale.v1", language);
      localStorage.setItem("rufact.preferences.v1", JSON.stringify({ version: 1, font: "original", textSize: "large", theme: colours, topic: "general" }));
    }, [locale, theme] as const);
    for (const [path, width] of [["/", 320], ["/chat", 360], ["/account", 360]] as const) {
      await page.setViewportSize({ width, height: 800 });
      if (path === "/account") await page.route("**/api/history", route => route.fulfill({ json: { available: true, signedIn: false, saving: "agree", checks: [], chats: [] } }));
      await openReady(page, path);
      const tick = page.getByRole("checkbox");
      await expect(tick).toHaveAccessibleName(`${agreementCopy[locale].label.join("").trim()} ${agreementCopy[locale].newTab}`.replace(/(siyosatiga) roziman (.+)/u, "$1 $2 roziman"));
      await expect(page.getByText(agreementCopy[locale].what)).toBeVisible();
      if (path !== "/account") {
        await page.getByRole("textbox").first().fill(TEXT);
        await page.locator('.chat-composer button[type="submit"], .analyzer-submit').click();
        await expect(problem(page, agreementCopy[locale].needed)).toBeVisible();
      }
      const { violations } = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0].target.join(" ")}`), `${path}, ${locale}, ${theme}`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${path}, ${locale}`).toBe(true);
    }
  }
});
