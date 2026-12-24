import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { Redis } from "@upstash/redis";
import { formatTelegramAssessment, formatTelegramCalculation, formatTelegramChat } from "#src/modules/telegram/application/format.ts";
import { conversationKeys } from "#src/modules/telegram/application/conversation-keys.ts";
import { handleTelegramMessage } from "#src/modules/telegram/application/handle-message.ts";
import { privateChatName } from "#src/modules/telegram/infrastructure/bot-api.ts";
import { richMessageText } from "#src/modules/telegram/application/rich-message.ts";
import { parseTelegramUpdate, verifyTelegramSecret } from "#src/modules/telegram/application/updates.ts";
import { botCopy } from "#src/modules/telegram/copy/bot-copy.ts";
import { isTelegramLoginRequest, telegramAgreementCopy, telegramAgreementKeyboard, telegramButtonCommand, telegramKeyboard, telegramLoginCopy, telegramLoginKeyboard, telegramNotice } from "#src/modules/telegram/copy/telegram-ui.ts";
import { arithmeticCopy, evaluateArithmeticClaim } from "#src/modules/verification/domain/arithmetic.ts";

const message = { updateId: 1, chatId: 123, messageId: 42, text: "Ўзбекистон пойтахти Тошкент.", language: "uz" };
const assessment = {
  status: "complete", provider: "gemini", label: "REAL", certainty: "high",
  explanation: "Manba tasdiqlaydi.", warningSigns: [], claims: [],
  sources: [{ id: "s1", title: "Official source", url: "https://example.org/source" }],
  externalSourcesChecked: true, searchQueries: [], model: "test", promptVersion: "misinfo-tavily-v3",
};

/** Somebody who has agreed to the privacy policy, unless the test says otherwise. */
function harness({ agreed = "2" } = {}) {
  const values = new Map(agreed === null ? [] : [["agreed:hashed-123", agreed]]);
  const sent = [];
  const assessed = [];
  const limits = [];
  const ttls = new Map();
  const operations = [];
  const deps = {
    store: {
      get: async key => { operations.push({ method: "get", key }); return values.get(key) ?? null; },
      getMany: async keys => { operations.push({ method: "getMany", keys }); return keys.map(key => values.get(key) ?? null); },
      set: async (key, value, ttl) => { operations.push({ method: "set", key, ttl }); values.set(key, value); ttls.set(key, ttl); },
      setMany: async entries => {
        operations.push({ method: "setMany", entries });
        for (const { key, value, ttl } of entries) { values.set(key, value); ttls.set(key, ttl); }
      },
      setWhile: async (condition, key, value, ttl) => {
        operations.push({ method: "setWhile", key, ttl });
        if (String(values.get(condition.key)) === condition.value) { values.set(key, value); ttls.set(key, ttl); }
      },
      remove: async key => { operations.push({ method: "remove", key }); values.delete(key); },
      removeMany: async keys => { operations.push({ method: "removeMany", keys }); for (const key of keys) values.delete(key); },
      claim: async (key, value) => { operations.push({ method: "claim", key }); if (values.has(key)) return false; values.set(key, value); return true; },
      release: async (key, value) => { operations.push({ method: "release", key }); if (values.get(key) === value) values.delete(key); },
    },
    userKey: id => `hashed-${id}`,
    lockToken: () => "lease-owner",
    limit: async (id, internet) => { limits.push({ id, internet }); return { allowed: true, configured: true }; },
    assess: async (text, locale) => { assessed.push({ text, locale }); return assessment; },
    send: async (incoming, text, locale, chatMode, agreed) => { sent.push({ incoming, text, locale, chatMode, agreed }); },
  };
  return { deps, values, sent, assessed, limits, ttls, operations };
}

test("a chat question uses the chat's limit and never a check's, and stops when that limit is reached", async () => {
  const { deps, limits, sent } = harness();
  let asked = 0;
  const chats = [];
  deps.chat = async () => { asked += 1; return { status: "complete", text: "fixture", sources: [] }; };
  deps.chatLimit = async identifier => { chats.push(identifier); return { allowed: chats.length < 2, configured: true }; };
  await handleTelegramMessage({ ...message, text: "/chat Explain this public statement in detail" }, deps);
  await handleTelegramMessage({ ...message, updateId: 2, text: "/chat Explain another public statement in detail" }, deps);
  assert.deepEqual(chats, ["hashed-123", "hashed-123"]);
  assert.deepEqual(limits.map(item => item.internet), [false, false]);
  assert.equal(asked, 1);
  assert.equal(sent.length, 2);
});

test("a source check counts against the internet limit once, and a chat question after it against its own", async () => {
  const { deps, assessed, limits } = harness();
  await handleTelegramMessage(message, deps);
  assert.equal(assessed.length, 1);
  assert.deepEqual(limits.map(item => item.internet), [false, true]);
  deps.chat = async () => ({ text: "fixture" });
  await handleTelegramMessage({ ...message, updateId: 2, text: "/chat Explain this public statement in detail" }, deps);
  assert.deepEqual(limits.map(item => item.internet), [false, true, false, true]);
  assert.equal(assessed.length, 1);
});

test("Telegram arithmetic checks bypass only the internet budget and return exact reasons and corrections", async () => {
  for (const locale of ["en", "ru", "uz"]) {
    const { deps, sent, assessed, limits } = harness();
    deps.assess = async () => { throw new Error("Arithmetic must not use sources"); };
    const normalLimit = deps.limit;
    deps.limit = async (identifier, internet) => {
      assert.equal(internet, false, "Provider budget must not be charged for calculations");
      return normalLimit(identifier, internet);
    };
    await handleTelegramMessage({ ...message, text: "2+2=4", language: locale }, deps);
    await handleTelegramMessage({ ...message, updateId: 2, text: "/check 2+2=5", language: locale }, deps);
    assert.ok(sent[0].text.includes(arithmeticCopy[locale].correct));
    assert.ok(sent[1].text.includes(arithmeticCopy[locale].incorrect));
    assert.ok(sent[1].text.includes("2+2=5"));
    assert.ok(sent[1].text.includes("2+2 = 4"));
    assert.ok(sent[1].text.includes(arithmeticCopy[locale].note));
    assert.doesNotMatch(sent[1].text, /%|<a |Tavily|Gemini|UNSURE/u);
    assert.equal(sent[1].chatMode, false);
    assert.equal(assessed.length, 0);
    assert.equal(limits.length, 2);
  }
});

test("arithmetic never bypasses Telegram's general abuse limit or protection outages", async () => {
  const { deps, sent, assessed } = harness();
  deps.limit = async (_identifier, internet) => {
    assert.equal(internet, false);
    return { allowed: false, configured: true };
  };
  await handleTelegramMessage({ ...message, text: "2+2=4" }, deps);
  assert.equal(sent[0].text, telegramNotice(botCopy.uz.limited));
  deps.limit = async () => ({ allowed: false, configured: false });
  await assert.rejects(handleTelegramMessage({ ...message, updateId: 2, text: "2+2=5" }, deps), /protection unavailable/u);
  assert.equal(assessed.length, 0);
});

test("Telegram calculations have bounded escaped multilingual formatting with no fabricated sources", () => {
  for (const locale of ["en", "ru", "uz"]) {
    const result = evaluateArithmeticClaim("(1/3 + 1/6) = 1");
    const html = formatTelegramCalculation(result, locale);
    assert.ok(html.includes(arithmeticCopy[locale].title));
    assert.ok(html.includes(arithmeticCopy[locale].original));
    assert.ok(html.includes(arithmeticCopy[locale].why));
    assert.ok(html.includes("(1/3 + 1/6) = 0.5"));
    assert.ok(html.length < 4096);
    assert.doesNotMatch(html, /%|<a |Tavily|Gemini/u);
  }
  const poisoned = formatTelegramCalculation({
    ...evaluateArithmeticClaim("2+2=5"), expression: "<b>wrong</b>", left: "<a href='bad'>", correction: "<script>4</script>",
  }, "en");
  assert.match(poisoned, /&lt;b&gt;wrong&lt;\/b&gt;/u);
  assert.match(poisoned, /&lt;script&gt;4&lt;\/script&gt;/u);
  assert.doesNotMatch(poisoned, /<a href='bad'>|<script>/u);
});

