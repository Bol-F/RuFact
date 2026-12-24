import { SEARCH_TOPICS } from "#src/shared/search-topics.ts";
import { AGREED_COOKIE, AGREEMENT_VERSION, NOT_AGREED } from "#src/modules/privacy/domain/agreement.ts";

/** One description of the site's HTTP endpoints; the /api-docs page and /openapi.json both come from it. */
type Text = { uz: string; ru: string; en: string };

export interface ApiEndpoint {
  path: string;
  method: "post";
  summary: Text;
  /** What the address is for, in plain words. */
  about: Text;
  /** A shortened example of a 200 answer. */
  answer: string;
  contentType: "application/json" | "multipart/form-data";
  fields: { name: string; type: string; required: boolean; note: Text; schema: Record<string, unknown> }[];
  example: string;
  responses: { status: number; note: Text }[];
}

const locale = {
  name: "locale", type: "\"uz\" | \"ru\" | \"en\"",
  note: { uz: "Javob tili", ru: "Язык ответа", en: "Language of the answer" },
  schema: { type: "string", enum: ["uz", "ru", "en"] },
};
const topic = {
  name: "topic", type: SEARCH_TOPICS.map(name => `"${name}"`).join(" | "), required: false,
  note: { uz: "Qidiruv mavzusi, standart: general", ru: "Тема поиска, по умолчанию general", en: "Search topic, default general" },
  schema: { type: "string", enum: [...SEARCH_TOPICS], default: "general" },
};

const limited = { status: 429, note: { uz: "Juda ko‘p so‘rov: Retry-After sarlavhasida ko‘rsatilgan soniya kuting", ru: "Слишком много запросов: подождите число секунд из заголовка Retry-After", en: "Too many requests: wait the number of seconds in the Retry-After header" } };
const rejected = { status: 403, note: { uz: "Boshqa saytdan yuborilgan brauzer so‘rovi", ru: "Браузерный запрос с другого сайта", en: "Browser request from another site" } };
const wrongType = { status: 415, note: { uz: "Noto‘g‘ri Content-Type", ru: "Неверный Content-Type", en: "Wrong Content-Type" } };
const tooLarge = { status: 413, note: { uz: "So‘rov juda katta", ru: "Слишком большой запрос", en: "Request too large" } };
const unprotected = { status: 503, note: { uz: "Xizmat yoki himoya vaqtincha mavjud emas", ru: "Сервис или защита временно недоступны", en: "Service or abuse protection unavailable" } };
const notAgreed = { status: NOT_AGREED.status, note: { uz: `Maxfiylik siyosatiga rozilik yo‘q: ${AGREED_COOKIE}=${AGREEMENT_VERSION} cookie’sini yuboring`, ru: `Нет согласия с политикой конфиденциальности: отправьте cookie ${AGREED_COOKIE}=${AGREEMENT_VERSION}`, en: `No agreement to the privacy policy: send the cookie ${AGREED_COOKIE}=${AGREEMENT_VERSION}` } };
const invalid = { status: 400, note: { uz: "So‘rov maydonlari noto‘g‘ri", ru: "Неверные поля запроса", en: "Invalid request fields" } };

