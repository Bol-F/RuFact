import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import test from "node:test";
import { issueSession, newSession, SESSION_COOKIE } from "#src/modules/account/server/session.ts";
import { PLAN_PAYLOAD_PREFIX } from "#src/modules/billing/application/plan-service.ts";
import { SUPPORT_PAYLOAD_PREFIX, supportPaymentCopy } from "#src/modules/billing/application/support-service.ts";
import { PLANS } from "#src/modules/billing/domain/plans.ts";
import { botCopy } from "#src/modules/telegram/copy/bot-copy.ts";
import { createDailyLimit } from "#src/platform/daily-limit.ts";
import { agreeInBot } from "../../helpers/bot-agreement.mjs";
import { createFakeUpstash } from "../../helpers/fake-upstash.mjs";
import { afterAnswers, loadFile, loadRoute } from "../../helpers/load-route.mjs";

// The real routes and the real client against a database that counts what Upstash bills. The free plan has 500,000 commands a
// month for the whole site, so nobody alone may cost more than a part of that, however many requests they send.
const DAY = 86_400_000, NOON = Date.parse("2026-12-24T12:00:00Z"), MONTH = 500_000;
const sessionKey = "test-only-session-secret-with-32-bytes!!", webhookKey = "a".repeat(32);
const botToken = ["123456789", "a_made_up_token_for_counting_only"].join(":");
Object.assign(process.env, {
  UPSTASH_REDIS_REST_URL: "https://redis.example.invalid", UPSTASH_REDIS_REST_TOKEN: "fake", RATE_LIMIT_NAMESPACE: "site",
  RATE_LIMIT_HASH_SECRET: "test-only-hash-secret-with-32-bytes!!!!", SESSION_SECRET: sessionKey, HISTORY_ENABLED: "true",
  TELEGRAM_BOT_TOKEN: botToken, TELEGRAM_BOT_USERNAME: "rufact_test_bot", TELEGRAM_WEBHOOK_SECRET: webhookKey,
  PLANS_ENABLED: "true", PAID_DAILY_MAX_REQUESTS: "50", SUPPORT_STARS_ENABLED: "true", SUPPORT_CONTACT_URL: "https://example.com/help",
});
const PLANS_KEY = "site:plans:15e2b0d3c33891eb:", SUPPORT_KEY = "site:support:15e2b0d3c33891eb:";
const times = (count, run) => Array.from({ length: count }, (_, index) => run(index));

// The servers keep their memory from test to test, so everybody here comes only once.
let people = 5_000_000_000, addresses = 0, updates = 0;
const newPerson = () => people += 1;
const newAddress = () => `203.0.113.${addresses += 1}`;

