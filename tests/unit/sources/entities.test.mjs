import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createAliasMatcher, findRegistryAliases as find, getRegistryEntry } from "#src/modules/sources/domain/registry/index.ts";

function only(text, options) {
  const matches = find(text, options);
  assert.equal(matches.length, 1, text);
  const [match] = matches;
  assert.equal(text.slice(match.start, match.end), match.text, text);
  return match;
}

// Synthetic challenge examples from the F0 review, plus mixed-country and mixed-script variants.
test("foreign names never grant Uzbek attribution, even with UZ document context", () => {
  const examples = [
    ["TR", "Turkiya Markaziy banki stavkani oshirdi"],
    ["KZ", "Qozogʻiston Markaziy banki stavkani oshirdi"],
    ["US", "AQSH prezidenti yangi qonun imzoladi"],
    ["KG", "Qirgʻiziston prezidenti nutq soʻzladi"],
    ["RU", "ЦБ России изменил ключевую ставку"],
    ["KZ", "Qozogʻiston Sogʻliqni saqlash vazirligi bayonot berdi"],
    ["RU", "Rossiya Markaziy banki"],
    ["RU", "Rossiya Tashqi ishlar vazirligi"],
    ["TR", "Turkiya prezidenti Erdoʻgʻan"],
    ["RU", "Президент России подписал закон"],
    ["KZ", "Министерство здравоохранения Казахстана"],
    ["RU", "Минздрав России"],
    ["TR", "Туркия Марказий банки"],
    ["KZ", "Қозоғистон Соғлиқни сақлаш вазирлиги"],
    ["KZ", "Qozoğiston Soğliqni saqlaş vazirligi"],
    ["KZ", "Kazakhstan’s Ministry of Health"],
    ["RU", "The Central Bank of Russia"],
    ["RU", "российский Центробанк"],
    ["US", "The US President"],
    ["US", "AQSH prezidenti Oʻzbekistonga keladi"],
    ["RU", "ЦБ РФ"],
    ["CN", "МИД КНР сделал заявление"],
    ["TR", "Turkiyaning SSVsi xabar berdi"],
    ["AF", "Kobul hukumati Termiz orqali yuk tashishni kengaytirdi"],
  ];
  for (const [country, text] of examples) {
    const mention = only(text, { jurisdiction: "UZ" });
    assert.equal(mention.relation, "foreign", text);
    assert.equal(mention.jurisdiction, country, text);
    assert.equal(mention.resolvesAttribution, false, text);
    assert.equal(mention.registryId, null, text);
    assert.deepEqual(mention.candidates, [], text);
  }
});

test("a qualifier belongs to its own mention, including adjacent heads and right-side genitives", () => {
  for (const [text, expected] of [
    ["📢 Oʻzbekiston Prezidenti Turkiya Prezidentini qabul qildi.", [["UZ", "uz.president"], ["TR", null]]],
    ["ЦБ Узбекистана и ЦБ России подписали меморандум.", [["UZ", "uz.cbu"], ["RU", null]]],
    ["Ўзбекистон Марказий банки ва Россия Марказий банки учрашди.", [["UZ", "uz.cbu"], ["RU", null]]],
    ["The Central Bank of Russia and Uzbekistan's Central Bank", [["RU", null], ["UZ", "uz.cbu"]]],
    ["Oʻzbekiston IIV va Qozogʻiston IIV hamkorlik toʻgʻrisida kelishdi.", [["UZ", "uz.iiv"], ["KZ", null]]],
  ]) {
    const found = find(text);
    assert.deepEqual(found.map(m => [m.jurisdiction, m.resolvesAttribution ? m.registryId : null]), expected, text);
    for (const m of found) assert.equal(text.slice(m.start, m.end), m.text);
  }
});

test("explicit domestic mention or trusted context is required for generic institutions", () => {
  for (const text of ["Markaziy bank", "ЦБ", "Sogʻliqni saqlash vazirligi", "Cabinet of Ministers", "prezident"]) {
    const bare = only(text);
    assert.equal(bare.ambiguous, true, text);
    assert.equal(bare.jurisdiction, null);
    assert.equal(bare.resolvesAttribution, false);
    assert.equal(only(text, { jurisdiction: "UZ" }).resolvesAttribution, true, text);
  }
  for (const text of ["Oʻzbekiston Markaziy banki", "Ўзбекистон Марказий банки", "Центральный банк Узбекистана",
    "Минздрав Узбекистана", "Президент Узбекистана", "Toshkent shahar hokimligi", "Oʻzbekiston. Markaziy bank"]) {
    assert.equal(only(text).resolvesAttribution, true, text);
  }
  assert.equal(only("Солик кумитаси", { jurisdiction: "UZ" }).resolvesAttribution, false);
  assert.equal(only("Nomaʼlum Markaziy banki Toshkentga keldi").resolvesAttribution, false);
  assert.equal(only("Markaziy bank Turkiyada anjuman oʻtkazdi", { jurisdiction: "UZ" }).resolvesAttribution, false);
});

