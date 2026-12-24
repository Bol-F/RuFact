import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import test from "node:test";
import { issueSession, SESSION_COOKIE } from "#src/modules/account/server/session.ts";
import { PLAN_PAYLOAD_PREFIX } from "#src/modules/billing/application/plan-service.ts";
import { SUPPORT_PAYLOAD_PREFIX } from "#src/modules/billing/application/support-service.ts";
import { PLANS } from "#src/modules/billing/domain/plans.ts";
import { createFakeUpstash } from "./helpers/fake-upstash.mjs";
import { loadRoute } from "./helpers/load-route.mjs";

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
  let silent = false, telegramRefuses = null;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const { hostname, pathname } = new URL(url);
    if (hostname === "redis.example.invalid") {
      if (silent) throw new Error("The database does not answer");
      return database.fetch(url, init);
    }
    assert.equal(hostname, "api.telegram.org", "nothing else may be asked");
    const method = pathname.split("/").at(-1), body = JSON.parse(init.body);
    if (telegramRefuses && method === "sendMessage") return Response.json({ ok: false, error_code: telegramRefuses }, { status: telegramRefuses });
    sent.push({ method, ...body });
    const result = { createInvoiceLink: "https://t.me/$made_up", sendMessage: { message_id: 1, chat: { id: body.chat_id } } }[method] ?? true;
    return Response.json({ ok: true, result });
  });

  async function deliver(update, server) {
    const { POST } = await loadRoute("telegram/webhook", server);
    return POST(new Request("https://site.example/api/telegram/webhook", {
      method: "POST", headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": webhookKey },
      body: JSON.stringify({ update_id: updates += 1, ...update }),
    }));
  }
  return {
    database, sent, deliver,
    tick: ms => t.mock.timers.setTime(Date.now() + ms),
    silence: (on = true) => { silent = on; },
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
        ...(account ? { cookie: `${SESSION_COOKIE}=${issueSession(account, Date.now(), sessionKey)}` } : {}), ...headers,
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
  const { cost, write, sent, tick } = start(t);
  const person = newPerson();
  // Nobody can write faster than ten messages a minute without being refused, and those refusals cost nearly as much.
  const day = await cost(async () => { for (let count = 0; count < 100; count += 1) { tick(6_000); assert.equal((await write(person, "2 + 2 = 4")).status, 200); } });
  assert.ok(sent.at(-1).text.includes("4"), "the hundredth message is still answered");
  assert.ok(day * 31 < 0.2 * MONTH, `${day} commands a day`);

  sent.length = 0;
  // Every five minutes it looks whether a plan was bought meanwhile.
  assert.ok(await cost(async () => { for (let count = 0; count < 590; count += 1) { tick(1_000); assert.equal((await write(person, "2 + 2 = 4")).status, 200); } }) <= 2);
  assert.equal(sent.length, 10, "it says so at most once a minute");
  assert.ok(sent.every(({ text }) => text.includes("05:00")));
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
  const { database, write, silence, answers } = start(t);
  const person = newPerson();
  database.data.set(`${PLANS_KEY}entitlement:${person}`, { value: JSON.stringify({ plan: "plus", expiresAt: NOON + DAY }), until: Infinity });
  for (let count = 0; count < 100; count += 1) await write(person, "/start");
  silence();
  assert.equal((await write(person, "/start")).status, 503, "Telegram delivers the message again");
  silence(false);
  assert.equal((await write(person, "/start")).status, 200);
  assert.ok(answers().length === 101 && answers().every(text => !text.includes("05:00")));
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
  }
  assert.ok(![...database.data.keys()].some(key => key.includes(`refused-payment:${buyer}`) || key.includes(`refused-payment:${person}`)), "the payer is named by a hash");
});

