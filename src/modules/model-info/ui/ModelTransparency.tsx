"use client";

import { Scale } from "lucide-react";
import { MODEL_QUALITY as quality } from "../domain/model-quality.ts";
import russianEvaluation from "#ml-artifacts/metrics.json";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

const translations = {
  uz: {
    eyebrow: "Ruscha statistik model", title: "Model aniqligi ≠ servis aniqligi",
    intro: "Bu model ruscha matnning faqat uslubini baholaydi. Saytdagi tekshiruv undan foydalanmaydi: natija manbalarga tayanadi va foiz ko‘rsatilmaydi. Shu bo‘limdagi raqamlar modelning sinov natijalaridir. Ular da’voning rostlik ehtimoli ham, butun RuFact tekshiruvining aniqligi ham emas.",
    dataset: "KazFakeCorpus ruscha qismi + Taiga: Panorama satirasi va Lenta yangiliklari", trained: "o‘qitish matni",
    evaluation: "157 matnda tashqi ichma-ich 5-fold OOF baholash", interval: "95% accuracy oralig‘i",
    metrics: ["To‘g‘ri tasniflangan matnlar ulushi", "REAL va FAKE sinflari bo‘yicha o‘rtacha F1", "FAKE deb belgilanganlarning qanchasi FAKE", "FAKE misollarning qanchasi topilgan"],
    caveat: "Kichik, Qozog‘iston mavzusidagi va manba bilan sinf bog‘langan ushbu benchmark ilgari ham ishlatilgan. Bu yangi ko‘r-ko‘rona test yoki boshqa matnlarga kafolat emas.",
    system: "Butun tekshiruv (Tavily + Gemini + qoidalar) uch tilning har birida 49 ta da’voda, 2026-yil 21–22-dekabrda saqlangan qidiruv va javoblar bilan sinaldi. To‘g‘ri javoblar: o‘zbekcha 44 / 49, ruscha 44 / 49, inglizcha 44 / 49 (har birida 90%). Xulosa chiqmagan va javobsiz qolgan holatlar to‘g‘ri javob hisoblanmaydi; 147 ta da’vodan bittasiga xato xulosa berildi. Bu saytning o‘lchangan aniqligi emas: qoidalar shu da’volarda sozlangan, sinov kichik (haqiqiy ko‘rsatkich taxminan 78% dan 96% gacha bo‘lishi mumkin), saytlarni mavzuga qarab tanlash hamda ruscha va inglizcha matnlar uchun ikkinchi qidiruv unga kirmagan. Yangi sinov hali kerak. Quyidagi raqamlar faqat statistik modelga tegishli.",
  },
  ru: {
    eyebrow: "Русская статистическая модель", title: "Точность модели ≠ точность сервиса",
    intro: "Эта модель оценивает только стиль русского текста. Проверка на сайте её не использует: результат опирается на источники, и процент не показывается. Цифры в этом разделе — результаты испытаний модели. Это не вероятность истинности факта и не точность всей проверки RuFact.",
    dataset: "Русская часть KazFakeCorpus + Taiga: сатира Panorama и новости Lenta", trained: "текстов для обучения",
    evaluation: "157 текстов · внешняя вложенная 5-кратная OOF-оценка", interval: "95% интервал accuracy",
    metrics: ["Доля правильно классифицированных текстов", "Среднее F1 по классам REAL и FAKE", "Какая доля ответов FAKE действительно FAKE", "Какую долю примеров FAKE удалось найти"],
    caveat: "Этот небольшой benchmark по казахстанским текстам уже использовался ранее; источник связан с классом. Это не новый слепой тест и не гарантия качества на других текстах.",
    system: "Вся проверка (Tavily + Gemini + правила) испытана на трёх языках, по 49 утверждений на каждом; использованы результаты поиска и ответы, сохранённые 21–22 декабря 2026. Верных ответов: узбекский 44 из 49, русский 44 из 49, английский 44 из 49 (по 90%). Случаи без вывода и без ответа верными не считаются; ошибочный вывод получило одно из 147 утверждений. Это не измеренная точность сайта: правила настраивались на этих же утверждениях, тест небольшой (настоящий показатель может быть примерно от 78 до 96%), а выбор сайтов по теме и второй поиск для русского и английского в него не вошли. Нужен новый тест. Цифры ниже относятся только к статистической модели.",
  },
  en: {
    eyebrow: "Russian statistical model", title: "Model accuracy ≠ service accuracy",
    intro: "This model rates only how a Russian text is written. Checks on the site do not use it: their result comes from sources and shows no percentage. The figures in this section are test results of the model. They are not the probability that a claim is true, nor the accuracy of the whole RuFact check.",
    dataset: "KazFakeCorpus Russian subset + Taiga: Panorama satire and Lenta news", trained: "training texts",
    evaluation: "157 texts · external nested 5-fold OOF evaluation", interval: "95% accuracy interval",
    metrics: ["Share of texts classified correctly", "Mean F1 across REAL and FAKE", "Share of FAKE predictions labelled FAKE", "Share of labelled FAKE examples detected"],
    caveat: "This small Kazakhstan-focused benchmark has been used before, and its labels are confounded with source. It is not a new blind test or a guarantee for other texts.",
    system: "The whole check (Tavily + Gemini + rules) was tried on 49 claims in each of three languages, on searches and answers saved on 21–22 December 2026. Right answers: Uzbek 44 of 49, Russian 44 of 49, English 44 of 49 (90% each). Claims without a conclusion or an answer do not count as right; one of the 147 claims got a wrong verdict. This is not the measured accuracy of the site: the rules were tuned on these same claims, the test is small (the true figure may be anywhere from about 78% to 96%), and choosing sites by subject and the second search for Russian and English are not in it. A fresh test is still needed. The figures below describe only the statistical model.",
  },
} as const;

