import { expect, test, type Locator, type Page } from "@playwright/test";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { chatCopy } from "#src/modules/chat/copy/chat-copy.ts";
import { getTranslations } from "#src/shared/i18n/i18n.ts";
import { plansCopy } from "#src/modules/billing/copy/plans-copy.ts";
import { FREE_LIMITS, PLANS, PLAN_IDS } from "#src/modules/billing/domain/plans.ts";
import { changeLanguage, chooseProfileOption, openProfile, type Locale } from "./helpers/language";

// Browser plugin not available. Use the repository's isolated Playwright fixture;
// navigation checks never send text to providers, Redis, Telegram, or payments.
const locales = ["uz", "ru", "en"] as const;

function collectIssues(page: Page) {
  const issues: string[] = [];
  const apiCalls: string[] = [];
  page.on("pageerror", error => issues.push(error.message));
  page.on("console", message => {
    if (message.type() === "error" || message.type() === "warning") issues.push(message.text());
  });
  return { issues, apiCalls };
}

async function blockApi(page: Page, calls: string[]) {
  await page.route("**/api/**", async route => {
    calls.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
    await route.abort();
  });
}

async function expectHealthyPage(page: Page) {
  await expect(page).toHaveTitle(/RuFact/u);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  const portal = page.locator("nextjs-portal");
  const text = await portal.count() ? await portal.evaluate(node => node.shadowRoot?.textContent ?? "") : "";
  expect(text).not.toMatch(/Build Error|Runtime Error|Application error/u);
}

async function settleHome(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator("#hero-heading")).toBeVisible();
  await expect(page.locator(".draft-notice")).toBeVisible();
}

async function openNavigation(page: Page) {
  const menu = page.locator('header button[aria-controls="mobile-navigation"]');
  if (await menu.isVisible()) {
    if (await menu.getAttribute("aria-expanded") !== "true") await menu.click();
    await expect(page.locator("#mobile-navigation")).toBeVisible();
    return page.locator("#mobile-navigation");
  }
  return page.locator("header nav:visible");
}

async function expectChatCta(link: Locator, locale: Locale) {
  await expect(link).toBeVisible();
  await expect(link).toHaveAccessibleName(chatCopy[locale].open);
  await expect(link).toHaveAttribute("href", "/chat");
  await expect(link).toHaveClass(/header-chat/u);
  const size = await link.boundingBox();
  expect(size).not.toBeNull();
  expect(size!.height).toBeGreaterThanOrEqual(44);
  expect(size!.width).toBeGreaterThanOrEqual(44);
}

for (const locale of locales) {
  test(`simplified header keeps chat, model and support in ${locale}`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const { issues, apiCalls } = collectIssues(page);
    await blockApi(page, apiCalls);
    const widths = testInfo.project.name.startsWith("mobile") ? [320, 393] : [1440];
    const copy = getTranslations(locale);
    for (const width of widths) {
      await page.setViewportSize({ width, height: width < 500 ? 852 : 1000 });
      await page.goto("/");
      await changeLanguage(page, locale);
      await expectHealthyPage(page);
      const header = page.locator("header");
      await expect(page.locator('.site-footer a[href="/#questions"]')).toHaveCount(1);
      await expect(header.locator('a[href*="questions"], a[href="/faq"]')).toHaveCount(0);
      await expect(page.locator("#how-it-works")).toHaveCount(0);
      await expect(page.locator("main > :last-child")).toHaveAttribute("id", "questions");
      await expectChatCta(header.locator('a.header-chat:visible').first(), locale);
      await settleHome(page);
      await page.screenshot({ path: join(tmpdir(), `rufact-header-${locale}-${width}.png`), animations: "disabled", caret: "initial" });

      const navigation = await openNavigation(page);
      await expectChatCta(navigation.locator('a[href="/chat"]'), locale);
      await expect(navigation.getByRole("link", { name: copy.navigation.model, exact: true })).toHaveAttribute("href", "/model");
      await expect(navigation.getByRole("link", { name: copy.support.nav, exact: true })).toHaveAttribute("href", "/support");
      await expect(navigation.getByRole("link", { name: plansCopy[locale].nav, exact: true })).toHaveAttribute("href", "/plans");
      await expect(navigation.getByRole("link", { name: copy.navigation.faq, exact: true })).toHaveCount(0);
      if (width < 500) {
        await page.screenshot({ path: join(tmpdir(), `rufact-header-menu-${locale}-${width}.png`), animations: "disabled", caret: "initial" });
      }
      await navigation.locator('a[href="/chat"]').click();
      await expect(page).toHaveURL(/\/chat$/u);
      await expect(page.getByRole("textbox", { name: chatCopy[locale].input })).toBeVisible();
      const chatNavigation = await openNavigation(page);
      await expect(chatNavigation.locator('a[href="/chat"]')).toHaveAttribute("aria-current", "page");
      await chatNavigation.locator('a[href="/model"]').click();
      await expect(page).toHaveURL(/\/model$/u);
      const modelNavigation = await openNavigation(page);
      await expect(modelNavigation.locator('a[href="/model"]')).toHaveAttribute("aria-current", "page");
      await modelNavigation.locator('a[href="/support"]').click();
      await expect(page).toHaveURL(/\/support$/u);
      await expect(page.getByTestId("support-stars")).toBeVisible();
      await expectHealthyPage(page);
    }
    expect(apiCalls).toEqual([]);
    expect(issues).toEqual([]);
  });
}

