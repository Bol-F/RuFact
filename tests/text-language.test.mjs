import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { detectTextLanguage } from "../lib/text-language.ts";
import { buildLanguageModel, MODEL_FILE, TRAINING_TEXTS } from "../scripts/language-model.mjs";

// Both fixture sets were written for testing by language models and are never
// used for training: they measure the routing model on texts it has not seen.
// language-corpus.json: ordinary texts in each language and script.
// language-redteam.json: texts written to break earlier versions of the detector.
const fixture = name => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")).items;
const corpus = fixture("language-corpus.json");
const redteam = fixture("language-redteam.json");
const training = JSON.parse(readFileSync(TRAINING_TEXTS, "utf8"));

const groupOf = item => `${item.lang}-${item.script}`;

function accuracyFloor(items, group, floor) {
  const selected = items.filter(item => groupOf(item) === group);
  assert.ok(selected.length >= 40, `${group}: too few fixtures (${selected.length})`);
  const misses = selected.filter(item => detectTextLanguage(item.text) !== item.lang);
  const accuracy = (selected.length - misses.length) / selected.length;
  assert.ok(accuracy >= floor, `${group}: ${(accuracy * 100).toFixed(1)}% < ${floor * 100}%\n${misses.map(item => `  ${detectTextLanguage(item.text)}: ${item.text}`).join("\n")}`);
}

test("the committed model is the one the training texts build", () => {
  assert.equal(readFileSync(MODEL_FILE, "utf8").replaceAll("\r\n", "\n"), buildLanguageModel(training),
    "Run npm run build:language-model after changing the training texts or the features");
});

test("no fixture text is used for training", () => {
  const trained = new Set(Object.values(training.texts).flat().map(text => text.trim().toLowerCase()));
  for (const item of [...corpus, ...redteam]) assert.equal(trained.has(item.text.trim().toLowerCase()), false, item.text);
});

// Floors a little under the measured accuracy: a change that makes routing
// worse for a language fails here instead of in production.
const CORPUS_FLOORS = { "uz-latin": 0.97, "uz-cyrillic": 0.97, "ru-cyrillic": 0.97, "en-latin": 0.97 };
for (const [group, floor] of Object.entries(CORPUS_FLOORS)) {
  test(`ordinary ${group} texts are routed to their language (at least ${floor * 100}%)`, () => accuracyFloor(corpus, group, floor));
}

const REDTEAM_FLOORS = { "uz-latin": 0.93, "uz-cyrillic": 0.93, "ru-cyrillic": 0.9, "en-latin": 0.93 };
for (const [group, floor] of Object.entries(REDTEAM_FLOORS)) {
  test(`adversarial ${group} texts are routed to their language (at least ${floor * 100}%)`, () => accuracyFloor(redteam, group, floor));
}

function expectAll(language, texts) {
  for (const text of texts) assert.equal(detectTextLanguage(text), language, text);
}

test("Uzbek typed without its special letters or apostrophes is still Uzbek", () => {
  expectAll("uz", [
    "Toshkentda yangi metro bekati ochildi",
    "Ozbekistonda benzin narxi oshdi",
    "Tanishlaringizga yuboring, hamma bilsin!",
    "Ертага мактаблар ёпиладими?",
    "Ишчилар маоши оширилди",
    "Президент фармон имзолади",
    "Доллар 13 000 дан ошди",
  ]);
});

test("Uzbek apostrophe variants are read the same way", () => {
  for (const apostrophe of ["'", "‘", "’", "ʻ", "ʼ", "`", "´"]) {
    assert.equal(detectTextLanguage(`O${apostrophe}zbekistonda yangi qonun qabul qilindi`), "uz", apostrophe);
    assert.equal(detectTextLanguage(`Ma${apostrophe}lumotlar hali tasdiqlanmagan`), "uz", apostrophe);
  }
  assert.equal(detectTextLanguage("Bugun svet bólmaydi"), "uz");
});

test("Russian news about Uzbekistan stays Russian", () => {
  expectAll("ru", [
    "Задачи врачи решат",
    "Госдолг Узбекистана достиг $40 млрд",
    "Узбек завоевал золото чемпионата мира",
    "Учителя Самарканда пройдут тренинг",
    "Хлопком засеют 1 млн га",
    "В Андижане открыли новый завод",
  ]);
});

test("English about Uzbekistan, with Uzbek names and terms, stays English", () => {
  expectAll("en", [
    "Uzbek GDP grows 6.5%",
    "O'Brien said the bill passed",
    "Dollar rate today: 12,950 som",
    "Samarkand and Tashkent are cities in Uzbekistan",
    "It's not true, we don't know",
  ]);
});

test("Latin brand names inside Cyrillic text do not decide its language", () => {
  assert.equal(detectTextLanguage("WhatsApp, Telegram ва Instagram ишламаяпти"), "uz");
  assert.equal(detectTextLanguage("Telegram, WhatsApp и Instagram заблокируют?"), "ru");
  assert.equal(detectTextLanguage("iPhone 17 бепулми?"), "uz");
  // English prose quoting an Uzbek title stays English.
  assert.equal(detectTextLanguage("The newspaper «Халқ сўзи» published the decree"), "en");
});

test("too little text, another script or a short mix of scripts is not guessed", () => {
  expectAll("unknown", ["", "  ", "42", "2+2", "ab", "abc абв", "東京は日本の首都です", "https://kun.uz/news/2026/01/01"]);
});

test("links do not decide the language of a short claim", () => {
  assert.equal(detectTextLanguage("https://example.com/the-news-is-in-english Toshkentda yangi bekat ochildi"), "uz");
  assert.equal(detectTextLanguage("Бу хабар ёлғон https://kun.uz/news/2026/01/01/the-story-of-the-day"), "uz");
});