test("arithmetic delivery retries reuse the cached result without charging a second request", async () => {
  const { deps, limits, sent, assessed, values } = harness();
  const original = deps.send;
  const incoming = { ...message, text: "2+2=5", language: "en" };
  deps.send = async () => { throw new Error("Offline"); };
  await assert.rejects(handleTelegramMessage(incoming, deps));
  assert.ok(values.get("update:1:reply").includes("2+2 = 4"));
  deps.send = original;
  await handleTelegramMessage(incoming, deps);
  assert.equal(limits.length, 1);
  assert.equal(assessed.length, 0);
  assert.equal(sent.length, 1);
  assert.equal(await handleTelegramMessage(incoming, deps), "duplicate");
});

test("Telegram chat sends an equation to the check, and keeps its normal conversation lifecycle", async () => {
  const { deps, values, sent, assessed, limits, ttls } = harness();
  let calls = 0;
  deps.chat = async () => { calls++; return { status: "complete", text: "Factual answer", sources: assessment.sources }; };
  await handleTelegramMessage({ ...message, text: "/chat 2+2=5", language: "en" }, deps);
  await handleTelegramMessage({ ...message, updateId: 2, text: "0.1+0.2=0.3", language: "en" }, deps);
  assert.equal(calls, 0);
  assert.equal(assessed.length, 0);
  assert.equal(limits.filter(limit => limit.internet).length, 0);
  assert.equal(values.get("mode:hashed-123"), "chat");
  assert.equal(JSON.parse(values.get("chat:hashed-123")).length, 4);
  assert.equal(ttls.get("chat:hashed-123"), 1800);
  assert.match(sent[0].text, /\/check/u);
  assert.ok(!sent[0].text.includes("2+2 = 4"), "The chat never judges a claim, an equation included");
  assert.doesNotMatch(sent[0].text, /%|<a |Sources/u);
  await handleTelegramMessage({ ...message, updateId: 3, text: "Tashkent is the capital of Uzbekistan?", language: "en" }, deps);
  assert.equal(calls, 1);
  assert.equal(limits.filter(limit => limit.internet).length, 1);
});

test("unsupported equations and mixed claims still use Telegram's source-check route", async () => {
  for (const text of ["2+2=4 and Samarkand is the capital.", "1/0=0", "2^3=8"]) {
    const { deps, assessed, limits } = harness();
    await handleTelegramMessage({ ...message, text }, deps);
    assert.deepEqual(assessed, [{ text, locale: "uz" }]);
    assert.equal(limits.filter(limit => limit.internet).length, 1);
  }
});

test("webhook requires a strong exact shared secret", () => {
  const secret = "telegram-test-secret-at-least-32-chars";
  assert.equal(verifyTelegramSecret(secret, secret), true);
  assert.equal(verifyTelegramSecret(secret + "x", secret), false);
  assert.equal(verifyTelegramSecret(null, secret), false);
  assert.equal(verifyTelegramSecret("short", "short"), false);
  assert.equal(verifyTelegramSecret(" "+secret, secret), false);
});

test("only valid private human messages are accepted; captions and forwarded text work", () => {
  const raw = { update_id: 1, message: { message_id: 42, chat: { id: 123, type: "private" }, from: { id: 123, is_bot: false, language_code: "uz" }, text: message.text, forward_origin: { type: "channel" } } };
  assert.deepEqual(parseTelegramUpdate(raw), { ...message, forwarded: true });
  assert.equal(parseTelegramUpdate({ ...raw, message: { ...raw.message, chat: { id: 123, type: "group" } } }), null);
  assert.equal(parseTelegramUpdate({ ...raw, message: { ...raw.message, from: { id: 999, is_bot: false } } }), null);
  assert.equal(parseTelegramUpdate({ ...raw, update_id: "1" }), null);
  assert.equal(parseTelegramUpdate({ ...raw, message: { ...raw.message, from: { id: 123, is_bot: true } } }), null);
  assert.equal(parseTelegramUpdate({ ...raw, message: { ...raw.message, text: undefined, caption: "Photo caption" } }).text, "Photo caption");
});

const paragraph = text => ({ type: "paragraph", text });

test("a rich message is read as plain text, in the order a person reads it", () => {
  const photo = caption => ({ type: "photo", photo: [{ file_id: "x", width: 1, height: 1 }], ...(caption ? { caption } : {}) });
  const cell = text => ({ ...(text === undefined ? {} : { text }), align: "left", valign: "top" });
  const blocks = [
    { type: "heading", size: 1, text: "Yangi yo‘l ochildi" },
    { type: "anchor", name: "top" },
    paragraph(["Toshkentda ", { type: "bold", text: ["12 ", { type: "italic", text: "kilometr" }] }, " yo‘l ", { type: "url", text: "qurildi", url: "https://example.uz/hidden" }, { type: "anchor", name: "a" }, ".", { type: "custom_emoji", custom_emoji_id: "1", alternative_text: "🚧" }]),
    { type: "divider" },
    { type: "list", items: [
      { label: "•", blocks: [paragraph("birinchi")] },
      { label: "•", has_checkbox: true, blocks: [paragraph("ikkinchi"), { type: "list", items: [{ label: "1.", type: "1", value: 1, blocks: [paragraph("ichki")] }] }] },
      { label: "•", blocks: [photo()] },
    ] },
    { type: "blockquote", blocks: [paragraph("Ish tugadi.")], credit: "Vazir" },
    { type: "expandable_blockquote", blocks: [paragraph("Bir marta.")], text: "Bir marta." },
    { type: "pullquote", text: "Muhim gap", credit: { type: "italic", text: "Muallif" } },
    { type: "table", caption: "Aholi", cells: [
      [{ ...cell(), is_header: true }, cell("2023"), cell({ type: "bold", text: "2024" })],
      [cell("Shahar\nva tuman"), cell(), cell("3 mln")],
      [cell(), cell(""), cell()],
    ] },
    { type: "details", summary: "Batafsil", blocks: [paragraph("Yashirin matn")] },
    { type: "slideshow", blocks: [photo({ text: "Birinchi surat", credit: "UzA" }), photo()], caption: { text: "Suratlar" } },
    { type: "map", location: { latitude: 1, longitude: 1 }, zoom: 1, width: 1, height: 1, caption: { text: "Xarita" } },
    { type: "mathematical_expression", expression: "2+2=4" },
    { type: "pre", text: "a = 1\nb = 2", language: "python" },
    paragraph(["Formula ", { type: "mathematical_expression", expression: "x^2" }, ", ", { type: "button", button: { text: "havola", url: "https://example.uz" } }]),
    { type: "buttons", buttons: [{ text: "Obuna bo‘ling", url: "https://example.uz" }] },
    { type: "footer", text: "Manba: UzA" },
  ];
  assert.equal(richMessageText({ blocks, is_rtl: true }), [
    "Yangi yo‘l ochildi", "Toshkentda 12 kilometr yo‘l qurildi.🚧",
    "• birinchi", "• ikkinchi", "1. ichki",
    "Ish tugadi.", "Vazir", "Bir marta.", "Muhim gap", "Muallif",
    "Aholi", "| 2023 | 2024", "Shahar va tuman |  | 3 mln",
    "Batafsil", "Yashirin matn", "Birinchi surat", "UzA", "Suratlar", "Xarita", "2+2=4", "a = 1", "b = 2",
    "Formula x^2, havola", "Manba: UzA",
  ].join("\n"));
  for (const type of ["animation", "audio", "document", "photo", "video", "voice_note"]) {
    assert.equal(richMessageText({ blocks: [{ type, caption: { text: "Izoh" } }] }), "Izoh", type);
  }
});

