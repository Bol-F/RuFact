"use client";

import { Scale } from "lucide-react";
import { MODEL_QUALITY as quality } from "../domain/model-quality.ts";
import russianEvaluation from "#ml-artifacts/metrics.json";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

const translations = {
  uz: {
    eyebrow: "Ruscha statistik model", title: "Model ishonchi ≠ servis aniqligi",
    intro: "ML foizi — matn uslubiga ko‘ra tanlangan sinfga modelning ishonchi. Bu da’voning rostlik ehtimoli yoki butun RuFact tizimining aniqligi emas. Manbalar xulosasida raqamli foiz emas, sifatli ishonch darajasi ko‘rsatiladi.",
    dataset: "KazFakeCorpus ruscha qismi + Taiga yangiliklari", trained: "o‘qitish matni",
    evaluation: "157 matnda tashqi ichma-ich 5-fold OOF baholash", interval: "95% accuracy oralig‘i",
    metrics: ["To‘g‘ri tasniflangan matnlar ulushi", "REAL va FAKE sinflari bo‘yicha o‘rtacha F1", "FAKE deb belgilanganlarning qanchasi FAKE", "FAKE misollarning qanchasi topilgan"],
    caveat: "Kichik, Qozog‘iston mavzusidagi va manba bilan sinf bog‘langan ushbu benchmark ilgari ham ishlatilgan. Bu yangi ko‘r-ko‘rona test yoki boshqa matnlarga kafolat emas.",
    system: "Butun tekshiruvning (Tavily + Gemini + qoidalar) aniqligi birinchi marta 2026-yil 21-dekabrda o‘lchandi: uch tilning har birida 49 ta da’vo. To‘g‘ri javoblar: o‘zbekcha 26 / 49 (53%), ruscha 44 / 49 (90%), inglizcha 45 / 49 (92%). «Ishonchsiz» va «javob yo‘q» noto‘g‘ri hisoblanadi; 147 javobdan bittasi xato bo‘ldi. Qoidalar shu da’volarda sozlangani uchun yangi sinov hali kerak. Quyidagi raqamlar faqat statistik modelga tegishli.",
  },
  ru: {
    eyebrow: "Русская статистическая модель", title: "Уверенность модели ≠ точность сервиса",
    intro: "ML-процент — уверенность в выбранном классе по языковым признакам текста. Это не вероятность истинности факта и не точность всей системы RuFact. В выводе по источникам используется качественный уровень уверенности, а не числовой процент.",
    dataset: "Русская часть KazFakeCorpus + новости Taiga", trained: "текстов для обучения",
    evaluation: "157 текстов · внешняя вложенная 5-кратная OOF-оценка", interval: "95% интервал accuracy",
    metrics: ["Доля правильно классифицированных текстов", "Среднее F1 по классам REAL и FAKE", "Какая доля ответов FAKE действительно FAKE", "Какую долю примеров FAKE удалось найти"],
    caveat: "Этот небольшой benchmark по казахстанским текстам уже использовался ранее; источник связан с классом. Это не новый слепой тест и не гарантия качества на других текстах.",
    system: "Точность всей проверки (Tavily + Gemini + правила) впервые измерена 21 декабря 2026: по 49 утверждений на каждом из трёх языков. Верных ответов: узбекский 26 из 49 (53%), русский 44 из 49 (90%), английский 45 из 49 (92%). «Не уверен» и «нет ответа» считаются неверными; из 147 ответов один был ошибочным. Правила настраивались на этих же утверждениях, поэтому нужен новый тест. Цифры ниже относятся только к статистической модели.",
  },
  en: {
    eyebrow: "Russian statistical model", title: "Model confidence ≠ service accuracy",
    intro: "The ML percentage is confidence in a wording-based class prediction. It is not the probability that a claim is true or the accuracy of the whole RuFact system. Source conclusions use qualitative certainty, not a numerical percentage.",
    dataset: "KazFakeCorpus Russian subset + Taiga news", trained: "training texts",
    evaluation: "157 texts · external nested 5-fold OOF evaluation", interval: "95% accuracy interval",
    metrics: ["Share of texts classified correctly", "Mean F1 across REAL and FAKE", "Share of FAKE predictions labelled FAKE", "Share of labelled FAKE examples detected"],
    caveat: "This small Kazakhstan-focused benchmark has been used before, and its labels are confounded with source. It is not a new blind test or a guarantee for other texts.",
    system: "The accuracy of the whole check (Tavily + Gemini + rules) was first measured on 21 December 2026: 49 claims in each of three languages. Right answers: Uzbek 26 of 49 (53%), Russian 44 of 49 (90%), English 45 of 49 (92%). “Unsure” and “no answer” count as not right; one of the 147 answers was wrong. The rules were tuned on these same claims, so a fresh test is still needed. The figures below describe only the statistical model.",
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
