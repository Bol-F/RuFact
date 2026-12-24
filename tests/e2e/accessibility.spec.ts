import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import type { AnalysisResponse } from "#src/modules/verification/client/analyze-text.ts";
import { analysisFixture } from "./helpers/analysis";

// Automated WCAG 2.2 A/AA checks in both colour themes. axe finds only part
// of the possible problems; keyboard and screen reader passes stay manual.
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const THEMES = ["light", "dark"] as const;
const PAGES = [
  { path: "/", ready: "#hero-heading" },
  { path: "/model", ready: "h1" },
  { path: "/chat", ready: "main textarea" },
  { path: "/support", ready: "h1" },
  { path: "/profile", ready: "#profile-heading" },
  { path: "/api-docs", ready: "h1" },
  { path: "/account", ready: "h1" },
  { path: "/privacy", ready: "h1" },
  { path: "/no-such-page", ready: "h1" },
] as const;

async function prepare(page: Page, theme: (typeof THEMES)[number]) {
  await page.addInitScript(value => {
    try { localStorage.setItem("rufact.preferences.v1", JSON.stringify({ version: 1, font: "original", textSize: "normal", theme: value, topic: "general" })); } catch {}
  }, theme);
  await page.emulateMedia({ reducedMotion: "reduce" });
  // No request may reach a search or model provider from these checks.
  await page.route(/\/api\/(analyze|chat|extract)(\?|$)/u, route => route.abort());
}

async function settle(page: Page) {
  // Every earlier check passes on the server HTML, so wait for React to hydrate.
  await expect(page.locator("[data-profile-trigger]:visible").first()).toBeEnabled();
  await page.evaluate(() => document.fonts.ready);
  // Animations start a frame after mount; give them two frames to appear.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== "running"));
}

async function expectNoViolations(page: Page, context: string) {
  await settle(page);
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const summary = violations.map(violation =>
    `${violation.id} (${violation.impact}): ${violation.nodes.slice(0, 4).map(node => node.target.join(" ")).join(" | ")}`);
  expect(summary, `axe violations on ${context}`).toEqual([]);
}

const SOURCE_EVIDENCE = [{ sourceId: "source-1", quote: "The capital of the Republic of Uzbekistan is the city of Tashkent." }];
function sourceFixture(): AnalysisResponse {
  return {
    label: "REAL", confidence: 0.62,
    explanation: "A deterministic statistical classifier result, not proof of the claim.",
    meta: { engine: "external-model", engineVersion: "a11y-test-v1", externalSourcesChecked: false, language: "en" },
    geminiReview: {
      status: "complete", provider: "gemini", model: "deterministic-test-model", promptVersion: "misinfo-tavily-v4",
      coverage: "complete", label: "FAKE", certainty: "high", agreesWithPrimary: false,
      explanation: "The cited constitutional passage names Tashkent as the capital, not Samarkand.",
      warningSigns: [], externalSourcesChecked: true,
      searchQueries: ["Samarkand is the capital of Uzbekistan."],
      sources: [{ id: "source-1", title: "Constitution of the Republic of Uzbekistan — Article 6", url: "https://constitution.gov.uz/en" }],
      claims: [
        { id: "claim-1", quote: "Tashkent is a large city.", kind: "FACTUAL", assessment: "SUPPORTED", explanation: "The passage names Tashkent.", needsExternalVerification: false, evidence: SOURCE_EVIDENCE, correction: null },
        { id: "claim-2", quote: "Samarkand is the capital of Uzbekistan.", kind: "FACTUAL", assessment: "CONTRADICTED", explanation: "The passage names Tashkent as the capital.", needsExternalVerification: false, evidence: SOURCE_EVIDENCE, correction: { text: "Tashkent is the capital of Uzbekistan.", evidence: SOURCE_EVIDENCE } },
      ],
    },
  };
}

const RESULT_STATES = [
  { name: "source check", fulfil: { json: sourceFixture() }, ready: '[data-verdict-basis="sources"]' },
  { name: "writing-style only", fulfil: { json: analysisFixture("FAKE", 0.87) }, ready: '[data-verdict-basis="statistical"]' },
  { name: "service unavailable", fulfil: { status: 503, json: { error: "fixture" } }, ready: "[data-error-kind]" },
] as const;

for (const theme of THEMES) {
  for (const { path, ready } of PAGES) {
    test(`${path} meets WCAG 2.2 A/AA in automated checks in the ${theme} theme`, async ({ page }) => {
      await prepare(page, theme);
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(page.locator(ready).first()).toBeVisible();
      await expectNoViolations(page, `${path} (${theme})`);
    });
  }

  test(`result states meet WCAG 2.2 A/AA in automated checks in the ${theme} theme`, async ({ page }) => {
    await prepare(page, theme);
    let current: (typeof RESULT_STATES)[number] = RESULT_STATES[0];
    await page.route("**/api/analyze", route => route.fulfill(current.fulfil));
    await page.goto("/");
    for (const state of RESULT_STATES) {
      current = state;
      await page.locator("#analysis-text").fill("Tashkent is a large city. Samarkand is the capital of Uzbekistan.");
      await page.locator(".analyzer-submit").click();
      await expect(page.locator(`.analysis-result ${state.ready}`).first()).toBeVisible();
      await expect(page.locator(".analysis-result")).toHaveAttribute("aria-busy", "false");
      await expectNoViolations(page, `${state.name} result (${theme})`);
    }
  });
}