test("what is unknown or broken in a rich message is left out, and the rest is still read", () => {
  const known = paragraph("Matn");
  for (const odd of [
    null, 7, "text", [], [known], {}, { type: "unsupported" }, { type: "hologram", text: "x", blocks: [known] }, { type: "__proto__", text: "x" }, { type: ["paragraph"], text: "x" },
    { type: "paragraph" }, { type: "paragraph", text: null }, { type: "paragraph", text: 5 }, { type: "paragraph", text: { type: "bold" } }, { type: "paragraph", text: [null, {}, { type: "button" }, { type: "custom_emoji", alternative_text: {} }] },
    { type: "list" }, { type: "list", items: "x" }, { type: "list", items: [null, 1, {}, { label: "•" }, { label: {}, blocks: {} }] },
    { type: "table" }, { type: "table", cells: [null, {}, [null, 1, {}]] }, { type: "photo", caption: "x" }, { type: "details", summary: {}, blocks: 1 }, { type: "blockquote", blocks: { type: "paragraph" } },
  ]) assert.equal(richMessageText({ blocks: [odd, known, odd] }), "Matn", JSON.stringify(odd));
  assert.equal(richMessageText({ blocks: [paragraph(["Bu ", { type: "not_known_yet", text: "yolg‘on" }, " emas"])] }), "Bu yolg‘on emas", "no word is lost inside a sentence");
  for (const message of [undefined, null, "x", 1, [], {}, { blocks: null }, { blocks: "x" }, { blocks: known }, { blocks: [] }]) assert.equal(richMessageText(message), "");
});

test("the largest rich message that Telegram allows is read whole, and beyond that nothing is read instead of a part", () => {
  const inside = (levels, wrap, value) => Array.from({ length: levels }).reduce(wrap, value);
  const formats = (levels, text) => inside(levels, value => ({ type: "bold", text: ["", value] }), text);
  const lists = (levels, block) => inside(levels, value => ({ type: "list", items: [{ label: "•", blocks: [value] }] }), block);
  assert.equal(richMessageText({ blocks: [lists(16, paragraph(formats(16, "ich")))] }), `${"• ".repeat(16)}ich`);
  const emoji = "🙂".repeat(32_768);
  assert.equal(richMessageText({ blocks: [paragraph(emoji)] }), emoji);
  const table = Array.from({ length: 499 }, () => Array.from({ length: 20 }, () => ({ text: ["1", { type: "bold", text: "2" }] })));
  assert.equal(richMessageText({ blocks: [{ type: "table", cells: table }] }), Array(499).fill(Array(20).fill("12").join(" | ")).join("\n"));

  const known = paragraph("Matn");
  for (const [name, odd] of [
    ["formats", paragraph(formats(100_000, "x"))], ["lists", lists(100_000, known)], ["bare lists of parts", paragraph(inside(100_000, value => [value], "x"))],
    ["parts", paragraph(Array(100_001).fill(""))], ["rows", { type: "table", cells: Array(100_001).fill([]) }], ["blocks", { type: "details", blocks: Array(100_001).fill(null) }],
    ["one long text", paragraph("x".repeat(131_073))], ["many long texts", { type: "list", items: Array(33).fill({ label: "•", blocks: [paragraph("x".repeat(4_096))] }) }],
  ]) assert.equal(richMessageText({ blocks: [known, odd, known] }), "", name);
});

test("the text of a rich message is taken only when there is no other, and the rest of the message counts as before", async () => {
  const at = Date.parse("2026-12-20T09:00:00Z") / 1000;
  const rich_message = { blocks: [{ type: "heading", size: 2, text: "Yangilik" }, paragraph(message.text)] };
  const raw = more => ({ update_id: 1, message: { message_id: 42, chat: { id: 123, type: "private" }, from: { id: 123, is_bot: false, language_code: "uz" }, rich_message, ...more } });
  const text = `Yangilik\n${message.text}`;
  assert.deepEqual(parseTelegramUpdate(raw()), { ...message, text });
  const origin = { type: "channel", message_id: 7, date: at, chat: { type: "channel", id: -1001234567890 } };
  const forwarded = parseTelegramUpdate(raw({ forward_origin: origin, media_group_id: "9" }), { referenceDate: "2026-12-22", entries: [] });
  assert.deepEqual(forwarded, { ...message, text, album: "9", forwarded: true, forwardedFrom: null, postedOn: "2026-12-20" });
  assert.equal(parseTelegramUpdate(raw({ text: "Matn" })).text, "Matn");
  assert.equal(parseTelegramUpdate(raw({ caption: "Izoh" })).text, "Izoh");
  assert.equal(parseTelegramUpdate(raw({ successful_payment: {} })), null, "a payment never becomes a text");
  assert.equal(parseTelegramUpdate(raw({ chat: { id: 123, type: "group" } })), null);

  const { deps, assessed, sent } = harness();
  await handleTelegramMessage({ ...message, text: "/chat" }, deps);
  await handleTelegramMessage({ ...forwarded, updateId: 2 }, deps);
  assert.deepEqual(assessed, [{ text, locale: "uz" }], "a forwarded one is checked even while AI chat is on");
  const command = parseTelegramUpdate(raw({ rich_message: { blocks: [paragraph([{ type: "bot_command", text: "/check", bot_command: "/check" }, " Toshkent poytaxt."])] } }));
  await handleTelegramMessage({ ...command, updateId: 3 }, deps);
  assert.deepEqual([assessed[1].text, sent[2].chatMode], ["Toshkent poytaxt.", false]);
});

test("source checking handles Uzbek Cyrillic and completed deliveries are deduplicated", async () => {
  const { deps, sent, assessed, limits, values } = harness();
  assert.equal(await handleTelegramMessage(message, deps), "done");
  assert.deepEqual(assessed, [{ text: message.text, locale: "uz" }]);
  assert.match(sent[0].text, /https:\/\/example.org\/source/);
  assert.equal(limits.filter(limit => limit.internet).length, 1);
  assert.equal(await handleTelegramMessage(message, deps), "duplicate");
  assert.equal(sent.length, 1);
  assert.equal(assessed.length, 1);
  assert.equal(values.has("update:1:reply"), false);
});

test("language commands persist without consuming the internet budget", async () => {
  const { deps, assessed, sent, limits } = harness();
  await handleTelegramMessage({ ...message, text: "/en" }, deps);
  await handleTelegramMessage({ ...message, updateId: 2, text: "/check Tashkent is the capital of Uzbekistan." }, deps);
  assert.equal(sent[0].locale, "en");
  assert.deepEqual(assessed, [{ text: "Tashkent is the capital of Uzbekistan.", locale: "en" }]);
  assert.equal(limits.filter(limit => limit.internet).length, 1);
});

test("forget deletes language settings and help, invalid lengths and media never search", async () => {
  const { deps, values, assessed } = harness();
  await handleTelegramMessage({ ...message, text: "/ru" }, deps);
  await handleTelegramMessage({ ...message, updateId: 2, text: "/forget" }, deps);
  assert.equal(values.has("language:hashed-123"), false);
  for (const [index, text] of ["/help", "/privacy", "", "a".repeat(5001)].entries()) {
    await handleTelegramMessage({ ...message, updateId: index + 3, text }, deps);
  }
  assert.equal(assessed.length, 0);
});

