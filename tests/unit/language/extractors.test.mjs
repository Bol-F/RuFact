import "../../helpers/no-network.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extractNumbers, parseNumber, roundingConsistent, negationFlags, polarity,
} from "#src/modules/language/domain/extractors.ts";
import { countsFromToday, dateMentions, monthsIn } from "#src/modules/language/domain/rules/dates.ts";

// The R3 checks run here. Dates are read by the parser of the live engine since the second one was removed. Count calls, including the bilingual loops.
let checks = 0;
const check = {
  equal(...args) { checks++; assert.equal(...args); },
  deepEqual(...args) { checks++; assert.deepEqual(...args); },
};

const tashkentDate = (y, m, d) => new Date(Date.UTC(y, m - 1, d, 12));

test("CLDR round trip: what Intl prints for uz and uz-Cyrl, the extractors read", () => {
  const day = tashkentDate(2026, 1, 5);
  for (const locale of ["uz-Latn", "uz-Cyrl"]) {
    const dayMonth = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone: "Asia/Tashkent" }).format(day);
    check.deepEqual(monthsIn(dayMonth), [1], dayMonth);
    check.deepEqual(dateMentions(dayMonth), [], "a day without a year is not a date");
    const full = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Tashkent" }).format(day);
    check.deepEqual(dateMentions(full).map(({ year, month, day }) => [year, month, day]), [[2026, 1, 5]], full);
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    for (const n of [-1, 0, 1]) check.equal(countsFromToday(rtf.format(n, "day")), true, `${locale} ${rtf.format(n, "day")}`);
    const nf = new Intl.NumberFormat(locale).format(1234567.89);
    check.deepEqual(extractNumbers(nf)[0].values, [1234567.89], nf);
    const money = new Intl.NumberFormat(locale, { style: "currency", currency: "UZS" }).format(13000);
    check.deepEqual(extractNumbers(money).map(h => [h.values, h.unit]), [[[13000], "UZS"]], money);
    const compact = new Intl.NumberFormat(locale, { notation: "compact" }).format(1_500_000);
    check.deepEqual(extractNumbers(compact)[0].values, [1500000], compact);
    const pct = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(0.125);
    check.deepEqual(extractNumbers(pct).map(h => [h.values, h.unit]), [[[12.5], "%"]], pct);
  }
});

test("Uzbek dates in both scripts", () => {
  const v = s => dateMentions(s).map(({ year, month, day }) => [year, month, day].filter(Boolean).join("-"));
  check.deepEqual(v("2026-yil 5-yanvar kuni"), ["2026-1-5"]);
  check.deepEqual(v("5 январда"), []);
  check.deepEqual(v("1991-yilning 1-sentabri"), ["1991-9-1"]); // the example in clause 56
  check.deepEqual(v("5-yanvardan 10-yanvargacha"), []);
  check.deepEqual(v("25-mart, 2026"), ["2026-3-25"]);
  check.deepEqual(v("2026-йилда"), ["2026"]);
  check.deepEqual(v("2026 yil davomida"), ["2026"]);
  check.deepEqual(v("5 yil oldin"), []);
  check.deepEqual(v("05.01.2026"), ["2026-1-5"]);
  check.deepEqual(v("31.02.2026"), []);
  check.deepEqual(v("dushanba, 5-yanvar 2026"), ["2026-1-5"]);
  check.deepEqual(v("Özbekistonda 2026-yil 5-yanvarda"), ["2026-1-5"]); // 2026 orthography
  for (const day of ["bugun", "кеча", "сегодня", "yesterday"]) check.equal(countsFromToday(day), true, day);
  for (const other of ["indinga", "o'tgan hafta", "2026-йилда"]) check.equal(countsFromToday(other), false, other);
});

