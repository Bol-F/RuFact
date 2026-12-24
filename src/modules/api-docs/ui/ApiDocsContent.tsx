"use client";

import { Download } from "lucide-react";
import Link from "next/link";
import { AGREED_COOKIE, AGREEMENT_VERSION } from "#src/modules/privacy/domain/agreement.ts";
import { API_ENDPOINTS, curlExample } from "../domain/api-docs.ts";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

const copy = {
  uz: {
    title: "RuFact API",
    intro: "Sayt o‘zi ishlatadigan uchta HTTP manzil. Ularni o‘z skript va dasturlaringizdan ham chaqirish mumkin. API kaliti kerak emas, lekin har bir manzil bir daqiqaga va bir kunga cheklangan (manbalar tekshiruvining butun sayt uchun ham kunlik limiti bor) va format ogohlantirishsiz o‘zgarishi mumkin. Boshqa saytlardagi sahifalar brauzerdan bu manzillarga so‘rov yubora olmaydi.",
    agree: `Har bir so‘rov ${AGREED_COOKIE}=${AGREEMENT_VERSION} cookie’si bilan yuboriladi. Shu bilan siz maxfiylik siyosatiga rozilik bildirasiz.`, policy: "Siyosatni o‘qish",
    spec: "OpenAPI faylini ochish", field: "Maydon", type: "Turi", note: "Izoh", required: "majburiy", optional: "ixtiyoriy", example: "So‘rov namunasi", responses: "Javob kodlari", answer: "Javob namunasi (qisqartirilgan)",
    warning: "REAL, FAKE yoki UNSURE belgisi haqiqat isboti emas. Manbalarni o‘qing.",
    readTitle: "Javobni qanday o‘qish kerak",
    read: [
      "geminiReview.label — manbalar bo‘yicha xulosa: REAL (manbalar da’voni tasdiqlaydi), FAKE (da’vo manbalarga zid) yoki UNSURE (dalil yetarli emas; bu yolg‘onlik isboti emas).",
      "geminiReview bo‘lsa, yuqoridagi label doim UNSURE. useGemini: true yuborilmasa, u ruscha yoki inglizcha matnning faqat uslubini baholaydi. Uni fakt xulosasi sifatida ishlatmang. Tenglik bundan mustasno: uning javobi calculation ichida.",
      "geminiReview.status «unavailable» bo‘lsa, manbalarni tekshirib bo‘lmadi (limit, vaqt tugashi yoki natija yo‘q). Bu xulosa emas.",
      "Har bir iqtibos qidiruv topgan sahifadan yoki rasmiy jadvaldan olingan: ishonishdan oldin sources ichidagi havolani oching.",
    ],
  },
  ru: {
    title: "API RuFact",
    intro: "Три HTTP-адреса, которыми пользуется сам сайт. Их можно вызывать и из своих скриптов и программ. API-ключ не нужен, но у каждого адреса есть лимит на минуту и на день (у проверки по источникам ещё и дневной лимит на весь сайт), а формат может измениться без предупреждения. Страницы чужих сайтов не могут вызывать эти адреса из браузера.",
    agree: `Каждый запрос отправляется с cookie ${AGREED_COOKIE}=${AGREEMENT_VERSION}. Этим вы соглашаетесь с политикой конфиденциальности.`, policy: "Прочитать политику",
    spec: "Открыть файл OpenAPI", field: "Поле", type: "Тип", note: "Описание", required: "обязательное", optional: "необязательное", example: "Пример запроса", responses: "Коды ответов", answer: "Пример ответа (сокращён)",
    warning: "Метка REAL, FAKE или UNSURE не доказывает истину. Читайте источники.",
    readTitle: "Как читать ответ",
    read: [
      "geminiReview.label — вывод по источникам: REAL (источники подтверждают утверждения), FAKE (утверждение противоречит источникам) или UNSURE (данных недостаточно; это не доказательство ложности).",
      "Когда есть geminiReview, label верхнего уровня всегда UNSURE. Без useGemini: true он оценивает только стиль русского или английского текста. Не используйте его как вывод о фактах. Исключение — равенства: ответ на них лежит в calculation.",
      "Если geminiReview.status равен «unavailable», источники проверить не удалось (лимит, время или нет результатов). Это не вывод.",
      "Каждая цитата взята со страницы, которую нашёл поиск, или из официальной таблицы: перед тем как положиться на неё, откройте ссылку из sources.",
    ],
  },
  en: {
    title: "RuFact API",
    intro: "The three HTTP addresses the RuFact website itself uses. You can call them from your own scripts and programs too. No API key is needed, but every address has a limit per minute and per day (source checks also have a daily cap for the whole site) and the format may change without notice. Pages on other websites cannot call them from a browser.",
    agree: `Every call carries the cookie ${AGREED_COOKIE}=${AGREEMENT_VERSION}. With it you agree to the privacy policy.`, policy: "Read the policy",
    spec: "Open the OpenAPI file", field: "Field", type: "Type", note: "Description", required: "required", optional: "optional", example: "Example request", responses: "Response codes", answer: "Example answer (shortened)",
    warning: "A REAL, FAKE or UNSURE label is not proof of truth. Read the sources.",
    readTitle: "How to read the answer",
    read: [
      "geminiReview.label is the verdict from the sources: REAL (sources support the claims), FAKE (a claim contradicts the sources) or UNSURE (not enough evidence, which is not proof of falsehood).",
      "When geminiReview is there, the top-level label is always UNSURE. Without useGemini: true it only rates the wording of a Russian or English text. Do not use it as a verdict on the facts. Equations are the exception: their answer is in calculation.",
      "If geminiReview.status is “unavailable”, the sources could not be checked (limit, timeout or no results). That is not a verdict.",
      "Every quotation comes from a page the search found or from an official table: open the link in sources before you rely on it.",
    ],
  },
};

