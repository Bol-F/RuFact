import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { botCopy } from "#src/modules/telegram/copy/bot-copy.ts";
import { agreeInBot } from "../../helpers/bot-agreement.mjs";
import { createFakeUpstash } from "../../helpers/fake-upstash.mjs";
import { afterAnswers, loadRoute } from "../../helpers/load-route.mjs";

// How large an update of Telegram can be, through the real route, the real bot and the real check. Only the network is made up.
const webhookKey = "a".repeat(32);
Object.assign(process.env, {
  UPSTASH_REDIS_REST_URL: "https://redis.example.invalid", UPSTASH_REDIS_REST_TOKEN: "fake", RATE_LIMIT_NAMESPACE: "site",
  RATE_LIMIT_HASH_SECRET: "test-only-hash-secret-with-32-bytes!!!!",
  TELEGRAM_BOT_TOKEN: ["123456789", "a_made_up_token_for_sizes_only"].join(":"), TELEGRAM_WEBHOOK_SECRET: webhookKey,
  GEMINI_REVIEW_ENABLED: "true", GEMINI_API_KEY: "fake", TAVILY_API_KEY: "fake",
});

/** The limit before December 2026. Every update here that a person can send is larger. */
const OLD_LIMIT = 24_000;
/** MAX_EVENT_LENGTH in TQueue.cpp of Telegram's own library: the server never keeps a larger update, so it never sends one. */
const LARGEST_EVENT = 65_536 * 8;

/** JSON as Telegram's server writes it (JsonString in JsonBuilder.cpp): \uXXXX for everything outside ASCII, twice for an emoji. */
const onWire = update => JSON.stringify(update).replace(/[\u0080-\uffff]/g, unit => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`);
/** Cyrillic of exactly this length, with an end that shows whether all of it arrived. */
const cyrillic = (length, end = "КонецТекста") => "ЎзбекистонпойтахтиТошкентшаҳридир".repeat(Math.ceil(length / 33)).slice(0, length - end.length) + end;

let people = 6_000_000_000, updates = 0;
const name = "Абдураҳмон";
function message(more) {
  const id = people += 1;
  return { message_id: 5, from: { id, is_bot: false, first_name: name, last_name: name, language_code: "ru" },
    chat: { id, first_name: name, last_name: name, type: "private" }, date: 1_766_570_000, ...more };
}
/** What a formatted news post carries: Telegram allows 100 formatted parts, and custom emoji on top of them. */
const entities = [
  ...Array.from({ length: 100 }, (_, index) => ({ offset: index * 40, length: 20, type: "text_link", url: `https://example.uz/uz/news/2026/12/24/${index}` })),
  ...Array.from({ length: 100 }, (_, index) => ({ offset: index * 40 + 30, length: 2, type: "custom_emoji", custom_emoji_id: "5368324170671202286" })),
];
const channel = { id: -1_001_234_567_890, title: "Ўзбекистон янгиликлари", username: "made_up_channel", type: "channel" };
const forwarded = {
  forward_origin: { type: "channel", chat: channel, message_id: 77, author_signature: name, date: Date.parse("2026-12-20T09:00:00Z") / 1000 },
  forward_from_chat: channel, forward_from_message_id: 77, forward_signature: name, forward_date: Date.parse("2026-12-20T09:00:00Z") / 1000,
};

