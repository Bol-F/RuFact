import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { detectTextLanguage } from "#src/modules/language/domain/detection/text-language.ts";
import { buildLanguageModel, MODEL_FILE, TRAINING_TEXTS } from "../../../scripts/language-model.mjs";

// Both fixture sets were written for testing by language models and are never
// used for training: they measure the routing model on texts it has not seen.
// language-corpus.json: ordinary texts in each language and script.
// language-redteam.json: texts written to break earlier versions of the detector.
const fixture = name => JSON.parse(readFileSync(new URL(`../../fixtures/${name}`, import.meta.url), "utf8")).items;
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
  // A Russian or Uzbek quote or name inside an English sentence does not change its language.
  expectAll("en", [
    "Is the news about «бесплатный проезд» for students in Tashkent real?",
    "The minister said «цены не вырастут» but prices rose",
    "Huge queues at Корзинка today",
    "Fire in Чилонзор market",
  ]);
});

test("Latin brand names inside Cyrillic text do not decide its language", () => {
  assert.equal(detectTextLanguage("WhatsApp, Telegram ва Instagram ишламаяпти"), "uz");
  assert.equal(detectTextLanguage("Telegram, WhatsApp и Instagram заблокируют?"), "ru");
  assert.equal(detectTextLanguage("iPhone 17 бепулми?"), "uz");
  // English prose quoting an Uzbek title stays English.
  assert.equal(detectTextLanguage("The newspaper «Халқ сўзи» published the decree"), "en");
  // In mostly Cyrillic text, lowercase brands and app messages are insertions too.
  assert.equal(detectTextLanguage("скачал uzum bank, а там кэшбэк 5%"), "ru");
  assert.equal(detectTextLanguage("пишет error connection refused, что делать"), "ru");
  assert.equal(detectTextLanguage("при оплате у меня пишет transaction declined"), "ru");
  // A Russian footer does not turn an Uzbek post in capitals into names.
  assert.equal(detectTextLanguage("DIQQAT! ERTADAN BOSHLAB BANKOMATLAR O'CHIRILADI. PULINGIZNI YECHIB OLING! Подробнее"), "uz");
  assert.equal(detectTextLanguage("Payme, Click, Uzum Bank ва Paynet иловалари ишламаяпти"), "uz");
  // However many names a sentence lists.
  expectAll("uz", [
    "WhatsApp, Telegram, Instagram, YouTube ва TikTok ишламаяпти",
    "Uzum Bank, Payme, Click, Paynet ва Humo ишламаяпти",
    "Samsung Galaxy S25 Ultra, iPhone 16 Pro Max ва Xiaomi 15 Ultra арзонлашди",
    "Chevrolet Cobalt, Chevrolet Gentra, Chevrolet Malibu ва Chevrolet Tracker нархлари ошди",
    "Apple iPhone 17 Pro Max — нархи қанча?",
    // Set apart by a dash, a line break or brackets, names are still names.
    "WhatsApp, Telegram, Instagram — ишламаяпти",
    "Click, Payme, Uzum Bank — ишламаяпти",
    "Telegram, WhatsApp, Instagram\nИшламаяпти!",
    "iPhone 17 Pro Max — бепулми?",
    "Tesla Model Y Long Range — арзонлашди",
    "Энг кўп сотилган автомобиллар:\n1. Chevrolet Cobalt\n2. Chevrolet Onix\n3. Chevrolet Tracker",
  ]);
  expectAll("ru", [
    "Telegram, WhatsApp, Instagram, YouTube и TikTok заблокируют?",
    "Apple представила iPhone 17 Pro Max",
    "Real Madrid обыграл Manchester City",
    "Tesla Model Y Long Range подешевела",
    "Google Chrome, Microsoft Edge, Mozilla Firefox обновились",
    "Toyota Camry, Chevrolet Malibu, Kia K5 и Hyundai Sonata подорожали",
    "Tesla Model Y — цены упали",
    "Telegram, WhatsApp, Instagram - заблокированы?",
    "YouTube, Instagram, TikTok (заблокированы)",
    "iPhone 16 Pro Max — обзор",
    "Real Madrid vs Manchester City — прогноз",
    "Manchester United — Manchester City | Обзор",
    "Lady Gaga — Bad Romance (перевод)",
    "Фильм «Mission Impossible The Final Reckoning» вышел",
    "Сравнили цены: «Uzum Market», «Yandex Lavka», «Korzinka»",
    "Новинки недели:\nSamsung Galaxy A55\nXiaomi Redmi Note 13\nApple iPhone 15",
    // A label is not a footer.
    "iPhone 16 Pro Max — видео",
    "Новости:\nSamsung Galaxy A55\nXiaomi Redmi Note 13\nApple iPhone 15",
    "Фото: Cristiano Ronaldo и Georgina Rodriguez",
  ]);
  expectAll("uz", ["Янгиликлар:\n1. Chevrolet Cobalt\n2. Chevrolet Onix\n3. Chevrolet Tracker", "Payme, Click, Uzum Bank — хабар"]);
  // A brand the keyboard capitalised at the start of a sentence does not turn a
  // short Uzbek or Russian sentence into English.
  expectAll("uz", [
    "Kapital bank ишламаяпти",
    "Tashkent city ёпиладими?",
    "Uzbekistan airways ёпилармиш, шу ростми?",
    "Toshkent metropoliteni ишламаяпти",
    "Soliq servis ёпиладими?",
    "Энг кўп сотилган автомобиллар:\n1. Chevrolet cobalt\n2. Chevrolet onix\n3. Chevrolet tracker",
  ]);
  expectAll("ru", ["Kapital bank не работает", "Chevrolet cobalt подорожал", "Tashkent city закрывают?"]);
  // Up to three Latin words before the Cyrillic part, also with an app message after it.
  expectAll("uz", [
    "Orient finans bank ишламаяпти",
    "Kapital bank ёпиладими, service unavailable деб ёзяпти",
    "Toshkent metropoliteni ишламаяпти. Server error деб чиқяпти.",
  ]);
  assert.equal(detectTextLanguage("Orient finans bank закрывают"), "ru");
  // An English app or SMS message inside Uzbek Cyrillic text of about its length.
  expectAll("uz", [
    "Ҳумо картам ишламаяпти, хабар келди: \"Your account has been temporarily blocked\"",
    "Click иловаси очилмаяпти, ёзяпти: Something went wrong, please try again later",
  ]);
  // A longer English text with an Uzbek Cyrillic name or phrase stays English.
  assert.equal(detectTextLanguage("The bank says the outage at Ҳумо was fixed yesterday and all payments work again"), "en");
  // Hooks and acronyms in capitals too.
  expectAll("ru", ["BLACK FRIDAY — скидки", "SALE SALE SALE! Скидки до 70%", "BREAKING NEWS: Пожар", "BMW, KIA, BYD — подорожали"]);
  assert.equal(detectTextLanguage("BLACK FRIDAY SALE — 70% гача чегирма"), "uz");
  // A name or acronym next to a short claim leaves the claim to decide, not a mix of scripts.
  expectAll("uz", ["Click ёпилди", "Payme ёпилди?", "iPhone бепул?", "SWIFT ёпилди"]);
  expectAll("ru", ["Click закрыт?", "Payme закрыт", "SMS код", "PIN код", "ООН и NATO"]);
});

