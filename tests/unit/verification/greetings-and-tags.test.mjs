import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { requestAnalysisAssessment } from "#src/modules/verification/server/check.ts";
import { FILLER_RULE } from "#src/modules/verification/application/judge-prompt.ts";
import { searchQuery } from "#src/modules/verification/application/search-query.ts";
import { claimReach } from "#src/modules/verification/domain/claim-text.ts";
import { DEFAULT_GEMINI_MODEL } from "#src/modules/verification/domain/models.ts";
import { FILLER_WORDS } from "#src/modules/language/domain/rules/filler-words.ts";

// One rule for the prompt and for the code, with the same cases in each language and Uzbek script. A row that exists
// for one of them only is a mistake, so every table is checked for its four columns.
const WRITINGS = ["uz", "uz-cyrl", "ru", "en"];
const CLAIM = {
  uz: "Toshkentda yangi metro bekati ochildi",
  "uz-cyrl": "Тошкентда янги метро бекати очилди",
  ru: "В Ташкенте открылась новая станция метро",
  en: "A new metro station opened in Tashkent",
};
/** Runs each row in all four writings. "$" in a row stands for the claim. */
function each(rows, want) {
  for (const row of rows) {
    assert.deepEqual(Object.keys(row), WRITINGS);
    for (const writing of WRITINGS) {
      const claim = CLAIM[writing];
      const text = row[writing].replace("$", claim);
      assert.notEqual(text, row[writing], "a row without the claim proves nothing");
      assert.equal(claimReach([claim], text), want, text);
    }
  }
}

test("a greeting that stands apart leaves nothing unchecked, in every language", () => {
  each([
    { uz: "Assalomu alaykum! $.", "uz-cyrl": "Ассалому алайкум! $.", ru: "Здравствуйте! $.", en: "Hello! $." },
    { uz: "Salom, $", "uz-cyrl": "Салом, $", ru: "Привет, $", en: "Hi, $" },
    { uz: "Xayrli kun\n$", "uz-cyrl": "Хайрли кун\n$", ru: "Добрый день\n$", en: "Good afternoon\n$" },
    { uz: "Assalomu alaykum, hurmatli obunachilar! $.", "uz-cyrl": "Ассалому алайкум, ҳурматли обуначилар! $.", ru: "Здравствуйте, уважаемые подписчики! $.", en: "Hello, dear subscribers! $." },
    { uz: "Aziz do‘stlar, $.", "uz-cyrl": "Азиз дўстлар, $.", ru: "Дорогие друзья, $.", en: "Dear friends, $." },
    { uz: "Hammaga salom 👋 $.", "uz-cyrl": "Ҳаммага салом 👋 $.", ru: "Всем привет 👋 $.", en: "Hello everyone 👋 $." },
    { uz: "⚡️ TEZKOR! Xayrli tong! $. Tarqating!", "uz-cyrl": "⚡️ ТЕЗКОР! Хайрли тонг! $. Тарқатинг!", ru: "⚡️ СРОЧНО! Доброе утро! $. Поделитесь!", en: "⚡️ BREAKING! Good morning! $. Please share!" },
    { uz: "$. Salom!", "uz-cyrl": "$. Салом!", ru: "$. Привет!", en: "$. Hello!" },
  ], "filler");
  // The word for the readers may also be the first word of the claim.
  for (const [quote, text] of [
    ["barchaga pul beriladi", "Salom, barchaga pul beriladi"], ["барчага пул берилади", "Салом, барчага пул берилади"],
    ["все рейсы отменены", "Привет, все рейсы отменены"], ["all flights are cancelled", "Hello, all flights are cancelled"],
  ]) assert.equal(claimReach([quote], text), "filler", text);
});

