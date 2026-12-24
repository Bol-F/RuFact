import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { newSession } from "#src/modules/account/server/session.ts";
import { createActivityService } from "#src/modules/activity/application/activity-service.ts";
import { MAX_ACCOUNTS, NOTICE_VERSION } from "#src/modules/activity/domain/activity.ts";
import { createMemoryActivityStore } from "#src/modules/activity/infrastructure/activity-store.ts";
import { handleAgreement } from "#src/modules/activity/server/agreement-http.ts";
import { agreedCookieHeader, AGREEMENT_BOOT_SCRIPT, AGREEMENT_VERSION, hasAgreed } from "#src/modules/privacy/domain/agreement.ts";

const SITE = "https://rufact.example", START = 1_800_000_000_000;
const TICK = { agree: true, version: NOTICE_VERSION, page: "/chat", locale: "uz" };
const YES = [null, "", "rufact_agreed=2", " rufact_agreed=2 ", "a=1; rufact_agreed=2", "rufact_agreed=1; rufact_agreed=2;", "rufact_agreed=1", "rufact_agreed=", "rufact_agreed=22", "rufact_agreed=2x",
  "rufact_agreed=02", "xrufact_agreed=2", "rufact_agreed2=2", "Rufact_agreed=2", "a=rufact_agreed=2", "rufact_agreed"].map((cookies, index) => [cookies, index >= 2 && index <= 5]);

/** One site. The cookie "session=in" is the sign-in of account 777. */
function siteAt(deps = {}) {
  const now = () => START, asked = [], done = [];
  const records = createActivityService({ store: createMemoryActivityStore(now), secret: "test-only-session-secret-with-32-bytes!!", now });
  const ticket = newSession(777, START), ticketOf = cookies => cookies?.includes("session=") ? ticket : null;
  const all = {
    ticket: ticketOf, session: async (cookies, kind) => { asked.push(kind); return cookies.includes("session=in") ? { state: "in", ticket } : { state: "out" }; },
    records: () => records, offered: () => true, person: async id => ({ id, name: "Dilnoza" }), historyKept: () => true,
    forgetTexts: async id => { done.push(`texts of ${id}`); }, onVercel: true, secure: true, ...deps,
  };
  return {
    records, asked, done, ticket,
    async send(body, cookie = "", headers = {}) {
      const response = await handleAgreement(new Request(`${SITE}/api/agreement`, {
        method: "POST", body: typeof body === "string" ? body : JSON.stringify(body),
        headers: { host: "rufact.example", origin: SITE, "content-type": "application/json", "x-vercel-forwarded-for": "203.0.113.7", ...(cookie && { cookie }), ...headers },
      }), all);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      return { status: response.status, body: await response.json(), cookies: response.headers.getSetCookie().map(value => value.split(";", 1)[0]) };
    },
  };
}
const TICKED = ["rufact_agreed=2", "rufact_visits=2"], TICKED_ONLY = ["rufact_agreed=2", "rufact_visits="], CLEARED = ["rufact_agreed=", "rufact_visits="];

test("only the cookie of the current policy counts, and nothing that merely looks like it", () => {
  for (const [cookies, agreed] of YES) assert.equal(hasAgreed(cookies), agreed, String(cookies));
  assert.equal(AGREEMENT_VERSION, "2");
  assert.equal(agreedCookieHeader(true, true), "rufact_agreed=2; Path=/; Max-Age=31536000; SameSite=Lax; Secure");
  assert.equal(agreedCookieHeader(false, false), "rufact_agreed=; Path=/; Max-Age=0; SameSite=Lax");
});

test("the script before the first paint sees the same cookie as the server", () => {
  const run = cookie => {
    const set = [];
    runInNewContext(AGREEMENT_BOOT_SCRIPT, { document: { get cookie() { if (cookie instanceof Error) throw cookie; return cookie; }, documentElement: { setAttribute: (...given) => set.push(given) } } });
    return set;
  };
  for (const [cookies, agreed] of YES.slice(1)) assert.deepEqual(run(cookies), agreed ? [["data-agreed", ""]] : [], cookies);
  assert.deepEqual(run(new Error("cookies are blocked")), []);
});

test("a visitor without an account agrees in this browser only, and that asks no database", async () => {
  const site = siteAt({ records: () => assert.fail("asked for the records"), person: () => assert.fail("asked Telegram") });
  assert.deepEqual(await site.send(TICK), { status: 200, body: { ok: true, saving: null }, cookies: TICKED_ONLY });
  assert.deepEqual(await site.send({ agree: false }), { status: 200, body: { ok: true, saving: null }, cookies: CLEARED });
  assert.deepEqual(site.asked, []);
  assert.deepEqual((await site.send(TICK, "session=ended")).cookies, TICKED_ONLY, "a sign-in that has ended is nobody's");
});