function start(t) {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-24T12:00:00Z") });
  const database = createFakeUpstash({ now: () => Date.now() });
  const answers = [], prompts = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const { hostname, pathname } = new URL(url);
    // The month has search credits left. The database made up for tests does not know the script that takes one.
    if (hostname === "redis.example.invalid") return init.body.includes(":credits:month:") ? Response.json([{ result: 1 }]) : database.fetch(url, init);
    if (hostname === "api.tavily.com") return Response.json({ query: JSON.parse(init.body).query, results: [
      { title: "Тошкент", url: "https://example.org/tashkent", content: "Тошкент шаҳри Ўзбекистон пойтахтидир.", score: 0.9 },
    ] });
    // The judge is asked and gives no answer: these tests are about what reaches it.
    if (hostname === "generativelanguage.googleapis.com") { prompts.push(init.body); return Response.json({}, { status: 400 }); }
    if (hostname === "api.telegram.org") {
      if (pathname.endsWith("/sendMessage")) answers.push(JSON.parse(init.body).text);
      return Response.json({ ok: true, result: {} });
    }
    // Pages that a check may look up by itself, such as Wikipedia.
    return Response.json({}, { status: 404 });
  });
  const log = t.mock.method(console, "error", () => {});
  // The counters of a check are written after its answer.
  t.after(afterAnswers);
  return {
    database, answers, prompts, log,
    /** `declared: false` leaves out Content-Length, so that only reading the body can tell its size. */
    async deliver(body, { declared = true, secret = webhookKey } = {}) {
      const { POST } = await loadRoute("telegram/webhook");
      return POST(new Request("https://site.example/api/telegram/webhook", { method: "POST", body, duplex: "half", headers: {
        "content-type": "application/json", "x-telegram-bot-api-secret-token": secret,
        ...(declared ? { "content-length": String(Buffer.byteLength(body)) } : {}),
      } }));
    },
    /** Everybody here has agreed to the privacy policy. */
    update(content, key = "message") {
      agreeInBot(database, content.from.id);
      return onWire({ update_id: updates += 1, [key]: content });
    },
  };
}

test("a full-length Cyrillic message reaches the check whole", async t => {
  const { deliver, update, answers, prompts } = start(t);
  const plain = cyrillic(4_096), body = update(message({ text: plain }));
  assert.ok(body.includes("\\u040e") && !/[^\x00-\x7f]/.test(body), "written as Telegram writes it");
  assert.ok(Buffer.byteLength(body) > OLD_LIMIT, "the letters alone were too much before");
  for (const [text, bytes, declared] of [[plain, body, true], [cyrillic(4_096, "ИккинчиМатн"), null, false]]) {
    prompts.length = answers.length = 0;
    assert.equal((await deliver(bytes ?? update(message({ text, entities })), { declared })).status, 200);
    assert.ok(prompts.some(prompt => prompt.includes(text)), "nothing was cut off");
    assert.equal(answers.length, 1);
    assert.ok(!answers[0].includes("5000"), "it is not called too long");
  }
});

test("a forwarded post with links, emoji, a quote and a message it replies to is checked with its day", async t => {
  const { deliver, update, answers, prompts } = start(t);
  const text = cyrillic(4_096), earlier = message({ text: cyrillic(4_096, "БошқаХабар"), entities, ...forwarded });
  const body = update(message({ text, entities, ...forwarded, reply_to_message: earlier, quote: { text: cyrillic(1_024), position: 0, is_manual: true } }));
  assert.ok(Buffer.byteLength(body) > 3 * OLD_LIMIT, `${Buffer.byteLength(body)} bytes`);
  assert.equal((await deliver(body)).status, 200);
  assert.ok(prompts.some(prompt => prompt.includes(text) && prompt.includes("2026-12-20")), "the whole post, and the day the channel published it");
  assert.ok(prompts.every(prompt => !prompt.includes("БошқаХабар")), "only the post itself");
  assert.equal(answers.length, 1);
});