test("spokespeople, sub-bodies, named people and non-state titles never speak as the parent institution", () => {
  for (const [role, text] of [
    ["spokespersonOf", "Prezident matbuot kotibi bayonot berdi"],
    ["spokespersonOf", "Президент матбуот котиби баёнот берди"],
    ["spokespersonOf", "Пресс-секретарь президента Узбекистана сказал"],
    ["spokespersonOf", "Press secretary of the Uzbek President"],
    ["subBodyOf", "Prezident Administratsiyasi xabar berdi"],
    ["subBodyOf", "JSSTning Oʻzbekistondagi vakolatxonasi"],
    ["person", "Markaziy bank raisi bayonot berdi"],
    ["person", "Bosh vazir farmoyish berdi"],
    ["person", "Sh. Mirziyoyev farmon imzoladi"],
    ["person", "Mirziyoyevning farmoni"],
    ["person", "Указ Мирзиёева"],
    ["person", "Prezident Shavkat Mirziyoyev"],
  ]) {
    const m = only(text, { jurisdiction: "UZ" });
    assert.equal(m.relation, role, text);
    assert.equal(m.resolvesAttribution, false, text);
  }
  for (const text of ["Bank prezidenti", "Futbol federatsiyasi prezidenti", "Company president", "Saida Mirziyoyeva"]) {
    assert.deepEqual(find(text, { jurisdiction: "UZ" }), [], text);
  }
});

test("registration-bound acronyms accept Uzbek cases without loose-key collisions", () => {
  for (const [id, aliases] of [
    ["uz.ssv", ["SSV", "ССВ", "SSVga", "SSV'ga", "SSV-ga", "ССВнинг", "Минздрава"]],
    ["uz.cbu", ["ЦБнинг", "MB", "ЦБ-дан"]],
    ["uz.gov", ["VM", "ВМ", "VMning", "VMga", "VM’ga"]],
    ["uz.mfa", ["МИДа", "МИДу", "TIVning"]],
    ["uz.railway", ["UTY", "ЎТЙ", "UTYning"]],
    ["uz.stat", ["Stat.uz"]],
    ["intl.un", ["UN", "UNning"]],
    ["intl.who", ["JSST", "ЖССТнинг"]],
    ["intl.imf", ["XVF"]],
  ]) {
    for (const alias of aliases) {
      const m = only(alias);
      assert.equal(m.text, alias);
      assert.equal(m.registryId, id, alias);
    }
  }
  assert.equal(only("SSVga koʻra yangi markaz ochildi").resolvesAttribution, true);
  assert.equal(only("MB", { jurisdiction: "UZ" }).resolvesAttribution, false);
  assert.equal(only("Oʻzbekiston MB").resolvesAttribution, true);
  for (const text of ["512 MB", "10 MBdan", "15:00 по МСК", "СБнинг", "СИК", "ssv", "vmga", "un", "МИДxyz", "WHO WILL WIN?"]) {
    assert.deepEqual(find(text), [], text);
  }
});

test("draft historical names never attribute claims to a present-day legal successor", () => {
  for (const [text, id] of [
    ["Statistika agentligi", "uz.stat"], ["DSQ", "uz.soliq"], ["ДСҚ", "uz.soliq"],
    ["ГНК", "uz.soliq"], ["Минфин", "uz.imv"], ["Минфина", "uz.imv"],
  ]) {
    const old = only(text, { jurisdiction: "UZ", asOf: "2024-02-10" });
    assert.deepEqual(old.candidates, [id], text);
    assert.equal(old.registryId, null);
    assert.equal(old.relation, "former");
    assert.equal(old.resolvesAttribution, false);
  }
  const current = getRegistryEntry("uz.stat");
  const earlier = {
    ...current, id: "test.statistics", aliasKeys: [], keyboardAliasKeys: [],
    validFrom: "2023-01-01", validTo: "2025-02-23", successors: [current.id],
    review: { status: "reviewed", reviewers: ["Reviewer A", "Reviewer B"],
      evidence: [{ url: "https://example.org/reorganization", retrievedAt: "2025-02-23", note: "synthetic" }],
      reviewedAt: "2025-02-24", expiresAt: "2026-02-24" },
  };
  const lookup = createAliasMatcher([{ ...current, predecessors: [earlier.id] }, earlier]);
  function match(asOf, reviewDate = "2025-02-24") {
    return lookup("Oʻzbekiston Statistika agentligi", { asOf, reviewDate })[0];
  }
  assert.equal(match("2024-04-04").registryId, earlier.id);
  assert.equal(match("2024-04-04").resolvesAttribution, true);
  assert.equal(match("2024-04-04", "2026-02-24").resolvesAttribution, false);
  for (const date of [undefined, "2022-12-31", "2025-02-24", "2024-02-31"]) {
    assert.equal(match(date).resolvesAttribution, false);
  }
});