function start(t) {
  t.mock.timers.enable({ apis: ["Date"], now: NOON });
  const database = createFakeUpstash({ now: () => Date.now() });
  const sent = [];
  let silent = null, held = null, telegramRefuses = null;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const { hostname, pathname } = new URL(url);
    if (hostname === "redis.example.invalid") {
      if (silent?.test(init.body)) throw new Error("The database does not answer");
      if (held?.commands.test(init.body)) await held.released;
      return database.fetch(url, init);
    }
    assert.equal(hostname, "api.telegram.org", "nothing else may be asked");
    const method = pathname.split("/").at(-1), body = JSON.parse(init.body);
    if (telegramRefuses && method === "sendMessage") return Response.json({ ok: false, error_code: telegramRefuses }, { status: telegramRefuses });
    sent.push({ method, ...body });
    const result = { createInvoiceLink: "https://t.me/$made_up", sendMessage: { message_id: 1, chat: { id: body.chat_id } } }[method] ?? true;
    return Response.json({ ok: true, result });
  });

  /** Everybody here has agreed to the privacy policy: whoever has not costs less, because the bot only asks them to. */
  const known = new Set();
  async function deliver(update, server) {
    const person = update.message?.from?.id;
    if (person && !known.has(person)) { known.add(person); agreeInBot(database, person); }
    const { POST } = await loadRoute("telegram/webhook", server);
    return POST(new Request("https://site.example/api/telegram/webhook", {
      method: "POST", headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": webhookKey },
      body: JSON.stringify({ update_id: updates += 1, ...update }),
    }));
  }
  return {
    database, sent, deliver,
    tick: ms => t.mock.timers.setTime(Date.now() + ms),
    /** From now on the database answers nothing, or nothing to the commands that match. Null ends it. */
    silence: (commands = /./u) => { silent = commands; },
    /** From now on the database answers the commands that match only after the returned function was called. */
    hold(commands) {
      const { promise: released, resolve } = Promise.withResolvers();
      held = { commands, released };
      return () => { held = null; resolve(); };
    },
    /** From now on Telegram answers every message of the bot with this status. */
    refuse: status => { telegramRefuses = status; },
    answers: () => sent.filter(({ method }) => method === "sendMessage").map(({ text }) => text),
    /** Runs something and tells how many commands it cost. */
    async cost(run) {
      database.commands.length = 0;
      await run();
      return database.commands.length;
    },
    write: (person, text, server) => deliver({ message: {
      message_id: 5, date: 1, text, chat: { id: person, type: "private" }, from: { id: person, is_bot: false, language_code: "en" },
    } }, server),
    /** Somebody presses "Pay" on an invoice. */
    async pay(person, invoice, server) {
      const id = `query-${updates}`;
      const { status } = await deliver({ pre_checkout_query: {
        id, from: { id: person, is_bot: false, language_code: "en" }, currency: "XTR", total_amount: 50, invoice_payload: invoice,
      } }, server);
      assert.equal(status, 200);
      return sent.findLast(({ pre_checkout_query_id }) => pre_checkout_query_id === id).ok;
    },
    async post(path, address, { body, account, headers, server } = {}) {
      const { POST } = await loadRoute(path, server);
      return POST(new Request(`https://site.example/api/${path}`, { method: "POST", body: body instanceof FormData ? body : JSON.stringify(body), headers: {
        origin: "https://site.example", host: "site.example", "sec-fetch-site": "same-origin", "x-vercel-forwarded-for": address,
        ...(body instanceof FormData ? {} : { "content-type": "application/json" }),
        cookie: `rufact_agreed=2${account ? `; ${SESSION_COOKIE}=${issueSession(newSession(account, Date.now()), Date.now(), sessionKey)}` : ""}`, ...headers,
      } }));
    },
  };
}
/** How many answers of each status came back. */
async function statuses(answers) {
  const found = {};
  for (const { status } of await Promise.all(answers)) found[status] = (found[status] ?? 0) + 1;
  return found;
}

const SUM = { text: "2 + 2 = 4", locale: "en" };
const QUESTION = { messages: [{ role: "user", content: "hello" }], locale: "en" };
const INVOICE = { amount: 50, locale: "en" };
function file() {
  const form = new FormData();
  form.append("file", new File(["Tashkent is the capital of Uzbekistan."], "claim.txt", { type: "text/plain" }));
  return form;
}

test("a flood of messages to the bot stops for the day and then costs next to nothing", async t => {
  const { database, cost, write, deliver, sent, tick } = start(t);
  const person = newPerson();
  // Nobody can write faster than ten messages a minute without being refused, and those refusals cost nearly as much.
  const day = await cost(async () => { for (let count = 0; count < 100; count += 1) { tick(6_000); assert.equal((await write(person, "2 + 2 = 4")).status, 200); } });
  assert.ok(sent.at(-1).text.includes("4"), "the hundredth message is still answered");
  assert.ok(day * 31 < 0.2 * MONTH, `${day} commands a day`);

  sent.length = 0;
  // Every five minutes it looks whether a plan was bought meanwhile.
  assert.ok(await cost(async () => { for (let count = 0; count < 590; count += 1) { tick(1_000); assert.equal((await write(person, "2 + 2 = 4")).status, 200); } }) <= 2);
  for (const language of ["uz", "ru", "en"]) {
    tick(60_000);
    await deliver({ message: { message_id: 5, date: 1, text: "2 + 2 = 4", chat: { id: person, type: "private" }, from: { id: person, is_bot: false, language_code: language } } });
    assert.equal(sent.pop().text.replace(/<\/?b>/gu, ""), botCopy[language].limitedToday);
  }
  assert.equal(sent.length, 10, "it says so at most once a minute");
  assert.ok(sent.every(({ text }) => text.includes("05:00")));
  assert.ok(![...database.data.keys()].some(key => key.includes(String(person))), "the sender is named by a hash");
  assert.equal(await cost(() => Promise.all(times(300, () => write(person, "/start", "second")))), 2, "a new server asks once for the day and once for the plan");
  assert.equal((await write(newPerson(), "/start")).status, 200);
  assert.ok(sent.at(-1).text.includes("/check"), "somebody else is answered");

  tick(DAY / 2);
  await write(person, "2 + 2 = 4");
  assert.ok(sent.at(-1).text.includes("4") && !sent.at(-1).text.includes("05:00"), "a new day");
});