test("the account agrees first, and only then the browser gets its cookie", async t => {
  const said = t.mock.method(console, "error", () => undefined);
  const site = siteAt();
  assert.deepEqual(await site.send(TICK, "session=in"), { status: 200, body: { ok: true, saving: true }, cookies: TICKED });
  assert.deepEqual(site.asked, ["account-agree", undefined], "counted once, and asked again after Telegram has answered");
  const { account, visits } = await site.records.records(777);
  assert.deepEqual([account.person, account.current, visits.map(({ page, locale, place }) => [page, locale, place.ip])], [{ id: 777, name: "Dilnoza" }, true, [["/chat", "uz", "203.0.113.7"]]]);

  const broken = service => new Proxy(service, { get: (target, name) => name === "agree" || name === "end" ? async () => { throw new Error("no answer about 777"); } : target[name] });
  const silent = siteAt({ records: () => broken(site.records) });
  for (const body of [TICK, { agree: false }]) assert.deepEqual(await silent.send(body, "session=in"), { status: 503, body: { error: "unavailable" }, cookies: [] });
  assert.deepEqual(silent.done, [], "the texts are not touched before the account has ended");
  assert.deepEqual(said.mock.calls.map(call => call.arguments), Array(2).fill(["An agreement could not be stored."]));
  for (const [state, status] of [["busy", 429], ["silent", 503]]) assert.deepEqual(await siteAt({ session: async () => ({ state }) }).send(TICK, "session=in"), { status, body: { error: state }, cookies: [] });
  assert.equal((await siteAt({ records: () => null }).send(TICK, "session=in")).status, 503);
});

test("the tick counts only for the account that the page shows", async () => {
  const site = siteAt();
  for (const id of [778, "777", null]) for (const agree of [true, false]) {
    assert.deepEqual(await site.send({ ...TICK, agree, id }, "session=in"), { status: 409, body: { error: "account" }, cookies: [] });
  }
  assert.deepEqual([await site.records.accounts(), site.done, site.asked], [[], [], []], "and refusing costs nothing");
  assert.equal((await site.send({ ...TICK, id: 777 }, "session=in")).status, 200);
  assert.deepEqual((await site.send({ ...TICK, id: 777 })).cookies, TICKED_ONLY, "nobody is signed in any more, so only the browser agrees");
});

test("an account deleted while Telegram takes its time does not come back", async () => {
  let state = "in";
  const slow = after => siteAt({ session: async () => ({ state, ticket: slowTicket }), person: async id => { state = after; return { id, name: "Dilnoza" }; } });
  const slowTicket = newSession(777, START);
  const deleted = slow("out");
  assert.deepEqual(await deleted.send(TICK, "session=in"), { status: 200, body: { ok: true, saving: null }, cookies: TICKED_ONLY });
  assert.deepEqual(await deleted.records.accounts(), []);
  state = "in";
  const silent = slow("silent");
  assert.deepEqual(await silent.send(TICK, "session=in"), { status: 503, body: { error: "silent" }, cookies: [] });
  assert.deepEqual(await silent.records.accounts(), []);
});

test("the site works for somebody whose account cannot be recorded, and says that nothing is saved", async () => {
  const site = siteAt();
  for (let id = 1; id <= MAX_ACCOUNTS; id += 1) await site.records.agree({ id });
  assert.deepEqual(await site.send(TICK, "session=in"), { status: 200, body: { ok: true, saving: null }, cookies: TICKED_ONLY });
  // While the policy cannot name who keeps the records, nobody is recorded.
  const unnamed = siteAt({ offered: () => false });
  assert.deepEqual(await unnamed.send(TICK, "session=in"), { status: 200, body: { ok: true, saving: null }, cookies: TICKED_ONLY });
  assert.deepEqual(await unnamed.records.accounts(), []);
  assert.equal((await siteAt({ historyKept: () => false }).send(TICK, "session=in")).body.saving, null);
});

test("taking it back ends the account's records, deletes the texts and clears both cookies", async () => {
  const site = siteAt();
  await site.send(TICK, "session=in");
  assert.deepEqual(await site.send({ agree: false }, "session=in"), { status: 200, body: { ok: true, saving: null }, cookies: CLEARED });
  const { account, deleted, visits } = await site.records.records(777);
  assert.deepEqual([account, deleted.at, visits.length, site.done, site.asked], [null, START, 1, ["texts of 777"], ["account-agree", undefined, "account-protect"]]);
  assert.equal(await site.records.action(777, "check"), "unknown");
});

test("the tick counts only for the policy that the page has shown, and only from the site itself", async () => {
  const site = siteAt();
  for (const version of [NOTICE_VERSION - 1, NOTICE_VERSION + 1, String(NOTICE_VERSION), undefined]) {
    assert.deepEqual(await site.send({ ...TICK, version }, "session=in"), { status: 409, body: { error: "notice" }, cookies: [] });
  }
  for (const agree of [undefined, null, 1, "true", "", {}]) assert.equal((await site.send({ ...TICK, agree }, "session=in")).status, 400);
  assert.equal((await site.send({ ...TICK, locale: "de" }, "session=in")).status, 400);
  for (const headers of [{ origin: "https://elsewhere.example" }, { "sec-fetch-site": "same-site" }, { "sec-fetch-site": "cross-site" }]) assert.equal((await site.send(TICK, "session=in", headers)).status, 403);
  assert.equal((await site.send(TICK, "", { "content-type": "text/plain" })).status, 415);
  assert.equal((await site.send({ ...TICK, page: "x".repeat(1_001) })).status, 413);
  for (const body of ["", "{", "[]", "null"]) assert.equal((await site.send(body)).status, 400);
  assert.deepEqual([await site.records.accounts(), site.done], [[], []]);
});
