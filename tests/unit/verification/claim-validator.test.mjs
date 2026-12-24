import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { validateClaim } from "#src/modules/verification/application/claim-validator.ts";
import { LANGUAGE_PACKS } from "#src/modules/language/domain/rules/index.ts";
import { neighbouringDate } from "#src/modules/language/domain/rules/dates.ts";
import { oppositeWord } from "#src/modules/language/domain/rules/negation.ts";

// The same case in both Uzbek scripts, in Russian and in English: a rule holds for every language or for none.
const KINDS = ["uz", "uz-cyrl", "ru", "en"];
const packOf = (kind) => LANGUAGE_PACKS[kind.slice(0, 2)];

/** A claim the model confirmed from one quoted passage of one page. */
function confirm(kind, claim, passage, page = {}) {
  const source = { id: "source-1", title: "Sahifa", url: "https://example.org/news", content: passage, ...page };
  return validateClaim(
    { quote: claim, assessment: "SUPPORTED", explanation: "The model says it is confirmed.", passages: [{ sourceId: "source-1", quote: passage }], correction: null, unquoted: false },
    { evidence: { query: "q", sources: [source] }, pack: packOf(kind), locale: kind.slice(0, 2) },
  );
}
const holds = (kind, ...args) => assert.equal(confirm(kind, ...args).assessment, "SUPPORTED", `${kind}: ${args[0]}`);
function falls(kind, reason, ...args) {
  const result = confirm(kind, ...args);
  assert.equal(result.assessment, "UNVERIFIED", `${kind}: ${args[0]}`);
  assert.equal(result.downgraded, true);
  assert.match(result.explanation, reason, kind);
}

const MADRASA = {
  uz: ["Sherdor madrasasi 1636-yilda qurilgan.", "Sherdor madrasasi 1636-yilda qurib bitkazilgan.", "1599"],
  "uz-cyrl": ["Шердор мадрасаси 1636-йилда қурилган.", "Шердор мадрасаси 1636-йилда қуриб битказилган.", "1599"],
  ru: ["Медресе Шердор построено в 1636 году.", "Строительство медресе Шердор завершили в 1636 году.", "1599"],
  en: ["The Sher-Dor madrasa was built in 1636.", "The Sher-Dor madrasa was completed in 1636.", "1599"],
};
test("a year no cited source names takes the confirmation away in every language", () => {
  for (const kind of KINDS) {
    const [claim, passage, other] = MADRASA[kind];
    holds(kind, claim, passage);
    falls(kind, /1599/u, claim.replace("1636", other), passage);
  }
});

const VOTE = {
  uz: ["Saylov 2024-yil 27-oktabrda bo‘lib o‘tdi.", "Saylov 2024-yil 27-oktabr kuni o‘tkazildi.", "27-okt", "28-okt"],
  "uz-cyrl": ["Сайлов 2024 йил 27 октябрда бўлиб ўтди.", "Сайлов 2024 йил 27 октябрь куни ўтказилди.", "27 окт", "28 окт"],
  ru: ["Выборы прошли 27 октября 2024 года.", "Выборы состоялись 27 октября 2024 года.", "27 окт", "28 окт"],
  en: ["The election was held on 27 October 2024.", "Voters went to the polls on 27 October 2024.", "27 Oct", "28 Oct"],
};
test("another day of the same month takes the confirmation away in every language", () => {
  for (const kind of KINDS) {
    const [claim, passage, day, other] = VOTE[kind];
    holds(kind, claim, passage);
    falls(kind, /28/u, claim.replace(day, other), passage);
  }
  // A passage that gives both days is left to the model, and so is a date used as a limit.
  assert.equal(neighbouringDate("It opened on 3 May 2024.", ["Announced on 2 May 2024, it opened on 3 May 2024."]), null);
  assert.equal(neighbouringDate("It is open until 3 May 2024.", ["It is open until 2 May 2024."]), null);
  assert.equal(neighbouringDate("It opened in May 2024.", ["It opened on 2 May 2024."]), null);
});

const PEOPLE = {
  uz: ["O‘zbekiston aholisi 37 million kishidan oshdi.", "O‘zbekiston aholisi 37,2 million kishiga yetdi.", "37", "47"],
  "uz-cyrl": ["Ўзбекистон аҳолиси 37 миллион кишидан ошди.", "Ўзбекистон аҳолиси 37,2 миллион кишига етди.", "37", "47"],
  ru: ["Население Узбекистана превысило 37 миллионов человек.", "Население Узбекистана достигло 37,2 млн человек.", "37", "47"],
  en: ["The population of Uzbekistan passed 37 million people.", "The population of Uzbekistan reached 37.2 million people.", "37", "47"],
};
test("a number no cited source names takes the confirmation away, and a rounded one does not", () => {
  for (const kind of KINDS) {
    const [claim, passage, number, other] = PEOPLE[kind];
    holds(kind, claim, passage);
    falls(kind, /47/u, claim.replace(number, other), passage);
  }
  // A claim is often confirmed from a page in another language.
  holds("uz", PEOPLE.uz[0], PEOPLE.en[1]);
  falls("uz", /47/u, PEOPLE.uz[0].replace("37", "47"), PEOPLE.ru[1]);
});

