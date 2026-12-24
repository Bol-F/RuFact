// Country words are context for a mention, never proof of a speaker or a source.
// The same key covers Uzbek Latin, Cyrillic and apostrophe variants. Russian
// genitives can qualify a head on the right, Uzbek place names normally cannot.
import { keyedWords, looseKey, strictKey } from "#src/modules/language/domain/uz-script.ts";
import type { KeyedWord } from "#src/modules/language/domain/uz-script.ts";

type Country = readonly [
  code: string, names: string, genitives: string, adjective: string, abbreviations?: string,
];

const COUNTRIES: Country[] = [
  ["UZ", "Oʻzbekiston Uzbekistan Uzbek Oʻzbek Узбекистан", "Узбекистана", "узбекск узбекистанск", "OʻzR РУз"],
  ["RU", "Rossiya Russia Russian Россия Moskva Moscow Kreml", "России Москвы", "российск русск", "РФ"],
  ["KZ", "Qozogʻiston Козогистон Kazakhstan Kazakh Казахстан Ostona Astana", "Казахстана", "казахстанск казахск", "РК"],
  ["KG", "Qirgʻiziston Киргизистон Kyrgyzstan Kyrgyz Кыргызстан Киргизия Bishkek", "Кыргызстана Киргизии", "кыргызск киргизск", "КР"],
  ["TJ", "Tojikiston Tajikistan Tajik Таджикистан Dushanbe", "Таджикистана", "таджикск", "РТ"],
  ["TM", "Turkmaniston Turkmenistan Turkmen Туркмения Туркменистан Ashxobod Ashgabat", "Туркменистана Туркмении", "туркменск"],
  ["AF", "Afgʻoniston Afghanistan Afghan Афганистан Kobul Kabul", "Афганистана", "афганск"],
  ["TR", "Turkiya Turkey Türkiye Turkish Турция Anqara Ankara", "Турции", "турецк"],
  ["CN", "Xitoy China Chinese Китай Pekin Beijing", "Китая", "китайск", "XXR KXR КНР"],
  ["US", "Amerika America American States Штаты Америка Vashington Washington", "Штатов", "американск", "AQSH AQSh АҚШ АКШ USA США"],
  ["GB", "Britaniya Britain British Kingdom England Великобритания", "Великобритании", "британск", "UK"],
  ["EU", "Yevropa Europe European Европа Евросоюз", "Европы Евросоюза", "европейск", "ЕС"],
  ["DE", "Germaniya Germany German Германия", "Германии", "германск немецк"],
  ["FR", "Fransiya France French Франция", "Франции", "французск"],
  ["JP", "Yaponiya Japan Japanese Япония", "Японии", "японск"],
  ["KR", "Koreya Korea Korean Корея", "Кореи", "корейск южнокорейск"],
  ["KP", "DPRK", "КНДР", "северокорейск", "КХДР КНДР"],
  ["IN", "Hindiston India Indian Индия", "Индии", "индийск"],
  ["PK", "Pokiston Pakistan Pakistani Пакистан", "Пакистана", "пакистанск"],
  ["IR", "Eron Iran Iranian Иран", "Ирана", "иранск"],
  ["AE", "Amirliklari Emirates Emirati Эмираты", "Эмиратов", "эмиратск", "BAA UAE ОАЭ"],
  ["SA", "Saudiya Saudi Arabia Arabistoni Аравия", "Аравии", "саудовск", "KSA"],
  ["AZ", "Ozarbayjon Azerbaijan Azerbaijani Азербайджан", "Азербайджана", "азербайджанск"],
  ["UA", "Ukraina Ukraine Ukrainian Украина", "Украины", "украинск"],
  ["BY", "Belarus Belarusian Беларусь Белоруссия", "Беларуси Белоруссии", "белорусск"],
  ["IL", "Isroil Israel Israeli Израиль", "Израиля", "израильск"],
  ["EG", "Misr Egypt Egyptian Египет", "Египта", "египетск"],
  ["IT", "Italiya Italy Italian Италия", "Италии", "итальянск"],
  ["PL", "Polsha Poland Polish Польша", "Польши", "польск"],
  ["GE", "Gruziya Georgia Georgian Грузия", "Грузии", "грузинск"],
  ["AM", "Armaniston Armenia Armenian Армения", "Армении", "армянск"],
  ["MN", "Moʻgʻuliston Mongolia Mongolian Монголия", "Монголии", "монгольск"],
  ["PS", "Falastin Palestine Palestinian Палестина", "Палестины", "палестинск"],
  ["ES", "Ispaniya Spain Spanish Испания", "Испании", "испанск"],
  ["CA", "Kanada Canada Canadian Канада", "Канады", "канадск"],
  ["AU", "Avstraliya Australia Australian Австралия", "Австралии", "австралийск"],
  ["QA", "Qatar Qatari Катар", "Катара", "катарск"],
  ["SY", "Suriya Syria Syrian Сирия", "Сирии", "сирийск"],
  ["IQ", "Iroq Iraq Iraqi Ирак", "Ирака", "иракск"],
  ["AT", "Avstriya Austria Austrian Австрия", "Австрии", "австрийск"],
  ["BR", "Braziliya Brazil Brazilian Бразилия", "Бразилии", "бразильск"],
  ["ID", "Indoneziya Indonesia Indonesian Индонезия", "Индонезии", "индонезийск"],
  ["MY", "Malayziya Malaysia Malaysian Малайзия", "Малайзии", "малайзийск"],
  ["BD", "Bangladesh Bangladeshi Бангладеш", "Бангладеш", "бангладешск"],
  ["CH", "Shveytsariya Switzerland Swiss Швейцария", "Швейцарии", "швейцарск"],
  ["NL", "Niderlandiya Netherlands Dutch Нидерланды", "Нидерландов", "нидерландск"],
  ["BE", "Belgiya Belgium Belgian Бельгия", "Бельгии", "бельгийск"],
  ["LV", "Latviya Latvia Latvian Латвия", "Латвии", "латвийск"],
  ["LT", "Litva Lithuania Lithuanian Литва", "Литвы", "литовск"],
  ["EE", "Estoniya Estonia Estonian Эстония", "Эстонии", "эстонск"],
  ["MD", "Moldova Moldovan Молдавия Молдова", "Молдавии Молдовы", "молдавск"],
];