test("on a used-up day the bot still helps with payments, deletes what it knows and takes payments", async t => {
  const { database, cost, write, sent, pay } = start(t);
  const person = newPerson();
  await write(person, "/chat");
  for (let count = 0; count < 99; count += 1) await write(person, "/start");
  const remembered = () => [...database.data.keys()].filter(key => key.includes(":mode:")).length;
  assert.equal(remembered(), 1);

  for (const [command, expected] of [["/paysupport", "https://example.com/help"], ["/terms", "voluntary support"], ["/privacy", "Google Gemini"], ["/login", "sign in"]]) {
    sent.length = 0;
    // Once it looks whether there is a plan.
    assert.ok(await cost(() => write(person, command)) <= 1, command);
    assert.ok(sent[0].text.includes(expected), command);
  }
  assert.equal((await write(person, "/forget")).status, 200);
  assert.equal(remembered(), 0);
  assert.ok(await cost(async () => { for (let count = 0; count < 200; count += 1) await write(person, "/stop"); }) <= 10 * 25, "deleting has a small day of its own");

  const id = "F".repeat(32);
  database.data.set(`${SUPPORT_KEY}transaction:${id}`, { value: JSON.stringify({ id, amount: 50, currency: "XTR", locale: "en", createdAt: NOON, expiresAt: NOON + 900_000, status: "pending" }), until: Infinity });
  assert.equal(await pay(person, SUPPORT_PAYLOAD_PREFIX + id), true);
});

test("whoever has a plan can send its checks to the bot on top of the hundred messages", async t => {
  const { database, cost, write, sent } = start(t);
  const person = newPerson();
  database.data.set(`${PLANS_KEY}entitlement:${person}`, { value: JSON.stringify({ plan: "plus", expiresAt: NOON + DAY }), until: Infinity });
  const { dailyChecks } = PLANS.plus;
  for (let count = 0; count < 100 + dailyChecks; count += 1) await write(person, "/start");
  assert.ok(sent.every(({ text }) => !text.includes("05:00")));
  assert.equal(await cost(() => write(person, "/start")), 0);
  assert.ok(sent.at(-1).text.includes("05:00"));
});

test("a plan that is bought because the day is used up helps at once", async t => {
  const { database, write, deliver, pay, answers, tick } = start(t);
  const person = newPerson(), id = "G".repeat(32), invoice = PLAN_PAYLOAD_PREFIX + id, { stars } = PLANS.plus;
  for (let count = 0; count < 101; count += 1) await write(person, "/start");
  assert.ok(answers().at(-1).includes("05:00"));

  database.data.set(`${PLANS_KEY}transaction:${id}`, { value: JSON.stringify({
    id, plan: "plus", rank: 1, amount: stars, currency: "XTR", locale: "en", userId: String(person), createdAt: NOON, expiresAt: NOON + 900_000, status: "pending",
  }), until: Infinity });
  assert.equal(await pay(person, invoice), true);
  assert.equal((await deliver({ message: {
    message_id: 6, date: 1, chat: { id: person, type: "private" }, from: { id: person, is_bot: false },
    successful_payment: { currency: "XTR", total_amount: stars, invoice_payload: invoice, telegram_payment_charge_id: "charge-1", provider_payment_charge_id: "" },
  } })).status, 200);
  assert.ok(answers().at(-1).includes("PLUS"));
  // Long enough for the limit of a minute, and shorter than the server remembers that there was no plan.
  tick(120_000);
  await write(person, "/start");
  assert.ok(answers().at(-1).includes("/check"));
});

test("a database that does not say whether there is a plan is not taken for a no", async t => {
  const { database, cost, write, silence, answers, tick } = start(t);
  const person = newPerson();
  database.data.set(`${PLANS_KEY}entitlement:${person}`, { value: JSON.stringify({ plan: "plus", expiresAt: NOON + DAY }), until: Infinity });
  for (let count = 0; count < 100; count += 1) await write(person, "/start");
  silence();
  assert.equal((await write(person, "/start")).status, 503, "Telegram delivers the message again");
  silence(null);
  assert.equal(await cost(async () => { for (let count = 0; count < 20; count += 1) assert.equal((await write(person, "/start")).status, 503); }), 0, "it asks again after a minute");
  tick(60_000);
  assert.equal((await write(person, "/start")).status, 200);
  assert.ok(answers().length === 101 && answers().every(text => !text.includes("05:00")));
});

