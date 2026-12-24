// The demonstration without a server. It is shown as a demo and never as a verdict about facts.
import type { AnalysisMeta, AnalysisResponse, AnalysisSignal, EvidenceSpan, SignalSeverity, SignalTone } from "../domain/analysis.ts";

type DetectorSpec = {
  id: string;
  pattern: RegExp;
  title: string;
  description: string;
  tone: SignalTone;
  severity: SignalSeverity;
};

const DEMO_ENGINE_VERSION = "demo-heuristic-v1";

export const DEMO_META: AnalysisMeta = {
  engine: "demo-heuristic",
  engineVersion: DEMO_ENGINE_VERSION,
  externalSourcesChecked: false,
};

const riskDetectors: readonly DetectorSpec[] = [
  {
    id: "unnamed-experts",
    pattern: /уч[её]ные(?:\s+из\s+[^,.!?]+)?\s+(?:подтвердили|доказали|установили)/iu,
    title: "Неопределённая ссылка на экспертов",
    description:
      "Упоминаются учёные, но нет названия организации, публикации или ссылки на исследование.",
    tone: "risk",
    severity: "high",
  },
  {
    id: "absolute-benefit",
    pattern: /полностью\s+(?:очищает|защищает|излечивает)(?:\s+[^,.!?]{0,55})?/iu,
    title: "Категоричное обещание результата",
    description:
      "Абсолютные формулировки требуют особенно надёжных и проверяемых доказательств.",
    tone: "risk",
    severity: "high",
  },
  {
    id: "effortless-result",
    pattern: /без\s+(?:диет|лекарств|физических нагрузок)(?:\s+и\s+(?:диет|лекарств|физических нагрузок))?/iu,
    title: "Обещание результата без усилий",
    description:
      "Упрощённая причинно-следственная связь может быть признаком манипулятивного текста.",
    tone: "risk",
    severity: "medium",
  },
  {
    id: "urgency",
    pattern: /срочно(?:\s+перешлите)?/iu,
    title: "Давление через срочность",
    description:
      "Текст подталкивает действовать немедленно и оставляет меньше времени на проверку.",
    tone: "risk",
    severity: "medium",
  },
  {
    id: "forward-request",
    pattern: /перешлите\s+(?:всем|друзьям|родным)/iu,
    title: "Призыв к массовому распространению",
    description:
      "Просьба переслать сообщение до проверки характерна для вирусных недостоверных сообщений.",
    tone: "risk",
    severity: "medium",
  },
  {
    id: "fear-consequence",
    pattern: /(?:карты|сч[её]та)\s+[^.!?]{0,70}заблокируют(?:\s+навсегда)?/iu,
    title: "Запугивающее последствие",
    description:
      "Угроза блокировки используется как эмоциональный аргумент вместо проверяемого источника.",
    tone: "risk",
    severity: "high",
  },
  {
    id: "hidden-truth",
    pattern: /(?:официально\s+об\s+этом\s+пока\s+не\s+объявляют|врачи\s+скрывают)/iu,
    title: "Непроверяемая ссылка на скрытую информацию",
    description:
      "Утверждение заранее объясняет отсутствие подтверждений и затрудняет проверку.",
    tone: "risk",
    severity: "high",
  },
] as const;

const reassuringDetectors: readonly DetectorSpec[] = [
  {
    id: "named-official-source",
    pattern: /(?:росстат|мчс|минздрав|интерфакс|тасс|рбк|государственн(?:ой|ая)\s+дум(?:ы|а))/iu,
    title: "Назван проверяемый источник",
    description:
      "Организация указана явно, поэтому исходное сообщение можно найти и сопоставить.",
    tone: "reassuring",
    severity: "medium",
  },
  {
    id: "attribution",
    pattern: /(?:по\s+данным|пресс-служба|в\s+официальном\s+отч[её]те|на\s+официальном\s+сайте)/iu,
    title: "Есть атрибуция сообщения",
    description:
      "Текст указывает, кому принадлежит информация и где искать первоисточник.",
    tone: "reassuring",
    severity: "medium",
  },
  {
    id: "verifiable-detail",
    pattern: /(?:\d{1,2}[,.]\d+\s*%|\d{1,2}\s+[а-яё]+|номер\s+документа|результаты\s+голосования)/iu,
    title: "Указаны проверяемые детали",
    description:
      "Даты, числа или реквизиты помогают сопоставить утверждение с первичным источником.",
    tone: "reassuring",
    severity: "low",
  },
  {
    id: "qualified-language",
    pattern: /(?:ещ[её]\s+не\s+принято|по\s+сравнению|уточнил[аио]?|прош[её]л\s+первое\s+чтение)/iu,
    title: "Формулировки учитывают контекст",
    description:
      "В тексте есть оговорки, этапы процесса или границы применимости утверждения.",
    tone: "reassuring",
    severity: "low",
  },
] as const;

function collectDetections(text: string, specs: readonly DetectorSpec[]) {
  const signals: AnalysisSignal[] = [];
  const evidence: EvidenceSpan[] = [];

  for (const spec of specs) {
    const match = spec.pattern.exec(text);

    if (!match || typeof match.index !== "number") {
      continue;
    }

    const evidenceId = `${spec.id}-evidence`;
    const quote = match[0];

    signals.push({
      id: spec.id,
      title: spec.title,
      description: spec.description,
      tone: spec.tone,
      severity: spec.severity,
      evidenceIds: [evidenceId],
    });
    evidence.push({
      id: evidenceId,
      start: match.index,
      end: match.index + quote.length,
      quote,
      signalId: spec.id,
      tone: spec.tone,
    });
  }

  return { signals, evidence };
}

/**
 * Deterministic local classifier used by the Next.js mock route and as an
 * offline fallback for that route only. It is a UI demo, not a factuality verdict.
 */
export function getMockAnalysis(text: string): AnalysisResponse {
  const normalizedText = text.trim();
  const risk = collectDetections(normalizedText, riskDetectors);
  const reassuring = collectDetections(normalizedText, reassuringDetectors);
  const riskScore = risk.signals.length;
  const reassuringScore = reassuring.signals.length;
  const isDefaultMedicalExample = normalizedText
    .toLocaleLowerCase("ru-RU")
    .includes("горячей воды натощак");
  const isFake = isDefaultMedicalExample || riskScore - Math.min(reassuringScore, 2) >= 2;

  const selected = isFake ? risk : reassuring;
  const confidence = isDefaultMedicalExample
    ? 0.91
    : isFake
      ? Math.min(0.95, Number((0.8 + riskScore * 0.03).toFixed(2)))
      : Math.min(
          0.92,
          Number((0.75 + reassuringScore * 0.04 + Number(riskScore === 0) * 0.03).toFixed(2)),
        );

  if (isFake && reassuringScore === 0) {
    selected.signals.push({
      id: "missing-verifiable-source",
      title: "Нет конкретного проверяемого источника",
      description:
        "В тексте не найдено названия публикации, официального документа или другого первоисточника.",
      tone: "risk",
      severity: "high",
      evidenceIds: [],
    });
  }

  return {
    label: isFake ? "FAKE" : "REAL",
    confidence,
    explanation: isFake
      ? "В тексте обнаружены языковые признаки, которые часто встречаются в недостоверных или манипулятивных сообщениях. Это повод проверить утверждения по первоисточникам, а не окончательный вердикт."
      : "Выраженные языковые признаки манипуляции не обнаружены. Формулировки выглядят проверяемыми, но содержание фактов всё равно нужно сопоставить с первоисточником.",
    signals: selected.signals,
    evidence: selected.evidence,
    meta: { ...DEMO_META },
  };
}