test("a greeting that says more than a greeting still counts, in every language", () => {
  each([
    // A statement behind the greeting.
    { uz: "Salom, prezident iste’foga chiqdi! $.", "uz-cyrl": "Салом, президент истеъфога чиқди! $.", ru: "Привет, президент ушёл в отставку! $.", en: "Hello, the president has resigned! $." },
    { uz: "Assalomu alaykum, g‘oliblar! $.", "uz-cyrl": "Ассалому алайкум, ғолиблар! $.", ru: "Здравствуйте, победители! $.", en: "Hello, winners! $." },
    { uz: "Salom 2027! $.", "uz-cyrl": "Салом 2027! $.", ru: "Привет 2027! $.", en: "Hello 2027! $." },
    { uz: "Salom emas! $.", "uz-cyrl": "Салом эмас! $.", ru: "Не привет! $.", en: "Not hello! $." },
    // Not apart from the sentence: the word may belong to it, as a label word may.
    { uz: "Salom $.", "uz-cyrl": "Салом $.", ru: "Привет $.", en: "Hello $." },
    // A name or the subject of a sentence, not a greeting.
    { uz: "«Salom» $.", "uz-cyrl": "«Салом» $.", ru: "«Привет» $.", en: "“Hello” $." },
    { uz: "Salom — $.", "uz-cyrl": "Салом — $.", ru: "Привет — $.", en: "Hello — $." },
    // The minus belongs to what follows the greeting.
    { uz: "Salom! -$", "uz-cyrl": "Салом! -$", ru: "Привет! -$", en: "Hello! -$" },
  ], "partial");
});

test("a hashtag that names a topic or repeats a name of the claim leaves nothing unchecked, in every language", () => {
  each([
    { uz: "$ #jamiyat", "uz-cyrl": "$ #жамият", ru: "$ #общество", en: "$ #society" },
    { uz: "$. #iqtisodiyot #yangiliklar", "uz-cyrl": "$. #иқтисодиёт #янгиликлар", ru: "$. #экономика #новости", en: "$. #economy #news" },
    { uz: "#Sport\n$.", "uz-cyrl": "#Спорт\n$.", ru: "#Спорт\n$.", en: "#Sport\n$." },
    { uz: "#ta’lim: $", "uz-cyrl": "#таълим: $", ru: "#образование: $", en: "#education: $" },
    // A name that the claim holds, whatever its ending there.
    { uz: "$. #Toshkent", "uz-cyrl": "$. #Тошкент", ru: "$. #Ташкент", en: "$. #Tashkent" },
    { uz: "$ #toshkent #jamiyat", "uz-cyrl": "$ #тошкент #жамият", ru: "$ #ташкент #общество", en: "$ #tashkent #society" },
    { uz: "Salom! $. #Toshkent, #jamiyat 👉 https://t.me/kanal/1 @kanal", "uz-cyrl": "Салом! $. #Тошкент, #жамият 👉 https://t.me/kanal/1 @kanal", ru: "Привет! $. #Ташкент, #общество 👉 https://t.me/kanal/1 @kanal", en: "Hello! $. #Tashkent, #society 👉 https://t.me/kanal/1 @kanal" },
    // The mark itself, in front of a word of the claim.
    { uz: "#$.", "uz-cyrl": "#$.", ru: "#$.", en: "#$." },
  ], "filler");
  for (const [quote, text] of [
    ["Amir Temur 1336-yilda tug'ilgan", "Amir Temur 1336-yilda tug'ilgan. #AmirTemur #Amir_Temur #tarix"],
    ["Амир Темур 1336 йилда туғилган", "Амир Темур 1336 йилда туғилган. #АмирТемур #Амир_Темур #тарих"],
    ["Амир Темур родился в 1336 году", "Амир Темур родился в 1336 году. #АмирТемур #Амир_Темур #история"],
    ["Amir Temur was born in 1336", "Amir Temur was born in 1336. #AmirTemur #Amir_Temur #history"],
  ]) assert.equal(claimReach([quote], text), "filler", text);
});