const RAISE = {
  uz: ["Yo‘l haqi 3000 so‘m bo‘ldi.", "Yo‘l haqi 3000 dollar bo‘ldi."],
  "uz-cyrl": ["Йўл ҳақи 3000 сўм бўлди.", "Йўл ҳақи 3000 доллар бўлди."],
  ru: ["Проезд стоит 3000 сумов.", "Проезд стоит 3000 долларов."],
  en: ["The fare is 3000 sum.", "The fare is 3000 dollars."],
};
test("the same number in another currency is not the same amount", () => {
  for (const kind of KINDS) {
    const [claim, other] = RAISE[kind];
    holds(kind, claim, claim);
    falls(kind, /3000/u, claim, other);
  }
});

test("numbers are compared with what they count, so the same digits elsewhere confirm nothing", () => {
  const page = { content: "The census was the first in 37 years. In 2026, 38 districts took part and 39.05 million people were counted." };
  holds("en", "The first census in 37 years counted 39.05 million people.", "The census was the first in 37 years.", page);
  falls("en", /38/u, "The first census in 38 years counted 39.05 million people.", "The census was the first in 37 years.", page);
  // Where the passage counts nothing alike, the number may stand elsewhere on the cited page. That is said more carefully.
  const found = confirm("en", "38 districts took part in the census.", "The census was held this year and was the first in decades.", page);
  assert.deepEqual([found.assessment, found.mended], ["SUPPORTED", true]);
});

test("a small number may be written as a word in the source", () => {
  holds("en", "4 peacekeepers were killed.", "Four Nepalese peacekeepers died in the attack.");
  holds("uz", "4 nafar tinchlikparvar halok bo‘ldi.", "To‘rt nafar tinchlikparvar halok bo‘lgan.");
  holds("uz-cyrl", "4 нафар тинчликпарвар ҳалок бўлди.", "Тўрт нафар тинчликпарвар ҳалок бўлган.");
  holds("ru", "Погибли 4 миротворца.", "Погибли четверо непальских миротворцев.");
  falls("en", /5/u, "5 peacekeepers were killed.", "Four Nepalese peacekeepers died in the attack.");
  // "uchun" means "for": it is not the Uzbek three.
  falls("uz", /3/u, "Tadbirda 3 vazir qatnashdi.", "Tadbirda yoshlar uchun vazir qatnashdi.");
});

test("a negation that turns the sentence round takes the confirmation away in every language", () => {
  const cases = {
    uz: ["Prezident farmonni imzolamagan.", "Prezident farmonni imzolagan."],
    "uz-cyrl": ["Президент фармонни имзоламаган.", "Президент фармонни имзолаган."],
    ru: ["Президент не подписал этот закон.", "Президент подписал этот закон."],
    en: ["The president did not sign the law.", "The president signed the law."],
  };
  for (const kind of KINDS) {
    const [denied, stated] = cases[kind];
    for (const claim of [denied, stated]) holds(kind, claim, claim);
    falls(kind, /“?/u, denied, stated);
    falls(kind, /“?/u, stated, denied);
  }
  assert.deepEqual(oppositeWord("The country isn't a member of the union.", ["The country is a member of the union."], "en"), { claim: "is not", source: "is" });
  assert.deepEqual(oppositeWord("Она не получила премию.", ["Мария получила премии в двух науках."], "ru"), { claim: "не получила", source: "получила" });
});

test("a word that only looks like a negation, or a sentence about something else, is left to the model", () => {
  assert.equal(oppositeWord("Не менее 40 стран подписали договор.", ["Договор подписали 40 стран."], "ru"), null);
  assert.equal(oppositeWord("Он не только подписал закон, но и опубликовал его.", ["Он подписал закон."], "ru"), null);
  assert.equal(oppositeWord("Tashkent is the capital.", ["Samarkand is not a capital, Tashkent is the capital."], "en"), null);
  assert.equal(oppositeWord("The bank raised its rate.", ["The ministry did not raise pensions."], "en"), null);
  assert.equal(oppositeWord("It is not only a museum.", ["It is a museum."], "en"), null);
});

