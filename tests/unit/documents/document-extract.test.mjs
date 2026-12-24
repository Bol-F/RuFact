import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { crc32 } from "node:zlib";
import { extractDocument } from "#src/modules/documents/server/extract-document.ts";

const file = (name, content, type = "") => new File([content], name, { type });
const refuses = (input, status, message) => assert.rejects(extractDocument(input), (error) => error.status === status && message.test(error.message));

/** A ZIP archive without compression: enough for a small DOCX. */
function zip(entries) {
  const parts = [], directory = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const path = Buffer.from(name), data = Buffer.from(text);
    const fields = Buffer.alloc(26);
    fields.writeUInt16LE(20, 0);
    fields.writeUInt32LE(crc32(data), 10);
    fields.writeUInt32LE(data.length, 14);
    fields.writeUInt32LE(data.length, 18);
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

const docx = (text) => zip({
  "[Content_Types].xml": '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  "_rels/.rels": '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  "word/document.xml": `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`,
});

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