test("a hashtag that carries a claim still counts, in every language", () => {
  each([
    // A number.
    { uz: "$. #2027", "uz-cyrl": "$. #2027", ru: "$. #2027", en: "$. #2027" },
    { uz: "$. #narx_20_foiz", "uz-cyrl": "$. #нарх_20_фоиз", ru: "$. #цены_20_процентов", en: "$. #prices_up_20" },
    { uz: "$. #jamiyat2027", "uz-cyrl": "$. #жамият2027", ru: "$. #общество2027", en: "$. #society2027" },
    // A statement, alone or behind a name that the claim holds.
    { uz: "$. #narx_oshdi", "uz-cyrl": "$. #нарх_ошди", ru: "$. #цены_выросли", en: "$. #prices_rose" },
    { uz: "$. #ToshkentPoytaxtEmas", "uz-cyrl": "$. #ТошкентПойтахтЭмас", ru: "$. #ТашкентНеСтолица", en: "$. #TashkentIsNotTheCapital" },
    { uz: "$. #metro_yopildi", "uz-cyrl": "$. #метро_ёпилди", ru: "$. #метро_закрыто", en: "$. #metro_closed" },
    // A denial.
    { uz: "$. #yolg‘on", "uz-cyrl": "$. #ёлғон", ru: "$. #фейк", en: "$. #fake" },
    { uz: "$. #sport emas", "uz-cyrl": "$. #спорт эмас", ru: "$. #спорт нет", en: "$. #sport not" },
    // A place, a person or a thing that the claim does not name.
    { uz: "$. #Samarqand", "uz-cyrl": "$. #Самарқанд", ru: "$. #Самарканд", en: "$. #Samarkand" },
    { uz: "$. #zilzila", "uz-cyrl": "$. #зилзила", ru: "$. #землетрясение", en: "$. #earthquake" },
    // An ordinary word, although the claim holds it: nothing shows what the tag says with it.
    { uz: "$. #ochildi", "uz-cyrl": "$. #очилди", ru: "$. #открылась", en: "$. #opened" },
    { uz: "$. #metro", "uz-cyrl": "$. #метро", ru: "$. #метро", en: "$. #metro" },
    // More words than the tag, glued to it.
    { uz: "$. #metro-yopildi", "uz-cyrl": "$. #метро-ёпилди", ru: "$. #метро-закрыто", en: "$. #metro-closed" },
    { uz: "$. #sport\u2800Prezident\u2800ketdi", "uz-cyrl": "$. #спорт\u2800Президент\u2800кетди", ru: "$. #спорт\u2800Президент\u2800ушёл", en: "$. #sport\u2800President\u2800left" },
  ], "partial");
});

test("a topic tag inside a sentence is a word of the claim, in every language", () => {
  for (const [quote, text] of [
    ["vaziri iste'foga chiqdi.", "#Sport vaziri iste'foga chiqdi."],
    ["вазири истеъфога чиқди.", "#Спорт вазири истеъфога чиқди."],
    ["развивает новый министр.", "#Спорт развивает новый министр."],
    ["minister resigned.", "#Sport minister resigned."],
    ["ayollar uchun taqiqlandi.", "#Sport — ayollar uchun taqiqlandi."],
    // The sentence goes on after these words, so the tag is its end.
    ["Hukumat pul ajratdi va", "Hukumat pul ajratdi va #sport"],
    ["Ҳукумат пул ажратди ва", "Ҳукумат пул ажратди ва #спорт"],
    ["Правительство сократит расходы на", "Правительство сократит расходы на #образование"],
    ["The government will cut spending on", "The government will cut spending on #education"],
    ["Eng katta muammo", "Eng katta muammo — #iqtisodiyot"],
    ["Энг катта муаммо", "Энг катта муаммо — #иқтисодиёт"],
    ["Главная проблема страны", "Главная проблема страны: #экономика"],
    ["The biggest problem of the country", "The biggest problem of the country - #economy"],
  ]) assert.equal(claimReach([quote], text), "partial", text);
});

