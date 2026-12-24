import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { segmentText } from "#src/modules/language/domain/segment.ts";
import { isFiller, fillerSpans } from "#src/modules/language/domain/fillers.ts";
import { prepareText } from "#src/modules/language/domain/text-prep.ts";

const { cases } = JSON.parse(readFileSync(new URL("../../fixtures/segment-telegram.json", import.meta.url), "utf8"));

function strings(text, spans) {
  return spans.map(({ start, end }) => text.slice(start, end));
}

function assertPartition(text) {
  const { segments, coarse, boundaries } = segmentText(text);
  for (const view of [segments, coarse]) {
    let offset = 0;
    for (const { start, end } of view) {
      assert.ok(start >= offset && start < end && end <= text.length);
      assert.equal(text.slice(offset, start).trim(), "");
      assert.equal(text.slice(start, end), text.slice(start, end).trim());
      assert.ok(text.slice(start, end).isWellFormed());
      offset = end;
    }
    assert.equal(text.slice(offset).trim(), "");
  }
  assert.deepEqual(segments.slice(1).map((s) => s.start), boundaries.map((b) => b.pos));
  assert.deepEqual(coarse.slice(1).map((s) => s.start), boundaries.filter((b) => b.strength !== "weak").map((b) => b.pos));
}

for (const [split, size] of [["dev", 203], ["holdout", 50], ["stress", 19]]) {
  test("synthetic Telegram " + split + " regression cases, fine and coarse boundaries, UTF-16 spans", () => {
    const group = cases.filter((c) => c.split === split);
    assert.equal(group.length, size);
    for (const { id, text, expectedSentences, expectedBoilerplate } of group) {
      assert.deepEqual(strings(text, segmentText(text).segments), expectedSentences, id);
      assertPartition(text);
      // The original corpus treats dated chat metadata as boilerplate. Our policy deliberately
      // keeps those digits uncovered. U+E0000 tag characters are removed during text preparation.
      const input = prepareText(text).text;
      const expected = expectedBoilerplate.filter((s) => !/,\s*\[\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}\]$/u.test(s));
      assert.deepEqual(strings(input, fillerSpans(input)), expected.map((s) => prepareText(s).text), id);
    }
  });
}

test("weak boundaries split claims without separating a subject from a negation in the coarse view", () => {
  const text = "Narx oshmaydi. narx oshadi; boshqa tarif o‘zgarmaydi. 📌 Yangilanish\n\nJo‘natildi @test_channel";
  const { segments, coarse, boundaries } = segmentText(text);
  assert.deepEqual(strings(text, segments), [
    "Narx oshmaydi.", "narx oshadi;", "boshqa tarif o‘zgarmaydi.", "📌 Yangilanish", "Jo‘natildi", "@test_channel",
  ]);
  assert.deepEqual(strings(text, coarse), [
    "Narx oshmaydi. narx oshadi; boshqa tarif o‘zgarmaydi.", "📌 Yangilanish", "Jo‘natildi @test_channel",
  ]);
  assert.deepEqual(boundaries.map((b) => b.strength), ["weak", "weak", "strong", "hard", "weak"]);
});

test("phone, currency, initials, decimal, date and links retain their context", () => {
  for (const text of [
    "Aloqa uchun +998 (00) 000-00-00 raqamiga murojaat qiling.",
    "Tadbir 14. 03. 2027 kuni soat 08.45 da boshlanadi.",
    "Yillik daromad 21,5 mln. Oʻzbekiston soʻmi.",
    "F.A. Xoʻjayev va Sh. N. Aliyev ishtirok etdi.",
    "Сведения на https://agency.example/doc/2;3?amount=1.33 доступны.",
    "Namuna.uz/market/fees;a=1.5 hujjatini ko‘ring.",
    "The email is press@agency.example for inquiries.",
    "Ertaga davlat bayrogʻi 🇺🇿 Toshkentda koʻtariladi.",
  ]) {
    assert.deepEqual(strings(text, segmentText(text).segments), [text]);
  }
});

