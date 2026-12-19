"use client";

import { Download } from "lucide-react";
import { API_ENDPOINTS, curlExample } from "@/lib/api-docs";
import { useLanguage } from "./LanguageProvider";

const copy = {
  uz: { title: "RuFact API", intro: "Sayt ishlatadigan HTTP manzillar. API kaliti yo‘q, so‘rovlar cheklangan, o‘zgarmaslik kafolatlanmaydi. Brauzerdan faqat shu saytning o‘zidan so‘rov yuborish mumkin.", spec: "OpenAPI faylini ochish", field: "Maydon", type: "Turi", note: "Izoh", required: "majburiy", optional: "ixtiyoriy", example: "Misol", responses: "Javoblar", warning: "REAL, FAKE yoki UNSURE belgisi haqiqat isboti emas. Manbalarni o‘qing." },
  ru: { title: "API RuFact", intro: "HTTP-адреса, которыми пользуется сайт. API-ключей нет, запросы ограничены по частоте, неизменность не гарантируется. Из браузера запросы принимаются только с самого сайта.", spec: "Открыть файл OpenAPI", field: "Поле", type: "Тип", note: "Описание", required: "обязательное", optional: "необязательное", example: "Пример", responses: "Ответы", warning: "Метка REAL, FAKE или UNSURE не доказывает истину. Читайте источники." },
  en: { title: "RuFact API", intro: "The HTTP endpoints the website uses. There are no API keys, requests are rate limited and nothing is guaranteed to stay the same. Browsers may call them only from this site.", spec: "Open the OpenAPI file", field: "Field", type: "Type", note: "Description", required: "required", optional: "optional", example: "Example", responses: "Responses", warning: "A REAL, FAKE or UNSURE label is not proof of truth. Read the sources." },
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
        <a className="api-spec focus-ring" href="/openapi.json"><Download size={17} aria-hidden="true" />{text.spec}</a>
      </div>
      {API_ENDPOINTS.map((endpoint, index) => (
        <details key={endpoint.path} className="api-endpoint" open={index === 0}>
          <summary className="focus-ring">
            <span className="api-method">{endpoint.method.toUpperCase()}</span>
            <code translate="no">{endpoint.path}</code>
            <span className="api-summary">{endpoint.summary[locale]}</span>
          </summary>
          <div className="api-body">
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
            <h2>{text.responses}</h2>
            <ul>{endpoint.responses.map(response => <li key={response.status}><code>{response.status}</code> {response.note[locale]}</li>)}</ul>
          </div>
        </details>
      ))}
    </div>
  );
}
