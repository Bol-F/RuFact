import { expect, test } from "@playwright/test";
import { analysisFixture, notCheckedHeadline } from "./helpers/analysis";
import { changeLanguage } from "./helpers/language";

// Presentation-only fixtures: every /api/analyze response is local, so these
// checks never reach Gemini, Tavily or the ML service.

test("focus moves to the outcome of a check: the verdict, then a failure", async ({ page }) => {
  let respond: "result" | "unavailable" = "result";
  await page.route("**/api/analyze", route => respond === "result"
    ? route.fulfill({ json: analysisFixture("FAKE", 0.87) })
    : route.fulfill({ status: 503, json: { error: "Сервис недоступен" } }));
  await page.goto("/");
  await changeLanguage(page, "ru");
  const input = page.locator("#analysis-text");
  const text = "Городской парк открылся после реконструкции.";
  await input.fill(text);
  await page.locator(".analyzer-submit").click();

  const verdict = page.locator(".analysis-result [data-verdict-basis]");
  await expect(verdict).toBeFocused();
  await expect(verdict).toContainText(notCheckedHeadline.ru);
  await expect(page.locator(".analysis-result")).not.toContainText(/\b(?:REAL|FAKE|UNSURE)\b|%/u);
  await expect(page.locator(".analysis-result")).not.toHaveAttribute("aria-live", /.+/);
  // The removed Russian "check it yourself" search panel stays gone.
  await expect(page.locator('.analysis-result a[href*="yandex"]')).toHaveCount(0);

  respond = "unavailable";
  await page.locator(".analyzer-submit").click();
  const failure = page.locator('.analysis-result [data-error-kind="unavailable"]');
  await expect(failure).toBeFocused();
  await expect(failure.getByRole("alert")).toContainText("Сервис временно недоступен");
  await expect(failure).toContainText("Сервис временно недоступен");
  await expect(failure).toContainText("Ваш текст остался в поле.");
  await expect(input).toHaveValue(text);
});

test("a 429 response shows the Retry-After wait and holds the retry button until then", async ({ page }) => {
  let requests = 0;
  await page.route("**/api/analyze", route => {
    requests += 1;
    return route.fulfill({ status: 429, headers: { "Retry-After": "3" }, json: { error: "Слишком много запросов" } });
  });
  await page.goto("/");
  await changeLanguage(page, "en");
  await page.locator("#analysis-text").fill("Tashkent is the capital of Uzbekistan.");
  await page.locator(".analyzer-submit").click();
  const failure = page.locator('.analysis-result [data-error-kind="rate-limited"]');
  await expect(failure).toContainText("Too many checks in a short time");
  await expect(failure).toContainText("The server asked to wait 3 s before the next check.");
  await expect(failure).not.toContainText("Wait a minute");
  await expect(failure).not.toContainText("Wait a minute");
  const retry = failure.getByRole("button");
  await expect(retry).toBeDisabled();
  // Read once: an auto-retrying assertion would also pass after the first tick.
  expect(await retry.textContent()).toMatch(/^Try again in [1-3] s$/u);
  // The main button and Enter respect the same wait instead of sending again.
  await page.locator(".analyzer-submit").click();
  await expect(failure).toBeFocused();
  await page.locator("#analysis-text").press("Enter");
  expect(requests).toBe(1);
  await expect(retry).toBeEnabled({ timeout: 6_000 });
  await expect(retry).toHaveText("Try again");
  expect(requests).toBe(1);
});