test("code only takes a confirmation away: it never makes a claim false and leaves other verdicts alone", () => {
  const source = { id: "source-1", title: "t", url: "https://example.org/", content: "The fare is 3000 dollars." };
  for (const assessment of ["CONTRADICTED", "MIXED", "UNVERIFIED"]) {
    const result = validateClaim({ quote: "The fare is 9000 sum since 1999.", assessment, explanation: "As the model said.", passages: [{ sourceId: "source-1", quote: source.content }], correction: null, unquoted: false },
      { evidence: { query: "q", sources: [source] }, pack: LANGUAGE_PACKS.en, locale: "en" });
    assert.deepEqual([result.assessment, result.explanation, result.downgraded], [assessment, "As the model said.", false]);
  }
});

// The page repeats the rumour word for word and then corrects it. Three ways: in the sentence, after it, and as a heading.
const RUMOUR = {
  uz: ["Maktablar 1-dekabrdan yopiladi.", "Tarmoqlarda «Maktablar 1-dekabrdan yopiladi» degan soxta xabar tarqaldi.", "Bu ma’lumot haqiqatga to‘g‘ri kelmaydi.", "Mish-mish: maktablar 1-dekabrdan yopiladi.", "Vazirlik buni saytida e’lon qildi."],
  "uz-cyrl": ["Мактаблар 1-декабрдан ёпилади.", "Тармоқларда «Мактаблар 1-декабрдан ёпилади» деган сохта хабар тарқалди.", "Бу маълумот ҳақиқатга тўғри келмайди.", "Миш-миш: мактаблар 1-декабрдан ёпилади.", "Вазирлик буни сайтида эълон қилди."],
  ru: ["Школы закроются с 1 декабря.", "В сети распространился фейк «Школы закроются с 1 декабря».", "Эта информация не соответствует действительности.", "Слух: школы закроются с 1 декабря.", "Министерство объявило об этом на сайте."],
  en: ["Schools will close from 1 December.", "A fake post says \"Schools will close from 1 December\".", "This is false, the ministry said.", "Rumour: schools will close from 1 December.", "The ministry announced it on its site."],
};
test("a passage that its own page calls false confirms nothing, in every language", () => {
  const reason = { uz: /noto‘g‘ri deb ataydi/u, "uz-cyrl": /noto‘g‘ri deb ataydi/u, ru: /называет их неверными/u, en: /calls them false/u };
  for (const kind of KINDS) {
    const [claim, inside, after, heading, plain] = RUMOUR[kind];
    const words = claim.slice(0, -1);
    falls(kind, reason[kind], claim, words, { content: `Kirish. ${inside} ${plain}` });
    falls(kind, reason[kind], claim, claim, { content: `${claim} ${after}` });
    falls(kind, reason[kind], claim, heading.slice(heading.indexOf(":") + 2), { content: `${heading} ${plain}` });
    holds(kind, claim, claim, { content: `${claim} ${plain}` });
    // The denial may be in another language than the claim.
    falls(kind, reason[kind], claim, claim, { content: `${claim} This is not true.` });
  }
});

// Moved from the v5 engine: every way in which it had to notice that a page does not stand behind the sentence.
test("the denials that the v5 engine knew are still noticed", () => {
  const decision = "Oʻzbekiston Prezidenti 12 foiz miqdorida qaror imzoladi.";
  for (const page of [
    `It is false that ${decision}`, `Слух: ${decision}`, `${decision} Ushbu xabar yolgʻon.`, `«${decision}» Бу ёлғон.`,
    `${decision} Это ложь.`, `${decision} This is false.`, `${decision} Bu xabar tasdiqlanmadi.`, `Bu yolgʻon: ${decision}`,
  ]) falls("uz", /noto‘g‘ri deb ataydi/u, decision, decision, { content: page });
});

test("a denial of something else, a rejected proposal and a claim about a denial leave the confirmation alone", () => {
  holds("en", "Schools will close from 1 December.", "Schools will close from 1 December.", { content: "Schools will close from 1 December. Another report about exams was false." });
  holds("uz", "Parlament 1-dekabrda taklifni rad etdi.", "Parlament 1-dekabr kuni taklifni rad etdi.");
  // "False" about a thing in the news is not a word about the news.
  holds("en", "The deputy minister was dismissed in May.", "The deputy minister, accused of false declarations, was dismissed in May.");
  holds("en", "Customs seized the parcels in Tashkent.", "Customs seized the parcels in Tashkent with fake medicines.");
  holds("uz", "Vazir o‘rinbosari may oyida ishdan olindi.", "Soxta diplom bilan ishlagan vazir o‘rinbosari may oyida ishdan olindi.");
  holds("ru", "Заместитель министра уволен в мае.", "Заместитель министра, обвинённый в даче ложных показаний, уволен в мае.");
  holds("ru", "Министерство опровергло слухи о закрытии школ.", "Министерство опровергло слухи о закрытии школ.");
  holds("en", "The ministry called the report about schools false.", "The ministry said the report about schools was false.");
  holds("uz", "Vazirlik bu xabarni yolg‘on deb atadi.", "Vazirlik bu xabarni yolg‘on deb e’lon qildi.");
});
