import { AlignLeft, Clock3, WholeWord } from "lucide-react";
import { useLanguage } from "../LanguageProvider";

const labels = {
  uz: { words: "So‘zlar", paragraphs: "Xatboshilar", reading: "O‘qish vaqti", seconds: "soniya", minutes: "daqiqa", ready: "Matn tekshiruvga tayyor", idle: "Matn kutilmoqda" },
  ru: { words: "Слова", paragraphs: "Абзацы", reading: "Время чтения", seconds: "сек.", minutes: "мин.", ready: "Текст готов к проверке", idle: "Ожидание текста" },
  en: { words: "Words", paragraphs: "Paragraphs", reading: "Reading time", seconds: "sec", minutes: "min", ready: "Ready to check", idle: "Waiting for text" },
};

// Local editing aids only. Estimate reading time at 200 words per minute.
export function DraftSummary({ text }: { text: string }) {
  const { locale, copy } = useLanguage();
  const label = labels[locale];
  const count = text.match(/[\p{L}\p{N}]+(?:[’‘'ʻʼ-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
  const paragraphs = text.split(/\n/).filter(line => line.trim()).length;
  const seconds = Math.ceil(count * 60 / 200);
  const duration = seconds < 60 ? `≈ ${seconds} ${label.seconds}` : `≈ ${Math.ceil(seconds / 60)} ${label.minutes}`;
  const ready = Boolean(text.trim());
  return (
    <div className="result-empty-body" data-has-text={ready}>
      <dl className="draft-stats">
        <div><dt><WholeWord size={17} aria-hidden="true" />{label.words}</dt><dd key={count}>{count}</dd></div>
        <div><dt><AlignLeft size={17} aria-hidden="true" />{label.paragraphs}</dt><dd key={paragraphs}>{paragraphs}</dd></div>
        <div><dt><Clock3 size={17} aria-hidden="true" />{label.reading}</dt><dd>{count ? duration : "—"}</dd></div>
      </dl>
      <div className="draft-notice">
        <h3>{ready ? label.ready : label.idle}</h3>
        <p>{ready ? copy.analyzer.helper : copy.emptyResult.description}</p>
      </div>
    </div>
  );
}