test("a Latin headline or post with only a Cyrillic outlet name or footer keeps its language", () => {
  expectAll("en", [
    "Elon Musk Says Tesla Will Open Factory In Tashkent — Газета.uz",
    "Government Denies Report By «Газета» About Fuel Prices",
    "Uzbekistan Raises Minimum Wage (Газета)",
    "Tesla Opens Its First Showroom In Tashkent\nПодробнее на сайте",
    "Uzbekistan GDP Grew 6.5% In 2025 (Источник: РИА Новости)",
    "President Signs Decree On Minimum Wage | Халқ сўзи",
  ]);
  expectAll("uz", [
    "Toshkent Shahar Hokimligi Yangi Qaror Qabul Qildi | Подробнее",
    "Toshkentda Yangi Metro Bekatlari Ochildi. Батафсил ўқинг",
    // Also when the footer has as many words as a short claim.
    "2 nafar yo'lovchi halok bo'ldi\nПодробнее на нашем сайте",
    "3 kun davomida svet bo'lmaydi. Подробнее в нашем канале",
    "10 ming so'mga qimmatlashdi. Подробнее по ссылке",
    "Prezident yangi farmonni imzoladi.\nЧитайте в нашем канале",
  ]);
  expectAll("en", ["Tesla opens showroom\nПодробнее на сайте", "Gold prices hit record high. Подробнее читайте на нашем сайте"]);
  // A footer that is not on the list does not replace the claim either.
  expectAll("uz", [
    "2 nafar yo'lovchi halok bo'ldi\nПодпишись на наш канал",
    "Ish haqi 1 dekabrdan oshiriladi\nПодробнее по ссылке ниже",
    "Metro bir haftaga yopiladi\nПодробнее в нашем ТГ",
  ]);
  // A footer alone is still read as Russian or Uzbek.
  assert.equal(detectTextLanguage("Подробнее на сайте"), "ru");
  assert.equal(detectTextLanguage("Батафсил ўқинг"), "uz");
});

