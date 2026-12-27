import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { createEndedSessions, sessionKey } from "#src/modules/account/application/ended-sessions.ts";
import { createMemoryEndedSessionStore } from "#src/modules/account/infrastructure/ended-session-store.ts";
import { newSession } from "#src/modules/account/server/session.ts";
import { createActivityService } from "#src/modules/activity/application/activity-service.ts";
import { ENTRY_MS, NOTICE_VERSION, VISIT_GAP_MS } from "#src/modules/activity/domain/activity.ts";
import { createMemoryActivityStore } from "#src/modules/activity/infrastructure/activity-store.ts";
import { handleAccount, handleVisit, signOut } from "#src/modules/activity/server/activity-http.ts";
import { handleAgreement } from "#src/modules/activity/server/agreement-http.ts";
import { countryNames, privacyOperator } from "#src/modules/privacy/server/operator.ts";

const SITE = "https://rufact.example", START = 1_800_000_000_000;
const secret = "test-only-session-secret-with-32-bytes!!";
const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";

/** One site with a memory for a database. A browser is somebody's sign-in together with the cookies that the answers set. */
function siteAt(overrides = {}) {
  const clock = { now: START };
  const now = () => clock.now;
  const sessions = createEndedSessions({ store: createMemoryEndedSessionStore(), secret, now });
  const records = createActivityService({ store: createMemoryActivityStore(now), secret, now });
  const forgotten = [];
  const signIns = new Map();
  const ticketOf = cookies => signIns.get(/session=(\w+)/u.exec(cookies ?? "")?.[1]) ?? null;
  const deps = {
    ticket: ticketOf,
    session: async cookies => {
      const ticket = ticketOf(cookies);
      return ticket && !await sessions.isEnded(ticket) ? { state: "in", ticket } : { state: "out" };
    },
    records: () => records, sessions: () => sessions, offered: () => true, now,
    person: async id => ({ id, name: "Dilnoza", username: "dilnoza" }),
    forgetTheRest: async id => { forgotten.push(id); }, endAdminSession: async () => null, onVercel: true, secure: true,
    historyKept: () => true, forgetTexts: async id => { forgotten.push(`texts of ${id}`); }, ...overrides,
  };
  function browser(id = 777, { fresh = true, agent = ANDROID } = {}) {
    const ticket = { ...newSession(id, clock.now), ...(fresh ? {} : { started: clock.now - 3_600_000 }) };
    const name = `b${signIns.size}`, jar = new Map([["session", name]]);
    signIns.set(name, ticket);
    async function call(handler, method, body, headers = {}) {
      const response = await handler(new Request(`${SITE}/api/account`, {
        method, ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }),
        headers: {
          host: "rufact.example", origin: SITE, "sec-fetch-site": "same-origin", "content-type": "application/json", "user-agent": agent,
          "x-vercel-forwarded-for": "203.0.113.7", "x-vercel-ip-country": "UZ", "x-vercel-ip-city": "Tashkent", ...headers,
          cookie: [...jar].map(([key, value]) => `${key}=${value}`).join("; "),
        },
      }), deps);
      for (const cookie of response.headers.getSetCookie()) {
        const [, key, value] = /^(\w+)=([^;]*)/u.exec(cookie);
        if (value) jar.set(key, value); else jar.delete(key);
      }
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      return { status: response.status, cookies: response.headers.getSetCookie(), body: await response.json() };
    }
    return {
      ticket, jar, session: sessionKey(ticket.number),
      see: () => call(handleAccount, "GET"),
      act: (action, more, headers) => call(handleAccount, "POST", { action, id, ...more }, headers),
      agree: (more, headers) => call(handleAgreement, "POST", { agree: true, version: NOTICE_VERSION, page: "/account", locale: "ru", ...more }, headers),
      visit: (body = { page: "/", locale: "ru", model: "Pixel 9" }, headers) => call(handleVisit, "POST", body, headers),
      raw: (handler, method, body, headers) => call(handler, method, body, headers),
    };
  }
  return { clock, records, sessions, forgotten, browser };
}

const NOBODY = { account: null, full: false, erased: null };
const LONG = "Path=/; Max-Age=31536000; SameSite=Lax; Secure", GONE = "Path=/; Max-Age=0; SameSite=Lax; Secure";

