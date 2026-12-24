import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { contentSentences, searchQuery } from "#src/modules/verification/application/search-query.ts";

const CLAIM = "O‘zbekistonda parlament saylovi 2024-yil 27-oktabrda bo‘lib o‘tdi.";
const CHATTER = "Bu haqda ko‘pchilik gapirmoqda va har kim o‘z fikrini bildirmoqda. Fikringizni izohda qoldiring, biz uchun har bir fikr juda muhim. Quyida shu haqda batafsil yozamiz va savollarga javob beramiz. Do‘stlaringiz ham bilsin, chunki bu hammamiz uchun muhim mavzu.";

test("a plain claim is searched for exactly as it is written", () => {
  for (const line of readFileSync(new URL("../../../data/eval/claims.v2.jsonl", import.meta.url), "utf8").split(/\r?\n/u).filter(Boolean)) {
    const { id, text } = JSON.parse(line);
    assert.equal(searchQuery(text), text.replace(/\s+/gu, " ").trim(), id);
  }
});

test("greeting, tags, emoji, links and calls to subscribe are not searched for", () => {
  assert.equal(searchQuery(`Assalomu alaykum, hurmatli obunachilar!\n\n⚡️ #tezkor ${CLAIM}\n\nBatafsil: https://kun.uz/news/1\n\n@kanalim ga obuna bo'ling`), CLAIM);
  assert.equal(searchQuery("Диққат! Тошкент метроси 1977 йил очилган 🚇"), "Тошкент метроси 1977 йил очилган");
  assert.equal(searchQuery("Срочно! Метро Ташкента открылось в 1977 году.\nПодписывайтесь на наш канал!"), "Метро Ташкента открылось в 1977 году.");
  assert.equal(searchQuery("#Toshkent metrosi 1977-yil ochilgan"), "Toshkent metrosi 1977-yil ochilgan", "A tag can be the subject");
});

test("in a long post the sentence with figures and names is searched for, wherever it stands", () => {
  assert.equal(searchQuery(`${CHATTER} ${CHATTER} ${CLAIM} ${CHATTER}`), CLAIM);
  const it = "Yangi zavod Navoiy viloyatida ishga tushdi. U 2025-yilda 300 kishini ish bilan ta’minladi.";
  assert.equal(searchQuery(`${CHATTER} ${it} ${CHATTER}`).includes("2025"), true);
});

test("a sentence without a name brings the one before it, and a question is not searched for", () => {
  assert.equal(searchQuery(`${CHATTER} Shaharda yangi ko‘prik ochildi. U 2025-yilda qurilgan va uzunligi 300 metr.`), "Shaharda yangi ko‘prik ochildi. U 2025-yilda qurilgan va uzunligi 300 metr.");
  assert.equal(searchQuery(`Siz bilasizmi? ${CLAIM}`), CLAIM);
  assert.equal(searchQuery("Saylov 2024-yilda bo‘lganmi?"), "Saylov 2024-yilda bo‘lganmi?", "Unless the text is only a question");
});

test("a query is never empty or longer than the search accepts", () => {
  assert.equal(searchQuery("https://kun.uz/news/1"), "https://kun.uz/news/1");
  assert.equal(searchQuery("😀😀"), "😀😀");
  for (const text of ["so‘z ".repeat(2_000), "a".repeat(5_000), `${CHATTER}\n`.repeat(40)]) {
    const query = searchQuery(text);
    assert.ok(query.length > 0 && query.length <= 600);
  }
  assert.deepEqual(contentSentences(""), []);
});
