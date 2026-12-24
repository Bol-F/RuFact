// A page that corrects a rumour repeats the rumour word for word. Quoted alone, that sentence looks like a confirmation.
// So the words around a passage are read as well, in every language at once: a page may quote a claim in another one.
import { segmentText } from "../segment.ts";
import { cyrillicToLatin1995, normalizeApostrophes } from "../uz-script.ts";

// "False", "soxta" and "ложный" count only when they describe a report or end the thought. "False declarations" and
// "fake medicines" are what the news is about, not a word about the news.
const UZ_REPORT = "(?:xabar|gap|maʼlumot|daʼvo|mish-mish|post|yangilik|video|surat|foto|eʼlon)\\p{L}*";
const RU_REPORT = "(?:сообщени|информаци|новост|слух|сведени|утвержден|заявлен|публикаци|пост|видео|фото)\\p{L}*";
const EN_REPORT = "(?:claims?|reports?|news|information|rumou?rs?|posts?|messages?|statements?|stor(?:y|ies)|videos?|photos?|images?|that)";
const END = "(?=\\s*(?:$|[.,;:!?»”\"')—–]|(?:ekan|deb|deya|boʻlib|va|и|что|and|but|according)(?!\\p{L})))";
const FALSE_WORDS =
  `(?:yolgʻon|soxta|uydirma|asossiz|notoʻgʻri)(?: ${UZ_REPORT}|${END})|(?:yolgʻon|uydirma)(?:dir|dan iborat)|` +
  // "Rejected a proposal" is not a denial, "rejected the report that" is one.
  `${UZ_REPORT} (?:rad (?:et|qil)\\p{L}*|tasdiqlanma(?:di|gan|yapti))|haqiqatga (?:toʻgʻri kelmay\\p{L}*|mos (?:emas|kelmay\\p{L}*))|` +
  `(?:ложн|недостоверн|фейков)\\p{L}+ ${RU_REPORT}|(?:ложь|ложно|ложной|ложным|неправда|недостоверно|недостоверной|недостоверны|выдумка)${END}|фейк(?:и|а|ом)?|` +
  `не соответству\\p{L}+ действительности|${RU_REPORT} не (?:подтвердил\\p{L}*|подтвержд\\p{L}+)|опроверг\\p{L}* (?:${RU_REPORT}|эт\\p{L}+)|` +
  `(?:false|fake|untrue|not true|fabricated|baseless|unfounded)(?: ${EN_REPORT}|${END})|hoax|debunked|${EN_REPORT} (?:is |was |are |were |has |have )?(?:not (?:been )?confirmed|unconfirmed)|unconfirmed ${EN_REPORT}|no evidence that`;
const CALLED_FALSE = new RegExp(`(?<!\\p{L})(?:${FALSE_WORDS})(?!\\p{L})`, "u");
const RUMOUR = /^[«"“(\s]*(?:mish-mish\p{L}*|слух\p{L}*|rumou?rs?|(?:false |viral |fake )?claims?)(?!\p{L})[^.]{0,20}:/u;
/** "This is false" speaks of the sentence before it. "The other report was false" may speak of anything. */
const POINTS_BACK = /^[«"“(\s]*(?:bu(?:ning|lar)?|ushbu|mazkur|shu|aslida|это|этот|эта|эти|данн\p{L}+|на самом деле|this|that|these|those|it|the (?:claim|report|rumou?r|post|message|news|information)|in fact)(?!\p{L})/u;

const folded = (text: string) => {
  const lower = text.toLowerCase();
  // Uzbek in Cyrillic is read as Latin beside the original, which may be Russian.
  return [normalizeApostrophes(lower), normalizeApostrophes(cyrillicToLatin1995(lower))];
};
const calledFalse = (text: string) => folded(text).some(form => CALLED_FALSE.test(form) || RUMOUR.test(form));

/** True when the page itself calls the quoted passage false: in its own sentence, or in one that points back to it. */
export function deniedByPage(claim: string, passage: string, page: string): boolean {
  // "The ministry denied the report" is itself a claim about a denial.
  if (calledFalse(claim)) return false;
  const start = page.indexOf(passage);
  if (start < 0) return calledFalse(passage);
  const spans = segmentText(page).coarse;
  const first = spans.findIndex(span => span.end > start);
  const last = spans.findLastIndex(span => span.start < start + passage.length);
  if (first < 0 || last < first) return calledFalse(passage);
  if (calledFalse(page.slice(spans[first].start, spans[last].end))) return true;
  const next = spans[last + 1] ? page.slice(spans[last + 1].start, spans[last + 1].end) : "";
  return folded(next).some(form => POINTS_BACK.test(form) && CALLED_FALSE.test(form));
}
