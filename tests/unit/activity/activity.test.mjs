import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { readDevice } from "#src/modules/activity/domain/device.ts";
import { readPlace } from "#src/modules/activity/server/read-place.ts";
import { plainName } from "#src/shared/plain-name.ts";
import { createSealer } from "#src/modules/account/application/sealing.ts";

const secret = "test-only-session-secret-with-32-bytes!!";

test("a sealed value opens only for its purpose, its place and its secret", () => {
  const sealer = createSealer(secret, "one");
  const sealed = sealer.seal("Dilnoza", "here");
  assert.equal(sealer.open(sealed, "here"), "Dilnoza");
  assert.equal(sealer.open(sealed, "there"), null);
  assert.equal(createSealer(secret, "two").open(sealed, "here"), null);
  assert.equal(createSealer("another-session-secret-with-32-bytes!!!!", "one").open(sealed, "here"), null);
  assert.equal(sealer.open("not sealed", "here"), null);
  assert.notEqual(sealer.seal("Dilnoza", "here"), sealed);
});

test("history saved before the encryption moved to its own file still opens", () => {
  assert.equal(createSealer(secret, "rufact-history-v1").open("BwcHBwcHBwcHBwcHli0FKwSmod7RoovXVY7cMXXTf00=", "someone:check:aaaaaaaa-1111"), "Matn");
});

const chromeOn = (system, version = "143.0.0.0", mobile = "") => `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version}${mobile} Safari/537.36`;
for (const [name, userAgent, expected] of [
  ["Chrome on Windows", chromeOn("Windows NT 10.0; Win64; x64"), { browser: "Chrome 143", system: "Windows", kind: "computer" }],
  ["Chrome on Android", chromeOn("Linux; Android 10; K", "143.0.0.0", " Mobile"), { browser: "Chrome 143", system: "Android", kind: "phone" }],
  ["Chrome on an Android tablet", chromeOn("Linux; Android 10; K"), { browser: "Chrome 143", system: "Android", kind: "tablet" }],
  ["Edge", `${chromeOn("Windows NT 10.0; Win64; x64")} Edg/143.0.0.0`, { browser: "Edge 143", system: "Windows", kind: "computer" }],
  ["Yandex Browser", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 YaBrowser/25.12.0.0 Safari/537.36", { browser: "Yandex Browser 25", system: "Windows", kind: "computer" }],
  ["Opera", `${chromeOn("X11; Linux x86_64")} OPR/125.0.0.0`, { browser: "Opera 125", system: "Linux", kind: "computer" }],
  ["Samsung Internet", "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36", { browser: "Samsung Internet 29", system: "Android", kind: "phone" }],
  ["Safari on an iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1", { browser: "Safari 26", system: "iOS", kind: "phone" }],
  ["Chrome on an iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.0.0 Mobile/15E148 Safari/604.1", { browser: "Chrome 143", system: "iOS", kind: "phone" }],
  ["Safari on a Mac", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15", { browser: "Safari 26", system: "macOS", kind: "computer" }],
  ["Firefox on Android", "Mozilla/5.0 (Android 16; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0", { browser: "Firefox 146", system: "Android", kind: "phone" }],
  ["Telegram's own browser", "Mozilla/5.0 (Linux; Android 15; K) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36 Telegram-Android/12.3.1 (Samsung SM-S928B; Android 15; SDK 35; HIGH)", { browser: "Telegram 12", system: "Android", kind: "phone" }],
  ["an unknown browser", "curl/8.16", { kind: "computer" }],
  ["no description", null, { kind: "computer" }],
]) test(`the panel names ${name}`, () => assert.deepEqual(readDevice(userAgent), expected));

test("a phone's model is kept when the browser gives it, a computer has none, and nonsense stays out", () => {
  const phone = chromeOn("Linux; Android 10; K", "143.0.0.0", " Mobile");
  assert.equal(readDevice(phone, "SM-S928B").model, "SM-S928B");
  for (const model of ["", "   ", 5, null, {}, "\u202e\u200b"]) assert.equal("model" in readDevice(phone, model), false);
  assert.equal(readDevice(phone, "x".repeat(5_000)).model.length, 40);
  assert.equal("model" in readDevice(chromeOn("Windows NT 10.0"), "SM-S928B"), false);
});

test("a name from outside becomes one short line that cannot turn the text around it", () => {
  assert.equal(plainName("  Дилноза\n\tКаримова ", 64), "Дилноза Каримова");
  assert.equal(plainName("abc\u202edef\u2066\u200b\u0000", 64), "abc def");
  assert.equal(plainName("a\u2028b\u2029c", 64), "a b c");
  assert.equal(plainName("😀😀😀", 2), "😀😀");
  assert.equal(plainName("<b>x</b>", 64), "<b>x</b>");
  for (const empty of ["", " \u200b ", undefined, null, 7, ["a"]]) assert.equal(plainName(empty, 64), undefined);
});

test("the country and city are believed only from Vercel, and the address only when it is one", () => {
  const headers = new Headers({ "x-vercel-ip-country": "UZ", "x-vercel-ip-city": "Qo%E2%80%98qon" });
  assert.deepEqual(readPlace(headers, "203.0.113.7", true), { ip: "203.0.113.7", country: "UZ", city: "Qo‘qon" });
  assert.deepEqual(readPlace(headers, "203.0.113.7", false), { ip: "203.0.113.7" });
  assert.deepEqual(readPlace(new Headers(), "2001:db8::1", true), { ip: "2001:db8::1" });
  assert.deepEqual(readPlace(new Headers({ "x-vercel-ip-country": "Uzbekistan", "x-vercel-ip-city": "%zz\u0009" }), "local", true), { city: "%zz" });
});