/** The case forms of a Russian name except the first two: "в Узбекистане", "Швейцарию", "США" stays as it is. */
function russianCases(name: string): string[] {
  if (!/^\p{Script=Cyrillic}{4,}$/u.test(name)) return [];
  const stem = name.slice(0, -1);
  if (/ия$/u.test(name)) return ["и", "ю", "ей"].map(end => stem + end);
  if (/[её]я$/u.test(name)) return ["е", "ю", "ей"].map(end => stem + end);
  if (/а$/u.test(name)) return ["е", "у", "ой"].map(end => stem + end);
  if (/[иы]$/u.test(name)) return ["ам", "ами", "ах"].map(end => stem + end);
  if (/ь$/u.test(name)) return [`${stem}и`, `${stem}ью`];
  return /[бвгджзклмнпрстфхцчшщ]$/u.test(name) ? ["а", "у", "ом", "е"].map(end => name + end) : [];
}
const RUSSIAN_ADJECTIVE = ["ий", "ая", "ое", "ие", "ого", "ой", "ому", "ом", "ую", "их", "им", "ими"];

const before = new Map<string, string>();
const after = new Map<string, string>();
/** A place that qualifies nothing beside it: "в Узбекистане" says where, not whose. */
const cases = new Map<string, string>();
const codes = new Map<string, string>();
const key = (word: string) => looseKey(strictKey(word));
for (const [code, names, genitives, adjectives, abbreviations = ""] of COUNTRIES) {
  for (const word of names.split(" ")) {
    before.set(key(word), code);
    for (const form of russianCases(word)) cases.set(key(form), code);
  }
  for (const word of genitives.split(" ")) after.set(key(word), code);
  for (const stem of adjectives.split(" ")) {
    for (const suffix of RUSSIAN_ADJECTIVE) {
      before.set(key(stem + suffix), code);
    }
  }
  for (const word of [code, ...abbreviations.split(" ").filter(Boolean)]) codes.set(key(word), code);
}

