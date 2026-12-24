import "../../helpers/no-network.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { rateClaim } from "#src/modules/verification/application/evidence/rate-answer.ts";
import { subjectScope } from "#src/modules/verification/application/evidence/route.ts";
import { placesIn } from "#src/modules/sources/domain/entities-countries.ts";

const today = "2026-12-13";

test("the country comes from the words of a text, not from its language, and two countries are not one", () => {
  for (const [input, places] of [
    ["Russia and Uzbekistan announced changes.", ["RU", "UZ"]],
    ["Россия ва Ўзбекистон ҳамкорлик қилмоқда.", ["RU", "UZ"]],
    ["Президент Узбекистана и России объявил указ.", ["RU", "UZ"]],
    ["President of Uzbekistan and Russia announced a decree.", ["RU", "UZ"]],
    ["Rossiya va O‘zbekiston prezidentlari qaror chiqarishdi.", ["RU", "UZ"]],
    ["В России повысили выплаты.", ["RU"]],
    ["Maktablar ochildi.", []],
    ["Ўзбекистонда нархлар ошди.", ["UZ"]],
    ["Central Bank of Russia official rate: 1 USD = 12500 UZS.", ["RU", "UZ"]],
    ["Қозоғистон Марказий банкининг расмий курси: 1 доллар = 12 000 сўм.", ["KZ"]],
  ]) {
    assert.deepEqual([...placesIn(input)].sort(), places, input);
    if (places.join() !== "UZ") assert.equal(subjectScope(input, today), "wider", input);
    assert.equal(rateClaim(input, "uz", today), null, input);
  }
  assert.equal(subjectScope("Ўзбекистонда нархлар ошди.", today), "local");
});

// Moved from the v5 engine together with its rate check. Both had grown their own list of ways to write a rate.
const usd = "Oʻzbekiston Markaziy bankining 12.12.2026 rasmiy kursi: 1 USD = 12 172,12 soʻm.";
test("a complete statement of an official rate is recognised in every language and script", () => {
  for (const [text, language, code] of [
    [usd, "uz", "USD"],
    ["O‘zbekiston Markaziy bankining 2026-yil 12-dekabrdagi rasmiy kursi: 1 AQSH dollari = 12 172,12 so'm.", "uz", "USD"],
    ["Ўзбекистон Марказий банкининг 2026 йил 12 декабрдаги расмий курси: 1 евро = 12 172,12 сўм.", "uz", "EUR"],
    ["Ўзбекистон Марказий банкининг 12.12.2026 расмий курси: 1 Россия рубли = 12 172,12 сўм.", "uz", "RUB"],
    ["Официальный курс Центрального банка Узбекистана на 12.12.2026: 1 USD = 12 172,12 сумов.", "ru", "USD"],
    ["ЦБ Узбекистана на 12 декабря 2026 года: 1 доллар США — 12 172,12 сумов.", "ru", "USD"],
    ["Official rate of the Central Bank of Uzbekistan on 2026-12-12: 1 USD = 12,172.12 UZS.", "en", "USD"],
    ["Central Bank of Uzbekistan official rate on December 12, 2026: 1 EUR = 12172.12 UZS.", "en", "EUR"],
    ["On 12 December 2026 the official dollar rate was 12,172.12 soums.", "en", "USD"],
    ["On 12 December 2026 the official euro rate was 12,172.12 soums.", "en", "EUR"],
  ]) {
    assert.deepEqual(rateClaim(text, language, today), { code, date: "2026-12-12", amounts: [12172.12], step: 0.01, dated: true }, text);
  }
});

test("a rate that is conditional, negated, of an unclear day, lot, currency or bank is never compared by code", () => {
  for (const text of [
    usd.replace("12.12.2026", "12.12.2027"), usd.replace("12.12.2026", "31.02.2026"),
    usd.replace("12.12.2026", "12/11/2026"), usd.replace("12.12.2026", "12-dekabr"),
    usd.replace("12.12.2026", "@"), usd.replace("1 USD", "100 USD"), usd.replace("USD", "CAD"),
    usd.replace("soʻm.", "soʻm emas."), usd.replace("soʻm.", "soʻmga oshdi."),
    usd.replace("= ", "= -"), usd.replace("= ", "= −"), usd.replace("1 USD", "1 USD yoki 1 EUR"),
    "Central Bank of Russia official rate: 1 USD = 12172.12 UZS.",
  ]) for (const language of ["uz", "en"]) assert.equal(rateClaim(text, language, today), null, text);
});