export function ApiDocsContent() {
  const { locale } = useLanguage();
  const text = copy[locale];

  return (
    <div className="content-gutter api-docs">
      <div className="page-band page-band--overlap">
        <h1>{text.title}</h1>
        <p>{text.intro}</p>
        <p>{text.warning}</p>
        <p>{text.agree} <Link href="/privacy" className="focus-ring">{text.policy}</Link></p>
        <a className="api-spec focus-ring" href="/openapi.json"><Download size={17} aria-hidden="true" />{text.spec}</a>
      </div>
      <section className="api-endpoint api-read" aria-labelledby="api-read-title">
        <div className="api-body">
          <h2 id="api-read-title">{text.readTitle}</h2>
          <ul>{text.read.map(item => <li key={item}>{item}</li>)}</ul>
        </div>
      </section>
      {API_ENDPOINTS.map((endpoint, index) => (
        <details key={endpoint.path} className="api-endpoint" open={index === 0}>
          <summary className="focus-ring">
            <span className="api-method">{endpoint.method.toUpperCase()}</span>
            <code translate="no">{endpoint.path}</code>
            <span className="api-summary">{endpoint.summary[locale]}</span>
          </summary>
          <div className="api-body">
            <p>{endpoint.about[locale]}</p>
            <p><code translate="no">{endpoint.contentType}</code></p>
            <div className="api-scroll">
              <table>
                <thead><tr><th scope="col">{text.field}</th><th scope="col">{text.type}</th><th scope="col">{text.note}</th></tr></thead>
                <tbody>
                  {endpoint.fields.map(field => (
                    <tr key={field.name}>
                      <th scope="row"><code translate="no">{field.name}</code><small>{field.required ? text.required : text.optional}</small></th>
                      <td><code translate="no">{field.type}</code></td>
                      <td>{field.note[locale]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h2>{text.example}</h2>
            <pre tabIndex={0} className="focus-ring"><code translate="no">{curlExample(endpoint, "https://rufact.vercel.app")}</code></pre>
            <h2>{text.answer}</h2>
            <pre tabIndex={0} className="focus-ring"><code translate="no">{endpoint.answer}</code></pre>
            <h2>{text.responses}</h2>
            <ul>{endpoint.responses.map(response => <li key={response.status}><code>{response.status}</code> {response.note[locale]}</li>)}</ul>
          </div>
        </details>
      ))}
    </div>
  );
}