for (const locale of locales) {
  test(`model information distinguishes source checks and statistical benchmarks in ${locale}`, async ({ page }, testInfo) => {
    const { issues, apiCalls } = collectIssues(page);
    await blockApi(page, apiCalls);
    await page.goto("/model");
    await changeLanguage(page, locale);
    await expectHealthyPage(page);
    await expect(page.getByTestId("model-page-intro")).toContainText("Tavily");
    await expect(page.getByTestId("model-page-intro")).toContainText("Gemini");
    const routing = page.getByTestId("model-routing");
    await expect(routing.locator("article")).toHaveCount(3);
    await expect(page.getByTestId("model-route-arithmetic")).toContainText("2 + 2 = 5");
    await expect(page.getByTestId("model-route-sources")).toContainText("Tavily");
    await expect(page.getByTestId("model-route-sources")).toContainText("Gemini");
    await expect(page.getByTestId("model-route-statistical")).toContainText("TF-IDF");
    // A check on the site always goes to the sources, so the page must not present these models as part of it.
    await expect(page.getByTestId("model-route-statistical")).toContainText({
      uz: "Saytdagi tekshiruvda ishlatilmaydi", ru: "В проверках на сайте не используются", en: "Not used in checks on the site",
    }[locale]);
    // Both lists of sites come from the code that ranks the search.
    await expect(page.getByTestId("uz-model-info")).toContainText("president.uz · gov.uz");
    await expect(page.getByTestId("uz-model-info")).toContainText("un.org · who.int");
    // Rules are named by what the result says, never by the internal REAL/FAKE/UNSURE labels.
    await expect(page.getByTestId("model-verdict-rules").locator("h4")).toHaveText({
      uz: ["Manbalar da’volarni tasdiqlaydi", "Manbalarga zid", "Umumiy xulosa yo‘q"],
      ru: ["Источники подтверждают утверждения", "Противоречит источникам", "Без общего вывода"],
      en: ["Sources support the claims", "Contradicted by sources", "No overall conclusion"],
    }[locale]);
    await expect(page.getByTestId("model-verdict-rules")).not.toContainText(/\b(?:REAL|FAKE|UNSURE)\b/u);
    const corrections = page.getByTestId("model-claim-corrections");
    await expect(corrections).toContainText({ uz: "Toshkent", ru: "Ташкент", en: "Tashkent" }[locale]);
    await expect(corrections).toContainText({ uz: "Samarqand", ru: "Самарканд", en: "Samarkand" }[locale]);
    await expect(page.getByTestId("model-system-accuracy-note")).toContainText({
      uz: "o‘zbekcha 44 / 49", ru: "узбекский 44 из 49", en: "Uzbek 44 of 49",
    }[locale]);
    const russian = page.getByTestId("ru-model-quality");
    await expect(russian).toContainText("tfidf-word-char-logreg-ru-v2");
    await expect(russian).toContainText("3707");
    await expect(russian.locator("dl dd > span:first-child")).toHaveText(["80.9%", "80.9%", "84.9%", "76.5%"]);
    await expect(page.getByTestId("ru-evaluation-context")).toContainText("157");
    await expect(page.getByTestId("ru-evaluation-context")).toContainText("OOF");
    const english = page.getByTestId("en-model-quality");
    await expect(english).toContainText("tfidf-word-char-logreg-en-v2");
    await expect(english).toContainText(/8[\s,]?127/u);
    await expect(english).toContainText(/1[\s,]?016/u);
    await expect(english.locator("dl dd")).toHaveText(["65.1%", "63.9%", "65.7%", "75.5%"]);
    const protocol = page.getByTestId("en-evaluation-protocol");
    await expect(protocol).toContainText(locale === "en" ? "training-only 5-fold out-of-fold" : "OOF");
    await expect(protocol).toContainText(/1[\s,]?036/u);
    await expect(protocol).not.toContainText(/halves|половин|alohida qismlar/u);
    const details = page.getByTestId("ru-evaluation-details");
    await expect(details.locator("details")).not.toHaveAttribute("open", "");
    await details.locator("summary").click();
    await expect(details.getByRole("table")).toBeVisible();
    await expect(details.getByRole("table").locator("tbody td")).toHaveText(["65", "11", "19", "62"]);
    await expect(page.getByTestId("model-limitations")).toBeVisible();
    await expect(page.getByTestId("model-limitations")).toContainText("157");
    await expect(english.getByRole("link", { name: "LIAR · Wang (ACL 2017)" })).toHaveAttribute("href", "https://aclanthology.org/P17-2067/");
    await expectHealthyPage(page);
    await page.evaluate(() => document.fonts.ready);
    await page.getByTestId("model-system-overview").scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(tmpdir(), `rufact-model-updated-${locale}-${testInfo.project.name}.png`), animations: "disabled", caret: "initial" });
    expect(apiCalls).toEqual([]);
    expect(issues).toEqual([]);
  });
}

