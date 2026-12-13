import "./helpers/no-network.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extractUzDates, resolveRelativeDay, extractNumbers, parseNumber, roundingConsistent, negationFlags, polarity,
} from "../../lib/verify/extractors.ts";

// Each of the 113 outstanding R3 checks runs here. Count calls, including the bilingual loops.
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
    check.deepEqual(extractUzDates(dayMonth).map(h => h.value), ["--01-05"], dayMonth);
    const weekday = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "Asia/Tashkent" }).format(day);
    check.deepEqual(extractUzDates(weekday).map(h => h.value), ["W1"], weekday);
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    const cases = [[-1, "day", "P-1D"], [0, "day", "P0D"], [1, "day", "P1D"], [-2, "day", "P-2D"], [2, "day", "P2D"], [-1, "week", "P-1W"], [1, "week", "P1W"], [-1, "year", "P-1Y"]];
    for (const [n, unit, want] of cases) {
      const s = rtf.format(n, unit);
      check.deepEqual(extractUzDates(s).map(h => h.value), [want], `${locale} ${s}`);
    }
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
  const v = s => extractUzDates(s).map(h => (h.relation ? `${h.value}/${h.relation}` : h.value));
  check.deepEqual(v("2026-yil 5-yanvar kuni"), ["2026-01-05"]);
  check.deepEqual(v("5 январда"), ["--01-05"]);
  check.deepEqual(v("1991-yilning 1-sentabri"), ["1991-09-01"]); // the example in clause 56
  check.deepEqual(v("5-yanvardan 10-yanvargacha"), ["--01-05/from", "--01-10/until"]);
  check.deepEqual(v("25-mart, 2026"), ["2026-03-25"]);
  check.deepEqual(v("2026-йилда"), ["2026"]);
  check.deepEqual(v("1990-yillarda"), ["1990s"]);
  check.deepEqual(v("2026 yil davomida"), ["2026"]);
  check.deepEqual(v("5 yil oldin"), ["P-5Y"]);
  check.deepEqual(v("1000 yil oldin"), ["P-1000Y"]);
  check.deepEqual(v("05.01.2026"), ["2026-01-05"]);
  check.deepEqual(v("bugun"), ["P0D"]);
  check.deepEqual(v("кеча"), ["P-1D"]);
  check.deepEqual(v("bu kecha"), []); // tonight, not yesterday
  check.deepEqual(v("kecha-kunduz"), []); // day and night
  check.deepEqual(v("indinga"), ["P2D"]);
  check.deepEqual(v("o'tgan hafta"), ["P-1W"]);
  check.deepEqual(v("ўтган ҳафта"), ["P-1W"]);
  check.deepEqual(v("keyingi oy"), ["P1M"]);
  check.deepEqual(v("2 кундан сўнг"), ["P2D"]);
  check.deepEqual(v("dushanba, 5-yanvar 2026"), ["W1", "2026-01-05"]);
  check.deepEqual(v("Özbekistonda 5-yanvar"), ["--01-05"]); // 2026 orthography
  check.equal(resolveRelativeDay("P-1D", new Date("2026-12-12T20:30:00Z")), "2026-12-12"); // 01:30 on the 13th in Tashkent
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

test("R3 extractor hand-off includes all 28 CLDR, 23 date, 24 number and 38 negation assertions", () => {
  assert.equal(checks, 113);
});

test("invalid calendar days, pathological amounts and malformed offsets cannot be evidence", () => {
  assert.equal(extractUzDates("31.02.2026").length, 0);
  assert.equal(extractUzDates("29.02.2024.")[0].value, "2024-02-29");
  assert.equal(extractNumbers("9".repeat(300) + " soʻm").length, 0);
  assert.equal(resolveRelativeDay("P99999999999999D", new Date(0)), undefined);
});
