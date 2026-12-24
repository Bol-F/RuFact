import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import type { GeminiAssessment } from "#src/modules/verification/infrastructure/gemini-judge.ts";
import { botCopy } from "../copy/bot-copy.ts";
import { escapeTelegramHtml, telegramUi } from "../copy/telegram-ui.ts";
import { CHAT_PAGES, safeChatPages, safeChatSources, type ChatReply } from "#src/modules/chat/domain/chat.ts";
import { chatPageLabel } from "#src/modules/chat/copy/chat-pages.ts";
import { claimCopy } from "#src/modules/verification/copy/claim-copy.ts";
import { deriveClaimLabel, resolveClaimEvidence, safeSourceHref } from "#src/modules/verification/domain/claim-evidence.ts";
import type { GeminiClaim } from "#src/modules/verification/domain/source-review.ts";
import { arithmeticCopy, arithmeticExplanation, type ArithmeticClaimResult } from "#src/modules/verification/domain/arithmetic.ts";
import type { ReviewedForward } from "./updates.ts";

function shorten(text: string, length: number) {
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}

function forwardLabel(locale: AppLocale, forwardedFrom?: ReviewedForward | null): string {
  if (forwardedFrom === undefined) return "";
  const names = forwardedFrom?.names;
  const name = names?.[locale === "uz" ? "uz-latn" : locale] ?? names?.["uz-latn"] ?? names?.["uz-cyrl"] ?? names?.en ?? names?.ru;
  if (!forwardedFrom || !name) {
    return {
      uz: "Xabar yuborilgan kanal reyestrda tasdiqlanmadi. Xabar mazmuni alohida tekshiriladi.",
      ru: "Не удалось подтвердить канал по реестру. Содержание сообщения проверяется отдельно.",
      en: "We could not verify the channel against the registry. The content is checked separately.",
    }[locale];
  }
  const source = `${shorten(name.replace(/\s+/gu, " "), 150)} · ${forwardedFrom.date}`;
  return {
    uz: `Xabar manbasi — ${source}. Kanal tasdiqlangan. Xabar mazmuni alohida tekshiriladi.`,
    ru: `Источник сообщения — ${source}. Канал подтверждён. Содержание проверяется отдельно.`,
    en: `Forwarded from ${source}. The channel identity is verified. The content is checked separately.`,
  }[locale];
}

export function formatTelegramAssessment(result: GeminiAssessment, locale: AppLocale, forwardedFrom?: ReviewedForward | null) {
  const copy = botCopy[locale];
  const origin = forwardLabel(locale, forwardedFrom);
  if (result.status !== "complete") return origin ? `${copy.unavailable}\n\n${origin}` : copy.unavailable;
  const detailCopy = claimCopy[locale];
  const rank = (claim: GeminiClaim) => claim.kind === "FACTUAL" && claim.assessment === "CONTRADICTED" ? 0
    : claim.assessment === "MIXED" ? 1 : claim.assessment === "UNVERIFIED" ? 2 : 3;
  const claims = [...result.claims].sort((left, right) => rank(left) - rank(right));
  const sources = result.sources.slice(0, 4).flatMap(source => {
    const href = safeSourceHref(source);
    return href ? [`• <a href="${escapeTelegramHtml(href)}">${escapeTelegramHtml(shorten(source.title.replace(/[\r\n]/g, " "), 65))}</a>`] : [];
  });
  const label = result.promptVersion === "misinfo-tavily-v4" ? deriveClaimLabel(result.claims, result.coverage) : result.label;
  const icon = label === "REAL" ? "🟢" : label === "FAKE" ? "🔴" : "🟡";
  const sections = [`<b>🔎 ${escapeTelegramHtml(copy.title)}</b>`, `<b>${icon} ${escapeTelegramHtml(copy.labels[label])}</b>`];
  if (origin) sections.push(`<i>${escapeTelegramHtml(origin)}</i>`);
  if (result.coverage === "partial") sections.push(escapeTelegramHtml(detailCopy.partialCoverage));
  const footer = `<i>${escapeTelegramHtml(copy.disclaimer)}</i>`;
  const omitted = `<i>${escapeTelegramHtml(detailCopy.claimsOmitted)}</i>`;
  const claimHeading = `<b>📌 ${escapeTelegramHtml(copy.claims)}</b>`;
  const blocks: string[] = [];
  // Pack complete blocks after escaping. Cutting a claim or a reason can remove
  // negation, qualifications or the very fact that makes the statement false.
  for (const claim of claims) {
    const evidence = resolveClaimEvidence(claim.evidence, result.sources);
    const correctionEvidence = claim.kind === "FACTUAL" && claim.assessment === "CONTRADICTED"
      ? resolveClaimEvidence(claim.correction?.evidence, result.sources) : [];
    const block = [
      `• <b>${escapeTelegramHtml(detailCopy.claim)}:</b> «${escapeTelegramHtml(claim.quote)}»`,
      `<b>${escapeTelegramHtml(detailCopy.why)}:</b> ${escapeTelegramHtml(claim.explanation)}`,
    ];
    if (claim.correction?.text && correctionEvidence.length) {
      block.push(`<b>${escapeTelegramHtml(detailCopy.correction)}:</b> ${escapeTelegramHtml(claim.correction.text)}`);
    }
    const passages = [evidence[0], correctionEvidence[0]].filter((item, index, items) => item && items.findIndex(previous => previous?.sourceId === item.sourceId && previous?.quote === item.quote) === index);
    for (const item of passages) {
      if (!item) continue;
      block.push(`<b>${escapeTelegramHtml(detailCopy.evidence)}:</b> «${escapeTelegramHtml(item.quote)}»`,
        `<a href="${escapeTelegramHtml(item.source.url)}">${escapeTelegramHtml(shorten(item.source.title.replace(/[\r\n]/g, " "), 65))}</a>`);
    }
    const completeBlock = block.join("\n");
    if ([...sections, claimHeading, ...blocks, completeBlock, omitted, footer].join("\n\n").length <= 4000) blocks.push(completeBlock);
  }
  if (blocks.length) sections.push(`${claimHeading}\n${blocks.join("\n\n")}`);
  if (blocks.length < claims.length) sections.push(omitted);
  const explanation = escapeTelegramHtml(result.explanation);
  if (explanation && [...sections, explanation, footer].join("\n\n").length <= 4000) sections.push(explanation);
  const links: string[] = [];
  const sourceHeading = `<b>🔗 ${escapeTelegramHtml(copy.sources)}</b>`;
  for (const source of sources) {
    if ([...sections, `${sourceHeading}\n${[...links, source].join("\n")}`, footer].join("\n\n").length <= 4000) links.push(source);
  }
  if (links.length) sections.push(`${sourceHeading}\n${links.join("\n")}`);
  return [...sections, footer].join("\n\n");
}

