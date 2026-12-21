/** One description of the site's HTTP endpoints; the /api-docs page and /openapi.json both come from it. */
type Text = { uz: string; ru: string; en: string };

export interface ApiEndpoint {
  path: string;
  method: "post";
  summary: Text;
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
  name: "topic", type: "string", required: false,
  note: { uz: "Qidiruv mavzusi, standart: general", ru: "Тема поиска, по умолчанию general", en: "Search topic, default general" },
  schema: { type: "string", default: "general" },
};

const limited = { status: 429, note: { uz: "So‘rovlar limiti tugadi; Retry-After sarlavhasiga qarang", ru: "Лимит запросов; смотрите заголовок Retry-After", en: "Rate limited; see the Retry-After header" } };
const rejected = { status: 403, note: { uz: "Boshqa saytdan yuborilgan brauzer so‘rovi", ru: "Браузерный запрос с другого сайта", en: "Browser request from another site" } };
const wrongType = { status: 415, note: { uz: "Noto‘g‘ri Content-Type", ru: "Неверный Content-Type", en: "Wrong Content-Type" } };
const tooLarge = { status: 413, note: { uz: "So‘rov juda katta", ru: "Слишком большой запрос", en: "Request too large" } };
const unprotected = { status: 503, note: { uz: "Xizmat yoki himoya vaqtincha mavjud emas", ru: "Сервис или защита временно недоступны", en: "Service or abuse protection unavailable" } };
const invalid = { status: 400, note: { uz: "So‘rov maydonlari noto‘g‘ri", ru: "Неверные поля запроса", en: "Invalid request fields" } };

export const API_ENDPOINTS: ApiEndpoint[] = [
  {
    path: "/api/analyze", method: "post", contentType: "application/json",
    summary: { uz: "Matnni tekshirish", ru: "Проверка текста", en: "Check a text" },
    fields: [
      { name: "text", type: "string", required: true, note: { uz: "1–5000 belgi", ru: "1–5000 символов", en: "1–5000 characters" }, schema: { type: "string", minLength: 1, maxLength: 5000 } },
      { ...locale, required: false },
      topic,
      { name: "useGemini", type: "boolean", required: false, note: { uz: "Manbalar bo‘yicha tekshiruvni yoqish yoki o‘chirish", ru: "Включить или выключить проверку по источникам", en: "Turn the source check on or off" }, schema: { type: "boolean" } },
    ],
    example: "{\"text\": \"Toshkent is the capital of Uzbekistan.\", \"locale\": \"en\"}",
    responses: [
      { status: 200, note: { uz: "label (REAL, FAKE, UNSURE), meta va mavjud bo‘lsa manbalar tekshiruvi", ru: "label (REAL, FAKE, UNSURE), meta и, если есть, проверка по источникам", en: "label (REAL, FAKE, UNSURE), meta and, when available, the source check" } },
      invalid, rejected, tooLarge, wrongType, limited, unprotected,
    ],
  },
  {
    path: "/api/chat", method: "post", contentType: "application/json",
    summary: { uz: "RuFact’dan foydalanish bo‘yicha yordamchi (faktlarni tekshirmaydi)", ru: "Помощник по использованию RuFact (не проверяет факты)", en: "Helper for using RuFact (does not check facts)" },
    fields: [
      { name: "messages", type: "{ role, content }[]", required: true, note: { uz: "1, 3, 5 yoki 7 ta xabar, user bilan boshlanib user bilan tugaydi", ru: "1, 3, 5 или 7 сообщений, начиная и заканчивая user", en: "1, 3, 5 or 7 messages, starting and ending with user" }, schema: { type: "array", minItems: 1, maxItems: 7, items: { type: "object", required: ["role", "content"], properties: { role: { type: "string", enum: ["user", "assistant"] }, content: { type: "string", minLength: 1, maxLength: 2000 } } } } },
      { ...locale, required: true },
    ],
    example: "{\"messages\": [{\"role\": \"user\", \"content\": \"What do the results mean?\"}], \"locale\": \"en\"}",
    responses: [
      { status: 200, note: { uz: "status: complete, text, bo‘sh sources va ixtiyoriy pages; fakt haqidagi savolda toCheck: true", ru: "status: complete, text, пустой sources и, если есть, pages; на вопрос о факте toCheck: true", en: "status: complete, text, an empty sources list and optional pages; toCheck: true for a question about a fact" } },
      invalid, rejected, tooLarge, wrongType, limited, unprotected,
    ],
  },
  {
    path: "/api/extract", method: "post", contentType: "multipart/form-data",
    summary: { uz: "Fayldan matn ajratish", ru: "Извлечение текста из файла", en: "Extract text from a file" },
    fields: [
      { name: "file", type: "file", required: true, note: { uz: "TXT, MD, CSV, JSON, PDF yoki DOCX, 3 MB gacha", ru: "TXT, MD, CSV, JSON, PDF или DOCX, до 3 МБ", en: "TXT, MD, CSV, JSON, PDF or DOCX, up to 3 MB" }, schema: { type: "string", format: "binary" } },
    ],
    example: "file=@article.pdf",
    responses: [
      { status: 200, note: { uz: "Ajratilgan matn, fileName va format", ru: "Извлечённый текст, fileName и format", en: "Extracted text, fileName and format" } },
      invalid, rejected, tooLarge, wrongType,
      { status: 422, note: { uz: "Faylni o‘qib bo‘lmadi yoki unda matn yo‘q", ru: "Файл не читается или в нём нет текста", en: "Unreadable file or no text in it" } },
      limited, unprotected,
    ],
  },
];

export function curlExample(endpoint: ApiEndpoint, origin: string) {
  return endpoint.contentType === "application/json"
    ? `curl -X POST ${origin}${endpoint.path} -H "Content-Type: application/json" -d '${endpoint.example}'`
    : `curl -X POST ${origin}${endpoint.path} -F "${endpoint.example}"`;
}

export function openApiDocument() {
  return {
    openapi: "3.1.0",
    info: {
      title: "RuFact HTTP API",
      version: "1.0.0",
      description: "Endpoints used by the RuFact website. Rate limited, without API keys or a stability guarantee. A REAL, FAKE or UNSURE label is not proof of truth; read the sources.",
    },
    servers: [{ url: "https://rufact.vercel.app" }],
    paths: Object.fromEntries(API_ENDPOINTS.map(endpoint => [endpoint.path, {
      [endpoint.method]: {
        summary: endpoint.summary.en,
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