test("a plan that another server has sold is known after five minutes, and without plans nothing is asked", async t => {
  const { database, cost, write, answers, tick } = start(t);
  const person = newPerson();
  for (let count = 0; count < 101; count += 1) await write(person, "/start");
  database.data.set(`${PLANS_KEY}entitlement:${person}`, { value: JSON.stringify({ plan: "plus", expiresAt: NOON + DAY }), until: Infinity });
  tick(5 * 60_000 + 1);
  await write(person, "/start");
  assert.ok(answers().at(-1).includes("/check"));

  const other = newPerson();
  process.env.PLANS_ENABLED = "false";
  t.after(() => { process.env.PLANS_ENABLED = "true"; });
  for (let count = 0; count < 100; count += 1) await write(other, "/start");
  assert.equal(await cost(async () => { for (let count = 0; count < 20; count += 1) { tick(60_000); await write(other, "/start"); } }), 0);
});

test("a post with many photos is one message", async t => {
  const { cost, deliver, answers, tick } = start(t);
  const person = newPerson();
  const photo = (album, caption) => deliver({ message: {
    message_id: 5, date: 1, media_group_id: album, photo: [], ...(caption ? { caption } : {}),
    chat: { id: person, type: "private" }, from: { id: person, is_bot: false, language_code: "en" },
  } });
  // With every photo counted, the day would end in the eleventh post.
  for (let post = 1; post <= 30; post += 1) {
    tick(7_000);
    await photo(`album ${post}`, "2 + 2 = 4");
    assert.equal(await cost(async () => { for (let count = 0; count < 9; count += 1) assert.equal((await photo(`album ${post}`)).status, 200); }), 0);
  }
  assert.ok(answers().length === 30 && answers().every(text => text.includes("4") && !text.includes("05:00")));
  tick(7_000);
  for (let count = 0; count < 10; count += 1) await photo("album without text");
  assert.equal(answers().length, 31, "photos alone get one answer");
  tick(7_000);
  await photo("album with two texts", "2 + 3 = 5");
  await photo("album with two texts", "3 + 3 = 6");
  assert.ok(answers().at(-2).includes("5") && answers().at(-1).includes("6"), "a photo with a text of its own is answered");
});

test("Telegram does not repeat a message of somebody who has blocked the bot", async t => {
  const { write, refuse, answers } = start(t);
  refuse(502);
  assert.equal((await write(newPerson(), "2 + 2 = 4")).status, 503, "trouble at Telegram passes");
  refuse(403);
  const person = newPerson();
  assert.equal((await write(person, "2 + 2 = 4")).status, 200);
  refuse(null);
  await write(person, "2 + 3 = 5");
  assert.equal(answers().length, 1);
});

test("updates that the bot does not answer cost nothing", async t => {
  const { cost, deliver } = start(t);
  const person = newPerson(), message = { message_id: 5, date: 1, text: "Hello", from: { id: person, is_bot: false } };
  assert.equal(await cost(async () => {
    for (const update of [{ edited_message: { ...message, chat: { id: person, type: "private" } } }, { message: { ...message, chat: { id: -100, type: "group" } } }, {}]) {
      assert.equal((await deliver(update)).status, 200);
    }
  }), 0);
});

test("pressing Pay on a dead invoice again and again soon costs nothing, and living invoices are always approved", async t => {
  const { database, cost, pay } = start(t);
  const person = newPerson(), dead = [SUPPORT_PAYLOAD_PREFIX, PLAN_PAYLOAD_PREFIX].map(prefix => prefix + "A".repeat(32));
  assert.ok(await cost(async () => { for (let count = 0; count < 300; count += 1) assert.equal(await pay(person, dead[count % 2]), false); }) <= 3 * 20 + 1);
  assert.equal(await cost(async () => { for (let count = 0; count < 100; count += 1) assert.equal(await pay(person, dead[0], "second"), false); }), 3, "a new server asks once");

  const buyer = newPerson();
  for (let count = 0; count < 30; count += 1) {
    const id = String(count).padStart(32, "B");
    const invoice = { id, amount: 50, currency: "XTR", locale: "en", createdAt: NOON, expiresAt: NOON + 900_000, status: "pending", ...(count % 2 ? { userId: String(buyer), rank: 1 } : {}) };
    database.data.set(`${count % 2 ? PLANS_KEY : SUPPORT_KEY}transaction:${id}`, { value: JSON.stringify(invoice), until: Infinity });
    assert.equal(await pay(buyer, (count % 2 ? PLAN_PAYLOAD_PREFIX : SUPPORT_PAYLOAD_PREFIX) + id), true, `payment ${count + 1}`);
    // The refusals of the same payer change nothing about that.
    if (count % 6 === 0) assert.equal(await pay(buyer, dead[0]), false);
  }
  assert.ok(![...database.data.keys()].some(key => key.includes(`refused-payment:${buyer}`) || key.includes(`refused-payment:${person}`)), "the payer is named by a hash");
});