test("nothing is recorded before somebody agrees, and from then on it is, without another question", async () => {
  const site = siteAt();
  const phone = site.browser();
  assert.deepEqual((await phone.see()).body, { signedIn: true, id: 777, offered: true, confirmed: true, ...NOBODY });
  const early = await phone.visit();
  assert.deepEqual([early.status, early.body], [409, { error: "off" }]);
  assert.deepEqual((await site.records.accounts()), []);

  const agreed = await phone.agree({ model: "Pixel 9" });
  assert.deepEqual([agreed.status, agreed.body], [200, { ok: true, saving: true }]);
  assert.deepEqual(agreed.cookies, [`rufact_agreed=2; ${LONG}`, `rufact_visits=2; ${LONG}`], "the page has to read both, so they are not HttpOnly");
  const device = { kind: "phone", browser: "Chrome 143", system: "Android", model: "Pixel 9" };
  assert.deepEqual(await site.records.records(777), {
    account: { person: { id: 777, name: "Dilnoza", username: "dilnoza" }, agreed: START, current: true, saving: true, since: START, lastSeen: START }, deleted: null,
    visits: [{ at: START, locale: "ru", page: "/account", device, place: { ip: "203.0.113.7", country: "UZ", city: "Tashkent" } }],
    actions: [], signIns: [{ session: phone.session, started: START, lastVisit: START, device }],
  });
  assert.deepEqual((await phone.see()).body, { signedIn: true, id: 777, offered: true, confirmed: true, full: false, erased: null, account: { agreed: START, current: true } });
  site.clock.now += VISIT_GAP_MS;
  assert.deepEqual([(await phone.visit()).status, (await phone.visit()).status], [200, 200], "the second one belongs to the same visit");
  assert.deepEqual((await site.records.records(777)).visits.map(visit => visit.page), ["/", "/account"]);
});

test("no answer to a person holds anything that was recorded about them: only the panel shows it", async () => {
  const recorded = /203\.0\.113|"UZ"|Tashkent|Pixel|Chrome|Android|dilnoza|visits|actions|signIns|lastSeen|lastVisit|device|place/iu;
  let older = false;
  const site = siteAt();
  // An agreement to an older policy looks like this to the route.
  const aged = found => older && found.account ? { ...found, account: { ...found.account, current: false } } : found;
  const service = new Proxy(site.records, { get: (records, name) => name === "standing" || name === "records" ? async id => aged(await records[name](id)) : records[name] });
  const seen = siteAt({ records: () => service });
  const phone = seen.browser(), computer = seen.browser(), copied = seen.browser(777, { fresh: false });
  const place = { ip: "203.0.113.7", country: "UZ", city: "Tashkent" }, device = { kind: "phone", browser: "Chrome 143", system: "Android" };
  const answers = [];
  const said = async (name, asking) => { const { status, body } = await asking; answers.push(name); assert.doesNotMatch(JSON.stringify(body), recorded, `${name}: ${status}`); return body; };

  for (const each of [phone, computer, copied]) await said("agreeing", each.agree({ model: "Pixel 9" }));
  await site.records.action(777, "sign-in", { place, device });
  await said("a visit", phone.visit());
  const held = await site.records.records(777);
  assert.match(JSON.stringify(held), recorded, "all of it is there");
  assert.deepEqual([held.visits.length > 0, held.actions.length, held.signIns.length], [true, 1, 3]);

  const fields = ["account", "confirmed", "erased", "full", "id", "offered", "signedIn"];
  for (const each of [phone, computer, copied]) {
    const body = await said("the account", each.see());
    assert.deepEqual([Object.keys(body).sort(), Object.keys(body.account).sort()], [fields, ["agreed", "current"]]);
  }
  for (const action of ["end-session", "end-all", "records", "visits"]) for (const each of [phone, copied]) {
    assert.deepEqual(await said(action, each.act(action, { session: computer.session, account: "x" })), { error: "invalid" });
  }
  older = true;
  assert.equal((await said("after an older agreement", phone.see())).account.current, false);
  assert.deepEqual(Object.keys(await said("signing out elsewhere", phone.act("end-others"))).sort(), fields);
  assert.deepEqual(Object.keys(await said("deleting the earlier records", phone.act("withdraw"))).sort(), fields);
  older = false;
  await said("agreeing again", phone.agree());
  await said("deleting", phone.act("delete"));
  seen.clock.now += 1_000;
  const back = seen.browser();
  const after = await said("coming back after a deletion", back.see());
  assert.deepEqual([Object.keys(after).sort(), after.account, typeof after.erased], [fields, null, "number"]);
  assert.match(JSON.stringify(await site.records.records(777)), recorded, "it is still there for the panel");
  assert.ok(answers.length > 15);
});