for (const [locale, labels] of [
  ["en", { stop: "Stop waiting", stopped: "Check stopped", again: "Check again" }],
  ["uz", { stop: "Kutishni to‘xtatish", stopped: "Tekshiruv to‘xtatildi", again: "Qayta tekshirish" }],
] as const) {
  test(`stopping the wait aborts the request and keeps the text in ${locale}`, async ({ page }) => {
    let requests = 0;
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const aborted: string[] = [];
    page.on("requestfailed", request => { if (request.url().endsWith("/api/analyze")) aborted.push(request.failure()?.errorText ?? ""); });
    await page.route("**/api/analyze", async route => {
      requests += 1;
      if (requests === 1) {
        await pending;
        await route.fulfill({ json: analysisFixture("REAL", 0.83) }).catch(() => undefined);
        return;
      }
      await route.fulfill({ json: analysisFixture("REAL", 0.83) });
    });
    try {
      await page.goto("/");
      await changeLanguage(page, locale);
      const input = page.locator("#analysis-text");
      const text = "Toshkent O‘zbekistonning poytaxti.";
      await input.fill(text);
      await page.locator(".analyzer-submit").click();
      await expect(page.locator(".analysis-result")).toHaveAttribute("aria-busy", "true");
      await expect(page.locator("[data-loading-elapsed]")).toBeVisible();
      // Stop once the request is out, so this test covers aborting a request.
      await expect.poll(() => requests).toBe(1);
      await page.getByRole("button", { name: labels.stop, exact: true }).click();

      const stopped = page.locator('.analysis-result [data-error-kind="cancelled"]');
      await expect(stopped).toBeFocused();
      await expect(stopped.getByRole("status")).toContainText(labels.stopped);
      await expect(stopped).toContainText(labels.stopped);
      await expect(input).toHaveValue(text);
      await expect(page.locator(".analysis-result")).toHaveAttribute("aria-busy", "false");
      await expect.poll(() => aborted.length).toBe(1);

      await stopped.getByRole("button", { name: labels.again }).click();
      await expect(page.locator(".analysis-result [data-verdict-basis]")).toContainText(notCheckedHeadline[locale]);
      expect(requests).toBe(2);
    } finally {
      release();
    }
  });
}

test("stopping while the language detector still downloads sends nothing", async ({ page }) => {
  test.skip(
    process.env.RUFACT_CONFIGURED_SOURCES_E2E === "1" || process.env.LIVE_GEMINI_E2E === "1",
    "With sources configured every check uses them and the page never loads the detector",
  );
  let releaseDetector!: () => void;
  const detectorHeld = new Promise<void>(resolve => { releaseDetector = resolve; });
  let detectorRequested = false;
  let requests = 0;
  // Hold the chunk with the language model; the page preloads it after start.
  await page.route("**/_next/static/chunks/**", async route => {
    const response = await route.fetch();
    const body = await response.body();
    if (body.includes("maxOrder") && body.includes("uz-cyrillic")) {
      detectorRequested = true;
      await detectorHeld;
    }
    await route.fulfill({ response, body }).catch(() => undefined);
  });
  await page.route("**/api/analyze", route => {
    requests += 1;
    return route.fulfill({ json: analysisFixture("REAL", 0.83) });
  });
  try {
    await page.goto("/");
    await changeLanguage(page, "en");
    await expect.poll(() => detectorRequested).toBe(true);
    await page.locator("#analysis-text").fill("Toshkent O‘zbekistonning poytaxti.");
    await page.locator(".analyzer-submit").click();

    const pending = page.locator("[data-pending-state]");
    await expect(pending).toBeVisible();
    // Whether this text goes to sources is not known yet, so no path is named.
    await expect(pending).not.toContainText("sources");
    await expect(pending).not.toContainText("writing style");
    await pending.getByRole("button", { name: "Stop waiting", exact: true }).click();

    const stopped = page.locator('.analysis-result [data-error-kind="cancelled"]');
    await expect(stopped).toBeFocused({ timeout: 2_000 });
    await expect(page.locator(".analysis-result")).toHaveAttribute("aria-busy", "false");
    expect(requests).toBe(0);
  } finally {
    releaseDetector();
  }
  // Once the detector arrives, the next check runs normally.
  await page.locator('.analysis-result [data-error-kind="cancelled"]').getByRole("button", { name: "Check again" }).click();
  await expect(page.locator(".analysis-result [data-verdict-basis]")).toContainText(notCheckedHeadline.en);
  expect(requests).toBe(1);
});

test("a re-check with the same outcome still moves focus, and a later language change does not", async ({ page }) => {
  await page.route("**/api/analyze", route => route.fulfill({ json: analysisFixture("REAL", 0.83) }));
  await page.goto("/");
  await changeLanguage(page, "ru");
  const input = page.locator("#analysis-text");
  await input.fill("Городской парк открылся после реконструкции.");
  const verdict = page.locator(".analysis-result [data-verdict-basis]");
  for (let check = 0; check < 2; check += 1) {
    await input.focus();
    await input.press("Enter");
    await expect(page.locator(".analysis-result")).toHaveAttribute("aria-busy", "false");
    await expect(verdict).toBeFocused();
  }
  await input.focus();
  await changeLanguage(page, "en");
  await expect(verdict).toContainText(notCheckedHeadline.en);
  await expect(verdict).not.toBeFocused();
});