test("delivery retries reuse a cached reply without another search or rate-limit charge", async () => {
  const { deps, assessed, limits, sent, values } = harness();
  const original = deps.send;
  deps.send = async () => { throw new Error("Transport unavailable"); };
  await assert.rejects(handleTelegramMessage(message, deps));
  assert.equal(values.has("update:1:lock"), false);
  assert.equal(values.has("update:1:done"), false);
  deps.send = original;
  await handleTelegramMessage(message, deps);
  assert.equal(assessed.length, 1);
  assert.equal(limits.length, 2);
  assert.equal(sent.length, 1);
});

test("concurrent deliveries wait for the original and do not call providers", async () => {
  const { deps, values, assessed } = harness();
  values.set("update:1:lock", "another-owner");
  assert.equal(await handleTelegramMessage(message, deps), "busy");
  assert.equal(assessed.length, 0);
});

test("quota denial and protection outages never call providers", async () => {
  const { deps, assessed, sent } = harness();
  deps.limit = async () => ({ allowed: false, configured: true });
  await handleTelegramMessage(message, deps);
  assert.equal(sent[0].text, telegramNotice(botCopy.uz.limited));
  deps.limit = async () => ({ allowed: false, configured: false });
  await assert.rejects(handleTelegramMessage({ ...message, updateId: 2 }, deps));
  assert.equal(assessed.length, 0);
});

test("failed checks are never presented as true and unsafe links are omitted", () => {
  assert.equal(formatTelegramAssessment({ status: "unavailable", provider: "gemini", reason: "rate-limited" }, "en"), botCopy.en.unavailable);
  const result = formatTelegramAssessment({ ...assessment, explanation: "<b>Claim</b>", sources: [{ id: "x", title: "Fake", url: "javascript:alert(1)" }], claims: Array.from({ length: 6 }, () => ({ quote: "x".repeat(320), explanation: "y".repeat(500) })) }, "en");
  assert.ok(result.length <= 4096);
  assert.doesNotMatch(result, /javascript:/);
  assert.match(result, /&lt;b&gt;Claim&lt;\/b&gt;/);
});

function contradictedClaim(overrides = {}) {
  return {
    id: "capital-claim", quote: "Samarkand is the capital of Uzbekistan.",
    kind: "FACTUAL", assessment: "CONTRADICTED", needsExternalVerification: false,
    explanation: "The cited source identifies Tashkent, not Samarkand, as Uzbekistan’s capital.",
    evidence: [{ sourceId: "s1", quote: "The capital of the Republic of Uzbekistan is the city of Tashkent." }],
    correction: {
      text: "Tashkent is the capital of Uzbekistan.",
      evidence: [{ sourceId: "s1", quote: "The capital of the Republic of Uzbekistan is the city of Tashkent." }],
    },
    ...overrides,
  };
}

test("Telegram shows the original false claim, why and the evidenced correction first", () => {
  const supported = { ...contradictedClaim(), id: "supported", quote: "A separate supported claim.", assessment: "SUPPORTED", correction: null };
  const result = formatTelegramAssessment({ ...assessment, label: "FAKE", promptVersion: "misinfo-tavily-v4", coverage: "complete", claims: [supported, contradictedClaim()] }, "en");
  assert.match(result, /Samarkand is the capital of Uzbekistan\./u);
  assert.match(result, /Why[^\n]*Tashkent, not Samarkand/u);
  assert.match(result, /Correct fact[^\n]*Tashkent is the capital of Uzbekistan\./u);
  assert.match(result, /<a href="https:\/\/example.org\/source">/u);
  assert.match(result, /The capital of the Republic of Uzbekistan is the city of Tashkent\./u);
  assert.ok(result.indexOf("Samarkand is the capital") < result.indexOf("A separate supported claim"));
  assert.ok(result.length <= 4000);
});

test("Telegram localizes reasons and corrections in Russian and Uzbek without losing the claim", () => {
  for (const [locale, why, correction] of [["ru", "Почему", "Верный факт"], ["uz", "Nega", "To‘g‘ri fakt"]]) {
    const result = formatTelegramAssessment({ ...assessment, label: "FAKE", claims: [contradictedClaim()] }, locale);
    assert.ok(result.includes(why));
    assert.ok(result.includes(correction));
    assert.ok(result.includes(contradictedClaim().quote));
  }
});

test("Telegram never invents a correction for legacy or unverified claims", () => {
  const legacy = contradictedClaim({ evidence: undefined, correction: undefined });
  const result = formatTelegramAssessment({ ...assessment, label: "FAKE", claims: [legacy] }, "en");
  assert.ok(result.includes(legacy.explanation));
  assert.doesNotMatch(result, /Correct fact/u);
  const unverified = formatTelegramAssessment({ ...assessment, label: "UNSURE", claims: [contradictedClaim({ assessment: "UNVERIFIED" })] }, "en");
  assert.doesNotMatch(unverified, /Correct fact/u);
});

test("Telegram suppresses corrections without safe matching evidence and escapes complete facts", () => {
  for (const evidence of [[], [{ sourceId: "missing", quote: "An unsupported correction." }], [{ sourceId: "unsafe", quote: "Bad link." }]]) {
    const result = formatTelegramAssessment({ ...assessment, label: "FAKE", sources: [...assessment.sources, { id: "unsafe", title: "Bad", url: "javascript:alert(1)" }], claims: [contradictedClaim({ correction: { text: "Do not display this correction.", evidence } })] }, "en");
    assert.doesNotMatch(result, /Do not display this correction/u);
    assert.doesNotMatch(result, /javascript:/u);
  }
  const claim = contradictedClaim({ quote: "<b>Samarkand</b> is not Tashkent.", explanation: "<script>Untrusted</script> explanation." });
  const result = formatTelegramAssessment({ ...assessment, label: "FAKE", claims: [claim] }, "en");
  assert.match(result, /&lt;b&gt;Samarkand&lt;\/b&gt; is not Tashkent\./u);
  assert.match(result, /&lt;script&gt;Untrusted&lt;\/script&gt; explanation\./u);
  assert.doesNotMatch(result, /<script>/u);
});

test("Telegram packs complete claim blocks rather than truncating negation or reasons", () => {
  const quote = `${"A contextual qualification. ".repeat(8)}Samarkand is not the capital.`;
  const explanation = `${"A detailed reason based on the source. ".repeat(6)}The capital is Tashkent, not Samarkand.`;
  const claim = contradictedClaim({ quote, explanation });
  const result = formatTelegramAssessment({ ...assessment, label: "FAKE", claims: Array.from({ length: 6 }, (_, index) => ({ ...claim, id: `claim-${index}` })) }, "en");
  assert.ok(result.includes(quote));
  assert.ok(result.includes(explanation));
  assert.ok(result.includes("not the capital."));
  assert.ok(result.includes("More claim details"));
  assert.ok(result.length <= 4000);
  assert.doesNotMatch(result, /…/u);
});

test("Telegram does not present a partial source check as all supported", () => {
  const supported = contradictedClaim({ assessment: "SUPPORTED", correction: null });
  const result = formatTelegramAssessment({ ...assessment, promptVersion: "misinfo-tavily-v4", coverage: "partial", claims: [supported] }, "en");
  assert.match(result, /Insufficient \/ mixed evidence/u);
  assert.match(result, /Only some claims were checked/u);
  assert.doesNotMatch(result, /🟢/u);
});

test("localized navigation buttons select language and mode without searching", async () => {
  const { deps, assessed, sent } = harness();
  for (const [index, text] of ["🌐 Til / Language", "🇬🇧 English", "🔎 Check text"].entries()) {
    await handleTelegramMessage({ ...message, updateId: index + 1, text }, deps);
  }
  assert.equal(assessed.length, 0);
  assert.equal(sent[1].locale, "en");
  assert.match(sent[2].text, /Fact-check mode/);
  assert.equal(telegramKeyboard("en", "https://example.org", true).keyboard[0].length, 3);
});