test("recording stops when the site stops offering it, and a browser of a deleted account is asked again", async () => {
  let offered = true;
  const site = siteAt({ offered: () => offered });
  const phone = site.browser(), computer = site.browser();
  await phone.agree();
  await computer.agree();
  offered = false;
  assert.equal((await computer.visit()).status, 409);
  assert.deepEqual([computer.jar.has("rufact_visits"), computer.jar.has("rufact_agreed")], [false, true], "the site can still be used");
  assert.equal((await site.records.records(777)).visits.length, 2, "what is stored stays");
  assert.equal((await phone.see()).body.account.current, true, "and can still be deleted");
  offered = true;
  await site.records.end(777);
  const refused = await phone.visit();
  assert.deepEqual([refused.status, refused.cookies], [409, [`rufact_visits=; ${GONE}`, `rufact_agreed=; ${GONE}`]]);
  assert.equal((await phone.see()).body.signedIn, true, "it does not sign anybody out");
});

test("the account page asks again when the agreement was taken back elsewhere, and says so when every place is taken", async () => {
  const site = siteAt();
  const phone = site.browser();
  await phone.agree();
  assert.deepEqual((await phone.see()).cookies, [], "nothing changes for an account that has agreed");
  await site.records.end(777);
  const asked = await phone.see();
  assert.deepEqual([asked.body.account, asked.body.full, asked.cookies], [null, false, [`rufact_visits=; ${GONE}`, `rufact_agreed=; ${GONE}`]]);
  assert.deepEqual((await phone.see()).cookies, []);

  const crowded = siteAt({ records: () => new Proxy(site.records, { get: (service, name) => name === "isFull" ? async () => true : name === "agree" ? async () => "full" : service[name] }) });
  const late = crowded.browser();
  assert.equal((await late.see()).body.full, false, "whoever has not agreed is asked first");
  assert.deepEqual((await late.agree()).body, { ok: true, saving: null });
  const told = await late.see();
  assert.deepEqual([told.body.account, told.body.full, told.cookies, late.jar.has("rufact_agreed")], [null, true, [], true], "the site can be used, so it does not ask again and again");
});

test("the button that deletes at once is only for records kept under an older policy", async () => {
  const site = siteAt();
  const phone = site.browser();
  await phone.agree();
  assert.deepEqual([(await phone.act("withdraw")).status, (await site.records.records(777)).visits.length], [400, 1]);
  const older = new Proxy(site.records, { get: (service, name) => name !== "standing" ? service[name] : async id => { const found = await service.standing(id); return { ...found, account: found.account && { ...found.account, current: false } }; } });
  const before = siteAt({ records: () => older }).browser();
  const withdrawn = await before.act("withdraw");
  assert.deepEqual([withdrawn.status, withdrawn.body.account, withdrawn.cookies], [200, null, [`rufact_visits=; ${GONE}`]]);
});

test("whoever deleted an account is told the day when the rest is gone, also beside a new account", async () => {
  const site = siteAt();
  const phone = site.browser();
  await phone.agree();
  await phone.act("delete");
  site.clock.now += 1_000;
  const back = site.browser();
  const seen = (await back.see()).body;
  assert.deepEqual([seen.account, seen.erased], [null, START + ENTRY_MS]);
  site.clock.now += 1_000;
  await back.agree();
  const both = (await back.see()).body;
  assert.deepEqual([both.account, both.erased], [{ agreed: START + 2_000, current: true }, START + ENTRY_MS]);
  assert.deepEqual((await site.records.records(777)).visits.map(({ at }) => at), [START + 2_000, START]);
});

test("a page that was left open does nothing to somebody else who has signed in since then", async () => {
  const site = siteAt();
  const other = site.browser(888), phone = site.browser(888);
  await phone.agree();
  // The page still shows the account 777, the cookie already belongs to 888.
  for (const action of ["withdraw", "end-others", "delete"]) {
    for (const id of [777, "888", undefined]) {
      const answer = await other.act(action, { id });
      assert.deepEqual([action, answer.status, answer.body, answer.cookies], [action, 409, { error: "account" }, []]);
    }
  }
  assert.deepEqual(site.forgotten, []);
  const { visits, signIns } = await site.records.records(888);
  assert.deepEqual([visits.length, signIns.length, (await phone.see()).body.signedIn], [1, 1, true]);
});