test("numbers, separators, scales and units", () => {
  const n = (s, lang = "uz") => extractNumbers(s, lang).map(h => ({ v: h.values, u: h.unit, r: h.relation }));
  check.deepEqual(n("13 000 so'm"), [{ v: [13000], u: "UZS", r: undefined }]);
  check.deepEqual(n("13.000 so'm"), [{ v: [13000, 13], u: "UZS", r: undefined }]); // ambiguous
  check.deepEqual(n("13,5 foiz"), [{ v: [13.5], u: "%", r: undefined }]);
  check.deepEqual(n("1,5 mln"), [{ v: [1500000], u: undefined, r: undefined }]);
  check.deepEqual(n("2,5 млрд сўм"), [{ v: [2500000000], u: "UZS", r: undefined }]);
  check.deepEqual(n("13 ming сўм"), [{ v: [13000], u: "UZS", r: undefined }]);
  check.deepEqual(n("$100"), [{ v: [100], u: "USD", r: undefined }]);
  check.deepEqual(n("qariyb 3 mln"), [{ v: [3000000], u: undefined, r: "about" }]);
  check.deepEqual(n("narx 5 foizga oshdi"), [{ v: [5], u: "%", r: "by" }]);
  check.deepEqual(n("10 foizgacha"), [{ v: [10], u: "%", r: "upTo" }]);
  check.deepEqual(n("1 mln dan ortiq"), [{ v: [1000000], u: undefined, r: "moreThan" }]);
  check.deepEqual(n("5 mingta odam"), [{ v: [5000], u: undefined, r: undefined }]);
  check.deepEqual(n("5 sumka"), [{ v: [5], u: undefined, r: undefined }]); // "sum" must not match inside sumka
  check.deepEqual(n("5 daraxt"), [{ v: [5], u: undefined, r: undefined }]);
  check.deepEqual(n("Rate 12172.12"), [{ v: [12172.12], u: undefined, r: undefined }]); // CBU JSON format
  check.deepEqual(n("+998 90 123 45 67 raqamiga"), []); // phone masked
  check.deepEqual(n("около 3 млн рублей", "ru"), [{ v: [3000000], u: "RUB", r: "about" }]);
  check.deepEqual(n("more than 1,200 people", "en"), [{ v: [1200, 1.2], u: undefined, r: "moreThan" }]);
  check.deepEqual(parseNumber("1.234.567,89"), [1234567.89]);
  check.deepEqual(parseNumber("1,234,567.89"), [1234567.89]);
  check.equal(roundingConsistent(13000, 12980), true);
  check.equal(roundingConsistent(13000, 14200), false);
  check.equal(roundingConsistent(1.5e6, 1.54e6), true);
  check.equal(roundingConsistent(12.5, 12.7), false);
});

test("negation: polarity flags without false positives", () => {
  const uz = [
    ["U kelmadi", "negated"], ["U keldi", "affirmative"], ["Bu to'g'ri emas", "negated"],
    ["Bu to'g'ri emasmi?", "unclear"], ["Pul yo'q", "negated"], ["Hech kim kelmadi", "negated"],
    ["Narxlar kamaydi", "affirmative"], ["Narxlar kamaymadi", "negated"], ["Damas narxi oshdi", "affirmative"],
    ["Hamas bayonot berdi", "affirmative"], ["U qamaldi", "affirmative"], ["Mamlakatda maktablar ko'p", "affirmative"],
    ["Daromadi oshdi", "affirmative"], ["U olmadi", "negated"], ["Ular kelmaydi", "negated"],
    ["Qurilish boshlanmagan", "negated"], ["Faqat Toshkentda emas, balki viloyatlarda ham", "affirmative"],
    ["Vazirlik bu xabarni rad etdi", "unclear"], ["Ўзбекистон бунга рози эмас", "negated"],
    ["Narx oshmadimi", "unclear"], ["Siz bilasiz", "affirmative"], ["Namanganda yangi zavod", "affirmative"],
    ["Ular kelmay qolmadi", "unclear"],
  ];
  for (const [s, want] of uz) check.equal(polarity(s, "uz"), want, s);
  const ru = [
    ["Цены не выросли", "negated"], ["Цены выросли", "affirmative"], ["Никто не пришёл", "negated"],
    ["Это не только дешево, но и быстро", "affirmative"], ["Не менее 100 человек", "affirmative"],
    ["Министерство опровергло это", "unclear"], ["Нет данных", "negated"],
  ];
  for (const [s, want] of ru) check.equal(polarity(s, "ru"), want, s);
  const en = [
    ["Prices did not rise", "negated"], ["Prices didn't rise", "negated"], ["Prices rose", "affirmative"],
    ["Nobody came", "negated"], ["It is not only cheap but fast", "affirmative"], ["no less than 100", "affirmative"],
    ["The ministry denied the report", "unclear"],
  ];
  for (const [s, want] of en) check.equal(polarity(s, "en"), want, s);
  const hit = negationFlags("Vazirlik: narxlar oshmadi", "uz")[0];
  check.equal("Vazirlik: narxlar oshmadi".slice(...hit.span), "oshmadi"); // span maps to the original text
});

test("R3 extractor hand-off includes 20 CLDR, 19 date, 24 number and 38 negation assertions", () => {
  assert.equal(checks, 101);
});

test("invalid calendar days, pathological amounts and malformed offsets cannot be evidence", () => {
  assert.equal(dateMentions("31.02.2026").filter(date => date.day).length, 0);
  assert.equal(dateMentions("29.02.2024.")[0].day, 29);
  assert.equal(extractNumbers("9".repeat(300) + " soʻm").length, 0);
});