test("a refused payer gets the answer without waiting for the count, and the refusal still counts", async t => {
  // Telegram waits ten seconds for this answer. Each question to the database may take 2.5 of them, and the answer itself 3.
  const { database, sent, pay, hold } = start(t);
  for (const prefix of [SUPPORT_PAYLOAD_PREFIX, PLAN_PAYLOAD_PREFIX]) {
    const person = newPerson(), dead = prefix + "A".repeat(32), before = sent.length;
    const release = hold(/"(?:incr(?:by)?|expire)"/u);
    const paying = Promise.all(times(3, () => pay(person, dead)));
    const waited = new Promise(resolve => { setTimeout(resolve, 2_000, "still waiting for the count"); });
    const answers = await Promise.race([paying, waited]);
    release();
    await paying;
    assert.deepEqual(answers, [false, false, false]);
    assert.equal(sent.length, before + 3);
    await afterAnswers();
    const counters = [...database.data].filter(([key]) => key.includes(":refused-payment:"));
    assert.equal(counters.at(-1)[1].value, "3");
    assert.ok(counters.at(-1)[1].until < Infinity, "the counter has an end");
    for (let count = 0; count < 17; count += 1) await pay(person, dead);
    await afterAnswers();
    database.commands.length = 0;
    assert.equal(await pay(person, dead), false);
    await afterAnswers();
    assert.equal(database.commands.length, 0, "after 20 refusals the database is not asked");
  }
});

test("a silent database never leaves a payer without an answer", async t => {
  const { database, sent, pay, silence } = start(t);
  const person = newPerson(), id = "C".repeat(32);
  database.data.set(`${SUPPORT_KEY}transaction:${id}`, { value: JSON.stringify({ id, amount: 50, currency: "XTR", locale: "en", createdAt: NOON, expiresAt: NOON + 900_000, status: "pending" }), until: Infinity });
  silence();
  for (let count = 0; count < 25; count += 1) assert.equal(await pay(person, SUPPORT_PAYLOAD_PREFIX + id), false);
  assert.equal(sent.length, 25);
  silence(null);
  assert.equal(await pay(person, SUPPORT_PAYLOAD_PREFIX + id), true, "the payer can pay as soon as the database answers again");
});

test("whoever kept trying while the database was silent is let in as soon as it answers again", async t => {
  const { post, silence } = start(t);
  const address = newAddress(), ask = () => post("analyze", address, { body: SUM });
  silence();
  const refused = await statuses(times(250, ask));
  assert.deepEqual(refused, { 429: 50, 503: 200 });
  silence(null);
  assert.equal((await ask()).status, 200);
});