test("AI chat remembers follow-ups, clears context and preserves fact-check mode", async () => {
  const { deps, values, assessed } = harness();
  const conversations = [];
  deps.chat = async messages => { conversations.push(messages); return { status: "complete", text: "Answer [1]", sources: assessment.sources }; };
  for (const [index, text] of ["💬 AI chat", "First question", "Follow-up", "/new", "New question", "/check", "A claim"].entries()) await handleTelegramMessage({ ...message, updateId: index + 1, text }, deps);
  assert.equal(conversations.length, 3);
  assert.equal(conversations[1].length, 3);
  assert.equal(conversations[2].length, 1);
  assert.equal(assessed.length, 1);
  await handleTelegramMessage({ ...message, updateId: 8, text: "/forget" }, deps);
  assert.equal(values.has("chat:hashed-123"), false);
  assert.equal(values.has("mode:hashed-123"), false);
});

test("AI chat delivery retries do not regenerate an answer", async () => {
  const { deps, sent } = harness(); let calls = 0;
  deps.chat = async () => { calls++; return { status: "complete", text: "Answer [1]", sources: assessment.sources }; };
  await handleTelegramMessage({ ...message, text: "/chat" }, deps);
  const original = deps.send;
  deps.send = async () => { throw new Error("Offline"); };
  const follow = { ...message, updateId: 2, text: "Question" };
  await assert.rejects(handleTelegramMessage(follow, deps)); deps.send = original;
  await handleTelegramMessage(follow, deps);
  assert.equal(calls, 1); assert.equal(sent.length, 2);
});

test("a conversation lease serializes separate updates and HTML cannot be injected", async () => {
  const { deps, values, assessed } = harness();
  values.set("conversation:hashed-123:lock", "another-owner");
  assert.equal(await handleTelegramMessage(message, deps), "busy"); assert.equal(assessed.length, 0);
  const html = formatTelegramChat({ status: "complete", text: "<a href='evil'>Oops</a>".repeat(200), sources: assessment.sources }, "en");
  assert.ok(html.length < 4096); assert.match(html, /&lt;a/); assert.doesNotMatch(html, /<a href='evil'/);
});

test("chat mode survives expired content and stops only on an explicit exit", async () => {
  const { deps, values, ttls, assessed } = harness();
  const conversations = [];
  deps.chat = async messages => { conversations.push(messages); return { status: "complete", text: "Answer", sources: [] }; };
  await handleTelegramMessage({ ...message, text: "/chat First factual question" }, deps);
  assert.equal(values.get("mode:hashed-123"), "chat");
  assert.equal(ttls.get("mode:hashed-123"), undefined);
  assert.equal(ttls.get("chat:hashed-123"), 1800);
  values.delete("chat:hashed-123"); // Simulate idle context expiry, not an exit.
  await handleTelegramMessage({ ...message, updateId: 2, text: "Another factual question" }, deps);
  assert.equal(conversations.length, 2);
  assert.equal(conversations[1].length, 1);
  assert.equal(assessed.length, 0);
  await handleTelegramMessage({ ...message, updateId: 3, text: "⏹ Chatni tugatish" }, deps);
  assert.equal(values.has("mode:hashed-123"), false);
  assert.equal(values.has("chat:hashed-123"), false);
  await handleTelegramMessage({ ...message, updateId: 4, text: "A claim" }, deps);
  assert.equal(assessed.length, 1);
});

test("a chat answered while the account was being deleted on the website is not kept", async () => {
  const { deps, values, sent } = harness();
  deps.chat = async () => {
    for (const name of ["agreed", "chat", "mode", "language"]) values.delete(`${name}:hashed-123`);
    return { status: "complete", text: "Answer", sources: [] };
  };
  await handleTelegramMessage({ ...message, text: "/chat First factual question" }, deps);
  assert.equal(sent.length, 1, "the person still gets the answer to what they asked before");
  assert.deepEqual([...values.keys()], ["update:1:done"]);
});

test("introductions have no irrelevant sources and consume no internet quota", async () => {
  const { deps, limits, sent, values } = harness();
  deps.chat = async () => { throw new Error("Should not call provider"); };
  await handleTelegramMessage({ ...message, text: "/chat" }, deps);
  await handleTelegramMessage({ ...message, updateId: 2, text: "who are you ?" }, deps);
  assert.match(sent[1].text, /RuFact/);
  assert.doesNotMatch(sent[1].text, /<a |Manbalar|<i>/);
  assert.equal(limits.filter(limit => limit.internet).length, 0);
  assert.equal(JSON.parse(values.get("chat:hashed-123")).length, 2);
});

test("stop clears chat even after quota denial, and new always starts chat", async () => {
  const { deps, values } = harness();
  await handleTelegramMessage({ ...message, text: "/new" }, deps);
  assert.equal(values.get("mode:hashed-123"), "chat");
  deps.limit = async () => ({ allowed: false, configured: true });
  await handleTelegramMessage({ ...message, updateId: 2, text: "/stop" }, deps);
  assert.equal(values.has("mode:hashed-123"), false);
  const keyboard = telegramKeyboard("en", "https://example.org", false, true);
  assert.equal(keyboard.keyboard[0][1].text, "⏹ End chat");
  assert.equal(keyboard.keyboard[1][1].web_app.url, "https://example.org/chat");
  assert.equal(keyboard.is_persistent, true);
});

test("fresh source checks batch bounded state/cache I/O instead of repeated Redis calls", async () => {
  const { deps, operations, limits, sent, ttls } = harness();
  await handleTelegramMessage(message, deps);
  // Previous implementation: 18 store requests. Two final releases now run together.
  assert.equal(operations.length, 10);
  assert.deepEqual(operations.filter(item => item.method === "get").map(item => item.key), ["update:1:done", "update:1:done"]);
  assert.deepEqual(operations.find(item => item.method === "getMany").keys, [
    "mode:hashed-123", "language:hashed-123", "update:1:reply", "update:1:format", "update:1:locale", "agreed:hashed-123",
  ]);
  const cacheWrite = operations.find(item => item.method === "setMany");
  assert.equal(cacheWrite.entries.length, 3);
  assert.ok(cacheWrite.entries.every(entry => entry.ttl === 86_400));
  assert.equal(ttls.get("update:1:done"), 2 * 86_400);
  assert.equal(limits.length, 2); // Same general + per-user/global source budget wrapper.
  assert.equal(sent[0].chatMode, false);
});

test("existing chat uses a local mode snapshot and migrates its old TTL once per update", async () => {
  const { deps, operations, values, ttls, sent } = harness();
  values.set("mode:hashed-123", "chat");
  ttls.set("mode:hashed-123", 1800); // Earlier deployments expired the preference.
  deps.chat = async () => ({ status: "complete", text: "A sourced answer", sources: assessment.sources });
  await handleTelegramMessage({ ...message, text: "What is the capital of Uzbekistan?" }, deps);
  // Previous implementation: 22 store requests; now 13 operations/12 RTT stages.
  assert.equal(operations.length, 13);
  assert.equal(operations.filter(item => item.method === "set" && item.key === "mode:hashed-123").length, 1);
  assert.equal(ttls.get("mode:hashed-123"), undefined);
  assert.equal(ttls.get("chat:hashed-123"), 1800);
  assert.equal(sent[0].chatMode, true);
  assert.equal(operations.filter(item => item.method === "get" && item.key === "mode:hashed-123").length, 0);
});

test("cached legacy delivery preserves its format and response locale without providers", async () => {
  const { deps, values, limits, assessed, sent, operations } = harness();
  values.set("language:hashed-123", "ru");
  values.set("update:1:reply", "Cached English reply");
  values.set("update:1:locale", "en");
  // A pre-HTML cached reply has no format marker.
  await handleTelegramMessage(message, deps);
  assert.equal(sent[0].text, telegramNotice("Cached English reply"));
  assert.equal(sent[0].locale, "en");
  assert.equal(assessed.length, 0);
  assert.equal(limits.length, 0);
  assert.equal(operations.filter(item => item.method === "getMany").length, 1);
  assert.equal(operations.filter(item => item.method === "get").length, 2);
});