test("the menu opens the plans page, which says nothing is on sale", async ({ page }) => {
  await page.goto("/");
  await changeLanguage(page, "en");
  const navigation = await openNavigation(page);
  await navigation.locator('a[href="/plans"]').click();
  await expect(page).toHaveURL(/\/plans$/u, { timeout: 30_000 }); // first visit compiles the page
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(plansCopy.en.title);
  await expect(page.getByText(plansCopy.en.notEnabled)).toBeVisible({ timeout: 30_000 }); // the plan data loads too
  await expect(page.getByRole("button", { name: /Stars/u })).toHaveCount(0);
  const onPlans = await openNavigation(page);
  await expect(onPlans.locator('a[href="/plans"]')).toHaveAttribute("aria-current", "page");
});

test("the plans page offers no plan below the active one, because the server refuses it", async ({ page }) => {
  let current: (typeof PLAN_IDS)[number] | null = "pro";
  await page.route("**/api/plan", route => route.request().method() === "GET" ? route.fulfill({ json: {
    enabled: true, durationDays: 30, free: FREE_LIMITS, plans: PLAN_IDS.map(id => ({ id, ...PLANS[id] })), signedIn: true,
    current: current && { plan: current, expiresAt: Date.UTC(2098, 11, 15, 12) }, limits: FREE_LIMITS,
  } }) : route.abort());
  await page.goto("/plans");
  // Not every browser knows the Uzbek month names; without them it would print "2098 M12 15".
  await expect(page.locator(".plan-active")).toHaveText(plansCopy.uz.current.replace("{plan}", "Pro").replace("{date}", "15/12/2098"));
  await changeLanguage(page, "en");
  await expect(page.locator(".plan-active")).toContainText("15 December 2098");
  const cards = page.getByTestId("plans-grid").getByRole("listitem").filter({ hasNot: page.getByRole("heading", { name: plansCopy.en.free }) });
  for (const [plan, lower] of [[null, 0], ["plus", 0], ["pro", 1], ["ultra", 2]] as const) {
    current = plan;
    await page.reload();
    await expect(cards).toHaveCount(3);
    for (const [index, id] of PLAN_IDS.entries()) {
      await expect(cards.nth(index).getByRole("heading")).toHaveText(id, { ignoreCase: true });
      await expect(cards.nth(index).getByRole("button")).toHaveCount(index < lower ? 0 : 1);
      await expect(cards.nth(index).getByText(plansCopy.en.errorHigher)).toHaveCount(index < lower ? 1 : 0);
    }
  }
});

test("a plan that ends while the page is open no longer hides the cheaper plans", async ({ page }) => {
  await page.clock.install();
  await page.route("**/api/plan", async route => route.fulfill({ json: {
    enabled: true, durationDays: 30, free: FREE_LIMITS, plans: PLAN_IDS.map(id => ({ id, ...PLANS[id] })), signedIn: true,
    current: { plan: "ultra", expiresAt: await page.evaluate(() => Date.now()) + 5 * 60_000 }, currentKnown: true,
  } }));
  await page.goto("/plans");
  await changeLanguage(page, "ru");
  // One full stop, although the Russian date ends with one of its own.
  await expect(page.locator(".plan-active")).toHaveText(/^До \d{1,2} \p{L}+ \d{4} г\. действует тариф Ultra\.$/u);
  const buttons = page.getByTestId("plans-grid").getByRole("button");
  await expect(buttons).toHaveCount(1);
  await page.clock.runFor(4 * 60_000);
  await expect(buttons).toHaveCount(1);
  await page.clock.runFor(2 * 60_000);
  await expect(buttons).toHaveCount(PLAN_IDS.length);
  await expect(page.locator(".plan-active")).toHaveCount(0);
  await expect(page.getByText(plansCopy.ru.noCurrent)).toBeVisible();
});