const REGIONS = new Set([
  "Toshkent", "Tashkent", "Ташкент", "Samarqand", "Samarkand", "Andijon", "Andijan",
  "Qashqadaryo", "Qoraqalpogʻiston", "Fargʻona", "Fergana", "Navoiy", "Namangan", "Sirdaryo",
  "Surxondaryo", "Buxoro", "Bukhara", "Jizzax", "Xorazm", "Nukus", "Urganch", "Termiz",
  "Khorezm", "Karakalpakstan", "Jizzakh", "Kashkadarya", "Surkhandarya", "Syrdarya", "Navoi", "Urgench", "Termez", "Khiva", "Xiva", "Kokand", "Qoʻqon",
  ...[
    "Ташкент", "Самарканд", "Андижан", "Наманган", "Каракалпакстан", "Хорезм", "Джизак", "Коканд", "Нукус", "Ургенч", "Термез",
    "Фергана", "Бухара", "Хива", "Кашкадарья", "Сурхандарья", "Сырдарья",
  ].flatMap(name => [name, ...(/а$/u.test(name) ? [`${name.slice(0, -1)}ы`] : []), ...russianCases(name)]), "Навои", "Кашкадарьи", "Сурхандарьи", "Сырдарьи",
  ...["ташкентск", "самаркандск", "андижанск", "наманганск", "каракалпакск", "хорезмск", "джизакск", "ферганск", "бухарск", "навоийск", "кашкадарьинск", "сурхандарьинск", "сырдарьинск"]
    .flatMap(stem => RUSSIAN_ADJECTIVE.map(end => stem + end)),
].map(key));

export interface CountryHint {
  readonly code: string;
  readonly pre: boolean;
  readonly post: boolean;
}

/** Distinguish a modifier from a destination, e.g. Oʻzbekiston vs Oʻzbekistonga. */
export function countryHint(word: KeyedWord): CountryHint | null {
  if (word.loose.length > 40) return null;
  const base = word.loose.replace(/(?:ning|dagi|dan|ni|ga|da)$/u, "");
  const root = word.strict.endsWith("ʼs") ? word.loose.slice(0, -1) : word.loose;
  const shorthand = codes.get(root) ?? codes.get(base);
  if (shorthand && (/^\p{Lu}{2}/u.test(word.text) || /^(?:O[ʻʼ‘’']zR|Руз|ЎзР)$/u.test(word.text))) {
    return { code: shorthand, pre: true, post: true };
  }
  const genitive = after.get(root);
  if (genitive) return { code: genitive, pre: before.has(root), post: true };
  const direct = before.get(root);
  if (direct) return { code: direct, pre: true, post: false };
  const place = before.get(base);
  if (place) return { code: place, pre: word.loose.endsWith("ning"), post: false };
  const inCase = word.cyrillic ? cases.get(root) : undefined;
  if (inCase) return { code: inCase, pre: false, post: false };
  if (REGIONS.has(root) || REGIONS.has(base) || word.text === "UZS") {
    return { code: "UZ", pre: false, post: false };
  }
  return null;
}

/** The countries a text names. A region or city of Uzbekistan counts as Uzbekistan. */
export function placesIn(text: string): Set<string> {
  return new Set(keyedWords(text).flatMap(word => countryHint(word)?.code ?? []));
}