export const API_ENDPOINTS: ApiEndpoint[] = [
  {
    path: "/api/analyze", method: "post", contentType: "application/json",
    summary: { uz: "Matnni tekshirish", ru: "Проверка текста", en: "Check a text" },
    about: { uz: "Matn yuboring: javobda manbalar bo‘yicha tekshiruv qaytadi — topilgan da’volar, manbalarda nima deyilgani va xulosa. Tekshiruv 25 soniyagacha davom etishi mumkin.", ru: "Отправьте текст: в ответ придёт проверка по источникам — найденные утверждения, что о них пишут источники и вывод. Проверка может занять до 25 секунд.", en: "Send a text and get back a source check: the claims found, what the sources say about them, and a verdict. A check can take up to about 25 seconds." },
    answer: "{\n  \"label\": \"UNSURE\",\n  \"meta\": { \"inputLanguage\": \"en\", \"externalSourcesChecked\": true },\n  \"geminiReview\": {\n    \"status\": \"complete\",\n    \"label\": \"REAL\",\n    \"certainty\": \"medium\",\n    \"explanation\": \"The sources confirm the claim.\",\n    \"claims\": [{ \"quote\": \"Toshkent is the capital of Uzbekistan.\", \"assessment\": \"SUPPORTED\", \"explanation\": \"…\", \"evidence\": [{ \"sourceId\": \"source-1\", \"quote\": \"…\" }] }],\n    \"sources\": [{ \"id\": \"source-1\", \"title\": \"…\", \"url\": \"https://…\" }]\n  }\n}",
    fields: [
      { name: "text", type: "string", required: true, note: { uz: "1–5000 belgi", ru: "1–5000 символов", en: "1–5000 characters" }, schema: { type: "string", minLength: 1, maxLength: 5000 } },
      { ...locale, required: false },
      topic,
      { name: "useGemini", type: "boolean", required: false, note: { uz: "Manbalar bo‘yicha tekshiruv uchun true yuboring. Usiz ruscha yoki inglizcha matnning faqat uslubi baholanadi", ru: "Для проверки по источникам отправьте true. Без него у русского или английского текста оценивается только стиль", en: "Send true for the source check. Without it, only the writing style of a Russian or English text is rated" }, schema: { type: "boolean" } },
    ],
    example: "{\"text\": \"Toshkent is the capital of Uzbekistan.\", \"locale\": \"en\", \"useGemini\": true}",
    responses: [
      { status: 200, note: { uz: "Tayyor. Manbalar tekshiruvi geminiReview ichida; u bo‘lsa, yuqoridagi label UNSURE bo‘lib qoladi.", ru: "Готово. Проверка по источникам — в geminiReview; при ней label верхнего уровня остаётся UNSURE.", en: "Done. The source check is in geminiReview; when it is there, the top-level label stays UNSURE." } },
      invalid, rejected, tooLarge, wrongType, notAgreed, limited, unprotected,
    ],
  },
  {
    path: "/api/chat", method: "post", contentType: "application/json",
    summary: { uz: "RuFact’dan foydalanish bo‘yicha yordamchi (faktlarni tekshirmaydi)", ru: "Помощник по использованию RuFact (не проверяет факты)", en: "Helper for using RuFact (does not check facts)" },
    about: { uz: "Savol bering: yordamchi RuFact qanday ishlashini va nima qayerda ekanini tushuntiradi. U faktni «rost» yoki «yolg‘on» demaydi: fakt haqidagi savolga toCheck: true qaytaradi.", ru: "Задайте вопрос: помощник объяснит, как работает RuFact и где что находится. Он не говорит «правда» или «ложь»: на вопрос о факте возвращается toCheck: true.", en: "Ask a question: the helper explains how RuFact works and where things are. It never says true or false; for a question about a fact it returns toCheck: true, meaning “send this to /api/analyze”." },
    answer: "{ \"status\": \"complete\", \"text\": \"Open the model page: it explains what the verdicts mean.\", \"sources\": [], \"pages\": [\"how\"] }",
    fields: [
      { name: "messages", type: "{ role, content }[]", required: true, note: { uz: "1, 3, 5 yoki 7 ta xabar, user bilan boshlanib user bilan tugaydi", ru: "1, 3, 5 или 7 сообщений, начиная и заканчивая user", en: "1, 3, 5 or 7 messages, starting and ending with user" }, schema: { type: "array", minItems: 1, maxItems: 7, items: { type: "object", required: ["role", "content"], properties: { role: { type: "string", enum: ["user", "assistant"] }, content: { type: "string", minLength: 1, maxLength: 2000 } } } } },
      { ...locale, required: true },
    ],
    example: "{\"messages\": [{\"role\": \"user\", \"content\": \"What do the results mean?\"}], \"locale\": \"en\"}",
    responses: [
      { status: 200, note: { uz: "Tayyor. text — yordamchi javobi; pages — tegishli sahifalar; toCheck: true — savolni tekshiruvga yuboring.", ru: "Готово. text — ответ помощника; pages — подходящие страницы; toCheck: true — отправьте вопрос на проверку.", en: "Done. text is the helper’s answer, pages lists useful pages, and toCheck: true means send the question to the check." } },
      invalid, rejected, tooLarge, wrongType, notAgreed, limited, unprotected,
    ],
  },
  {
    path: "/api/extract", method: "post", contentType: "multipart/form-data",
    summary: { uz: "Fayldan matn ajratish", ru: "Извлечение текста из файла", en: "Extract text from a file" },
    about: { uz: "Hujjatni yuklang va undan matnni oling, so‘ng uni /api/analyze’ga yuborishingiz mumkin. Fayl serverda saqlanmaydi.", ru: "Загрузите документ и получите из него текст, который затем можно отправить в /api/analyze. Файл на сервере не сохраняется.", en: "Upload a document and get its text back, which you can then send to /api/analyze. The file is not stored on the server." },
    answer: "{ \"text\": \"…the text of the file…\", \"fileName\": \"article.pdf\", \"format\": \"pdf\", \"originalCharacters\": 5231, \"truncated\": true }",
    fields: [
      { name: "file", type: "file", required: true, note: { uz: "TXT, MD, CSV, JSON, PDF yoki DOCX, 3 MB gacha", ru: "TXT, MD, CSV, JSON, PDF или DOCX, до 3 МБ", en: "TXT, MD, CSV, JSON, PDF or DOCX, up to 3 MB" }, schema: { type: "string", format: "binary" } },
    ],
    example: "file=@article.pdf",
    responses: [
      { status: 200, note: { uz: "Tayyor. Ajratilgan text, fileName va format.", ru: "Готово. Извлечённый text, fileName и format.", en: "Done. The extracted text, fileName and format." } },
      invalid, rejected, tooLarge, wrongType,
      { status: 422, note: { uz: "Faylni o‘qib bo‘lmadi yoki unda matn yo‘q", ru: "Файл не читается или в нём нет текста", en: "Unreadable file or no text in it" } },
      notAgreed, limited, unprotected,
    ],
  },
];