test("while the server cannot say which plan somebody has, the table and the buttons stay and nobody reads that they have none", async ({ page }) => {
  await page.route("**/api/plan", route => route.request().method() === "GET" ? route.fulfill({ json: {
    enabled: true, durationDays: 30, free: FREE_LIMITS, plans: PLAN_IDS.map(id => ({ id, ...PLANS[id] })), signedIn: true, current: null, currentKnown: false, limits: null,
  } }) : route.fulfill({ status: 409, json: { error: "higher" } }));
  await page.goto("/plans");
  await expect(page.getByTestId("plans-grid").getByRole("button")).toHaveCount(3);
  for (const locale of ["uz", "ru", "en"] as const) {
    if (locale !== "uz") await changeLanguage(page, locale);
    await expect(page.getByText(plansCopy[locale].unknownCurrent)).toBeVisible();
    await expect(page.getByText(plansCopy[locale].noCurrent)).toHaveCount(0);
    await expect(page.getByRole("button", { name: plansCopy[locale].logout })).toBeVisible();
  }
  await expect(page.getByText(plansCopy.en.loadError)).toHaveCount(0);
  // The server still refuses a plan below the active one.
  await page.getByRole("button", { name: /^Plus/u }).click();
  await expect(page.getByRole("alert").filter({ hasText: plansCopy.en.errorHigher })).toBeVisible();
});

test("chat call to action is keyboard accessible and has an active state", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith("desktop"), "Desktop keyboard interaction");
  const { issues, apiCalls } = collectIssues(page);
  await blockApi(page, apiCalls);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await changeLanguage(page, "en");
  const chat = page.locator('header nav a.header-chat[href="/chat"]');
  await page.locator("header .brand").focus();
  await page.keyboard.press("Tab");
  await expect(page.locator('header nav a[href="/"]')).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(chat).toBeFocused();
  await expect(chat).toHaveCSS("outline-style", "solid");
  await expect(chat).toHaveCSS("outline-width", "2px");
  await expect(chat).toHaveCSS("outline-color", "rgb(255, 255, 255)");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/chat$/u);
  await expect(chat).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("textbox", { name: "Question for the helper" })).toBeVisible();
  expect(apiCalls).toEqual([]);
  expect(issues).toEqual([]);
});

test("compact navigation remains usable with larger text in all languages", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith("mobile"), "Compact navigation text-size stress check");
  test.setTimeout(60_000);
  const { issues, apiCalls } = collectIssues(page);
  await blockApi(page, apiCalls);
  await page.setViewportSize({ width: 320, height: 852 });
  await page.goto("/");
  for (const locale of locales) {
    await changeLanguage(page, locale);
    const profile = await openProfile(page);
    await chooseProfileOption(page, "text-size", "larger");
    await expect(page.locator("html")).toHaveAttribute("data-text-size", "larger");
    await page.keyboard.press("Escape");
    await expect(profile).not.toBeVisible();
    const navigation = await openNavigation(page);
    await expect(navigation.locator(".text-size-control")).toHaveCount(0);
    // The built-in preference is 125%; also stress root-relative controls at 150%.
    await page.evaluate(() => { document.documentElement.style.fontSize = "150%"; });
    await expectChatCta(navigation.locator('a[href="/chat"]'), locale);
    for (const href of ["/chat", "/model", "/plans", "/support"]) {
      const link = navigation.locator(`a[href="${href}"]`);
      await link.scrollIntoViewIfNeeded();
      await expect(link).toBeVisible();
      expect(await link.evaluate(node => {
        const linkBox = node.getBoundingClientRect();
        return linkBox.left >= 0 && linkBox.right <= innerWidth;
      })).toBe(true);
    }
    await expectHealthyPage(page);
    await page.screenshot({ path: join(tmpdir(), `rufact-header-${locale}-320-large-text.png`), animations: "disabled", caret: "initial" });
    await page.evaluate(() => { document.documentElement.style.removeProperty("font-size"); });
    await page.locator('header button[aria-controls="mobile-navigation"]').click();
  }
  expect(apiCalls).toEqual([]);
  expect(issues).toEqual([]);
});
