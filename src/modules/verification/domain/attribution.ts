// "The minister said that fuel will be free" makes two claims: that the minister said it, and that fuel will be free. A
// source that repeats the sentence proves the first and nothing about the second. This finds texts of that kind, so that
// both are asked and answered apart. An announcement or a decree is an act and not only words, so it is not one of them.
import { cyrillicToLatin1995, normalizeApostrophes } from "#src/modules/language/domain/uz-script.ts";

const edge = (words: string) => new RegExp(`(?<![\\p{L}'ʻʼ])(?:${words})(?![\\p{L}'ʻʼ])`, "u");
const UZBEK = edge("dedi|dedilar|degan|deganini|deganlar|deydi|deya|deb (?:aytdi|aytgan|bildirdi|taʼkidladi|yozdi|vaʼda berdi|maʼlum qildi|hisoblaydi)|" +
  "aytdi|aytgan|aytishicha|taʼkidladi|taʼkidlagan|taʼkidlashicha|bildirdi|bildirgan|bildirishicha|soʻzlariga koʻra|soʻzlaricha|vaʼda berdi");
const RUSSIAN = edge("(?:сказал|заявил|сообщил|подчеркнул|отметил|написал|рассказал|пообещал|считает|утверждает)(?:а|и)?|говорит|по словам|по мнению");
const ENGLISH = edge("said|says|stated|states that|claimed|claims that|told|wrote|promised|according to|argued|insisted");

/** Does the text report what a person or a body said? Read in all three languages, because posts mix them. */
export function reportsStatement(text: string): boolean {
  const lower = text.toLowerCase();
  return UZBEK.test(normalizeApostrophes(cyrillicToLatin1995(lower))) || UZBEK.test(normalizeApostrophes(lower)) || RUSSIAN.test(lower) || ENGLISH.test(lower);
}
