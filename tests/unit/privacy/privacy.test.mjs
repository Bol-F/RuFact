import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

import { SUPPORTED_LOCALES as LOCALES } from "#src/shared/i18n/i18n.ts";
import { accountCopy } from "#src/modules/account/copy/account-copy.ts";
import { HISTORY_RETENTION_SECONDS } from "#src/modules/account/domain/history-payload.ts";
import { SESSION_MAX_AGE_SECONDS } from "#src/modules/account/domain/session-ticket.ts";
import { SESSION_COOKIE } from "#src/modules/account/server/session.ts";
import { activityCopy } from "#src/modules/activity/copy/activity-copy.ts";
import { ACCOUNT_DAYS, ENTRY_DAYS, NOTICE_VERSION } from "#src/modules/activity/domain/activity.ts";
import { VISITS_COOKIE } from "#src/modules/activity/domain/visits-cookie.ts";
import { PLAN_RECEIPT_RETENTION_SECONDS, SUPPORT_RECEIPT_RETENTION_SECONDS } from "#src/modules/billing/domain/retention.ts";
import { plansCopy } from "#src/modules/billing/copy/plans-copy.ts";
import { agreementCopy } from "#src/modules/privacy/copy/agreement-copy.ts";
import { AGREED_COOKIE, AGREEMENT_SECONDS, AGREEMENT_VERSION } from "#src/modules/privacy/domain/agreement.ts";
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

const section = (text, id) => text.sections.find(found => found.id === id);
/** Everything one section says, as one line. */
const said = (text, id) => { const { text: paragraphs, rows = [], after = [] } = section(text, id); return [...paragraphs, ...rows.flat(), ...after].join(" "); };
const OWNER = { uz: /sayt egasi/iu, ru: /владел[её]?ц/iu, en: /site’s owner/iu };

test("records of visits are described only when they can be switched on, together with who sees them", () => {
  for (const locale of LOCALES) {
    const words = wordsOf(full[locale]);
    for (const part of [operator.name, operator.contact.href, operator.country[locale], "rufact_visits", "IP"]) assert.ok(words.includes(part), `${locale}: ${part}`);
    // Recording may have been switched off again. What was stored before is still there, and the page must say so.
    const { rows } = section(bare[locale], "records"), text = said(bare[locale], "records");
    for (const part of [String(ENTRY_DAYS), String(ACCOUNT_DAYS), "Telegram ID", "@username"]) assert.ok(text.includes(part), `${locale}: ${part}`);
    assert.match(text, OWNER[locale]);
    assert.equal(rows, undefined);
    assert.doesNotMatch(wordsOf(bare[locale]), /rufact_visits|Example Person|Render/u);
  }
});

test("the box in front of the site names what is kept and who sees it, and so do the policy and the account page", () => {
  const short = {
    uz: ["tashqi", "tashrif", "IP", "qurilma", "tekshirgan matn", "AI chat", "saqlan"], ru: ["внешним", "посещения", "IP", "устройство", "проверенные тексты", "AI-чат", "сохраня"],
    en: ["outside", "visits", "IP", "device", "checked texts", "AI chats", "saved"],
  };
  const recorded = { uz: ["mamlakat", "shahar", "brauzer", "tizim", "qurilma"], ru: ["стран", "город", "браузер", "систем", "устройств"], en: ["country", "city", "browser", "system", "device"] };
  for (const locale of LOCALES) {
    const { label, what } = agreementCopy[locale];
    assert.ok(label[1].length > 5, "the words that open the policy");
    for (const text of [what, said(full[locale], "agreement")]) {
      for (const part of short[locale]) assert.ok(text.toLowerCase().includes(part.toLowerCase()), `${locale}: ${part}`);
      assert.match(text, OWNER[locale]);
    }
    assert.match(activityCopy[locale].on("1"), OWNER[locale]);
    const page = section(full[locale], "records").rows.map(([, detail]) => detail).join(" ").toLowerCase();
    for (const part of ["telegram id", "@username", "ip", ...recorded[locale]]) assert.ok(page.includes(part), `page, ${locale}: ${part}`);
  }
});