test("an Uzbek claim with a Russian question around it stays Uzbek", () => {
  expectAll("uz", [
    "Maktablar yopiladi, это фейк?",
    "Dollar kursi tushdi, фейк или нет?",
    "Pensiyalar 20 foizga oshirildi. Правда или нет?",
    "Metro bir haftaga yopiladi\nЭто правда или фейк?",
    "Говорят, что benzin narxi oshdi",
    "Это правда, что maktablar karantinga yopiladi",
    // Also with the question on both sides of the claim.
    "Это правда что pensiyalar 20 foizga oshirildi или фейк?",
    "Слышал что metro bir haftaga yopiladi, это так?",
    "В канале пишут non narxi 5 ming so'm bo'ldi, правда?",
    // And when the claim keeps its capital after a colon or in quotes.
    "Пишут: «Kartalar bloklanadi». Правда?",
    "Правда ли, что «Valyuta kursi oshdi»?",
    "Подруга переслала: Pensiyalar 20 foizga oshirildi, это фейк?",
    "В канале написали: Prezident yangi farmon imzoladi. Это правда?",
  ]);
});

test("a Cyrillic look-alike letter in a Latin word does not change the language", () => {
  // \u043e, \u0435 and \u0430 are the Cyrillic letters о, е and а.
  expectAll("uz", ["Shu r\u043estmi a?", "Apple Toshkentda ofis \u043echadi", "Microsoft Office \u0435ndi free emas"]);
  assert.equal(detectTextLanguage("When w\u0430s Amir Timur born?"), "en");
});

test("hashtags and @handles are labels, not the language of a post", () => {
  assert.equal(detectTextLanguage("#uzbekistan #tashkent #news Сегодня в Ташкенте снег"), "ru");
  assert.equal(detectTextLanguage("В Ташкенте выпал снег. ✅ @uzbekistan_news_today"), "ru");
  assert.equal(detectTextLanguage("Тошкентда кучли шамол эсди #tashkent #weather #uzbekistan"), "uz");
  // Uzbek hashtags go up to the end of the word, across o‘ and g‘.
  expectAll("unknown", ["#O‘zbekiston #Toshkent", "#To‘g‘ri #Bo‘ldi", "#bólim"]);
  assert.equal(detectTextLanguage("Read more #G'alaba about the match result today"), "en");
});

test("too little text, another script or a short mix of scripts is not guessed", () => {
  expectAll("unknown", ["", "  ", "42", "2+2", "ab", "abc абв", "абв abc", "東京は日本の首都です", "https://kun.uz/news/2026/01/01"]);
});

test("links do not decide the language of a short claim", () => {
  assert.equal(detectTextLanguage("https://example.com/the-news-is-in-english Toshkentda yangi bekat ochildi"), "uz");
  assert.equal(detectTextLanguage("Бу хабар ёлғон https://kun.uz/news/2026/01/01/the-story-of-the-day"), "uz");
  // Phone keyboards capitalise the scheme; footers write links in capitals.
  assert.equal(detectTextLanguage("Бу хабар ёлғон Https://kun.uz/news/2026/01/01/the-story-of-the-day"), "uz");
  assert.equal(detectTextLanguage("В Ташкенте выпал снег HTTPS://WWW.EXAMPLE.COM/THE-WEATHER-NEWS-TODAY"), "ru");
  assert.equal(detectTextLanguage("Toshkentda qor yog'di WWW.WEATHER-NEWS.COM/TODAY/FORECAST"), "uz");
  // Links without a scheme, and e-mail addresses.
  assert.equal(detectTextLanguage("Бу хабар ёлғон kun.uz/news/2026/01/01/the-story-of-the-day"), "uz");
  assert.equal(detectTextLanguage("Это фейк, подробности t.me/breaking_news_today_channel"), "ru");
  assert.equal(detectTextLanguage("Toshkentda yangi bekat ochildi youtube.com/watch?v=the-best-video"), "uz");
  assert.equal(detectTextLanguage("Пишите на press-office@example-news.com за подробностями"), "ru");
});

test("reading a long run of link characters stays fast", () => {
  // A backtracking link pattern took tens of seconds on these and blocked the server.
  for (const text of ["@".repeat(5000), "a@".repeat(2500), "ab@c".repeat(1250), "a.".repeat(2500), "a.a/".repeat(1250), ("Toshkentda qor " + "@".repeat(30)).repeat(110)]) {
    const start = performance.now();
    detectTextLanguage(text);
    const elapsed = performance.now() - start;
    assert.ok(elapsed < 250, `${elapsed.toFixed(0)} ms for ${JSON.stringify(text.slice(0, 12))}…`);
  }
});
