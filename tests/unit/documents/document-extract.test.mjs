import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { crc32, deflateRawSync } from "node:zlib";
import { extractDocument } from "#src/modules/documents/server/extract-document.ts";
import { DocxTooLargeError, readDocx } from "#src/modules/documents/server/read-docx.ts";
import { ReadingTimeoutError } from "#src/modules/documents/server/with-timeout.ts";

const file = (name, content, type = "") => new File([content], name, { type });
const refuses = (input, status, message) => assert.rejects(extractDocument(input), (error) => error.status === status && message.test(error.message));

/** A ZIP archive. `packed` compresses it as Word does, and `declared` lets the named entries state a size that is not theirs. */
function zip(entries, { packed = false, declared = {} } = {}) {
  const parts = [], directory = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const path = Buffer.from(name), content = Buffer.from(text), data = packed ? deflateRawSync(content) : content;
    const fields = Buffer.alloc(26);
    fields.writeUInt16LE(20, 0);
    fields.writeUInt16LE(packed ? 8 : 0, 4);
    fields.writeUInt32LE(crc32(content), 10);
    fields.writeUInt32LE(data.length, 14);
    fields.writeUInt32LE(declared[name] ?? content.length, 18);
    fields.writeUInt16LE(path.length, 22);
    parts.push(Buffer.from("PK\x03\x04", "latin1"), fields, path, data);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    directory.push(Buffer.from("PK\x01\x02\x14\x00", "latin1"), fields, tail.subarray(0, 14), path);
    offset += 30 + path.length + data.length;
  }
  const list = Buffer.concat(directory), end = Buffer.alloc(18);
  const count = Object.keys(entries).length;
  end.writeUInt16LE(count, 4);
  end.writeUInt16LE(count, 6);
  end.writeUInt32LE(list.length, 8);
  end.writeUInt32LE(offset, 12);
  return Buffer.concat([...parts, list, Buffer.from("PK\x05\x06", "latin1"), end]);
}

const documentParts = (body, more = {}) => ({
  "[Content_Types].xml": '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  "_rels/.rels": '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  "word/document.xml": `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
  ...more,
});
const paragraph = (text) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const docx = (text) => zip(documentParts(paragraph(text)));

function pdf(text, pages = 1) {
  const kids = Array.from({ length: pages }, (_, index) => `${index + 5} 0 R`).join(" ");
  const stream = `BT /F1 12 Tf 20 100 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    ...Array.from({ length: pages }, () => "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 3 0 R >> >> >>"),
  ];
  let body = "%PDF-1.4\n";
  const at = objects.map((object, index) => { const start = body.length; body += `${index + 1} 0 obj\n${object}\nendobj\n`; return start; });
  const start = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  return Buffer.from(`${body}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`, "latin1");
}

test("plain text loses control characters and extra blank lines", async () => {
  assert.deepEqual(await extractDocument(file("note.txt", " Birinchi\u0000 qator  \r\nIkkinchi\n\n\n\n\nUchinchi ", "text/plain")), {
    text: "Birinchi qator\nIkkinchi\n\n\nUchinchi", truncated: false, fileName: "note.txt", format: "text", originalCharacters: 34,
  });
});

test("a long text is cut and says how long it was, and a long name is cut too", async () => {
  const result = await extractDocument(file(`${"n".repeat(200)}.md`, "so‘z ".repeat(1_200)));
  assert.equal(result.truncated, true);
  assert.ok(result.text.length <= 5_000 && result.text.length >= 4_500);
  assert.equal(result.originalCharacters, 5_999);
  assert.equal(result.fileName.length, 180);
});

test("DOCX and PDF text is read, and a PDF reports its pages", async () => {
  const word = await extractDocument(file("a.docx", docx("Toshkent shahri")));
  assert.deepEqual([word.text, word.format, word.pages], ["Toshkent shahri", "docx", undefined]);
  const paper = await extractDocument(file("a.pdf", pdf("Hello RuFact", 2), "application/pdf"));
  assert.match(paper.text, /Hello RuFact/u);
  assert.deepEqual([paper.format, paper.pages], ["pdf", 2]);
});

test("a wrong type, a false signature, an empty text and too many pages are refused with their own status", async () => {
  await refuses(file("run.exe", "MZ"), 415, /Поддерживаются файлы/u);
  await refuses(file("a.pdf", "%PDF-1.4", "text/html"), 415, /Поддерживаются файлы/u);
  await refuses(file("a.pdf", "not a pdf"), 422, /корректный PDF/u);
  await refuses(file("a.docx", "not a zip"), 422, /корректный DOCX/u);
  await refuses(file("a.txt", " \n\t "), 422, /не найден текст/u);
  await refuses(file("a.pdf", pdf("x", 41)), 413, /Максимум — 40/u);
});

const MB = 1024 * 1024;