test("failed completion leaves the retry cache and retries never consume providers again", async () => {
  const { deps, values, assessed, sent } = harness();
  const originalSet = deps.store.set;
  deps.store.set = async (key, ...args) => {
    if (key === "update:1:done") throw new Error("Completion write failed");
    return originalSet(key, ...args);
  };
  await assert.rejects(handleTelegramMessage(message, deps), /Completion write failed/);
  assert.equal(sent.length, 1);
  assert.ok(values.has("update:1:reply"));
  assert.equal(values.has("update:1:done"), false);
  assert.equal(values.has("update:1:lock"), false);
  assert.equal(values.has("conversation:hashed-123:lock"), false);
  deps.store.set = originalSet;
  await handleTelegramMessage(message, deps);
  assert.equal(assessed.length, 1);
  assert.equal(sent.length, 2); // At-least-once transport is unchanged.
});

test("cleanup failure after durable completion is still deduplicated", async () => {
  const { deps, values, assessed, sent } = harness();
  deps.store.removeMany = async () => { throw new Error("Cleanup unavailable"); };
  await assert.rejects(handleTelegramMessage(message, deps), /Cleanup unavailable/);
  assert.equal(values.get("update:1:done"), "1");
  assert.ok(values.has("update:1:reply")); // It still has its bounded 24-hour TTL.
  assert.equal(await handleTelegramMessage(message, deps), "duplicate");
  assert.equal(assessed.length, 1);
  assert.equal(sent.length, 1);
});

test("failed batch cache write prevents delivery and releases both leases", async () => {
  const { deps, values, sent } = harness();
  deps.store.setMany = async () => { throw new Error("Cache transaction failed"); };
  await assert.rejects(handleTelegramMessage(message, deps), /Cache transaction failed/);
  assert.equal(sent.length, 0);
  assert.equal(values.has("update:1:reply"), false);
  assert.equal(values.has("update:1:lock"), false);
  assert.equal(values.has("conversation:hashed-123:lock"), false);
});

test("state snapshot errors fail closed before providers and release both leases", async () => {
  const { deps, values, assessed, limits, sent } = harness();
  deps.store.getMany = async () => { throw new Error("State unavailable"); };
  await assert.rejects(handleTelegramMessage(message, deps), /State unavailable/);
  assert.equal(assessed.length, 0);
  assert.equal(limits.length, 0);
  assert.equal(sent.length, 0);
  assert.equal(values.has("update:1:lock"), false);
  assert.equal(values.has("conversation:hashed-123:lock"), false);
});

test("independent lease releases both finish even when one release fails", async () => {
  const { deps } = harness();
  const released = [];
  deps.store.release = async key => {
    released.push(`started:${key}`);
    if (key.startsWith("conversation:")) throw new Error("Conversation release failed");
    await new Promise(resolve => setImmediate(resolve));
    released.push(`finished:${key}`);
  };
  await assert.rejects(handleTelegramMessage(message, deps), /Conversation release failed/);
  assert.deepEqual(released, [
    "started:conversation:hashed-123:lock", "started:update:1:lock", "finished:update:1:lock",
  ]);
});

test("parallel releases cannot remove leases that have a different owner", async () => {
  const { deps, values } = harness();
  deps.send = async () => {
    values.set("conversation:hashed-123:lock", "next-owner");
    values.set("update:1:lock", "next-owner");
  };
  await handleTelegramMessage(message, deps);
  assert.equal(values.get("conversation:hashed-123:lock"), "next-owner");
  assert.equal(values.get("update:1:lock"), "next-owner");
});

test("native Redis SDK batching reduces simulated transport round trips without network", async () => {
  const { deps } = harness();
  // The real database gives back a number where the text of a number was stored.
  const values = new Map([["agreed:hashed-123", 2]]);
  const requests = [];
  function execute(command) {
    const [operation, key, ...args] = command;
    switch (operation.toUpperCase()) {
      case "GET": return values.get(key) ?? null;
      case "MGET": return [key, ...args].map(name => values.get(name) ?? null);
      case "SET":
        if (args.includes("nx") && values.has(key)) return null;
        values.set(key, args[0]);
        return "OK";
      case "DEL": {
        let deleted = 0;
        for (const name of [key, ...args]) if (values.delete(name)) deleted++;
        return deleted;
      }
      case "EVAL": {
        // The other scripts here are the existing token-checked lease releases.
        if (key.startsWith("-- rufact-bot-set-while-v1")) {
          const [condition, name, wanted, value] = args.slice(1);
          if (String(values.get(condition)) === wanted) values.set(name, value);
          return 0;
        }
        const [lease, token] = args.slice(1);
        return values.get(lease) === token && values.delete(lease) ? 1 : 0;
      }
      default: throw new Error(`Unexpected mocked Redis command: ${operation}`);
    }
  }
  // A custom Requester never fetches a URL or reads real credentials. Each call
  // corresponds to one HTTP request in the production SDK transport.
  const redis = new Redis({
    request: async request => {
      requests.push(request);
      return request.path?.length
        ? request.body.map(command => ({ result: execute(command) }))
        : { result: execute(request.body) };
    },
  }).autoPipeline();
  deps.store = {
    get: key => redis.get(key),
    getMany: keys => redis.mget(...keys),
    set: async (key, value, ttl) => { await redis.set(key, value, ttl === undefined ? undefined : { ex: ttl }); },
    setMany: async entries => {
      const transaction = redis.multi();
      for (const { key, value, ttl } of entries) transaction.set(key, value, ttl === undefined ? undefined : { ex: ttl });
      await transaction.exec();
    },
    setWhile: async (condition, key, value, ttl) => { await redis.eval("-- rufact-bot-set-while-v1", [condition.key, key], [condition.value, value, ttl]); },
    remove: async key => { await redis.del(key); },
    removeMany: async keys => { await redis.del(...keys); },
    claim: async (key, token, ttl) => await redis.set(key, token, { nx: true, ex: ttl }) === "OK",
    release: async (key, token) => {
      await redis.eval('if redis.call("GET", KEYS[1]) == ARGV[1] then return redis.call("DEL", KEYS[1]) else return 0 end', [key], [token]);
    },
  };
  await handleTelegramMessage(message, deps);
  assert.equal(requests.length, 9); // Before: 18 transport round trips.
  assert.ok(requests.some(request => request.path?.[0] === "multi-exec" && request.body.length === 3));
  assert.equal(requests.at(-1).body.length, 2); // Both lease releases in one pipeline.
  requests.length = 0;
  values.set("mode:hashed-123", "chat");
  deps.chat = async () => ({ status: "complete", text: "Answer", sources: assessment.sources });
  await handleTelegramMessage({ ...message, updateId: 2, text: "What is the capital of Uzbekistan?" }, deps);
  assert.equal(requests.length, 12); // Before: 22 transport round trips.
});

test("a forwarded post is checked even while AI chat is on, and chat stays on", async () => {
  const { deps, assessed, sent } = harness();
  await handleTelegramMessage({ ...message, updateId: 1, text: "/chat" }, deps);
  await handleTelegramMessage({ ...message, updateId: 2, forwarded: true }, deps);
  assert.deepEqual(assessed, [{ text: message.text, locale: "uz" }]);
  assert.match(sent[1].text, /https:\/\/example.org\/source/);
  await handleTelegramMessage({ ...message, updateId: 3, text: "/help" }, deps);
  assert.doesNotMatch(sent[2].text, /\/donate/);
});