test("a copied cookie can end nothing", async () => {
  const site = siteAt();
  const owner = site.browser(), copied = site.browser(777, { fresh: false });
  await owner.agree();
  assert.equal((await copied.see()).body.confirmed, false);
  for (const action of ["end-others", "delete"]) assert.deepEqual([action, (await copied.act(action)).body], [action, { error: "confirm" }]);
  assert.deepEqual([(await owner.see()).body.confirmed, (await site.records.records(777)).visits.length], [true, 1]);
  assert.deepEqual(site.forgotten, []);
});

test("signing out everywhere else keeps only this browser, also the ones that are not on the list", async () => {
  const site = siteAt();
  const phone = site.browser(), listed = site.browser(), unlisted = site.browser();
  await phone.agree();
  await listed.agree();
  const ended = await phone.act("end-others");
  assert.deepEqual([ended.status, ended.body.account.current], [200, true]);
  assert.deepEqual((await site.records.records(777)).signIns.map(signIn => signIn.session), [phone.session], "the panel lists only this one from now on");
  assert.deepEqual([(await phone.see()).body.signedIn, (await listed.see()).body.signedIn, (await unlisted.see()).body.signedIn], [true, false, false]);
  assert.equal((await listed.visit()).status, 401);
  assert.deepEqual([listed.jar.has("rufact_visits"), listed.jar.has("rufact_agreed")], [false, false], "the next person there is asked");
  const without = siteAt().browser();
  assert.equal((await without.act("end-others")).status, 200, "nobody has to agree to records for this");
});

test("deleting the account ends it, signs out everywhere and can be repeated after a failure", async () => {
  let broken = true;
  const forgotten = [];
  const site = siteAt({
    forgetTheRest: async id => { if (broken) throw new Error("down"); forgotten.push(id); }, endAdminSession: async () => "rufact_admin=; Max-Age=0",
  });
  const phone = site.browser(), computer = site.browser(), stranger = site.browser(888);
  for (const each of [phone, computer, stranger]) await each.agree();
  const silenced = console.error;
  console.error = () => {};
  try { assert.equal((await phone.act("delete")).status, 503); } finally { console.error = silenced; }
  assert.equal((await phone.see()).body.signedIn, true, "still signed in, so the button can be pressed again");
  broken = false;
  const deleted = await phone.act("delete");
  assert.deepEqual([deleted.status, deleted.body, forgotten], [200, { signedIn: false }, [777]]);
  assert.deepEqual(deleted.cookies.map(cookie => /^(\w+)=;.*Max-Age=0/u.exec(cookie)?.[1]), ["rufact_session", "rufact_visits", "rufact_agreed", "rufact_admin"]);
  assert.deepEqual([(await phone.see()).body, (await computer.see()).body], [{ signedIn: false }, { signedIn: false }]);
  assert.deepEqual((await site.records.accounts()).map(({ account, deleted }) => [account?.person.id, deleted?.person.id]), [[888, undefined], [undefined, 777]]);
  assert.equal((await site.records.records(777)).deleted.at, START);
  assert.equal((await site.browser(999).act("delete")).status, 200, "also for somebody who never agreed to records");
});

test("both routes take only small JSON from the site itself, and only from somebody signed in", async () => {
  const site = siteAt();
  const phone = site.browser();
  await phone.agree();
  for (const handler of [handleAccount, handleVisit]) {
    for (const headers of [{ origin: "https://elsewhere.example" }, { origin: "null" }, { "sec-fetch-site": "same-site" }, { "sec-fetch-site": "cross-site" }]) {
      assert.equal((await phone.raw(handler, "POST", { action: "withdraw" }, headers)).status, 403, JSON.stringify(headers));
    }
    assert.equal((await phone.raw(handler, "POST", "{}", { "content-type": "text/plain" })).status, 415);
    assert.equal((await phone.raw(handler, "POST", JSON.stringify({ page: "x".repeat(1_001) }))).status, 413);
    for (const body of ["", "{", "[]", "null", "5"]) assert.equal((await phone.raw(handler, "POST", body)).status, 400, body);
  }
  assert.equal((await phone.raw(handleAccount, "POST", { action: "toString", id: 777 })).status, 400);
  assert.equal((await phone.raw(handleAccount, "PUT", "", { origin: "" })).status, 403);
  assert.equal((await site.records.records(777)).visits.length, 1, "none of these did anything");
  const nobody = site.browser();
  nobody.jar.delete("session");
  assert.deepEqual([(await nobody.see()).body, (await nobody.act("withdraw")).status, (await nobody.visit()).status], [{ signedIn: false }, 401, 401]);
});