export function formatTelegramCalculation(result: ArithmeticClaimResult, locale: AppLocale) {
  const copy = arithmeticCopy[locale];
  return [
    `<b>🧮 RuFact · ${escapeTelegramHtml(copy.title)}</b>`,
    `<b>${result.correct ? "✅" : "❌"} ${escapeTelegramHtml(result.correct ? copy.correct : copy.incorrect)}</b>`,
    `<b>${escapeTelegramHtml(copy.original)}:</b> ${escapeTelegramHtml(result.expression)}`,
    `<b>${escapeTelegramHtml(copy.why)}:</b> ${escapeTelegramHtml(arithmeticExplanation(result, locale))}`,
    ...(result.correction ? [`<b>${escapeTelegramHtml(copy.correction)}:</b> ${escapeTelegramHtml(result.correction)}`] : []),
    `<i>${escapeTelegramHtml(copy.note)}</i>`,
  ].join("\n\n");
}

export const SITE_URL = "https://rufact.vercel.app";

export function formatTelegramChat(reply: ChatReply, locale: AppLocale, webUrl = SITE_URL) {
  if (reply.status !== "complete") return telegramUi[locale].chatUnavailable;
  const body = escapeTelegramHtml(shorten(reply.text, 1500));
  const sources = safeChatSources(reply.sources).map((source, index) => `<a href="${escapeTelegramHtml(source.url)}">[${index + 1}] ${escapeTelegramHtml(shorten(source.title, 60))}</a>`);
  const sections = [`<b>💬 ${telegramUi[locale].chatTitle}</b>`, body];
  // In the bot a check is a command, not a page.
  const pages = safeChatPages(reply.pages).filter(page => page !== "check")
    .map(page => `<a href="${escapeTelegramHtml(new URL(CHAT_PAGES[page], webUrl).href)}">${escapeTelegramHtml(chatPageLabel(page, locale))}</a>`);
  if ([...sections, ...sources].join("\n\n").length > 3600) sections[1] = escapeTelegramHtml(shorten(reply.text, 300));
  const disclaimer = `<i>${botCopy[locale].disclaimer}</i>`;
  const links: string[] = [];
  for (const source of sources) {
    if ([...sections, ...links, source, disclaimer].join("\n\n").length < 3900) links.push(source);
  }
  if (links.length) sections.push(`<b>🔗 ${botCopy[locale].sources}</b>\n${links.join("\n")}`);
  if (pages.length) sections.push(`↗ ${pages.join(" · ")}`);
  return (links.length ? [...sections, disclaimer] : sections).join("\n\n");
}
