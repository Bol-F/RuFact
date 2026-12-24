import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Cookie } from "@playwright/test";
import { holdSignIn, mockAccount, openReady, signedInAs, telegramReturn, TEST_ADMIN_ID, TEST_VISITOR_ID, untilQuiet } from "./helpers/admin";
import { day } from "./helpers/holidays";
import { HOLIDAY_CALENDAR } from "../../src/modules/holidays/domain/calendar-days.ts";

// The panel says these things and nothing else on the site does.
const PANEL_WORDS = /Boshqaruv paneli|Панель управления|Admin panel|Panel bo‘limlari|Bayram qo‘shish|Telegram orqali tasdiqlang/u;
const METHODS = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"] as const;
const NAMES = { uz: "Sinov kuni", ru: "Пробный день", en: "Trial day" };

// The admin confirms once for all of these tests, because a new confirmation closes the panel that was open before.
test.describe.configure({ mode: "serial" });
let adminCookies: Cookie[] = [];

test("a stranger and an ordinary account get “not found” from the panel and from every method of its API", async ({ page, context, baseURL }) => {
  for (const visitor of ["signed out", "signed in"]) {
    if (visitor === "signed in") await signedInAs(context, TEST_VISITOR_ID, baseURL!);
    for (const path of ["/admin", "/admin/holidays"]) {
      const response = await page.goto(path);
      expect(response?.status(), `${visitor}, ${path}`).toBe(404);
      expect(await response!.text(), `${visitor}, ${path}`).not.toMatch(PANEL_WORDS);
      await expect(page.locator("body")).not.toContainText(PANEL_WORDS);
      await expect(page).not.toHaveTitle(/Admin/u);
    }
    for (const method of METHODS) {
      const answer = await context.request.fetch("/api/admin/holidays", {
        method, headers: { origin: baseURL!, "sec-fetch-site": "same-origin", "content-type": "application/json" },
        data: method === "GET" || method === "HEAD" ? undefined : { action: "save", holiday: { names: NAMES, decoration: "snow", from: day(0), to: day(1), on: true } },
      });
      expect(answer.status(), `${visitor}, ${method}`).toBe(404);
      expect(await answer.text(), `${visitor}, ${method}`).toBe("");
    }
  }
  await mockAccount(page, TEST_VISITOR_ID, false);
  await page.goto("/account");
  await expect(page.locator("#account-settings")).toBeVisible();
  await expect(page.locator('a[href="/admin"]')).toHaveCount(0);
});

test("the admin’s old sign-in is not enough; a fresh one through Telegram opens the panel", async ({ page, context, baseURL }) => {
  await signedInAs(context, TEST_ADMIN_ID, baseURL!);
  for (const path of ["/admin", "/admin/holidays"]) {
    const gate = await page.goto(path);
    expect(gate?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: "Telegram orqali tasdiqlang" })).toBeVisible();
    await expect(page.locator(".admin-list, .admin-form, .admin-people")).toHaveCount(0);
  }
  expect((await context.request.post("/api/admin/holidays", {
    headers: { origin: baseURL!, "sec-fetch-site": "same-origin" }, data: { action: "remove", id: "holiday-1" },
  })).status()).toBe(401);

  // Data signed for somebody else must not switch the account that is signed in.
  await mockAccount(page, TEST_ADMIN_ID, true);
  await page.goto(`/account?${telegramReturn(TEST_VISITOR_ID, "Somebody")}`);
  await expect(page.getByRole("link", { name: "Panelni ochish" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Somebody/u })).toHaveCount(0);
  await expect(page).toHaveURL(/\/account$/u);

  // In a browser that has not agreed the box comes first, as for everybody.
  await context.clearCookies({ name: "rufact_agreed" });
  await page.goto(`/account?${telegramReturn(TEST_ADMIN_ID, "Sinovchi")}`);
  await page.locator("section", { has: page.locator("#account-admin") }).getByRole("checkbox").click();
  await page.getByRole("button", { name: "Sinovchi sifatida kirish" }).click();
  await expect(page).toHaveURL(/\/admin$/u);
  await expect(page.getByRole("heading", { name: "Hisoblar" })).toBeVisible();
  await page.getByRole("link", { name: "Bayramlar" }).click();
  await expect(page).toHaveURL(/\/admin\/holidays$/u);
  await expect(page.getByRole("heading", { name: "Bayram qo‘shish" })).toBeVisible();

  adminCookies = await context.cookies();
  const cookie = adminCookies.find(({ name }) => name === "rufact_admin");
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Strict" });
  expect(cookie!.expires * 1000 - Date.now()).toBeLessThanOrEqual(12 * 60 * 60 * 1000);
});

