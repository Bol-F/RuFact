import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import type { ChatMessage, ChatReply } from "../domain/chat.ts";
import { evaluateArithmeticClaim } from "#src/modules/verification/domain/arithmetic.ts";
import { chatGuide } from "../copy/chat-guide.ts";

/** Where the person is reading: the bot explains commands, the website has pages and buttons. */
export type ChatSurface = "web" | "telegram";
type CompleteReply = Extract<ChatReply, { status: "complete" }>;

const patterns = {
  identity: /^(?:who are you|what are you|кто ты|кто вы|ты кто|sen kimsan|siz kimsiz|kimsan|сен кимсан|сиз кимсиз|кимсан)$/u,
  greeting: /^(?:hi|hello|hey|привет|здравствуй(?:те)?|salom|assalomu alaykum|салом|ассалому алайкум)$/u,
  thanks: /^(?:thanks|thank you|спасибо|rahmat|рахмат|раҳмат)$/u,
  help: /^(?:what can you do|how can you help(?: me)?|что ты умеешь|что вы умеете|как ты можешь помочь|nima qila olasan|nima qila olasiz|нима қила оласан|нима қила оласиз)$/u,
};
const copy = {
  en: {
    identity: "I’m the RuFact helper. I explain how RuFact works and where to find things. I don’t check facts myself: the text check does that.",
    greeting: "Hello! Ask me how to check a text, what a result means or where to find something.",
    thanks: "You’re welcome! Ask again whenever you need help.",
    help: "I can explain how to check a text, what the results mean, how the Telegram bot works, and where the settings, history and limits are. To find out whether something is true, use the text check.",
    claim: "I can’t say whether this is true or false: I only help with using RuFact. The text check compares it with sources.",
    claimWeb: "Press the button below and your text will be waiting there.", claimPaste: "Open the check page and paste the whole claim there.", claimQuestion: "Write it as a statement, not as a question: the check compares statements.", claimBot: "Send /check and then your text, or forward the message to me.",
    other: "I can only help with using RuFact: checking a text, results, the bot, settings, history and limits.",
  },
  ru: {
    identity: "Я помощник RuFact. Объясняю, как работает RuFact и где что находится. Сам факты не проверяю: это делает проверка текста.",
    greeting: "Привет! Спросите, как проверить текст, что означает результат или где что находится.",
    thanks: "Пожалуйста! Если понадобится помощь, спрашивайте.",
    help: "Могу объяснить, как проверить текст, что означают результаты, как работает Telegram-бот и где находятся настройки, история и лимиты. Чтобы узнать, правда ли что-то, используйте проверку текста.",
    claim: "Я не могу сказать, правда это или нет: я помогаю только с использованием RuFact. С источниками текст сравнивает проверка.",
    claimWeb: "Нажмите кнопку ниже, ваш текст уже будет там.", claimPaste: "Откройте страницу проверки и вставьте туда утверждение целиком.", claimQuestion: "Запишите его как утверждение, а не как вопрос: проверка сравнивает утверждения.", claimBot: "Отправьте /check и затем свой текст или перешлите мне сообщение.",
    other: "Я помогаю только с использованием RuFact: проверка текста, результаты, бот, настройки, история и лимиты.",
  },
  uz: {
    identity: "Men RuFact yordamchisiman. RuFact qanday ishlashini va nima qayerda ekanini tushuntiraman. Faktlarni o‘zim tekshirmayman: buni matn tekshiruvi qiladi.",
    greeting: "Salom! Matnni qanday tekshirish, natija nimani anglatishi yoki nima qayerda ekanini so‘rang.",
    thanks: "Arzimaydi! Yordam kerak bo‘lsa, yana so‘rang.",
    help: "Matnni qanday tekshirish, natijalar nimani anglatishi, Telegram bot qanday ishlashi, sozlamalar, tarix va limitlar qayerda ekanini tushuntira olaman. Biror narsa rostmi yoki yo‘qmi, bilish uchun matn tekshiruvidan foydalaning.",
    claim: "Bu rost yoki yolg‘on ekanini ayta olmayman: men faqat RuFact’dan foydalanishda yordam beraman. Matnni manbalar bilan tekshiruv solishtiradi.",
    claimWeb: "Quyidagi tugmani bosing, matningiz o‘sha yerda tayyor turadi.", claimPaste: "Tekshirish sahifasini oching va da’voni to‘liq joylang.", claimQuestion: "Uni savol emas, da’vo shaklida yozing: tekshiruv da’volarni solishtiradi.", claimBot: "/check yuboring, keyin matningizni yozing yoki xabarni menga forward qiling.",
    other: "Men faqat RuFact’dan foydalanishda yordam beraman: matnni tekshirish, natijalar, bot, sozlamalar, tarix va limitlar.",
  },
  uzCyrl: {
    identity: "Мен RuFact ёрдамчисиман. RuFact қандай ишлашини ва нима қаерда эканини тушунтираман. Фактларни ўзим текширмайман: буни матн текшируви қилади.",
    greeting: "Салом! Матнни қандай текшириш, натижа нимани англатиши ёки нима қаерда эканини сўранг.",
    thanks: "Арзимайди! Ёрдам керак бўлса, яна сўранг.",
    help: "Матнни қандай текшириш, натижалар нимани англатиши, Telegram бот қандай ишлаши, созламалар, тарих ва лимитлар қаерда эканини тушунтира оламан. Бирор нарса ростми ёки йўқми, билиш учун матн текширувидан фойдаланинг.",
    claim: "Бу рост ёки ёлғон эканини айта олмайман: мен фақат RuFact’дан фойдаланишда ёрдам бераман. Матнни манбалар билан текширув солиштиради.",
    claimWeb: "Қуйидаги тугмани босинг, матнингиз ўша ерда тайёр туради.", claimPaste: "Текшириш саҳифасини очинг ва даъвони тўлиқ жойланг.", claimQuestion: "Уни савол эмас, даъво шаклида ёзинг: текширув даъволарни солиштиради.", claimBot: "/check юборинг, кейин матнингизни ёзинг ёки хабарни менга forward қилинг.",
    other: "Мен фақат RuFact’дан фойдаланишда ёрдам бераман: матнни текшириш, натижалар, бот, созламалар, тарих ва лимитлар.",
  },
};
export const isCyrillic = (text: string) => /[\u0400-\u04ff]/u.test(text);
const wording = (locale: AppLocale, text: string) => copy[locale === "uz" && isCyrillic(text) ? "uzCyrl" : locale];

