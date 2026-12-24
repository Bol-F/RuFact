// The words of a post that state nothing, language by language: calls to share, greetings and ordinary hashtags. The
// judge is told the rule in the prompt (FILLER_RULE) and the code applies it with these lists (claim-text.ts). The
// search leaves out the same greetings. The browser loads this file too, so it imports nothing but a type.
//
// A list holds only what can never be a statement. Anything else that stands outside the claims counts as unchecked.
import type { Lang } from "../uz-script.ts";

export interface FillerWords {
  /** Calls to share and urgency labels. */
  readonly labels: readonly string[];
  readonly greetings: readonly string[];
  /** "Dear", in front of a word for the readers. */
  readonly honorifics: readonly string[];
  /** Whom a post greets. No name, office or place: "Hello, winners!" says that somebody won. */
  readonly readers: readonly string[];
  /** Tags that only say "news". */
  readonly newsTags: readonly string[];
  /** Tags that name a section of a newspaper. A place, a person, a thing or an event is not one. Written without _ and -. */
  readonly topicTags: readonly string[];
  /** Words after which a sentence goes on, so a tag behind one is a word of the sentence: "spending on #education". */
  readonly linking: readonly string[];
  /** Endings of a noun: the tag #Toshkent repeats "Toshkentda". An ending that changes the meaning ("-siz") is not one. */
  readonly endings: readonly string[];
  /**
   * The country and its regions. At the start of a sentence every word has a capital letter, so only a listed place is
   * known to be a name there: "Toshkentda metro ochildi #Toshkent".
   */
  readonly places: readonly string[];
  /**
   * How a claim denies something or calls it a rumour, in lower case with a straight apostrophe. Never complete, so it is
   * only the second layer: the first is that no ordinary word of a claim is forgiven as a tag.
   */
  readonly denials: readonly RegExp[];
}

