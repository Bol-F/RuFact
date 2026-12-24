# AI chat: the RuFact helper

This document describes the helper on the page `/chat` and behind the bot command `/chat`: what it answers, how its
replies are controlled, and what is limited and stored.

The helper explains how to use RuFact: checking a text, reading a result, the bot, settings, history, limits and
privacy. **It does not check facts, does not say whether anything is true, and has no web search.** By a decision of 21
December 2026 that is the job of the check alone ([VERIFICATION.md](VERIFICATION.md)). A question about a fact gets a
fixed text. On the website a button carries the question to the check page; in the bot the text names `/check`.

## How an answer is made

1. `localChatReply` (`src/modules/chat/application/local-reply.ts`) answers without a model when the whole message is a
   greeting, thanks, "who are you" or "what can you do", or repeats a question of the guide, such as the three suggested
   ones. An arithmetic equation is a claim, so it is sent to the check.
2. Otherwise one request goes to Gemini with the guide and the rules from `chatInstructions`
   (`application/chat-reply.ts`). The model must reply `CHECK` to a statement or question about any fact, `OTHER` to a
   request that is not about RuFact, or with up to four plain sentences from the guide and a last line `PAGES:`.
3. `readChatAnswer` (same file) decides what the person sees:
   - If `CHECK` or `OTHER` stands anywhere in the text, a text written in code is shown, never the words of the model.
   - A text without the `PAGES:` line did not follow the rules and is not shown.
   - Page names are matched against `CHAT_PAGES` (`domain/chat.ts`). Links, site names and @names that are not in the
     guide are removed.

The model can still make a mistake and treat a question about a fact as one about the site. The rules forbid it, and
nothing in the reply looks like a check result, but this is no proof that it never happens.

The guide is `src/modules/chat/copy/chat-guide.ts`, in three languages, together with the questions and answers of the
site (`src/shared/i18n/i18n.ts`). It is all the helper knows. When a page, a limit, a button or a command changes, the
guide must change too. The unit tests check that it uses the result names of the site, that every page exists, and that
every suggested question is answered without a model.

## Settings and limits

The chat needs `GEMINI_REVIEW_ENABLED=true` and `GEMINI_API_KEY`, but not `TAVILY_API_KEY`. In production it also needs
Redis and `RATE_LIMIT_HASH_SECRET` ([OPERATIONS.md](OPERATIONS.md)).

| Limit | Value |
| --- | --- |
| Questions that reach the model, per address on the website and per account in the bot | `CHAT_RATE_LIMIT_MAX_REQUESTS`, 5 in `CHAT_RATE_LIMIT_WINDOW_SECONDS`, 300 |
| The same, for the website and the bot together | `CHAT_DAILY_MAX_REQUESTS`, 100 a day |
| Every question on the website, also one with a local answer | part of the 200 requests a day and 10 a minute that checks and questions share ([SECURITY.md](SECURITY.md)) |
| Every question in the bot | one of the 100 messages a day ([TELEGRAM.md](TELEGRAM.md)) |
| One question; the conversation sent with it; the JSON body | 2,000 characters; 7 messages and 10,000 characters; 32,000 bytes |

The first model asked is `gemini-3.1-flash-lite`, so that the chat does not use up the daily requests of the main model,
which the checks need. If it fails or takes more than 12 seconds, the model of `GEMINI_MODEL` is asked once. The whole
answer takes at most 25 seconds. The chat uses no search credits. The request and the response are in [API.md](API.md).

## Data and safety

- Nobody can ask before agreeing to the privacy policy: the website answers 428, and the bot asks for the agreement.
- Google Gemini receives the new question and at most the last three exchanges. Tavily receives nothing. Personal or
  confidential data does not belong in the chat.
- The client may send only alternating user and assistant texts, never system messages, tool calls or provider settings.
- On the website the conversation stays in the `sessionStorage` of the tab: up to 30 exchanges, also after a refresh or
  a change of language. "New conversation", "End chat" and signing out delete it. Closing the tab does so too, but a
  browser that restores its session can bring it back, so "End chat" is the safe choice on a shared device.
- For somebody who is signed in and has saving switched on, the conversation is also stored in the account until 30 days
  after its last message, and the owner of the site can read it. Conversations in the bot are not stored there; the bot
  keeps the last three exchanges for 30 minutes ([TELEGRAM.md](TELEGRAM.md)).
- "Check this text" passes the question to the check page through `sessionStorage`, never through an address. The page
  reads it once and does not start the check. A follow-up of less than 40 characters is not passed on, because alone it
  means nothing; only an equation is.
- Replies are shown as text on the website and as escaped HTML in Telegram. Provider errors are not logged or shown.

## Tests

```bash
npm run test:unit -- chat telegram
npm run test:e2e -- tests/e2e/chat.spec.ts
```

The tests replace the model. After a release, ask one question about the site and one about a fact, on the website and
in the bot, and make sure that the second one is sent to the check.