test("the website's sign-in link gets a Telegram login button, never an AI or search request", async () => {
  const { deps, sent, assessed, limits } = harness();
  deps.login = true;
  for (const [index, text] of ["/start login", "/login", "/login@RuFact_bot"].entries()) {
    await handleTelegramMessage({ ...message, updateId: 10 + index, text }, deps);
    assert.ok(sent.at(-1).text.includes(telegramLoginCopy.uz.text.split("\n")[0]), text);
  }
  assert.equal(assessed.length, 0);
  assert.ok(limits.every(limit => !limit.internet));
  assert.deepEqual(telegramLoginKeyboard("en", "https://rufact.vercel.app").inline_keyboard,
    [[{ text: "Sign in to RuFact", login_url: { url: "https://rufact.vercel.app/account" } }]]);
  assert.equal(isTelegramLoginRequest("/start"), false);
  const code = "0f8fad5b-d9cb-469f-a165-70867728950e";
  assert.equal(isTelegramLoginRequest(`/start login_${code}`), true);
  assert.equal(telegramLoginKeyboard("en", "https://rufact.vercel.app", `/start login_${code}`).inline_keyboard[0][0].login_url.url,
    `https://rufact.vercel.app/account?n=${code}`);
  assert.equal(isTelegramLoginRequest("/start login_a&b=c"), false);
  assert.equal(isTelegramLoginRequest("please /login"), false);
});

test("with website sign-in off, /login is just an unknown command", async () => {
  const { deps, sent } = harness();
  await handleTelegramMessage({ ...message, text: "/start login" }, deps);
  assert.ok(!sent[0].text.includes("/login"));
  assert.ok(sent[0].text.includes("RuFact"));
});

test("the day a channel published the post reaches the check, and a day nobody vouches for does not", async () => {
  const at = Date.parse("2026-12-19T20:30:00Z") / 1000; // Already the 20th in Tashkent.
  const forward = (origin) => parseTelegramUpdate({ update_id: 1, message: { message_id: 42, chat: { id: 123, type: "private" }, from: { id: 123, is_bot: false, language_code: "uz" }, text: message.text, forward_origin: origin } }, { referenceDate: "2026-12-22", entries: [] });
  const channel = { type: "channel", message_id: 7, date: at, chat: { type: "channel", id: -1001234567890, username: "some_channel" } };
  const incoming = forward(channel);
  assert.equal(incoming.postedOn, "2026-12-20");
  assert.equal(incoming.forwardedFrom, null, "A known day does not make the channel an official one");
  for (const origin of [{ type: "channel" }, { ...channel, type: "user" }, { ...channel, type: "hidden_user", sender_user_name: "x" }, { ...channel, date: "2026-12-19" }, { ...channel, date: Date.parse("2027-01-05T00:00:00Z") / 1000 }, { ...channel, chat: { ...channel.chat, type: "group" } }]) {
    assert.equal(forward(origin).postedOn, undefined, JSON.stringify(origin));
  }
  const seen = [];
  const { deps } = harness();
  const assess = deps.assess;
  deps.assess = (text, locale, postedOn) => { seen.push(postedOn); return assess(text, locale); };
  await handleTelegramMessage(incoming, deps);
  await handleTelegramMessage({ ...message, updateId: 2 }, deps);
  assert.deepEqual(seen, ["2026-12-20", undefined]);
});

test("an answer from an official table counts as no source check, and only a request limit stands before it", async () => {
  const { deps, assessed, limits, sent } = harness();
  const asked = [];
  deps.assessFree = async (text, locale, postedOn) => { asked.push([text, locale, postedOn]); return text.includes("kurs") ? assessment : null; };
  await handleTelegramMessage({ ...message, text: "Dollar kursi 12 118 so‘m.", postedOn: "2026-12-19" }, deps);
  assert.deepEqual(asked, [["Dollar kursi 12 118 so‘m.", "uz", "2026-12-19"]]);
  assert.deepEqual([assessed.length, limits.map(limit => limit.internet)], [0, [false]]);
  assert.match(sent[0].text, /https:\/\/example.org\/source/);
  // Nothing in the table, or a table that breaks: the usual check, counted as usual.
  await handleTelegramMessage({ ...message, updateId: 2 }, deps);
  deps.assessFree = async () => { throw new Error("down"); };
  await handleTelegramMessage({ ...message, updateId: 3 }, deps);
  assert.deepEqual([assessed.length, limits.map(limit => limit.internet)], [2, [false, false, true, false, true]]);
  deps.limit = async () => ({ allowed: false, configured: true });
  deps.assessFree = async () => assert.fail("The request limit comes first");
  await handleTelegramMessage({ ...message, updateId: 4 }, deps);
  assert.equal(assessed.length, 2);
});

test("on a used-up day the bot answers without its database, and only deleting still reaches it", async () => {
  const say = async (text, today) => {
    const found = harness();
    Object.assign(found.deps, { today, login: true, support: { starsEnabled: true, contactUrl: "https://example.com/help" } });
    assert.equal(await handleTelegramMessage({ ...message, text }, found.deps), "done");
    return found;
  };
  const usedUp = async (_, deletes) => deletes ? "open" : "used-up";
  for (const text of ["Toshkent poytaxt", "2 + 2 = 5", "/start", "/donate 100", "/chat", "/uz"]) {
    const { sent, operations, limits, assessed } = await say(text, usedUp);
    assert.deepEqual([sent[0].text, sent[0].locale, sent[0].chatMode], [telegramNotice(botCopy.uz.limitedToday), "uz", undefined], text);
    assert.deepEqual([sent.length, operations.length, limits.length, assessed.length], [1, 0, 0, 0], text);
  }
  for (const text of ["/paysupport", "/terms", "/privacy", "/login"]) {
    const closed = await say(text, async () => "told"), open = await say(text, async () => "open");
    assert.equal(closed.sent[0].text, open.sent[0].text, text);
    assert.equal(closed.operations.length, 0, text);
  }
  for (const text of ["/stop", "/forget"]) assert.ok((await say(text, usedUp)).operations.some(({ method }) => method === "removeMany"), text);

  const again = await say("Toshkent poytaxt", async () => "told");
  assert.deepEqual([again.sent.length, again.operations.length], [0, 0], "said once, then the bot keeps quiet");

  const blocked = harness();
  Object.assign(blocked.deps, { today: async () => "used-up", send: async () => { throw new Error("blocked by the user"); } });
  assert.equal(await handleTelegramMessage(message, blocked.deps), "done", "Telegram must not deliver it again");
  const broken = harness();
  broken.deps.today = async () => { throw new Error("no database"); };
  await assert.rejects(handleTelegramMessage(message, broken.deps), "an error is delivered again later");
});

test("an answered check or chat is told once and without the text; commands, refusals and repeated deliveries are not", async () => {
  const { deps, values } = harness();
  const told = [];
  deps.answered = (...what) => { told.push(what); };
  deps.chat = async () => ({ status: "complete", text: "fixture", sources: [] });
  const say = (updateId, text) => handleTelegramMessage({ ...message, updateId, text }, deps);
  const send = deps.send;
  deps.send = async () => { throw new Error("Transport unavailable"); };
  await assert.rejects(say(1, "Tashkent is the capital of Uzbekistan"));
  deps.send = send;
  await say(1, "Tashkent is the capital of Uzbekistan");
  await say(2, "2 + 2 = 5");
  await say(3, "/chat Explain this public statement in detail");
  assert.deepEqual(told, [["check"], ["check"], ["chat"]]);
  for (const [index, text] of ["/language", "/new", "/stop", "/start", "/check", "x".repeat(5_001)].entries()) await say(10 + index, text);
  deps.limit = async (id, internet) => ({ allowed: !internet, configured: true });
  await say(20, "Another statement that is over the limit");
  assert.equal(told.length, 3);
  values.set("language:hashed-123", "ru");
  await say(21, "/forget");
  assert.deepEqual(Object.values(conversationKeys("hashed-123")).filter(key => values.has(key)), [], "deleting an account removes these same keys");
});