test("trouble with the database is said, and never taken for an answer", async t => {
  const said = [];
  t.mock.method(console, "error", (...text) => { said.push(text.join(" ")); });
  for (const state of [["busy", 429], ["silent", 503]]) {
    const phone = siteAt({ session: async () => ({ state: state[0] }) }).browser();
    assert.deepEqual([(await phone.see()).status, (await phone.act("withdraw")).status, (await phone.visit()).status], [state[1], state[1], state[1]]);
  }
  const without = siteAt({ records: () => null }).browser();
  without.jar.set("rufact_agreed", "2");
  assert.deepEqual([(await without.see()).status, (await without.visit()).status], [503, 503]);
  const broken = new Proxy({}, { get: () => async () => { throw new Error("secret detail 203.0.113.7"); } });
  const phone = siteAt({ records: () => broken }).browser();
  phone.jar.set("rufact_agreed", "2");
  assert.deepEqual([(await phone.see()).status, (await phone.act("withdraw")).status, (await phone.visit()).status], [503, 503, 503]);
  assert.ok(said.length === 3 && said.every(text => !text.includes("secret") && !text.includes("203.")), said.join());
});

test("signing out clears the cookies in any case, and is written down once", async t => {
  const said = t.mock.method(console, "error", () => {});
  const ticket = newSession(777, START), written = [];
  const deps = { ticket: () => ticket, end: async () => "ended", endAdminSession: async () => "rufact_admin=; Max-Age=0", ended: found => { written.push(found); }, secure: true };
  const answer = await signOut("cookies", deps);
  assert.deepEqual(await answer.json(), { ok: true, ended: true });
  assert.deepEqual(answer.headers.getSetCookie().map(cookie => cookie.split("=", 1)[0]), ["rufact_session", "rufact_visits", "rufact_agreed", "rufact_admin"], "the next person here agrees for themselves");
  await signOut("cookies", { ...deps, end: async () => "before" });
  await signOut(null, { ...deps, ticket: () => null, end: () => assert.fail("nothing to end") });
  assert.deepEqual([written, said.mock.callCount()], [[ticket], 0]);
  const failed = await signOut("cookies", { ...deps, end: async () => "failed" });
  assert.deepEqual([await failed.json(), failed.headers.getSetCookie().length, written.length, said.mock.callCount()], [{ ok: true, ended: false }, 4, 1, 1]);
});

test("nobody is asked before the page about privacy can name who keeps the records", () => {
  const good = { PRIVACY_OPERATOR: " Example Person ", PRIVACY_CONTACT: "privacy@rufact.example", PRIVACY_DATABASE_COUNTRY: "DE" };
  assert.deepEqual(privacyOperator(good), { name: "Example Person", contact: { href: "mailto:privacy@rufact.example", text: "privacy@rufact.example" }, databaseCountry: "DE" });
  assert.deepEqual(privacyOperator({ ...good, PRIVACY_CONTACT: "https://t.me/example_help" }).contact, { href: "https://t.me/example_help", text: "t.me/example_help" });
  for (const wrong of [{ PRIVACY_OPERATOR: "" }, { PRIVACY_OPERATOR: undefined }, { PRIVACY_OPERATOR: "A\u202EB" }, { PRIVACY_CONTACT: "" }, { PRIVACY_CONTACT: "javascript:alert(1)" },
    { PRIVACY_CONTACT: "http://t.me/example" }, { PRIVACY_CONTACT: "https://name:word@t.me/" }, { PRIVACY_CONTACT: "@example" }, { PRIVACY_DATABASE_COUNTRY: "" }, { PRIVACY_DATABASE_COUNTRY: "Germany" }]) {
    assert.equal(privacyOperator({ ...good, ...wrong }), null, JSON.stringify(wrong));
  }
  assert.equal(privacyOperator({}), null);
  assert.deepEqual(countryNames("DE"), { uz: "Germaniya", ru: "Германия", en: "Germany" });
});
