import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { SUPPORTED_LOCALES as LOCALES } from "../lib/i18n.ts";
import { accountCopy } from "#src/modules/account/copy/account-copy.ts";
import { HISTORY_RETENTION_SECONDS } from "#src/modules/account/domain/history-payload.ts";
import { SESSION_MAX_AGE_SECONDS } from "#src/modules/account/server/session.ts";
import { activityCopy } from "#src/modules/activity/copy/activity-copy.ts";
import { ACCOUNT_DAYS, ENTRY_DAYS } from "#src/modules/activity/domain/activity.ts";
import { PLAN_RECEIPT_RETENTION_SECONDS } from "#src/modules/billing/application/plan-service.ts";
import { SUPPORT_RECEIPT_RETENTION_SECONDS } from "#src/modules/billing/application/support-service.ts";
import { plansCopy } from "#src/modules/billing/copy/plans-copy.ts";
import { privacyTexts } from "#src/modules/privacy/copy/privacy-texts.ts";
import { countryNames } from "#src/modules/privacy/server/operator.ts";
import { botCopy } from "#src/modules/telegram/copy/bot-copy.ts";
import { telegramSupportCopy } from "#src/modules/telegram/copy/telegram-ui.ts";

const operator = { name: "Example Person", contact: { href: "mailto:privacy@rufact.example", text: "privacy@rufact.example" }, country: countryNames("DE") };
const full = privacyTexts({ operator, ownModel: true }), bare = privacyTexts({ operator: null, ownModel: false });
const wordsOf = text => JSON.stringify(text);
const days = seconds => String(seconds / 86_400);

test("the page says the same in every language", () => {
  const shape = text => text.sections.map(({ id, text: paragraphs, rows, after, links }) => [id, paragraphs.length, rows?.length, after?.length, links?.map(({ href }) => href)]);
  assert.deepEqual(full.en.sections.map(({ id }) => id), bare.en.sections.map(({ id }) => id));
  for (const texts of [full, bare]) for (const locale of LOCALES) {
    assert.deepEqual(shape(texts[locale]), shape(texts.en), locale);
    assert.doesNotMatch(wordsOf(texts[locale]), /undefined|NaN|null|\$\{/u);
    // Periods and names of cookies are numbers and Latin words in every language, so they can be compared.
    for (const [index, section] of texts[locale].sections.entries()) for (const [row, [, detail]] of (section.rows ?? []).entries()) {
      const numbers = value => (value.match(/\d+/gu) ?? []).sort();
      assert.deepEqual(numbers(detail), numbers(texts.en.sections[index].rows[row][1]), `${locale}: ${detail}`);
    }
  }
});

test("records of visits are described only when they can be switched on, together with who sees them", () => {
  for (const locale of LOCALES) {
    const words = wordsOf(full[locale]);
    for (const part of [operator.name, operator.contact.href, operator.country[locale], "rufact_visits", "IP", activityCopy[locale].agree]) assert.ok(words.includes(part), `${locale}: ${part}`);
    // Recording may have been switched off again. What was stored before is still there, and the page must say so.
    const { text, rows } = bare[locale].sections.find(({ id }) => id === "records");
    for (const part of [String(ENTRY_DAYS), String(ACCOUNT_DAYS), "Telegram ID", "@username"]) assert.ok(text.join(" ").includes(part), `${locale}: ${part}`);
    assert.equal(rows, undefined);
    assert.doesNotMatch(wordsOf(bare[locale]), /rufact_visits|Example Person|Render/u);
  }
});

test("the question names everything that is recorded, and so does the page", () => {
  const recorded = { uz: ["mamlakat", "shahar", "brauzer", "tizim", "qurilma"], ru: ["стран", "город", "браузер", "систем", "устройство"], en: ["country", "city", "browser", "system", "device"] };
  for (const locale of LOCALES) {
    const page = full[locale].sections.find(({ id }) => id === "records").rows.map(([, detail]) => detail).join(" ");
    for (const part of ["Telegram ID", "@username", "IP", ...recorded[locale]]) {
      assert.ok(activityCopy[locale].what.includes(part), `question, ${locale}: ${part}`);
      assert.ok(page.includes(part), `page, ${locale}: ${part}`);
    }
    assert.ok(activityCopy[locale].wholeAccount.includes(activityCopy[locale].stop), "the button is named as it is written");
  }
});

test("every period in the texts is the one in the code", () => {
  const [plan, support] = [days(PLAN_RECEIPT_RETENTION_SECONDS), days(SUPPORT_RECEIPT_RETENTION_SECONDS)];
  for (const locale of LOCALES) {
    for (const period of [plan, support]) assert.match(telegramSupportCopy[locale].retention, new RegExp(`\\b${period}\\b`, "u"));
    assert.match(plansCopy[locale].signInText, new RegExp(`\\b${plan}\\b`, "u"));
    assert.match(accountCopy[locale].onText, new RegExp(`\\b${days(HISTORY_RETENTION_SECONDS)}\\b`, "u"));
    assert.match(botCopy[locale].privacy, new RegExp(`\\b${ENTRY_DAYS}\\b`, "u"));
    const row = (id, index) => full[locale].sections.find(section => section.id === id).rows[index][1];
    assert.match(row("browser", 0), new RegExp(`\\b${days(SESSION_MAX_AGE_SECONDS)}\\b`, "u"));
    assert.match(row("records", 0), new RegExp(`\\b${ACCOUNT_DAYS}\\b`, "u"));
    assert.match(row("records", 1), new RegExp(`\\b${ENTRY_DAYS}\\b`, "u"));
    assert.match(row("payments", 0), new RegExp(`\\b${plan}\\b`, "u"));
    assert.match(row("payments", 1), new RegExp(`\\b${support}\\b`, "u"));
  }
  // These have no constant of their own.
  const bot = readFileSync(new URL("../src/modules/telegram/application/handle-message.ts", import.meta.url), "utf8");
  assert.match(bot, /set\(languageKey, locale, 30 \* 86_400\)/u);
  const gate = readFileSync(new URL("../src/modules/billing/server/plan-gate.ts", import.meta.url), "utf8");
  assert.match(gate, /free:day:[^\n]+172_800/u);
});

test("no text still says that only the Telegram ID is known", () => {
  for (const locale of LOCALES) {
    const [page] = full[locale].sections.find(({ id }) => id === "sign-in").text;
    assert.equal(page.split("@username").length, 3, "the page also says when the name is stored");
    for (const text of [accountCopy[locale].signInText, plansCopy[locale].signInText, page]) {
      assert.doesNotMatch(text, /only your (?:numeric )?Telegram id|только (?:числовой|ваш идентификатор)|Faqat Telegram identifikatori|faqat raqamli/iu);
    }
    assert.match(accountCopy[locale].signInText, /@username/u);
  }
});