test("a tag may state the very thing that the claims deny, in every language", () => {
  for (const [quote, tag, topic] of [
    ["Vazir hibsga olingan emas", "olingan", "jamiyat"],
    ["Vazir hibsga olinmadi, uning o'rinbosari olingan", "olingan", "jamiyat"],
    ["Вазир ҳибсга олинган эмас", "олинган", "жамият"],
    ["Вазир ҳибсга олинмади, унинг ўринбосари олинган", "олинган", "жамият"],
    ["Министр не арестован", "арестован", "общество"],
    ["Сообщение о том, что министр арестован, ложь", "арестован", "общество"],
    ["The minister was not arrested", "arrested", "society"],
    ["The minister wasn’t arrested", "arrested", "society"],
    ["The report that the minister was arrested is false", "arrested", "society"],
    ["Vazir hibsga olingan degan mish-mish tarqaldi", "olingan", "jamiyat"],
    ["Вазир ҳибсга олинган деган миш-миш тарқалди", "олинган", "жамият"],
    ["Распространились слухи, что министр арестован", "арестован", "общество"],
    ["Rumours that the minister was arrested spread", "arrested", "society"],
    // Denials that no short list would hold.
    ["Vazir hibsga olingani haqidagi xabarni inkor etdi", "olingani", "jamiyat"],
    ["Вазир ҳибсга олингани ҳақидаги хабарни инкор этди", "олингани", "жамият"],
    ["Министр остался на свободе, хотя должен был быть арестован", "арестован", "общество"],
    ["The minister dismissed talk that he was arrested", "arrested", "society"],
    ["Claim That Prices Rose Is Wrong", "PricesRose", "society"],
    ["Claim That Prices Rose Is Wrong", "Rose", "society"],
    // A headline that is only partly in capitals.
    ["Claim That Prices Rose from March Is False", "PricesRose", "society"],
    ["Claim That Prices Rose Is False, experts say", "Rose", "society"],
    ["Reports That Prices Rose Are False according to experts in the region", "PricesRose", "society"],
    ["Prices Rose Sharply, ministry denies", "Rose", "society"],
    ["Prices Rose, ministry denies", "Rose", "society"],
    // The denial in quotation marks, or with more than one space inside.
    ["The post that Prices Rose this week is ‘fake’", "Rose", "society"],
    ["Bugun tarqalgan Narxlar Oshdi degan xabar 'yolg‘on'", "Oshdi", "jamiyat"],
    ["Бугун тарқалган Нархлар Ошди деган хабар ‘ёлғон’", "Ошди", "жамият"],
    ["Сегодня новость Цены Выросли назвали словом 'ложь'", "Выросли", "общество"],
    ["Vazirlik bugun Narxlar Oshdi degan gapni rad  etdi", "Oshdi", "jamiyat"],
    ["Вазирлик бугун Нархлар Ошди деган гапни рад\nэтди", "Ошди", "жамият"],
    ["Vazir Karimov hibsga olingan emas", "Karimov", "jamiyat"],
    ["Вазир Каримов ҳибсга олинган эмас", "Каримов", "жамият"],
    ["Министра Каримова не арестовали", "Каримов", "общество"],
    ["The minister Karimov was not arrested", "Karimov", "society"],
    ["Vazir Hibsga Olingani Haqidagi Xabar yolg'on", "Olingani", "jamiyat"],
    ["Вазир Ҳибсга Олингани Ҳақидаги Хабар ёлғон", "Олингани", "жамият"],
    ["Сообщение О Том, Что Министр Арестован, ложно", "Арестован", "общество"],
  ]) {
    assert.equal(claimReach([quote], `${quote}. #${tag}`), "partial", `${quote} #${tag}`);
    // A topic states nothing, whatever the claims say.
    assert.equal(claimReach([quote], `${quote}. #${topic}`), "filler", `${quote} #${topic}`);
  }
  // Two tags may put the words of two statements together.
  for (const [quote, tags] of [
    ["Narx tushdi, maosh oshdi", "#narx #oshdi"], ["Нарх тушди, маош ошди", "#нарх #ошди"],
    ["Цены упали, зарплаты выросли", "#цены #выросли"], ["Prices fell, wages rose", "#prices #rose"],
    ["Samarqand qadimiy shahar, Toshkent esa poytaxt", "#Samarqand #poytaxt"], ["Самарқанд қадимий шаҳар, Тошкент эса пойтахт", "#Самарқанд #пойтахт"],
    ["Самарканд древний город, а Ташкент столица", "#Самарканд #столица"], ["Samarkand is an ancient city and Tashkent is the capital", "#Samarkand #capital"],
  ]) assert.equal(claimReach([quote], `${quote}. ${tags}`), "partial", `${quote} ${tags}`);
  // A listed place states nothing, also beside a denial. Another name is not told from the denied word.
  for (const [quote, tag] of [["Buxoroda gaz yo'q", "Buxoro"], ["Бухорода газ йўқ", "Бухоро"], ["В Бухаре нет газа", "Бухара"], ["There is no gas in Bukhara", "Bukhara"]]) {
    assert.equal(claimReach([quote], `${quote}. #${tag}`), "filler", `${quote} #${tag}`);
  }
  // A name that only begins like another one.
  for (const [quote, tag] of [["Kecha Oshkor nashri yopildi", "Osh"], ["Кеча Ошкор нашри ёпилди", "Ош"], ["Вчера закрылся Омскбанк", "Омск"], ["Yesterday the Parisian closed", "Paris"]]) {
    assert.equal(claimReach([quote], `${quote}. #${tag}`), "partial", `${quote} #${tag}`);
  }
});