const UZBEK: FillerWords = {
  labels: [
    "shoshilinch xabar", "shoshilinch", "tezkor xabar", "tezkor", "diqqat", "muhim xabar", "muhim",
    "buni hammaga yuboring", "hammaga yuboring", "hammaga tarqating", "tezda tarqating", "tarqating",
    "do'stlaringizga ulashing", "ulashing", "kanalimizga obuna bo'ling", "kanalga obuna bo'ling", "obuna bo'ling",
    "шошилинч хабар", "шошилинч", "тезкор хабар", "тезкор", "диққат", "муҳим хабар", "муҳим",
    "буни ҳаммага юборинг", "ҳаммага юборинг", "ҳаммага тарқатинг", "тезда тарқатинг", "тарқатинг",
    "дўстларингизга улашинг", "улашинг", "каналимизга обуна бўлинг", "каналга обуна бўлинг", "обуна бўлинг",
  ],
  greetings: [
    "assalomu alaykum va rahmatullohi va barakotuh", "assalomu alaykum va rahmatulloh", "assalomu alaykum", "assalom alaykum",
    "assalomualaykum", "assalomalaykum", "assalomu aleykum", "salom", "barchaga salom", "hammaga salom",
    "xayrli kun", "xayrli tong", "xayrli kech", "xayrli oqshom",
    "ассалому алайкум ва раҳматуллоҳи ва баракотуҳ", "ассалому алайкум ва раҳматуллоҳ", "ассалому алайкум", "ассалом алайкум",
    "ассаломуалайкум", "ассаломалайкум", "ассалому алейкум", "салом", "барчага салом", "ҳаммага салом",
    "хайрли кун", "хайрли тонг", "хайрли кеч", "хайрли оқшом",
  ],
  honorifics: ["hurmatli", "aziz", "qadrli", "ҳурматли", "азиз", "қадрли"],
  readers: [
    "obunachilar", "obunachilarimiz", "do'stlar", "do'stlarim", "azizlar", "vatandoshlar", "yurtdoshlar", "o'quvchilar", "kanal a'zolari",
    "guruh a'zolari", "hammaga", "barchaga",
    "обуначилар", "обуначиларимиз", "дўстлар", "дўстларим", "азизлар", "ватандошлар", "юртдошлар", "ўқувчилар", "канал аъзолари",
    "гуруҳ аъзолари", "ҳаммага", "барчага",
  ],
  newsTags: ["tezkor", "shoshilinch", "muhim", "yangiliklar", "yangilik", "xabar", "тезкор", "шошилинч", "муҳим", "янгиликлар", "янгилик", "хабар"],
  topicTags: [
    "jamiyat", "siyosat", "iqtisodiyot", "moliya", "biznes", "dunyo", "jahon", "sport", "madaniyat", "ta'lim", "talim", "tibbiyot",
    "salomatlik", "fan", "ilmfan", "tarix", "texnologiya", "texnologiyalar", "obhavo",
    "жамият", "сиёсат", "иқтисодиёт", "молия", "бизнес", "дунё", "жаҳон", "спорт", "маданият", "таълим", "тиббиёт",
    "саломатлик", "фан", "илмфан", "тарих", "технология", "технологиялар", "обҳаво",
  ],
  linking: ["va", "hamda", "yoki", "bu", "shu", "ushbu", "eng", "yangi", "ва", "ҳамда", "ёки", "бу", "шу", "ушбу", "энг", "янги"],
  endings: [
    "lar", "i", "si", "ni", "ning", "ga", "ka", "qa", "da", "dan", "dagi",
    "лар", "и", "си", "ни", "нинг", "га", "ка", "қа", "да", "дан", "даги",
  ],
  places: [
    "o'zbekiston", "toshkent", "samarqand", "buxoro", "andijon", "farg'ona", "namangan", "navoiy", "qashqadaryo", "surxondaryo",
    "sirdaryo", "jizzax", "xorazm", "qoraqalpog'iston",
    "ўзбекистон", "тошкент", "самарқанд", "бухоро", "андижон", "фарғона", "наманган", "навоий", "қашқадарё", "сурхондарё",
    "сирдарё", "жиззах", "хоразм", "қорақалпоғистон",
  ],
  denials: [
    /emas\p{L}*|yo'q\p{L}*|yolg'on\p{L}*|soxta\p{L}*|uydirma\p{L}*|noto'g'ri\p{L}*|asossiz\p{L}*|rad et\p{L}*|inkor\p{L}*|mish-mish\p{L}*/u,
    /эмас\p{L}*|йўқ\p{L}*|ёлғон\p{L}*|сохта\p{L}*|уйдирма\p{L}*|нотўғри\p{L}*|асоссиз\p{L}*|рад эт\p{L}*|инкор\p{L}*|миш-миш\p{L}*/u,
    // "olinmadi", "olinmagan", "olinmaydi", "olinmayapti", "olinmas".
    /\p{L}{2,}ma(?:di|gan\p{L}*|ydi|yapti|s)(?:lar)?/u,
    /\p{L}{2,}ма(?:ди|ган\p{L}*|йди|япти|с)(?:лар)?/u,
  ],
};