export function curlExample(endpoint: ApiEndpoint, origin: string) {
  const call = `curl -X POST ${origin}${endpoint.path} -b "${AGREED_COOKIE}=${AGREEMENT_VERSION}"`;
  return endpoint.contentType === "application/json" ? `${call} -H "Content-Type: application/json" -d '${endpoint.example}'` : `${call} -F "${endpoint.example}"`;
}

export function openApiDocument() {
  return {
    openapi: "3.1.0",
    info: {
      title: "RuFact HTTP API",
      version: "1.0.0",
      description: "The three endpoints the RuFact website uses. No API key, rate limited, and the format may change without notice. Every call carries the cookie that says you agree to the privacy policy (https://rufact.vercel.app/privacy). Browser calls from other websites are refused. A REAL, FAKE or UNSURE label is not proof of truth; read the sources.",
    },
    servers: [{ url: "https://rufact.vercel.app" }],
    paths: Object.fromEntries(API_ENDPOINTS.map(endpoint => [endpoint.path, {
      [endpoint.method]: {
        summary: endpoint.summary.en,
        description: endpoint.about.en,
        parameters: [{ name: AGREED_COOKIE, in: "cookie", required: true, description: "Your agreement to the privacy policy: its current version.", schema: { type: "string", const: AGREEMENT_VERSION } }],
        requestBody: {
          required: true,
          content: { [endpoint.contentType]: { schema: {
            type: "object",
            required: endpoint.fields.filter(field => field.required).map(field => field.name),
            properties: Object.fromEntries(endpoint.fields.map(field => [field.name, { ...field.schema, description: field.note.en }])),
          } } },
        },
        responses: Object.fromEntries(endpoint.responses.map(response => [String(response.status), { description: response.note.en }])),
      },
    }])),
  };
}