test("reporting clauses and straight, curved and nested quotations stay together", () => {
  for (const text of [
    '“Narx 8%. Soliq 4%” dedi u.',
    '"Bu o‘zgarmaydi! Maosh oshadi", — dedi vazir.',
    "«Tashkilot “Bu rostmi?” deb so‘radi. Izoh beriladi», dedi kotib.",
    "«Будет ремонт. Движение закрыто», — заявил мэр.",
    "Qabul tugadimi? degan savol ochiq.",
    "O‘qish boshlanadi! — dedi u.",
  ]) assert.deepEqual(strings(text, segmentText(text).segments), [text]);
  const open = "«Bu gap tugamadi. Keyin yangilik keldi.\n«Qabul boshlandi», dedi u.";
  assert.equal(segmentText(open).coarse.length, 3);
});

test("list continuity and emoji pairs don't split titles or swallow independent clauses", () => {
  for (const [text, expected] of [
    ["4) Suv 5) Gaz 6) Elektr", ["4) Suv", "5) Gaz", "6) Elektr"]],
    ["First: 1) water, 2) gas", ["First: 1) water, 2) gas"]],
    ["1. Hujjat 3.5.2027 gacha amal qiladi.", ["1. Hujjat 3.5.2027 gacha amal qiladi."]],
    ["Yig‘ilish tugadi‼️Yangi farmon chiqdi.", ["Yig‘ilish tugadi‼️", "Yangi farmon chiqdi."]],
    ["🧑🏽‍⚕️ Shifokor keldi.👨‍👩‍👧 Navbat kamaydi", ["🧑🏽‍⚕️ Shifokor keldi.", "👨‍👩‍👧 Navbat kamaydi"]],
    ["Ҳисобот тайёр • саволлар бор", ["Ҳисобот тайёр", "• саволлар бор"]],
    ["📌 7-may sanasi.🏛️ Yangi qaror eʼlon qilindi.", ["📌 7-may sanasi.", "🏛️ Yangi qaror eʼlon qilindi."]],
    ["Vazirlik\n\nfrom Monday onwards.", ["Vazirlik", "from Monday onwards."]],
  ]) assert.deepEqual(strings(text, segmentText(text).segments), expected);
});

test("filler templates fail closed on appended facts and number-bearing lookalikes", () => {
  for (const input of [
    "#narx_oshdi", "#tezkor #2027", "#metro_3500", "@channel_700", "Dollar.oshdi", "https://dollar.oshdi",
    "Manba: Markaziy bank", "Batafsil: https://news.example/1 4%", "Tax 5%", "2027",
    "Forwarded from Rate 14", "Namuna, [03.02.2027 17:10]", "Obuna boʻling! Kurs tushdi",
    "Объявлено 15%", "Obuna boʻling 2️⃣", "Aloqa @agency_official",
  ]) assert.equal(isFiller(input), false, input);
  for (const input of ["#yangiliklar", "⚡️", "Obuna bo‘ling!", "Батафсил: https://agency.example/7", "Share with friends"]) {
    assert.equal(isFiller(input), true, input);
  }
  for (const input of ["#Toshkent da yangi bogʻ ochildi.", "@official_body eʼlon qildi."]) {
    assert.deepEqual(fillerSpans(input), [], input);
  }
});

test("lossless segmentation over unusual whitespace, punctuation, quotes and long mixed claims", () => {
  for (const unit of [
    "“!‘x’y.z… ", "a.👨‍👩‍👧 b;\r\n", "“A. A.”, dedi u. ", "1) a • b 2) c ", "#x ", "👩‍🦰",
    "«(", "……", "🇺🇿 \r\n\r\n", "📌💬\u2028", "\u2029 ", " • ", "Oʻzbekiston. ",
  ]) {
    const text = unit.repeat(Math.ceil(5000 / unit.length));
    assertPartition(text);
    assert.deepEqual(segmentText(text), segmentText(text));
  }
  for (const text of ["", "    ", "\r\n \n", "\t📌\n\n⚡️\t"]) assertPartition(text);
});
