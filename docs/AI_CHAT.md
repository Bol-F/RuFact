# The RuFact helper (AI chat)

Web: `/chat`. Telegram: `/chat` or the localized AI chat keyboard button.

The chat helps people use RuFact: how to check a text, what a result means, how the bot works, where the settings, history, limits and privacy information are. **It does not check facts and does not say whether anything is true.** It has no web search. A question about a fact gets a fixed answer that sends the person to the check: on the website a button opens the check page with the text already in the box, in Telegram the answer names `/check`. Until 21 December 2026 the chat answered factual questions from web sources; the owner decided that this is the check's job.

## How an answer is made

1. `localChatReply` (`lib/chat-local.ts`) answers without any provider:
   - whole-message greetings, thanks, "who are you", "what can you do";
   - a question typed exactly as in the guide, which includes the three suggested questions on the chat page;
   - a whole arithmetic equation, which is a claim, so it is sent to the check like any other.
2. Otherwise one Gemini request (`lib/server/ai-chat.ts`) with the instructions from `chatInstructions` (`lib/server/ai-chat-core.ts`). The model must answer:
   - `CHECK` for a statement or a question about any fact, news or general knowledge;
   - `OTHER` for a request that is not about RuFact (writing, translating, coding, advice);
   - or up to four plain sentences from the guide, followed by a `PAGES:` line.
3. `readChatAnswer` reads that text and fails closed. When `CHECK` or `OTHER` stands anywhere in it, the person sees a fixed text written in code (`claimReply`, `offTopicReply`), never the model's words. A text without the `PAGES:` line did not follow the rules and is not shown. Page ids are matched against `CHAT_PAGES` in `lib/chat.ts`. Links, site names and @names that are not in the guide are removed.

A model can still make a mistake: it may answer a fact question as if it were about the site. The instructions forbid it, and nothing in the reply looks like a check result, but this is not a proof that it never happens.

## The guide

`lib/chat-guide.ts` is all the helper knows, in three languages, plus the questions and answers of the `/faq` page (`lib/i18n.ts`). When a page, a limit, a button or a command changes, change the guide too. `tests/chat.test.mjs` checks that the guide uses the result names from `lib/verdict-copy.ts`, that every page exists, and that every suggested question is answered without a model.

## Configuration and quotas

The chat needs `GEMINI_REVIEW_ENABLED=true` and the server-only `GEMINI_API_KEY`; it does not need `TAVILY_API_KEY`. Production also requires Redis REST credentials and `RATE_LIMIT_HASH_SECRET`. Telegram uses its existing token and webhook secret. Never expose secrets with `NEXT_PUBLIC_`.

The first model asked is `gemini-3.1-flash-lite` (`BACKUP_GEMINI_MODEL`), so that chatting does not use up the main model's daily requests for checks. If it fails or takes longer than 12 seconds, the configured `GEMINI_MODEL` is asked once. Free limits are counted per model and per Google project. A model request counts towards the chat's own limits in `lib/server/rate-limit.ts` (`CHAT_RATE_LIMIT_MAX_REQUESTS`, by default 5 per 5 minutes per client, and `CHAT_DAILY_MAX_REQUESTS`, 100 a day for the website and the bot together); local answers do not. On the website every question, also one with a local answer, counts towards the 200 requests a day of its network or account; in the bot it counts towards the 100 messages ([SECURITY.md](SECURITY.md#дневные-лимиты-бота-и-адресов)). The chat makes no web search, so it takes nothing from the source checks.

## Data and safety

- Nobody can ask before agreeing to the privacy policy: without the cookie `rufact_agreed` the route answers 428, and the bot asks for the agreement first.
- When somebody is signed in and saving is on, the website's conversation is also saved in the account for 30 days, where the site's owner can read it ([HISTORY_DESIGN.md](HISTORY_DESIGN.md)). Conversations in the bot are not saved there.
- Google Gemini receives the last questions and answers (at most three exchanges plus the new question). Tavily receives nothing from the chat. Do not submit confidential data.
- Questions are capped at 2000 characters. Only alternating user/assistant text is accepted, never system messages, tool calls, attachments or provider settings. Total context is capped at 10,000 characters and JSON at 32,000 bytes. A `topic` field from an older page is ignored.
- A short follow-up ("So is it true?") is not carried to the check, because it means nothing alone. "Check this text" puts the question into this tab's `sessionStorage` (`lib/check-draft.ts`), not into an address. The check page reads it once and does not start the check by itself. Starting a new chat or signing out deletes it.
- React renders AI text as text; Telegram uses escaped HTML. Conversations saved before this change still open with their old sources, but those answers are not sent to the model as context.
- Web conversation uses versioned, bounded `sessionStorage` for this browser tab. Refreshing, navigating away and returning, or changing language preserves completed messages. Up to 30 exchanges remain visible. New conversation or End chat clears the transcript. Normal tab closure clears session storage; a browser's session-restoration feature may restore it, so use End chat on shared devices. Storage failures fall back to memory without preventing chat. In-flight requests and unsent drafts are not persisted.
- Telegram stores up to three exchanges under hashed identities in Redis, expiring after 30 minutes of inactivity. Its separate chat-mode preference has no expiry and is removed by `/stop`, `/check` or `/forget`. `/new` clears context and keeps chat active; `/stop` ends chat and clears context. Expiring conversation text never silently switches back to fact checking. Telegram retains messages under its own policies. A prepared reply that Telegram has not accepted yet is kept for up to 24 hours; the mark that a message was answered, without its text, for 48 hours.
- Provider errors produce an unavailable response. Provider exceptions are not logged or returned with secrets. Requests are time-bounded; the SDK's own retries are off.
- Telegram conversation leases serialize messages. Deduplication and cached replies avoid another generation on normal delivery retries, but crashes can still lead to duplicate transport delivery.

## Verification

```bash
npm run test:chat
npm run test:telegram
npm run typecheck
npm run lint
npm run build
npm run test:e2e -- tests/e2e/chat.spec.ts
```

Browser tests mock the model. After a deployment ask one question about the site and one about a fact, on the website and in the bot, and check that the second one is sent to the check.