test("the policy says that the owner reads texts and chats, and what stays after an account is deleted", () => {
  const reads = { uz: /matnlar[^.]*suhbatlar[^.]*o‘qi/u, ru: /(?:читать|прочитать)[^.]*текст[^.]*разговор|текст[^.]*разговор[^.]*(?:читать|прочитать)/u, en: /read the texts you checked and your AI chats/u };
  const erased = { uz: /butunlay/u, ru: /окончательно/u, en: /erased for good/u };
  for (const locale of LOCALES) {
    assert.match(said(full[locale], "records"), reads[locale], locale);
    const removal = section(full[locale], "delete").text.find(paragraph => paragraph.includes("Telegram ID"));
    assert.match(removal, new RegExp(`\\b${ENTRY_DAYS}\\b`, "u"));
    assert.match(removal, OWNER[locale]);
    assert.match(removal, erased[locale]);
    for (const part of ["@username", "IP"]) assert.ok(removal.includes(part), `${locale}: ${part}`);
    // The same is said right where somebody deletes the account, before the last button.
    const before = activityCopy[locale].deleteText;
    assert.match(before, new RegExp(`\\b${ENTRY_DAYS}\\b`, "u"));
    assert.match(before, OWNER[locale]);
    assert.ok(before.includes("IP"), locale);
  }
});

test("every cookie of a visitor stands in the policy by its name", () => {
  for (const locale of LOCALES) {
    const names = section(full[locale], "browser").rows.map(([name]) => name);
    for (const cookie of [SESSION_COOKIE, AGREED_COOKIE, VISITS_COOKIE]) assert.ok(names.includes(cookie), `${locale}: ${cookie}`);
    const [, detail] = section(full[locale], "browser").rows.find(([name]) => name === AGREED_COOKIE);
    assert.match(detail, new RegExp(`\\b${AGREEMENT_SECONDS / 86_400}\\b`, "u"));
    assert.ok(said(full[locale], "agreement").includes(AGREEMENT_VERSION));
  }
  assert.equal(AGREEMENT_VERSION, String(NOTICE_VERSION));
});

test("no text still promises what was true before: that nobody reads the texts, or that everything goes at once", () => {
  const files = ["src/modules", "src/shared"].flatMap(folder => readdirSync(new URL(`../../../${folder}`, import.meta.url), { recursive: true }).filter(name => /copy[\\/].+\.ts$|i18n\.ts$|privacy-texts\.ts$/u.test(name)).map(name => `../../../${folder}/${name.replaceAll("\\", "/")}`));
  assert.ok(files.length > 10);
  for (const file of files) {
    const text = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(text, /nobody (?:else )?(?:can )?reads? (?:them|your)|not (?:shown|visible) to the (?:site’s )?owner[^.]*texts|никто (?:не )?(?:читает|прочит)|ularni hech kim o‘qi/iu, file);
    assert.doesNotMatch(text, /deletes? everything (?:about you )?at once|всё (?:удаляется|удалится) сразу|hammasi darhol o‘chiriladi/iu, file);
  }
});

test("the texts say that only the owner sees the records and where to ask, and none promises a look at them", () => {
  const only = { uz: /faqat sayt egasi[^.]*ko‘radi/u, ru: /видит только владелец сайта/u, en: /only (?:to )?the site’s owner/u };
  const ask = { uz: /manzilga yozing|unga yozing: manzil/u, ru: /напишите по адресу|адрес есть в политике/u, en: /address in the policy|to the address|address is in the policy/u };
  for (const locale of LOCALES) {
    for (const text of [said(full[locale], "records"), activityCopy[locale].on("1")]) { assert.match(text, only[locale], locale); assert.match(text, ask[locale], locale); }
    assert.match(said(full[locale], "delete"), ask[locale], locale);
    assert.ok(section(full[locale], "contact").links.length, "the address is there");
    // Without an owner's name there is no address, so nobody is sent to one.
    assert.doesNotMatch(said(bare[locale], "delete"), ask[locale], locale);
  }
  const files = ["account/ui/TelegramLogin.tsx", "account/copy/account-copy.ts", "activity/copy/activity-copy.ts", "privacy/copy/privacy-texts.ts", "privacy/copy/agreement-copy.ts", "chat/copy/chat-guide.ts", "telegram/copy/bot-copy.ts", "telegram/copy/telegram-ui.ts"];
  for (const file of files) {
    const text = readFileSync(new URL(`../../../src/modules/${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(text, /see (?:and|or) delete (?:it|my data|the records|what is stored)|see the records about you|you see all of this|you can see them, stop/iu, file);
    assert.doesNotMatch(text, /посмотреть (?:и|или) удалить (?:её|мои данные|записи|то, что)|посмотреть записи|всё это видите вы|показать ваши записи/iu, file);
    assert.doesNotMatch(text, /yozuvlarni ko‘r(?:asiz|ish)|ma’lumotlar(?:im)?ni ko‘rish|yozuvlaringizni ko‘rsatish|hammasini siz hisob sahifasida/iu, file);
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
  const bot = readFileSync(new URL("../../../src/modules/telegram/application/handle-message.ts", import.meta.url), "utf8");
  assert.match(bot, /set\(languageKey, locale, 30 \* 86_400\)/u);
  const gate = readFileSync(new URL("../../../src/modules/billing/server/plan-gate.ts", import.meta.url), "utf8");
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