test("before the agreement the bot looks at no text, keeps nothing of it and asks no outside service", async () => {
  // Nobody asked yet, or the person agreed to an older policy, which promised something else.
  for (const agreed of [null, "1", 1, "yes"]) {
    const { deps, values, sent, assessed, limits } = harness({ agreed });
    deps.webUrl = "https://rufact.example/start";
    deps.chat = deps.answered = deps.agreed = () => assert.fail("before the agreement");
    const secretText = "Mening sirli matnim";
    for (const [index, change] of [{ text: secretText }, { text: secretText, forwarded: true }, { text: `/check ${secretText}` }, { text: `/chat ${secretText}` }, { text: "2+2=5" },
      { text: "/new" }, { text: "/start" }, { text: "/help" }, { text: "" }, { text: "x".repeat(5_001) }].entries()) {
      await handleTelegramMessage({ ...message, updateId: index + 1, ...change }, deps);
      assert.equal(sent.at(-1).agreed, false, change.text.slice(0, 20));
      assert.ok(sent.at(-1).text.includes("https://rufact.example/privacy"));
      assert.match(sent.at(-1).text, /\/agree/u);
    }
    assert.deepEqual([assessed.length, limits.some(({ internet }) => internet)], [0, false]);
    assert.doesNotMatch(JSON.stringify([...values, sent.map(({ text }) => text)]), /sirli/u);
    assert.deepEqual([...values.keys()].filter(key => !key.startsWith("update:") && key !== "agreed:hashed-123"), []);
  }
});

test("before the agreement people can read, choose a language, pay, sign in and delete", async () => {
  for (const locale of ["uz", "ru", "en"]) {
    const { deps, sent, values } = harness({ agreed: null });
    deps.login = true;
    const asks = text => text.includes(telegramNotice(telegramAgreementCopy[locale].button)) || /\/agree/u.test(text);
    for (const [index, text] of ["/privacy", "/terms", "/paysupport", "/donate", "/stop", "/language", "/login"].entries()) {
      await handleTelegramMessage({ ...message, language: locale, updateId: index + 1, text }, deps);
      assert.equal(asks(sent.at(-1).text), false, text);
    }
    await handleTelegramMessage({ ...message, language: "en", updateId: 50, text: `/${locale}` }, deps);
    assert.deepEqual([values.get("language:hashed-123"), asks(sent.at(-1).text), sent.at(-1).locale], [locale, true, locale], "the choice of a language is followed by the question in that language");
    await handleTelegramMessage({ ...message, updateId: 51, text: "/forget" }, deps);
    assert.equal(values.has("language:hashed-123"), false);
  }
});

test("the button or /agree starts the account and opens the bot, and /forget takes it back", async () => {
  for (const [locale, text] of [["uz", "/agree"], ["ru", telegramAgreementCopy.ru.button], ["en", telegramAgreementCopy.uz.button]]) {
    const { deps, sent, values, ttls, assessed } = harness({ agreed: null });
    let accounts = 0, ended = 0;
    deps.agreed = async () => { accounts += 1; };
    deps.forgotten = async () => { ended += 1; };
    const say = (updateId, words, more) => handleTelegramMessage({ ...message, language: locale, updateId, text: words, ...more }, deps);
    // Somebody else's words cannot agree for the person who forwards them.
    await say(1, text, { forwarded: true });
    assert.deepEqual([accounts, values.has("agreed:hashed-123"), sent.at(-1).agreed], [0, false, false]);
    await say(2, text);
    assert.deepEqual([accounts, values.get("agreed:hashed-123"), ttls.get("agreed:hashed-123"), sent.at(-1).agreed], [1, "2", 365 * 86_400, true]);
    assert.ok(sent.at(-1).text.includes("/forget"));
    await say(2, text);
    assert.equal(accounts, 1, "a repeated delivery agrees once");
    await say(3, "Tashkent is the capital of Uzbekistan");
    assert.deepEqual([assessed.length, sent.at(-1).agreed], [1, true]);
    await say(4, "/forget");
    assert.deepEqual([values.has("agreed:hashed-123"), sent.at(-1).agreed, ended], [false, false, 1]);
    assert.match(sent.at(-1).text, /\/account/u, "texts saved on the website are deleted there");
    assert.match(sent.at(-1).text, /30/u, "says when the records are erased");
    await say(5, "Tashkent is the capital of Uzbekistan");
    assert.equal(assessed.length, 1);
  }
});

test("a forwarded /forget takes nothing back", async () => {
  const { deps, values } = harness();
  let ended = 0;
  deps.forgotten = async () => { ended += 1; };
  values.set("language:hashed-123", "ru");
  await handleTelegramMessage({ ...message, text: "/forget", forwarded: true }, deps);
  assert.deepEqual([ended, values.get("language:hashed-123"), values.has("agreed:hashed-123")], [0, "ru", true]);
});

test("an agreement that could not be stored is no agreement, and the message comes again", async () => {
  const { deps, sent, values } = harness({ agreed: null });
  deps.agreed = async () => { throw new Error("down"); };
  await assert.rejects(handleTelegramMessage({ ...message, text: "/agree" }, deps), /down/u);
  assert.deepEqual([values.has("agreed:hashed-123"), values.has("update:1:done"), sent.length], [false, false, 0]);
  deps.agreed = async () => undefined;
  await handleTelegramMessage({ ...message, text: "/agree" }, deps);
  assert.deepEqual([values.get("agreed:hashed-123"), sent.length], ["2", 1]);
  // The same the other way round: the bot does not say that it has forgotten somebody whose account goes on.
  deps.forgotten = async () => { throw new Error("down"); };
  await assert.rejects(handleTelegramMessage({ ...message, updateId: 2, text: "/forget" }, deps), /down/u);
  assert.deepEqual([values.get("agreed:hashed-123"), sent.length], ["2", 1]);
});

test("the question names what is kept and who sees it in every language, with a button that agrees", () => {
  for (const locale of ["uz", "ru", "en"]) {
    const { ask, button, done } = telegramAgreementCopy[locale];
    for (const fact of ["{url}", "Tavily", "Google Gemini", "Telegram ID", "@username", "/agree"]) assert.ok(ask.includes(fact), `${locale}: ${fact}`);
    assert.match(ask, { uz: /sayt egasi/u, ru: /владелец сайта/u, en: /site’s owner/u }[locale]);
    assert.match(done, /\/forget/u);
    assert.equal(telegramButtonCommand(button), "/agree");
    assert.equal(telegramAgreementKeyboard(locale).keyboard[0][0].text, button);
    assert.equal(telegramAgreementKeyboard(locale, true).keyboard[1].length, 3, "all three languages");
  }
});

test("Telegram is asked for a name with the ID only, and trouble there is no name", async t => {
  const asked = [];
  let answer = { ok: true, result: { id: 42, type: "private", first_name: "Dilnoza", username: "dilnoza", bio: "text" } };
  t.mock.method(globalThis, "fetch", async (url, init) => { asked.push([String(url), init.body]); if (answer instanceof Error) throw answer; return Response.json(answer); });
  assert.equal((await privateChatName("1:token", 42)).first_name, "Dilnoza");
  assert.deepEqual(asked, [["https://api.telegram.org/bot1:token/getChat", '{"chat_id":42}']]);
  for (const wrong of [{ ok: false, description: "Bad Request: chat not found" }, { ok: true }, { ok: true, result: { id: 43, first_name: "Somebody" } }, new Error("down")]) {
    answer = wrong;
    assert.equal(await privateChatName("1:token", 42), null);
  }
});
