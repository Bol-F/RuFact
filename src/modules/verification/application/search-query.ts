import { fillerSpans, isFiller } from "#src/modules/language/domain/fillers.ts";
import { anyOf, fillerWords } from "#src/modules/language/domain/rules/filler-words.ts";
import { segmentText } from "#src/modules/language/domain/segment.ts";
import { prepareText } from "#src/modules/language/domain/text-prep.ts";

/**
 * What to search for in a text that people really send: a forwarded post with a greeting, hashtags, links, a call to
 * subscribe, and the claim somewhere in between. Only words of the text itself are used, in their order. The judge
 * still reads the whole text: this decides what is looked for, never what is checked.
 */
const MAX_QUERY_LENGTH = 600;
/** A text this short is one claim or two. It is searched for as it stands, without its decoration. */
const SHORT = 240;

/** The greetings that count as nothing unchecked (filler-words.ts). "Dear" may stand before any word here: nothing is judged by it. */
const DEAR = `(?:${anyOf(fillerWords("honorifics"))}) [\\p{L}'‘’ʻʼ]+`;
const GREETING = new RegExp(`^(?:(?:${anyOf(fillerWords("greetings"))})(?:,? (?:${DEAR}|${anyOf(fillerWords("readers"))}))?|${DEAR})[!.,]*$`, "iu");
/** Tags that only say "news". Another tag can be the subject ("#Toshkent metrosi"), so it keeps its word. */
const NEWS_TAG = /#(?:tezkor|yangiliklar|тезкор|янгиликлар|новости|срочно|breaking|news)(?![\p{L}\p{N}_])\s*/giu;
/** Tags after the last sentence sort a post, they do not say anything. */
const LAST_TAGS = /(?:\s*#[\p{L}\p{N}_'’‘ʻʼ]+)+\s*$/u;
/** What a channel says about itself or asks its readers to do. "We have 52 thousand followers" is not the news. */
const ABOUT_CHANNEL = /(?<!\p{L})(?:obunachi|kanalimiz|izoh(?:lar)?(?:da|ga)|обуначи|каналимиз|изоҳ(?:лар)?(?:да|га)|подписчик|наш(?:ем|его)? канал|в комментари|followers?(?!\p{L})|subscribers?(?!\p{L})|(?:this|our) channel|in the comments)/iu;
const NUMBER = /\p{N}/u;
/** A capital letter inside the sentence: a name, which says what the sentence is about better than any other word. */
const NAME = /(?<=[\p{L}\p{N},:;"«»“”()'’‘ʻʼ-]\s+["«“(]?)\p{Lu}[\p{L}'’‘ʻʼ-]+/gu;
/** "It opened in 2024" needs the sentence that says what opened. */
const POINTS_BACK = /^(?:u|bu|ular|uning|unda|shu|ushbu|у|бу|улар|унинг|унда|шу|ушбу|он|она|оно|они|его|её|их|это|этот|эта|it|its|he|she|they|his|her|their|this|these)(?![\p{L}'’‘ʻʼ-])/iu;
const QUESTION = /\?\s*$/u;

const compact = (text: string) => text.replace(/\s+/gu, " ").trim();

function cut(text: string) {
  if (text.length <= MAX_QUERY_LENGTH) return text;
  const start = text.slice(0, MAX_QUERY_LENGTH);
  const end = Math.max(start.lastIndexOf(". "), start.lastIndexOf("! "), start.lastIndexOf("? "), start.lastIndexOf(" "));
  return start.slice(0, end >= 450 ? end + 1 : MAX_QUERY_LENGTH).trim();
}

/** The sentences of a text without links, tags, emoji, greetings and calls to subscribe. */
export function contentSentences(text: string): string[] {
  const prepared = prepareText(text).text;
  const spans = fillerSpans(prepared);
  return segmentText(prepared).segments.flatMap(({ start, end }) => {
    if (isFiller(prepared.slice(start, end))) return [];
    let kept = "", from = start;
    for (const span of spans) {
      if (span.start < start || span.end > end || prepared[span.start] === "#") continue;
      kept += `${prepared.slice(from, span.start)} `;
      from = Math.max(from, span.end);
    }
    const sentence = compact(kept + prepared.slice(from, end)).replace(LAST_TAGS, "").replace(NEWS_TAG, "").replace(/#(?=\p{L})/gu, "").replace(/\s+([.,!?;:])/gu, "$1");
    // Checked again: "Read more: <link>" is a call to read more only once its link is gone.
    return /\p{L}/u.test(sentence) && !isFiller(sentence) && !GREETING.test(sentence) ? [sentence] : [];
  });
}

/** How much a sentence says that can be looked up: figures and dates first, then names. */
function weight(sentence: string) {
  return (NUMBER.test(sentence) ? 2 : 0) + Math.min(3, new Set(sentence.match(NAME)).size) - (sentence.length < 25 ? 1 : 0);
}

export function searchQuery(text: string): string {
  const content = contentSentences(text);
  // A question states nothing, and neither does a channel's word about itself, unless the text has nothing else.
  const stated = content.filter(sentence => !QUESTION.test(sentence) && !ABOUT_CHANNEL.test(sentence));
  const sentences = stated.length ? stated : content;
  const all = sentences.join(" ");
  if (!all) return cut(compact(text));
  if (all.length <= SHORT || sentences.length === 1) return cut(all);
  // The first of the best: a post usually opens with its news.
  const best = sentences.reduce((top, sentence, index) => weight(sentence) > weight(sentences[top]) ? index : top, 0);
  // Nothing stands out: the text is searched for from its start, as before.
  if (weight(sentences[best]) < 2) return cut(all);
  const before = best > 0 && POINTS_BACK.test(sentences[best]) ? `${sentences[best - 1]} ` : "";
  return cut(before + sentences[best]);
}