const RUSSIAN: FillerWords = {
  labels: [
    "срочная новость", "срочно", "внимание", "важно", "молния", "перешлите всем", "отправьте всем", "расскажите всем",
    "поделитесь с друзьями", "поделитесь", "максимальный репост", "репост",
    "подписывайтесь на наш канал", "подписывайтесь на канал", "подписывайтесь",
  ],
  greetings: ["здравствуйте", "всем привет", "привет", "приветствую", "добрый день", "добрый вечер", "доброе утро", "доброго времени суток"],
  honorifics: ["уважаемые", "дорогие"],
  readers: ["подписчики", "друзья", "читатели", "коллеги", "земляки", "соотечественники", "участники группы", "все", "всем", "всех"],
  newsTags: ["новости", "новость", "срочно", "важно"],
  topicTags: [
    "общество", "политика", "экономика", "финансы", "бизнес", "вмире", "спорт", "культура", "образование", "медицина",
    "здоровье", "наука", "история", "технологии", "погода", "главное", "новостидня",
  ],
  linking: [
    "и", "а", "но", "или", "что", "как", "в", "во", "на", "с", "со", "к", "ко", "по", "о", "об", "от", "до", "из", "за", "у",
    "для", "про", "под", "над", "при", "через", "между", "без", "это", "новый", "новая", "новое", "новые",
  ],
  endings: ["а", "я", "ы", "и", "о", "е", "у", "ю", "ь", "й", "ой", "ей", "ом", "ем", "ам", "ям", "ами", "ями", "ах", "ях", "ов", "ев"],
  places: [
    "узбекистан", "ташкент", "самарканд", "бухара", "андижан", "фергана", "наманган", "навои", "кашкадарья", "сурхандарья",
    "сырдарья", "джизак", "хорезм", "каракалпакстан",
  ],
  denials: [/не|нет|ни|нельзя|без|якобы|ложь|ложн\p{L}*|фейк\p{L}*|неправд\p{L}*|недостоверн\p{L}*|опров\p{L}*|отрица\p{L}*|отверг\p{L}*|слух(?:и|ов|ам|ах|ами)?/u],
};

const ENGLISH: FillerWords = {
  labels: [
    "breaking news", "breaking", "urgent", "attention", "important", "please share", "share this with everyone",
    "share with everyone", "share this", "share", "send this to everyone", "forward this to everyone",
    "subscribe to our channel", "subscribe", "follow us",
  ],
  greetings: ["hello", "hi", "hey", "greetings", "good day", "good morning", "good afternoon", "good evening"],
  honorifics: ["dear"],
  readers: ["subscribers", "followers", "readers", "friends", "colleagues", "everyone", "everybody", "all"],
  newsTags: ["breaking", "news"],
  topicTags: [
    "society", "politics", "economy", "finance", "business", "world", "sport", "sports", "culture", "education", "health", "science",
    "history", "tech", "technology", "weather", "breakingnews",
  ],
  linking: [
    "and", "or", "but", "that", "as", "a", "an", "the", "of", "in", "on", "at", "to", "by", "for", "from", "with", "without", "about",
    "into", "over", "under", "between", "is", "are", "was", "were", "new",
  ],
  endings: ["s", "es", "'s"],
  places: [
    "uzbekistan", "tashkent", "samarkand", "bukhara", "andijan", "fergana", "namangan", "navoi", "kashkadarya", "surkhandarya",
    "syrdarya", "jizzakh", "khorezm", "karakalpakstan",
  ],
  denials: [/not?|never|nor|none|without|cannot|\p{L}+n't|false\p{L}*|fake\p{L}*|untrue|hoax\p{L}*|den(?:y|ies|ied|ying)|debunk\p{L}*|refut\p{L}*|dismiss\p{L}*|reject\p{L}*|wrong\p{L}*|rumou?r\p{L}*/u],
};

export const FILLER_WORDS: Readonly<Record<Lang, FillerWords>> = { uz: UZBEK, ru: RUSSIAN, en: ENGLISH };

/** One kind of word in every language at once: a post in one language often carries the tags or the greeting of another. */
export const fillerWords = <Kind extends keyof FillerWords>(kind: Kind): FillerWords[Kind][number][] =>
  Object.values(FILLER_WORDS).flatMap(words => [...words[kind]]);

/** The source of a pattern that matches any of the phrases, the longest first, with any apostrophe and any spaces. */
export const anyOf = (phrases: readonly string[]) => [...new Set(phrases)].sort((a, b) => b.length - a.length)
  .map(phrase => phrase.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&").replace(/'/gu, "['’‘ʻʼ`´]").replace(/ /gu, "\\s+")).join("|");