test("a forwarded post from the rich text editor is checked whole, with its day", async t => {
  const { deliver, update, answers, prompts } = start(t);
  const opening = cyrillic(2_400, "ОхириБир"), quoted = cyrillic(2_400, "ОхириИкки");
  const post = end => message({ ...forwarded, rich_message: { blocks: [
    { type: "heading", size: 1, text: "Тошкент ҳақида" },
    { type: "photo", photo: [{ file_id: "x", width: 1, height: 1 }], caption: { text: "Сурат", credit: name } },
    { type: "paragraph", text: [opening.slice(0, 1_000), { type: "bold", text: opening.slice(1_000, 1_100) }, { type: "url", text: opening.slice(1_100), url: "https://example.uz/uz/news" }] },
    { type: "expandable_blockquote", blocks: [{ type: "paragraph", text: quoted }], text: quoted },
    { type: "list", items: [{ label: "1.", type: "1", value: 1, blocks: [{ type: "paragraph", text: "Биринчи" }] }, { label: "2.", type: "1", value: 2, blocks: [{ type: "paragraph", text: "Иккинчи" }] }] },
    { type: "footer", text: end },
  ] } });
  const text = end => ["Тошкент ҳақида", "Сурат", name, opening, quoted, "1. Биринчи", "2. Иккинчи", end].join("\n");
  const rest = 5_000 - text("").length, longest = cyrillic(rest);
  assert.equal(text(longest).length, 5_000, "as long as a check takes");
  assert.equal((await deliver(update(post(longest)))).status, 200);
  const inPrompt = JSON.stringify(text(longest)).slice(1, -1);
  assert.ok(prompts.some(prompt => prompt.includes(inPrompt) && prompt.includes("2026-12-20")), "every word in its order, and the day the channel published it");
  assert.equal(answers.length, 1);
  assert.ok(!answers[0].includes("5000"), "it is not called too long");
  // One letter more.
  prompts.length = 0;
  assert.equal((await deliver(update(post(cyrillic(rest + 1))))).status, 200);
  assert.equal(answers[1].replace(/<\/?b>/gu, ""), botCopy.ru.tooLong);
  assert.equal(prompts.length, 0);
});

test("what Telegram allows and a check does not take gets an answer instead of silence", async t => {
  const { deliver, update, answers, prompts } = start(t);
  const plainAnswer = () => answers.pop().replace(/<\/?b>/gu, "");
  // Telegram Premium: 8,192 letters in a message.
  assert.equal((await deliver(update(message({ text: cyrillic(8_192), entities, ...forwarded })))).status, 200);
  assert.equal(plainAnswer(), botCopy.ru.tooLong);
  // Its rich text editor: 32,768 letters.
  const article = update(message({ rich_message: { blocks: Array.from({ length: 64 }, () => ({ type: "paragraph", text: cyrillic(512) })) }, ...forwarded }));
  assert.ok(Buffer.byteLength(article) > 8 * OLD_LIMIT);
  assert.equal((await deliver(article)).status, 200);
  assert.equal(plainAnswer(), botCopy.ru.tooLong);
  // Nothing in it but a photo.
  assert.equal((await deliver(update(message({ rich_message: { blocks: [{ type: "photo", photo: [{ file_id: "x", width: 1, height: 1 }] }] }, ...forwarded })))).status, 200);
  assert.equal(plainAnswer(), botCopy.ru.unsupported);
  // The largest update that Telegram's server keeps.
  const largest = update({ ...message({ text: "/privacy" }), padding: "" });
  const event = largest.slice(largest.indexOf('"message"'), -1);
  const full = largest.replace('"padding":""', `"padding":"${"x".repeat(LARGEST_EVENT - event.length)}"`);
  assert.ok(Buffer.byteLength(full) > LARGEST_EVENT);
  assert.equal((await deliver(full, { declared: false })).status, 200);
  assert.ok(answers.pop().includes("/privacy"));
  assert.equal(prompts.length, 0);
});

test("a larger body is skipped without an answer, and Telegram does not repeat it", async t => {
  const { deliver, update, answers, database, log } = start(t);
  const body = update(message({ text: cyrillic(110_000) }));
  assert.ok(Buffer.byteLength(body) > LARGEST_EVENT);
  for (const declared of [true, false]) {
    const response = await deliver(body, { declared });
    // Any status outside 200–299 comes again for a day, and nothing else from the same person comes before it.
    assert.deepEqual([response.status, await response.json()], [200, { error: "Update too large" }]);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
  assert.deepEqual([answers.length, database.commands.length], [0, 0]);
  assert.deepEqual(log.mock.calls.map(({ arguments: words }) => words), Array(2).fill(["A Telegram update was too large and was skipped."]), "it is noticed, without the text");
});

test("without the secret no size is accepted, and the body is not read", async t => {
  const { deliver, answers, database } = start(t);
  let read = 0;
  const body = new ReadableStream({ pull(controller) { read += 1; controller.enqueue(new Uint8Array(1_000)); } }, { highWaterMark: 0 });
  assert.equal((await deliver(body, { declared: false, secret: "b".repeat(32) })).status, 401);
  assert.deepEqual([read, answers.length, database.commands.length], [0, 0, 0]);
});