const percent = (value: number) => `${(value * 100).toFixed(1)}%`;

export function ModelTransparency() {
  const { locale } = useLanguage();
  const copy = translations[locale];

  return (
    <section id="model-quality" aria-labelledby="model-quality-heading" className="mb-5 scroll-mt-8 model-sheet p-5 sm:p-8" data-testid="ru-model-quality">
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-12">
        <div className="min-w-0">
          <p className="text-sm font-bold text-brand">{copy.eyebrow}</p>
          <p className="mt-3 break-all font-mono text-xs font-medium text-muted">{quality.modelVersion}</p>
          <h2 id="model-quality-heading" className="mt-3 max-w-[520px] text-2xl leading-tight font-bold tracking-tight text-ink sm:text-3xl">{copy.title}</h2>
          <p className="mt-4 text-[0.9375rem] leading-[1.65] text-muted">{copy.intro}</p>
          <div className="mt-5 flex gap-3 rounded-xl bg-brand-soft p-4" data-testid="model-system-accuracy-note">
            <Scale className="mt-0.5 shrink-0 text-brand" size={21} aria-hidden="true" />
            <p className="text-sm leading-[1.65] text-ink">{copy.system}</p>
          </div>
        </div>
        <div className="min-w-0">
          <p className="text-[0.9375rem] font-bold leading-[1.6] text-ink">{copy.dataset}</p>
          <p className="mt-1 text-sm leading-[1.65] text-muted">{russianEvaluation.dataset.training.samples} {copy.trained} · TF-IDF + logistic regression</p>
          <div className="mt-3 text-sm leading-[1.65] text-muted" data-testid="ru-evaluation-context">
            <p>{copy.evaluation}</p>
            <p>{copy.interval}: {quality.confidenceInterval.map(percent).join("–")}</p>
          </div>
          <dl className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {quality.metrics.map((metric, index) => (
              <div key={metric.key} className="min-w-0 rounded-2xl bg-sunken p-4">
                <dt className="text-xs font-semibold text-muted">{metric.label}</dt>
                <dd className="mt-1">
                  <span className="text-3xl font-bold tracking-tight text-brand tabular-nums">{metric.value === null ? "—" : percent(metric.value)}</span>
                  <span className="mt-1 block text-xs leading-[1.5] text-muted">{copy.metrics[index]}</span>
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-sm leading-[1.65] text-mixed">{copy.caveat}</p>
        </div>
      </div>
    </section>
  );
}