test("a small DOCX that unpacks to far more is refused, whatever it states about its size", async () => {
  for (const name of ["word/document.xml", "word/styles.xml"]) {
    for (const declared of [{}, { [name]: 10 }]) {
      const packed = zip({ ...documentParts(paragraph("Toshkent")), [name]: "a".repeat(40 * MB) }, { packed: true, declared });
      assert.ok(packed.length < MB, "the upload itself is small");
      await refuses(file("bomb.docx", packed), 413, /слишком большой/u);
    }
  }
});

test("pictures of a DOCX are never unpacked, and the reader cannot be sent to one", async () => {
  const picture = "word/media/image1.xml.bmp";
  const parts = documentParts(paragraph("Toshkent"), { [picture]: "a".repeat(40 * MB) });
  assert.equal((await extractDocument(file("a.docx", zip(parts, { packed: true })))).text, "Toshkent");
  const sent = { ...parts, "_rels/.rels": parts["_rels/.rels"].replace("word/document.xml", picture) };
  delete sent["word/document.xml"];
  await assert.rejects(extractDocument(file("a.docx", zip(sent, { packed: true }))));
});

test("a DOCX with pictures and a long text is still read", async () => {
  const long = Array.from({ length: 4_000 }, (_, index) => paragraph(`${index} Toshkent shahri aholisi haqida uzun hisobot.`)).join("");
  const result = await extractDocument(file("report.docx", zip(documentParts(long, { "word/media/image1.jpg": "x".repeat(2 * MB) }), { packed: true })));
  assert.match(result.text, /^0 Toshkent shahri/u);
  assert.equal(result.truncated, true);
});

test("a DOCX that states a wrong size, or is cut, is only unreadable", async () => {
  for (const broken of [zip(documentParts(paragraph("Toshkent")), { packed: true, declared: { "word/document.xml": 10 } }), docx("Toshkent").subarray(0, 300)]) {
    await assert.rejects(extractDocument(file("broken.docx", broken)));
  }
});

test("a DOCX that keeps the XML parser busy is stopped, and the server answers others meanwhile", async () => {
  // Every comment that never ends makes the parser search the rest of the text again.
  const slow = zip(documentParts("<!--".repeat(200_000)), { packed: true });
  assert.ok(slow.length < 10_000, "the upload itself is tiny");
  let ticks = 0;
  const timer = setInterval(() => { ticks += 1; }, 50);
  const started = performance.now();
  try {
    await assert.rejects(readDocx(slow, { timeoutMs: 1_000 }), ReadingTimeoutError);
  } finally { clearInterval(timer); }
  assert.ok(performance.now() - started < 5_000, "the thread is ended at the limit");
  assert.ok(ticks >= 5, `the timer of the server ran ${ticks} times`);
});

test("a DOCX that would take too much memory is refused before the XML parser sees it", async () => {
  // A few kilobytes of these would take the memory of the whole server.
  const names = (count, end) => Array.from({ length: count }, (_, index) => `a${index}${end}`).join("");
  const bodies = {
    "tags": "<w:p/>".repeat(301_000), "attributes": `<w:p ${names(301_000, "=''")}/>`,
    "attributes without a value": `<w:p ${names(901_000, " ")}/>`, "attributes without a sign": `<w:p ${names(451_000, '""')}/>`,
  };
  for (const [name, body] of Object.entries(bodies)) {
    await assert.rejects(readDocx(zip(documentParts(body), { packed: true }), { timeoutMs: 10_000 }), DocxTooLargeError, name);
  }
  for (const declaration of [`<!DOCTYPE ${"a/".repeat(100_000)}>`, "<!x a>"]) {
    await assert.rejects(readDocx(zip(documentParts(`<w:p/>${declaration}`), { packed: true }), { timeoutMs: 10_000 }), /Not a part of a Word document/u);
  }
  assert.equal((await readDocx(zip(documentParts(`<!-- a -->${paragraph("Toshkent")}<w:p><![CDATA[b]]></w:p>`)), { timeoutMs: 10_000 })).trim(), "Toshkent");
});

test("a long run of spaces does not hold up the server", async () => {
  const spaces = " ".repeat(1_000_000);
  for (const upload of [file("a.txt", `a${spaces}b \t \nc`, "text/plain"), file("a.docx", zip(documentParts(`<w:p><w:r><w:t xml:space="preserve">a${" ".repeat(500_000)}b</w:t></w:r></w:p>`), { packed: true }))]) {
    const started = performance.now();
    assert.match((await extractDocument(upload)).text, /^a/u);
    assert.ok(performance.now() - started < 5_000);
  }
  assert.equal((await extractDocument(file("b.txt", "a \t \nb  \n\n c"))).text, "a\nb\n\n c");
});

test("a server reads two DOCX files at once, refuses a third, and goes on afterwards", async () => {
  const slow = zip(documentParts("<!--".repeat(200_000)), { packed: true });
  const both = [readDocx(slow, { timeoutMs: 1_000 }), readDocx(slow, { timeoutMs: 1_000 })].map(reading => assert.rejects(reading, ReadingTimeoutError));
  await refuses(file("third.docx", docx("Toshkent")), 503, /другие документы/u);
  await Promise.all(both);
  assert.equal((await extractDocument(file("fourth.docx", docx("Toshkent")))).text, "Toshkent");
});
