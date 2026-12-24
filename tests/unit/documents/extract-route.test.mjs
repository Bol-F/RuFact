import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { loadRoute } from "../../helpers/load-route.mjs";

const SITE = "https://site.example", MB = 1024 * 1024, encoder = new TextEncoder();
let visitors = 0;

/** An upload as a browser sends it, in pieces. Nothing states its length, and `sent` tells how much of it was asked for. */
function upload({ content, name = "claim.txt", end = "\r\n--Kept-Case--\r\n", headers = {} }) {
  const pieces = [encoder.encode(`--Kept-Case\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: text/plain\r\n\r\n`), ...content, encoder.encode(end)];
  let sent = 0, cancelled = false;
  const body = new ReadableStream({
    pull(controller) {
      const piece = pieces.shift();
      if (!piece) return controller.close();
      sent += piece.byteLength;
      controller.enqueue(piece);
    },
    cancel() { cancelled = true; },
  }, { highWaterMark: 0 });
  const request = new Request(`${SITE}/api/extract`, { method: "POST", duplex: "half", body, headers: {
    host: "site.example", origin: SITE, cookie: "rufact_agreed=2", "x-forwarded-for": `198.51.100.${visitors += 1}`,
    "content-type": "multipart/form-data; boundary=Kept-Case", ...headers,
  } });
  return { sent: () => sent, cancelled: () => cancelled, answer: loadRoute("extract").then(({ POST }) => POST(request)) };
}
const filler = megabytes => Array.from({ length: megabytes * 4 }, () => new Uint8Array(MB / 4).fill(97));

test("an upload that does not state its length is counted while it arrives and stopped at the limit", async () => {
  for (const headers of [{}, { "content-length": "10" }, { "content-length": "many" }]) {
    const file = upload({ content: filler(20), headers });
    const response = await file.answer;
    assert.equal(response.status, 413);
    assert.match((await response.json()).error, /3 МБ/u);
    assert.ok(file.sent() <= 3.75 * MB, `${(file.sent() / MB).toFixed(1)} MB were read`);
    assert.equal(file.cancelled(), true);
  }
});

test("an upload that states too much is refused before it is read", async () => {
  const file = upload({ content: filler(1), headers: { "content-length": String(4 * MB) } });
  assert.equal((await file.answer).status, 413);
  assert.equal(file.sent(), 0);
});

test("a file within the limit is read, and one a little above it is refused", async () => {
  const small = await upload({ content: [encoder.encode("Toshkent — "), encoder.encode("poytaxt.")] }).answer;
  assert.equal(small.status, 200);
  assert.equal((await small.json()).text, "Toshkent — poytaxt.");
  assert.equal((await upload({ content: filler(3) }).answer).status, 200);
  assert.equal((await upload({ content: [...filler(3), new Uint8Array(1)] }).answer).status, 413);
});

test("a cut or broken upload is refused as unreadable", async () => {
  assert.equal((await upload({ content: [encoder.encode("text")], end: "" }).answer).status, 422);
  assert.equal((await upload({ content: [encoder.encode("text")], headers: { "content-type": "multipart/form-data; boundary=other" } }).answer).status, 422);
});