test("many greetings and tags are read in one pass", () => {
  for (const [text, want] of [
    [`Narxlar oshdi. ${"Salom! ".repeat(20_000)}`, "filler"],
    [`Narxlar oshdi. ${"salom ".repeat(20_000)}x`, "partial"],
    [`Narxlar oshdi. ${"#sport ".repeat(20_000)}`, "filler"],
    [`Narxlar oshdi. ${"#sport ".repeat(20_000)}x`, "partial"],
    [`Narxlar oshdi. ${"#narx".repeat(20_000)}`, "partial"],
    [`Narxlar oshdi. ${"#".repeat(100_000)}`, "partial"],
    [`Narxlar oshdi. ${"on #x ".repeat(20_000)}`, "partial"],
    [`Narxlar oshdi. #sport${" ".repeat(100_000)}#sport`, "filler"],
    [`Narxlar oshdi. #${"a'".repeat(50_000)}`, "partial"],
  ]) {
    const started = performance.now();
    assert.equal(claimReach(["Narxlar oshdi"], text), want, text.slice(0, 40));
    assert.ok(performance.now() - started < 5_000, `${Math.round(performance.now() - started)} ms`);
  }
});

test("the prompt tells the judge the rule that the code applies", () => {
  // Every example of the prompt is put through the code, so neither can change alone.
  const [forgiven, counted] = FILLER_RULE.split(" is another matter: ");
  assert.ok(counted, "the prompt says which greetings and hashtags do count");
  const tags = (part) => [...part.matchAll(/#[\p{L}\p{N}_]+/gu)].map(([tag]) => tag);
  assert.ok(tags(forgiven).length >= WRITINGS.length && tags(counted).length >= WRITINGS.length);
  for (const tag of tags(forgiven)) assert.equal(claimReach([CLAIM.en], `${CLAIM.en}. ${tag}`), "filler", tag);
  for (const tag of tags(counted)) assert.equal(claimReach([CLAIM.en], `${CLAIM.en}. ${tag}`), "partial", tag);
  const greetings = /a greeting \(([^)]+)\)/u.exec(forgiven)?.[1].split(", ") ?? [];
  assert.equal(greetings.length, WRITINGS.length);
  for (const greeting of greetings) assert.equal(claimReach([CLAIM.en], `${greeting}! ${CLAIM.en}.`), "filler", greeting);
});

test("each language names its own words, Uzbek in both scripts", () => {
  assert.deepEqual(Object.keys(FILLER_WORDS).sort(), ["en", "ru", "uz"]);
  for (const [language, words] of Object.entries(FILLER_WORDS)) {
    for (const [kind, list] of Object.entries(words)) {
      const scripts = language === "uz" ? [/\p{Script=Latin}/u, /\p{Script=Cyrillic}/u] : language === "ru" ? [/\p{Script=Cyrillic}/u] : [/\p{Script=Latin}/u];
      if (kind === "denials") continue; // Patterns, tried out in the test about denials.
      for (const script of scripts) assert.ok(list.some(word => script.test(word)), `${language} ${kind} ${script}`);
      assert.equal(new Set(list).size, list.length, `${language} ${kind} names a word twice`);
      for (const word of list) assert.equal(word, word.toLowerCase().normalize("NFC"), word);
    }
  }
});

test("a greeting that is forgiven is not searched for either", () => {
  for (const { greetings, readers } of Object.values(FILLER_WORDS)) {
    for (const greeting of greetings) {
      assert.equal(searchQuery(`${greeting}!\n\n${CLAIM.uz}.`), `${CLAIM.uz}.`, greeting);
      assert.equal(searchQuery(`${greeting}, ${readers[0]}!\n\n${CLAIM.uz}.`), `${CLAIM.uz}.`, greeting);
    }
  }
});

const SOURCE = "Toshkent shahrida yangi metro bekati ochildi. В Ташкенте открылась новая станция метро. A new metro station opened in Tashkent.";
async function check(text, writing, coverage) {
  const reply = {
    label: coverage === "complete" ? "REAL" : "UNSURE", certainty: "high", coverage, explanation: "The source states the same fact.", warningSigns: [],
    claims: [{ quote: CLAIM[writing], kind: "FACTUAL", assessment: "SUPPORTED", explanation: "The source states the same fact.", evidence: [{ sourceId: "source-1", quote: SOURCE }], correction: null }],
  };
  return requestAnalysisAssessment({
    text, locale: writing.slice(0, 2), inputLanguage: writing.slice(0, 2), tavilyApiKey: "tvly-test-only-key", geminiApiKey: "gemini-test-only-key",
    model: DEFAULT_GEMINI_MODEL, record: () => {},
    fetchImpl: async (input) => String(input).startsWith("https://api.tavily.com/")
      ? Response.json({ query: "q", results: [{ title: "Metro", url: "https://gov.uz/uz/pages/metro", content: SOURCE }] })
      : Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(reply) }] } }] }),
  });
}