test("the admin adds, previews, changes, switches off and deletes a holiday, and visitors see it only when it is on", async ({ page, context }) => {
  await context.addCookies(adminCookies);
  await openReady(page, "/admin/holidays");
  const list = page.locator(".admin-list"), form = page.locator(".admin-form"), editor = page.locator(".admin-editor > summary");
  const published = async () => ((await (await context.request.get("/holidays.json")).json()) as { holidays: { names: typeof NAMES; to: string }[] }).holidays.filter(({ names }) => names.uz === NAMES.uz);
  const item = list.getByRole("listitem").filter({ hasText: NAMES.uz });

  // An attempt that failed halfway may have left its holiday behind.
  for (let left = await item.count(); left > 0; left -= 1) {
    await item.first().getByRole("button", { name: /^O‘chirish/u }).click();
    await item.first().getByRole("button", { name: "Ha, o‘chirilsin" }).click();
    await expect(item).toHaveCount(left - 1);
  }

  // The form is folded until it is needed. Everything wrong is named at its field, and the cursor goes to the first one.
  await expect(form).toBeHidden();
  await editor.click();
  await form.getByRole("button", { name: "Saqlash" }).click();
  await expect(form.getByText("Bezakni tanlang.")).toBeVisible();
  await expect(form.getByText("Nomini yozing.")).toHaveCount(3);
  await expect(form.getByText("Sanani tanlang.")).toHaveCount(2);
  await expect(form.getByRole("radio", { name: "Qor va chiroqlar" })).toBeFocused();

  await form.getByRole("radio", { name: "Qizil ajdar" }).check();
  await expect(form.getByLabel("English")).toHaveValue("Chinese New Year");
  await form.getByRole("button", { name: "Ko‘rib chiqish" }).click();
  await expect(page.locator('.holiday[data-decoration="dragon"]')).toHaveCount(1);
  const bar = page.locator(".holiday-preview");
  await bar.getByRole("link", { name: "Bosh sahifada ko‘rish" }).click();
  await expect(page).toHaveURL(/\/$/u);
  await expect(page.locator('.holiday[data-decoration="dragon"]')).toHaveCount(1);
  expect(await published(), "a preview is not published").toEqual([]);
  await bar.getByRole("link", { name: "Panelga qaytish" }).click();
  await expect(form.getByRole("radio", { name: "Qizil ajdar" }), "looking at the preview loses nothing").toBeChecked();
  await expect(form.getByLabel("English")).toHaveValue("Chinese New Year");
  await bar.getByRole("button", { name: "To‘xtatish" }).click();
  await expect(page.locator(".holiday, .holiday-preview")).toHaveCount(0);

  await form.getByRole("radio", { name: "Qor va chiroqlar" }).check();
  await form.getByLabel("O‘zbekcha").fill(NAMES.uz);
  await form.getByLabel("Русский").fill(NAMES.ru);
  await form.getByLabel("English").fill(NAMES.en);
  await form.getByLabel("Birinchi kun").fill(day(0));
  await form.getByLabel("Oxirgi kun").fill(day(-3));
  await form.getByRole("button", { name: "Saqlash" }).click();
  await expect(form.getByText("Oxirgi kun birinchi kundan oldin bo‘lmasin.")).toBeVisible();
  await form.getByLabel("Oxirgi kun").fill(day(2));
  await form.getByRole("button", { name: "Saqlash" }).click();
  await expect(item).toContainText("Hozir saytda");
  // On a phone the form is far below the list, so the page goes to the answer.
  await expect(list.getByRole("status")).toContainText("Saqlandi");
  await expect(list.getByRole("status")).toBeInViewport();
  await expect(list.getByRole("heading", { name: "Bayramlar" })).toBeFocused();
  expect((await published()).map(({ to }) => to)).toEqual([day(2)]);
  await expect(form.getByLabel("English"), "ready for the next holiday").toHaveValue("");

  // The admin follows the site's own links to look at it. Nothing is loaded afresh on the way, and it shows all the same.
  await page.evaluate(() => Object.assign(window, { samePage: true }));
  const lookAtSite = async (decorations: number) => {
    await page.locator('.site-header a[href="/"]').first().click();
    await expect(page.locator("#analysis-text")).toBeVisible();
    await expect(page.locator('.holiday[data-decoration="snow"]')).toHaveCount(decorations);
    await page.goBack();
    await expect(item, "the list is up to date after going back").toContainText(decorations ? "Hozir saytda" : "Yoqilmagan");
    expect(await page.evaluate(() => "samePage" in window)).toBe(true);
  };
  await lookAtSite(1);

  await item.getByRole("button", { name: `O‘zgartirish: ${NAMES.uz}` }).click();
  await form.getByRole("button", { name: "Bekor qilish" }).click();
  await expect(editor).toHaveText("Bayram qo‘shish");
  await expect(editor).toBeFocused();
  await item.getByRole("button", { name: `O‘zgartirish: ${NAMES.uz}` }).click();
  await expect(editor).toHaveText("Bayramni o‘zgartirish");
  await expect(editor).toBeFocused();
  await form.getByLabel("Oxirgi kun").fill(day(5));
  await form.getByRole("button", { name: "Saqlash" }).click();
  await expect(page.getByRole("heading", { name: "Bayram qo‘shish" })).toBeVisible();
  expect((await published()).map(({ to }) => to)).toEqual([day(5)]);

  await item.getByRole("switch").press("Space");
  await expect(item).toContainText("Yoqilmagan");
  await expect(item.getByRole("switch")).toBeFocused();
  expect(await published(), "switched off").toEqual([]);
  await lookAtSite(0);
  await item.getByRole("switch").click();
  await expect(item).toContainText("Hozir saytda");

  await item.getByRole("button", { name: `O‘chirish: ${NAMES.uz}` }).click();
  await expect(item.getByRole("button", { name: "Bekor qilish" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(item.getByRole("button", { name: `O‘chirish: ${NAMES.uz}` })).toBeFocused();
  await page.keyboard.press("Enter");
  await item.getByRole("button", { name: "Ha, o‘chirilsin" }).click();
  await expect(item).toHaveCount(0);
  expect(await published(), "deleted").toEqual([]);
  await expect(page.locator(".admin-log")).toContainText(`O‘chirildi: ${NAMES.uz}`);
});

test("holidays of the calendar are there by themselves, and can be switched off and moved but not deleted", async ({ page, context }) => {
  await context.addCookies(adminCookies);
  await openReady(page, "/admin/holidays");
  const list = page.locator(".admin-list"), form = page.locator(".admin-form"), editor = page.locator(".admin-editor > summary");
  await expect(list.getByRole("heading", { level: 3 })).toHaveCount(HOLIDAY_CALENDAR.length);
  const hayit = list.getByRole("listitem").filter({ hasText: "Qurbon hayiti" });
  await expect(hayit.getByRole("button", { name: /^O‘chirish/u })).toHaveCount(0);
  if (!await hayit.getByRole("switch").isChecked()) await hayit.getByRole("switch").click();
  await expect(hayit).toContainText("Taxminiy sana");
  const usual = await hayit.locator("p").first().textContent();

  await hayit.getByRole("button", { name: "Kunlarini o‘zgartirish: Qurbon hayiti" }).click();
  await expect(editor).toHaveText("Kunlarini o‘zgartirish: Qurbon hayiti");
  await expect(form.getByRole("radio")).toHaveCount(0);
  const first = await form.getByLabel("Birinchi kun").inputValue(), last = await form.getByLabel("Oxirgi kun").inputValue();
  const later = (value: string, days: number) => new Date(Date.parse(value) + days * 86_400_000).toISOString().slice(0, 10);
  await form.getByLabel("Birinchi kun").fill(later(first, 100));
  await form.getByRole("button", { name: "Saqlash" }).click();
  await expect(form.getByText("Sana odatdagidan 45 kundan ortiq uzoqlashmasin.")).toBeVisible();
  await expect(form.getByLabel("Birinchi kun")).toBeFocused();
  await form.getByLabel("Birinchi kun").fill(later(first, 1));
  await form.getByLabel("Oxirgi kun").fill(later(last, 1));
  await form.getByRole("button", { name: "Saqlash" }).click();
  await expect(hayit).toContainText("Kunlarini siz o‘zgartirgansiz.");
  await expect(hayit.locator("p").first()).not.toHaveText(usual!);
  await expect(form).toBeHidden();

  await hayit.getByRole("button", { name: /^Kunlarini/u }).click();
  await expect(form.getByLabel("Birinchi kun")).toHaveValue(later(first, 1));
  await form.getByRole("button", { name: "Odatdagi kunlar" }).click();
  await expect(hayit.locator("p").first()).toHaveText(usual!);
  await hayit.getByRole("switch").click();
  await expect(hayit).toContainText("Yoqilmagan");
});

test("a change that failed says so in view, and keeps what was typed", async ({ page, context }) => {
  await context.addCookies(adminCookies);
  await openReady(page, "/admin/holidays");
  const list = page.locator(".admin-list"), form = page.locator(".admin-form"), editor = page.locator(".admin-editor > summary");
  await editor.click();
  await form.getByRole("radio", { name: "Hilol va yulduzlar" }).check();
  await form.getByLabel("English").fill(NAMES.en);
  await form.getByLabel("Birinchi kun").fill(day(0));
  await form.getByLabel("Oxirgi kun").fill(day(1));
  for (const [answer, words] of [
    [{ status: 503, json: { error: "unavailable" } }, "Ma’lumotlar bazasi javob bermayapti"],
    [{ status: 401, json: { error: "confirm" } }, "Telegram orqali qayta tasdiqlang"],
    [{ status: 404, body: "" }, "Hisob sahifasida qayta kiring"],
    [null, "Saqlanmadi"],
  ] as const) {
    await page.route("**/api/admin/holidays", route => answer ? route.fulfill(answer) : route.abort());
    await form.getByRole("button", { name: "Saqlash" }).click();
    await expect(list.getByRole("alert")).toContainText(words);
    await expect(list.getByRole("alert")).toBeInViewport();
  }
  await expect(form.getByRole("radio", { name: "Hilol va yulduzlar" })).toBeChecked();
  await expect(form.getByLabel("English")).toHaveValue(NAMES.en);
  await expect(form.getByLabel("Oxirgi kun")).toHaveValue(day(1));
});

test("the form does not undo a switch pressed in the list, and a slow save does not empty another form", async ({ page, context }) => {
  await context.addCookies(adminCookies);
  // These answers stand in for the server's, so that one can be late and nothing is left behind.
  const planned = (id: string, name: string) => ({ id, names: { uz: name, ru: name, en: name }, decoration: "snow", from: day(3), to: day(4), on: true });
  let stored = [planned("holiday-1", "Birinchi"), planned("holiday-2", "Ikkinchi")];
  let late = Promise.resolve();
  await page.route("**/api/admin/holidays", async route => {
    const change = route.request().postDataJSON();
    stored = stored.map(holiday => holiday.id !== change.id ? holiday : change.action === "switch" ? { ...holiday, on: change.on } : { ...holiday, ...change.holiday });
    await late;
    await route.fulfill({ json: { holidays: stored, log: [] } });
  });
  await openReady(page, "/admin/holidays");
  const list = page.locator(".admin-list"), form = page.locator(".admin-form"), editor = page.locator(".admin-editor > summary");
  const item = (name: string) => list.getByRole("listitem").filter({ hasText: name });
  await editor.click();
  await form.getByRole("radio", { name: "Qor va chiroqlar" }).check();
  await form.getByLabel("Birinchi kun").fill(day(3));
  await form.getByLabel("Oxirgi kun").fill(day(4));
  await form.getByRole("button", { name: "Saqlash" }).click();

  let answer = () => {};
  const answerLate = () => { late = new Promise(resolve => { answer = resolve; }); };
  await item("Birinchi").getByRole("button", { name: /^O‘zgartirish/u }).click();
  answerLate();
  await item("Birinchi").getByRole("switch").click();
  await form.getByLabel("English").fill("Renamed");
  answer();
  await expect(item("Birinchi")).toContainText("Yoqilmagan");
  await expect(form.getByRole("switch")).not.toBeChecked();
  await expect(form.getByLabel("English"), "typed words stay").toHaveValue("Renamed");
  await expect(form.getByLabel("English"), "typing goes on").toBeFocused();

  answerLate();
  await form.getByRole("button", { name: "Saqlash" }).click();
  await item("Ikkinchi").getByRole("button", { name: /^O‘zgartirish/u }).click();
  await form.getByLabel("English").fill("Typed meanwhile");
  answer();
  await expect(list.getByRole("status")).toContainText("Saqlandi");
  await expect(form.getByLabel("English")).toHaveValue("Typed meanwhile");
  await expect(form.getByLabel("English"), "typing goes on").toBeFocused();
  expect(stored.map(({ names, on }) => [names.en, on])).toEqual([["Renamed", false], ["Ikkinchi", true]]);

  // A failure is shown even then: on a phone the message would otherwise stay out of sight.
  await page.route("**/api/admin/holidays", route => late.then(() => route.fulfill({ status: 503, json: { error: "unavailable" } })));
  answerLate();
  await item("Birinchi").getByRole("switch").click();
  await form.getByLabel("English").fill("Typed again");
  answer();
  await expect(list.getByRole("alert")).toContainText("Birozdan keyin qayta urinib ko‘ring");
  await expect(list.getByRole("alert")).toBeInViewport();
  await expect(form.getByLabel("English")).toHaveValue("Typed again");
});

test("the panel passes automated accessibility checks in every language and both themes", async ({ page, context }) => {
  await context.addCookies(adminCookies);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const [locale, theme, title] of [["uz", "light", "Bayramlar"], ["ru", "dark", "Праздники"], ["en", "light", "Holidays"]] as const) {
    await page.addInitScript(([language, colours]) => {
      localStorage.setItem("rufact.locale.v1", language);
      localStorage.setItem("rufact.preferences.v1", JSON.stringify({ version: 1, font: "original", textSize: "normal", theme: colours, topic: "general" }));
    }, [locale, theme] as const);
    await openReady(page, "/admin/holidays");
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    for (const fold of await page.locator(".admin-fold > summary").all()) await fold.click();
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0].target.join(" ")}`), `${locale}, ${theme}`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  }
});

test("signing out closes the panel on the server too, even for a copy of the cookies", async ({ page, context, baseURL }) => {
  await context.addCookies(adminCookies);
  await mockAccount(page, TEST_ADMIN_ID, true);
  await page.goto("/account");
  await page.getByRole("button", { name: "Chiqish", exact: true }).click();
  await expect.poll(async () => (await context.cookies()).filter(({ name }) => name.startsWith("rufact_"))).toEqual([]);
  expect((await context.request.get("/admin")).status()).toBe(404);

  const ask = async () => (await context.request.post("/api/admin/holidays", {
    headers: { origin: baseURL!, "sec-fetch-site": "same-origin" }, data: { action: "remove", id: "holiday-1" },
  })).status();
  await context.addCookies(adminCookies);
  expect(await ask(), "the ordinary sign-in has ended too, so the copy is a stranger’s").toBe(404);
  await signedInAs(context, TEST_ADMIN_ID, baseURL!);
  expect(await ask(), "next to a new ordinary sign-in, the panel’s old cookie opens nothing").toBe(401);
});

test("signing out while the sign-in for the panel is under way does not open the panel", async ({ page, context, baseURL }) => {
  await signedInAs(context, TEST_ADMIN_ID, baseURL!);
  await mockAccount(page, TEST_ADMIN_ID, true);
  await page.goto("/account");
  await page.evaluate(() => localStorage.setItem("rufact.signin-started", `${Date.now()}|one-time-code|`));
  const answerSignIn = await holdSignIn(page);
  const asked = page.waitForRequest("**/api/auth/telegram");
  await page.goto(`/account?${telegramReturn(TEST_ADMIN_ID, "Sinovchi")}&n=one-time-code`);
  await asked;
  await page.getByRole("button", { name: "Chiqish", exact: true }).click();
  await untilQuiet(page, async () => {
    expect(await (await answerSignIn()).headerValue("set-cookie"), "the server did open the panel").toContain("rufact_admin=");
  });
  await expect(page).toHaveURL(/\/account$/u);
  expect((await context.cookies()).filter(({ name }) => name.startsWith("rufact_"))).toEqual([]);
  expect((await context.request.get("/admin")).status()).toBe(404);
});