test("while only the count of the day fails, nobody gets in uncounted and a payer still gets the right answer", async t => {
  const { database, sent, post, write, pay, silence, answers } = start(t);
  silence(/"incr(?:by)?"/u);
  assert.equal((await post("analyze", newAddress(), { body: SUM })).status, 503);
  assert.equal((await write(newPerson(), "2 + 2 = 4")).status, 503, "Telegram delivers the message again");
  assert.deepEqual(answers(), []);

  const invoice = (id, expiresAt) => {
    database.data.set(`${SUPPORT_KEY}transaction:${id}`, { value: JSON.stringify({ id, amount: 50, currency: "XTR", locale: "ru", createdAt: NOON, expiresAt, status: "pending" }), until: Infinity });
    return SUPPORT_PAYLOAD_PREFIX + id;
  };
  assert.equal(await pay(newPerson(), invoice("D".repeat(32), NOON - 1)), false);
  assert.equal(sent.at(-1).error_message, supportPaymentCopy.ru.checkoutError);
  assert.equal(await pay(newPerson(), invoice("E".repeat(32), NOON + 900_000)), true);
  // The count comes after the answer. When it fails, nobody is there to notice, so it must not end as an error.
  await afterAnswers();

  // On a server that cannot name the payer, nobody can be counted. That is no reason to refuse a payment.
  const { limitRefusedPayments } = await loadFile("src/platform/rate-limit.ts");
  const { NODE_ENV, RATE_LIMIT_HASH_SECRET } = process.env;
  t.after(() => { Object.assign(process.env, { RATE_LIMIT_HASH_SECRET }); if (NODE_ENV === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = NODE_ENV; });
  process.env.NODE_ENV = "production";
  delete process.env.RATE_LIMIT_HASH_SECRET;
  assert.deepEqual(await limitRefusedPayments(newPerson(), async () => ({ approved: true })), { approved: true });
});

test("one address can use up only its own day of checks and questions", async t => {
  const { cost, post } = start(t);
  const address = newAddress(), account = newPerson();
  const day = await cost(async () => {
    assert.deepEqual(await statuses(times(1_000, index => index % 2 ? post("analyze", address, { body: SUM }) : post("chat", address, { body: QUESTION }))), { 200: 10, 429: 990 });
  });
  assert.ok(day * 31 < 0.06 * MONTH, `${day} commands`);
  assert.equal(await cost(() => statuses(times(1_000, () => post("analyze", address, { body: SUM })))), 0, "a refusal costs nothing");
  assert.equal(await cost(() => statuses(times(1_000, () => post("chat", address, { body: QUESTION, server: "second" })))), 1, "a new server asks once");

  const refused = await post("analyze", address, { body: SUM });
  assert.deepEqual([refused.status, refused.headers.get("retry-after"), refused.headers.get("ratelimit-remaining")], [429, String(12 * 3_600), "0"]);
  assert.equal((await (await post("chat", address, { body: QUESTION })).json()).reason, "limited");
  assert.equal((await post("extract", address, { body: file() })).status, 200, "files are counted by themselves");
  assert.equal((await post("analyze", newAddress(), { body: SUM })).status, 200, "another address");
  assert.equal((await post("analyze", address, { body: SUM, headers: { cookie: `rufact_agreed=2; ${SESSION_COOKIE}=v1.42.99999999999.made-up` } })).status, 429, "a made-up sign-in");

  // Behind the address of a mobile operator there are many people, and whoever signs in has a day of their own.
  const elsewhere = newAddress();
  t.mock.timers.setTime(NOON + 3 * 60_000);
  assert.equal((await post("analyze", address, { body: SUM, account })).status, 200);
  await statuses(times(199, () => post("analyze", elsewhere, { body: SUM, account })));
  // The account's day goes along to another address. After it, the account gets what the address still has, and nothing more.
  assert.equal(await cost(async () => assert.equal((await post("analyze", address, { body: SUM, account })).status, 429)), 0);
  assert.equal((await post("analyze", newAddress(), { body: SUM, account })).status, 200);

  t.mock.timers.setTime(NOON + DAY / 2);
  assert.equal((await post("analyze", address, { body: SUM })).status, 200, "a new day");
});

test("uploads, invoices and sign-ins stop for the day as well", async t => {
  const { cost, post } = start(t);
  const address = newAddress();
  assert.ok(await cost(() => statuses(times(600, () => post("extract", address, { body: file() })))) <= 150 * 6);
  assert.equal(await cost(async () => assert.equal((await post("extract", address, { body: file() })).status, 429)), 0);

  assert.ok(await cost(() => statuses(times(600, () => post("support/stars", address, { body: INVOICE })))) <= 20 * 8);
  assert.equal(await cost(async () => assert.equal((await post("support/stars", address, { body: INVOICE })).status, 429)), 0);
  // Counted for the address on purpose: with a day for each account, four of them behind one address could close this page.
  assert.equal(await cost(async () => assert.equal((await post("support/stars", address, { body: INVOICE, account: newPerson() })).status, 429)), 0, "a sign-in changes nothing here");
  assert.equal((await post("support/stars", newAddress(), { body: INVOICE })).status, 200, "somebody else can still give");

  const buyer = newPerson(), order = () => post("plan", newAddress(), { body: { plan: "plus", locale: "en" }, account: buyer });
  assert.ok(await cost(() => statuses(times(100, order))) <= 20 * 15);
  assert.equal(await cost(async () => assert.equal((await order()).status, 429)), 0);

  // This route is switched off, but its limits are ready.
  const { rateLimitVerificationResult } = await loadFile("src/platform/rate-limit.ts");
  const again = () => rateLimitVerificationResult(new Request("https://site.example/api/v2/check/one", { headers: { "x-vercel-forwarded-for": address } }));
  assert.ok(await cost(() => Promise.all(times(1_000, again))) <= 200 * 4);
  assert.equal(await cost(async () => assert.equal((await again()).allowed, false)), 0);

  const login = person => {
    const fields = { id: person, first_name: "A", auth_date: Math.floor(Date.now() / 1000) - 10 };
    const check = Object.keys(fields).sort().map(name => `${name}=${fields[name]}`).join("\n");
    return { ...fields, hash: createHmac("sha256", createHash("sha256").update(botToken).digest()).update(check).digest("hex") };
  };
  const person = newPerson();
  let answers;
  assert.ok(await cost(async () => { answers = await statuses(times(600, () => post("auth/telegram", address, { body: login(person) }))); }) <= 20 * 5);
  assert.deepEqual(answers, { 200: 5, 429: 595 });
  assert.equal(await cost(async () => assert.equal((await post("auth/telegram", address, { body: login(person) })).status, 429)), 0);
  assert.equal((await post("auth/telegram", address, { body: login(newPerson()) })).status, 200, "somebody else can still sign in there");
});

test("requests past the stored list of holidays read the database only so often a day, on all servers together", async t => {
  const { cost, database, silence } = start(t);
  const { NODE_ENV } = process.env, { NEXT_PHASE } = process.env;
  const restore = () => { for (const [name, value] of Object.entries({ NODE_ENV, NEXT_PHASE })) if (value === undefined) delete process.env[name]; else process.env[name] = value; };
  t.after(restore);
  process.env.NODE_ENV = "production";
  const servers = await Promise.all(times(10, index => loadFile("src/modules/holidays/server/holidays.ts", `holidays-${index}`)));
  const ask = server => server.holidaySchedule().then(() => "list", error => error.message);
  // The site itself: one request in five minutes. Then all day long as often as each server allows.
  t.mock.timers.setTime(Date.parse("2026-12-25T00:00:00Z"));
  for (let index = 0; index < 288; index += 1) {
    assert.equal(await ask(servers[index % 2]), "list");
    t.mock.timers.setTime(Date.now() + 5 * 60_000);
  }
  assert.equal(database.commands.filter(([command]) => command === "HGETALL").length, 288);
  const answers = new Set();
  const day = await cost(async () => {
    for (let minute = 0; minute < 24 * 60; minute += 5) {
      for (const answer of await Promise.all(servers.flatMap(server => times(20, () => ask(server))))) answers.add(answer);
      t.mock.timers.setTime(Date.now() + 5 * 60_000);
    }
  });
  assert.equal(database.commands.filter(([command]) => command === "HGETALL").length, 1_000);
  assert.ok(day <= 2_000 + 2 * servers.length, `${day} commands`);
  // An error, so that Next.js keeps its copy. An earlier list of this server might bring back what the admin has switched off.
  assert.deepEqual([...answers], ["list", "The list of holidays was read too often today."]);
  assert.equal(await ask(servers[0]), "list", "a new day");
  silence();
  t.mock.timers.setTime(Date.now() + 60_000);
  assert.notEqual(await ask(servers[0]), "list", "the same when the database does not answer");
  silence(null);

  // A build has no copy to keep. It is not counted either, or a release on a used-up day would take the decoration down.
  process.env.NEXT_PHASE = "phase-production-build";
  const build = await loadFile("src/modules/holidays/server/holidays.ts", "holidays-build");
  assert.equal(await cost(() => build.holidaySchedule()), 1);
});

const pause = async rounds => { for (let round = 0; round < rounds; round += 1) await new Promise(resolve => setImmediate(resolve)); };
/** A database that only counts. `lose` tells which questions run and then get no answer. */
function counter({ counted = 0, lose = () => false } = {}) {
  const redis = { counted, questions: 0, ends: 0,
    async incrby(_name, by) {
      const question = redis.questions += 1;
      await pause(2);
      const total = redis.counted += by;
      await pause(2);
      if (lose(question)) throw new Error("no answer");
      return total;
    },
    incr: name => redis.incrby(name, 1),
    async expire() { redis.ends += 1; },
  };
  return redis;
}

test("a burst that reaches many servers costs each of them a few commands and lets in exactly the day", async () => {
  // Groups of seven and of three, so the last turn of the day is in the middle of one.
  for (const [limit, requests] of [[200, 140], [200, 60], [20, 3]]) {
    const redis = counter(), servers = times(40, () => createDailyLimit(limit)), waves = 20;
    const answers = await Promise.all(times(servers.length * requests, async index => {
      await pause(Math.floor(index / servers.length) % waves);
      return await servers[index % servers.length]("somebody")?.count(redis) ?? false;
    }));
    assert.equal(answers.filter(Boolean).length, Math.min(limit, answers.length), `${limit} a day, ${answers.length} requests`);
    // One question at a time: hardly more than the time of the burst divided by the time of an answer.
    assert.ok(redis.questions <= servers.length * (waves / 4 + 2), `${redis.questions} questions`);
    assert.equal(redis.ends, 1);
  }
});

test("the count of a day holds while answers get lost, turns are given back and the database forgets", async () => {
  const LIMIT = 10, ask = async (turn, redis) => turn ? turn.count(redis).catch(() => "lost") : null;
  const oneByOne = async (take, redis, count) => { const found = []; for (let index = 0; index < count; index += 1) found.push(await ask(take("somebody"), redis)); return found; };

  // Whoever comes at the same moment is counted together, and the counter still gets its end.
  let redis = counter(), take = createDailyLimit(LIMIT);
  assert.deepEqual(await Promise.all(times(LIMIT + 5, () => ask(take("somebody"), redis))), [...times(LIMIT, () => true), ...times(5, () => null)]);
  assert.deepEqual([redis.questions, redis.counted, redis.ends], [1, LIMIT, 1]);

  // A question without an answer may have been counted, so asking again and again must come to an end.
  redis = counter({ lose: () => true }); take = createDailyLimit(LIMIT);
  assert.deepEqual(await oneByOne(take, redis, LIMIT + 5), [...times(LIMIT, () => "lost"), ...times(5, () => null)]);
  assert.equal(redis.counted, LIMIT);

  // The same for many at once, but there a question counts everybody. It costs no more than for one, so it takes no more.
  redis = counter({ lose: question => question <= 2 }); take = createDailyLimit(LIMIT);
  assert.deepEqual(await Promise.all(times(LIMIT, async index => { if (index) await pause(1); return ask(take("somebody"), redis); })), times(LIMIT, () => "lost"));
  assert.equal(redis.questions, 2);
  redis.counted = 0;
  assert.deepEqual(await oneByOne(take, redis, LIMIT + 1), [...times(LIMIT, () => true), null], "the day is not used up by that");

  // Once the database answers again, only its own number counts. People who come together must not be refused for the lost ones.
  redis = counter({ lose: question => question < LIMIT }); take = createDailyLimit(LIMIT);
  await oneByOne(take, redis, LIMIT - 1);
  redis.counted = 0;
  assert.equal(await ask(take("somebody"), redis), true);
  assert.deepEqual(await Promise.all(times(LIMIT, () => ask(take("somebody"), redis))), [...times(LIMIT - 1, () => true), null]);

  // A database that has lost its counter starts at one again. A server remembers what it was told.
  redis = counter({ counted: LIMIT - 1 }); take = createDailyLimit(LIMIT);
  assert.equal(await ask(take("somebody"), redis), true);
  redis.counted = 0;
  assert.equal(await ask(take("somebody"), redis), null);

  // A turn that is given back is free again.
  redis = counter(); take = createDailyLimit(LIMIT);
  for (let index = 0; index < 3 * LIMIT; index += 1) take("somebody").giveBack();
  assert.deepEqual(await oneByOne(take, redis, LIMIT + 1), [...times(LIMIT, () => true), null]);

  // Other servers have used up the rest: whoever waited for that answer needs no question of their own.
  redis = counter({ counted: LIMIT - 1 }); take = createDailyLimit(LIMIT);
  const first = ask(take("somebody"), redis);
  await pause(1);
  assert.deepEqual(await Promise.all([first, ask(take("somebody"), redis), ask(take("somebody"), redis)]), [true, false, false]);
  assert.equal(redis.questions, 1);
});

test("one lost answer is an error only for those whom that question counted", async () => {
  const redis = counter({ lose: question => question === 5 }), take = createDailyLimit(200);
  assert.equal(await take("school").count(redis), true);
  const answers = await Promise.all(times(60, async index => { await pause(index); return take("school").count(redis).catch(() => "lost"); }));
  const lost = answers.filter(answer => answer === "lost").length;
  // One of them comes in each moment, and a question takes four.
  assert.ok(lost >= 1 && lost <= 6, `${lost} errors`);
  assert.equal(answers.filter(answer => answer === true).length, 60 - lost);
  assert.equal(redis.counted, 61);
});

test("a home with IPv6 is one visitor, however many addresses it has", async () => {
  const { rateLimitIdentifier } = await import("#src/platform/rate-limit.ts");
  const name = address => rateLimitIdentifier(new Request("https://site.example", { headers: { "x-vercel-forwarded-for": address } }));
  const home = await name("2001:db8:12:34::1");
  for (const same of ["2001:0DB8:0012:0034:0000:0000:0000:0001", "2001:db8:12:34:ffff:eeee:dddd:cccc", "2001:db8:12:34:1::"]) assert.equal(await name(same), home, same);
  for (const other of ["2001:db8:12:35::1", "2001:db8:12::34", "2001:db8::12:34:0:1", "203.0.113.200"]) assert.notEqual(await name(other), home, other);
  assert.equal(await name("2001:db8::1"), await name("2001:db8:0:0:5::"));
  // IPv4 has no such halves, in whichever way it is written.
  for (const [one, two] of [["203.0.113.200", "203.0.113.201"], ["::ffff:203.0.113.200", "::ffff:203.0.113.201"], ["::ffff:cb00:71c8", "::ffff:cb00:71c9"]]) assert.notEqual(await name(one), await name(two), one);
});
