import { expect, test, type Page } from "@playwright/test";
import { resultStateCopy } from "#src/modules/verification/copy/result-state-copy.ts";
import { accountCopy } from "../../src/modules/account/copy/account-copy";
import { analysisFixture } from "./helpers/analysis";
import { changeLanguage } from "./helpers/language";

// A limit of the day ends at midnight UTC, which is 05:00 in Tashkent. Nobody should have to read a wait of 43,200 seconds.
test.use({ timezoneId: "Asia/Tashkent" });
const AFTERNOON = new Date("2026-12-24T12:00:00Z"), UNTIL_MIDNIGHT = { "Retry-After": "43200" };

const words = {
  uz: { question: "Yordamchi uchun savol", send: "Yuborish", again: "Qayta urinish", file: "Fayllar uchun bugungi limit tugadi", soon: "Bir daqiqadan keyin" },
  ru: { question: "Вопрос помощнику", send: "Отправить", again: "Повторить", file: "Лимит файлов на сегодня исчерпан", soon: "Повторите через минуту" },
  en: { question: "Question for the helper", send: "Send", again: "Try again", file: "Today’s limit for files is used up", soon: "Try again in a minute" },
} as const;

/** The first request is refused until tomorrow, the next ones are answered. */
async function refuseOnce(page: Page, address: string, refusal: unknown, answer: unknown) {
  const requests: string[] = [];
  await page.route(`**/api/${address}`, route => {
    requests.push(route.request().method());
    return requests.length === 1 ? route.fulfill({ status: 429, headers: UNTIL_MIDNIGHT, json: refusal }) : route.fulfill({ json: answer });
  });
  return requests;
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

for (const locale of ["uz", "ru", "en"] as const) {
  const text = words[locale];

  test(`a used-up day of checks names the time in ${locale} and holds nobody back`, async ({ page }) => {
    // The test server has no accounts: mark the page as the live site is marked.
    await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => { document.documentElement.dataset.account = "on"; }));
    const requests = await refuseOnce(page, "analyze", { error: "Слишком много запросов" }, analysisFixture("REAL", 0.9));
    await page.clock.setFixedTime(AFTERNOON);
    await page.goto("/");
    await changeLanguage(page, locale);
    const claim = "Toshkent — O‘zbekiston poytaxti.";
    await page.locator("#analysis-text").fill(claim);
    await page.locator(".analyzer-submit").click();

    const failure = page.locator('.analysis-result [data-error-kind="rate-limited"]');
    const { dayUsedUp, textKept } = resultStateCopy[locale];
    await expect(failure.getByRole("alert")).toContainText(dayUsedUp.title);
    await expect(failure).toContainText(dayUsedUp.body("05:00"));
    await expect(failure).toContainText(textKept);
    await expect(failure).not.toContainText(/43.?200/u);
    // Signing in helps, and must not cost the text.
    await expect(failure.getByRole("link", { name: accountCopy[locale].signInLong })).toHaveAttribute("target", "_blank");
    await expect(page.locator("#analysis-text")).toHaveValue(claim);
    expect(await fits(page)).toBe(true);

    // Whoever signs in or changes the network has another limit, so the button works at once.
    await failure.getByRole("button").click();
    await expect(page.locator(".analysis-result [data-verdict-basis]")).toBeVisible();
    expect(requests).toHaveLength(2);
    await expect(page.locator(".analysis-result").getByRole("link", { name: accountCopy[locale].signInLong })).toHaveCount(0);
  });

  test(`a browser that was signed out from another one is shown the way to sign in again in ${locale}`, async ({ page }) => {
    await page.addInitScript(() => {
      // It has not opened the account page since, so it still believes that it is signed in.
      localStorage.setItem("rufact.signed-in", "true");
      document.addEventListener("DOMContentLoaded", () => { document.documentElement.dataset.account = "on"; });
    });
    await refuseOnce(page, "analyze", { error: "Слишком много запросов" }, analysisFixture("REAL", 0.9));
    await page.clock.setFixedTime(AFTERNOON);
    await page.goto("/");
    await changeLanguage(page, locale);
    await page.locator("#analysis-text").fill("Toshkent — O‘zbekiston poytaxti.");
    await page.locator(".analyzer-submit").click();
    const failure = page.locator('.analysis-result [data-error-kind="rate-limited"]');
    const link = failure.getByRole("link", { name: accountCopy[locale].myAccount });
    await expect(link).toHaveAttribute("href", "/account");
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(failure.getByRole("link", { name: accountCopy[locale].signInLong })).toHaveCount(0);
    expect(await fits(page)).toBe(true);
  });

  test(`a used-up day of questions names the time in ${locale} and keeps the conversation`, async ({ page }) => {
    const requests = await refuseOnce(page, "chat", { status: "unavailable", reason: "limited" }, { status: "complete", text: "Javob.", sources: [] });
    await page.clock.setFixedTime(AFTERNOON);
    await page.goto("/chat");
    await changeLanguage(page, locale);
    await page.getByRole("textbox", { name: text.question }).fill("Savol");
    await page.getByRole("button", { name: text.send, exact: true }).click();

    await expect(page.locator("main").getByRole("alert")).toContainText("05:00");
    await expect(page.locator("main").getByRole("alert")).not.toContainText("{time}");
    expect(await fits(page)).toBe(true);
    await page.getByRole("button", { name: text.again, exact: true }).click();
    await expect(page.getByText("Javob.", { exact: true })).toBeVisible();
    await expect(page.getByText("Savol", { exact: true })).toHaveCount(1);
    expect(requests).toHaveLength(2);
  });

  test(`too many files are explained in ${locale}, for a minute and for the day`, async ({ page }) => {
    let headers: Record<string, string> = { "Retry-After": "40" };
    await page.route("**/api/extract", route => route.fulfill({ status: 429, headers, json: { error: "Слишком много запросов" } }));
    await page.clock.setFixedTime(AFTERNOON);
    await page.goto("/");
    await changeLanguage(page, locale);
    const upload = () => page.locator('input[type="file"]').setInputFiles({ name: "a.txt", mimeType: "text/plain", buffer: Buffer.from("Toshkent") });
    const message = page.locator("#analyzer");
    await upload();
    await expect(message).toContainText(text.soon);

    headers = UNTIL_MIDNIGHT;
    await upload();
    await expect(message).toContainText(text.file);
    await expect(message).toContainText("05:00");
    await expect(message).not.toContainText(text.soon);
    expect(await fits(page)).toBe(true);
  });
}