test("a true post with a greeting and ordinary tags is confirmed, and one with a claim in a tag is not", async () => {
  for (const [writing, hello, topic, statement] of [
    ["uz", "Assalomu alaykum", "#jamiyat #Toshkent", "#narx_oshdi"], ["uz-cyrl", "Ассалому алайкум", "#жамият #Тошкент", "#нарх_ошди"],
    ["ru", "Здравствуйте", "#общество #Ташкент", "#цены_выросли"], ["en", "Hello", "#society #Tashkent", "#prices_rose"],
  ]) {
    for (const coverage of ["complete", "partial"]) {
      const post = await check(`${hello}! ${CLAIM[writing]}. ${topic}`, writing, coverage);
      assert.equal(post.label, "REAL", `${writing} ${coverage}`);
      assert.equal(post.coverage, "complete");
      const more = await check(`${hello}! ${CLAIM[writing]}. ${statement}`, writing, coverage);
      assert.equal(more.label, "UNSURE", `${writing} ${coverage}`);
      assert.equal(more.coverage, "partial");
    }
    // One sentence and a tag: the quotation without the tag is the same statement, and code puts the tag back.
    const single = await check(`${CLAIM[writing]} ${topic}`, writing, "complete");
    assert.equal(single.label, "REAL", writing);
    assert.equal(single.certainty, "medium");
    assert.equal(single.claims[0].quote, `${CLAIM[writing]} ${topic}`);
    const cut = await check(`${CLAIM[writing]} ${statement}`, writing, "complete");
    assert.equal(cut.status, "unavailable", writing);
  }
});