/** A follow-up such as "So is it true?" means nothing alone, so it is not carried to the check. */
const FOLLOW_UP_ALONE_LENGTH = 40;

/** The fixed answer to a question about a fact. The chat never judges one, so no model writes this text. */
export function claimReply(locale: AppLocale, text: string, surface: ChatSurface = "web", followUp = false): CompleteReply {
  const words = wording(locale, text);
  const carried = !followUp || text.trim().length >= FOLLOW_UP_ALONE_LENGTH || Boolean(evaluateArithmeticClaim(text));
  const step = surface === "telegram" ? words.claimBot : carried ? words.claimWeb : words.claimPaste;
  const lines = [words.claim, /[?？]\s*$/u.test(text) ? `${step} ${words.claimQuestion}` : step];
  return { status: "complete", text: lines.join("\n\n"), sources: [], ...(surface === "telegram" ? {} : { pages: ["check"], ...(carried ? { toCheck: true } : {}) }) };
}

export function offTopicReply(locale: AppLocale, text: string): CompleteReply {
  return { status: "complete", text: wording(locale, text).other, sources: [] };
}

const plain = (text: string) => text.trim().toLowerCase().replace(/[‘’ʻʼ`´]/gu, "'").replace(/[?!.,…]+$/u, "").trim();

// Match only complete messages, never a greeting followed by something else. These answers use no provider quota.
export function localChatReply(messages: ChatMessage[], locale: AppLocale, surface: ChatSurface = "web"): CompleteReply | null {
  const latest = messages.at(-1);
  if (latest?.role !== "user") return null;
  // An equation is a claim too: the text check calculates it exactly.
  if (evaluateArithmeticClaim(latest.content)) return claimReply(locale, latest.content, surface);
  const text = plain(latest.content);
  for (const [kind, pattern] of Object.entries(patterns)) {
    if (pattern.test(text)) return { status: "complete", text: wording(locale, text)[kind as keyof typeof patterns], sources: [] };
  }
  const entry = chatGuide(locale, surface).find(item => plain(item.question) === text);
  return entry ? { status: "complete", text: entry.answer, sources: [], ...(entry.pages.length ? { pages: [...entry.pages] } : {}) } : null;
}