test("a silent database never leaves a payer without an answer", async t => {
  const { sent, pay, silence } = start(t);
  const person = newPerson();
  silence();
  for (let count = 0; count < 25; count += 1) assert.equal(await pay(person, SUPPORT_PAYLOAD_PREFIX + "C".repeat(32)), false);
  assert.equal(sent.length, 25);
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
  assert.equal((await post("analyze", address, { body: SUM, headers: { cookie: `${SESSION_COOKIE}=v1.42.99999999999.made-up` } })).status, 429, "a made-up sign-in");

  // Behind the address of a mobile operator there are many people, and whoever signs in has a day of their own.
  const elsewhere = newAddress();
  t.mock.timers.setTime(NOON + 3 * 60_000);
  assert.equal((await post("analyze", address, { body: SUM, account })).status, 200);
  await statuses(times(200, () => post("analyze", elsewhere, { body: SUM, account })));
  assert.equal(await cost(async () => assert.equal((await post("analyze", newAddress(), { body: SUM, account })).status, 429)), 0, "the account's day goes along to another address");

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
  assert.equal((await post("support/stars", newAddress(), { body: INVOICE })).status, 200, "somebody else can still give");

  const login = person => {
    const fields = { id: person, first_name: "A", auth_date: Math.floor(Date.now() / 1000) - 10 };
    const check = Object.keys(fields).sort().map(name => `${name}=${fields[name]}`).join("\n");
    return { ...fields, hash: createHmac("sha256", createHash("sha256").update(botToken).digest()).update(check).digest("hex") };
  };
  const person = newPerson();
  let answers;
  assert.ok(await cost(async () => { answers = await statuses(times(600, () => post("auth/telegram", address, { body: login(person) }))); }) <= 20 * 5);
  assert.deepEqual(answers, { 200: 10, 429: 590 });
  assert.equal(await cost(async () => assert.equal((await post("auth/telegram", address, { body: login(person) })).status, 429)), 0);
  assert.equal((await post("auth/telegram", address, { body: login(newPerson()) })).status, 200, "somebody else can still sign in there");
});

test("a burst that reaches many servers costs each of them a few commands and lets in exactly the day", async () => {
  const { createDailyLimit } = await import("#src/platform/daily-limit.ts");
  const pause = async rounds => { for (let round = 0; round < rounds; round += 1) await new Promise(resolve => setImmediate(resolve)); };
  for (const [limit, requests] of [[200, 200], [200, 40], [20, 3]]) {
    let counted = 0, commands = 0;
    const incrby = async (_name, by) => { commands += 1; await pause(2); const total = counted += by; await pause(2); return total; };
    const redis = { incrby, incr: name => incrby(name, 1), expire: async () => { commands += 1; } };
    const servers = times(40, () => createDailyLimit(limit)), waves = 20;
    const answers = await Promise.all(times(servers.length * requests, async index => {
      await pause(Math.floor(index / servers.length) % waves);
      return await servers[index % servers.length]("site:day:somebody")?.count(redis) ?? false;
    }));
    assert.equal(answers.filter(Boolean).length, Math.min(limit, answers.length), `${limit} a day, ${answers.length} requests`);
    // One question at a time: hardly more than the time of the burst divided by the time of an answer.
    assert.ok(commands <= servers.length * (waves / 4 + 2) + 1, `${commands} commands`);
  }
});

test("a home with IPv6 is one visitor, however many addresses it has", async () => {
  const { rateLimitIdentifier } = await import("../lib/server/rate-limit.ts");
  const name = address => rateLimitIdentifier(new Request("https://site.example", { headers: { "x-vercel-forwarded-for": address } }));
  const home = await name("2001:db8:12:34::1");
  for (const same of ["2001:0DB8:0012:0034:0000:0000:0000:0001", "2001:db8:12:34:ffff:eeee:dddd:cccc", "2001:db8:12:34:1::"]) assert.equal(await name(same), home, same);
  for (const other of ["2001:db8:12:35::1", "2001:db8:12::34", "2001:db8::12:34:0:1", "203.0.113.200"]) assert.notEqual(await name(other), home, other);
  assert.equal(await name("2001:db8::1"), await name("2001:db8:0:0:5::"));
  // IPv4 has no such halves, in whichever way it is written.
  for (const [one, two] of [["203.0.113.200", "203.0.113.201"], ["::ffff:203.0.113.200", "::ffff:203.0.113.201"], ["::ffff:cb00:71c8", "::ffff:cb00:71c9"]]) assert.notEqual(await name(one), await name(two), one);
});
