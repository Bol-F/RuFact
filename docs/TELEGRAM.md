# RuFact Telegram bot

The bot checks pasted and forwarded text using the same server-side Tavily search and Gemini assessment as the website. It returns a verdict, explanation, claims and source URLs, and offers a separate source-grounded AI chat mode. Uzbek Latin and Cyrillic, Russian and English are supported. It does not present the Russian statistical model's accuracy as multilingual fact-checking accuracy.

Whole supported arithmetic equations are a local exception: `2+2=4` is confirmed,
and `2+2=5` is contradicted with the correction `2+2 = 4`. The exact bounded
calculator also works in chat mode. These replies contain no invented sources or
probabilities and use no search/Gemini quota; general abuse limits still apply.

## Create the bot

1. RuFact already uses [@RuFact_bot](https://t.me/RuFact_bot). Reuse it; do not create a second bot for support. For a separate installation only, create your own bot through the official [@BotFather](https://t.me/BotFather).
2. Save the token in `.env.local` as `TELEGRAM_BOT_TOKEN`. Never paste it into chat or commit it.
3. Generate a separate webhook secret:

   ```bash
   node scripts/setup-telegram.mjs secret
   ```

4. Save it as `TELEGRAM_WEBHOOK_SECRET`. Set `TELEGRAM_WEB_APP_URL=https://rufact.vercel.app` (or your production website origin).

## Deploy and activate

Add the three Telegram variables to the Vercel **Production** environment and redeploy. The app also needs the existing `GEMINI_API_KEY`, `TAVILY_API_KEY`, `GEMINI_REVIEW_ENABLED=true`, Redis REST credentials, and `RATE_LIMIT_HASH_SECRET` (at least 32 characters). Production fails closed without Redis protection. The Telegram source check does not require the ML service to be running.

With the same values in local `.env.local`, run:

```bash
npm run telegram:setup -- register
npm run telegram:setup -- status
```

Registration verifies the deployed secret, creates the localized command menu and registers `https://rufact.vercel.app/api/telegram/webhook` with `allowed_updates: ["message", "pre_checkout_query"]`. Successful payments arrive within `message`, not a separate update type. It does not discard pending updates. Run registration only after the owner approves deployment; this feature's implementation does not register or modify a live webhook. [Telegram's API documentation](https://core.telegram.org/bots/api#setwebhook) explains delivery and secret headers.

Command menus are registered separately for `uz`, `ru` and `en`, with Uzbek as the
fallback. Telegram chooses the menu from its client's language; `/uz`, `/ru` and
`/en` change bot replies independently, not the Telegram client's own language.

## Use

- **First the agreement.** Before anything is checked or answered, the bot asks the person to read the privacy policy and press **I agree** or
  send `/agree`. Until then it does not look at the text and keeps nothing of it. The mark `agreed:<hashed id>` holds the version of the policy for
  365 days; a new version (`NOTICE_VERSION`) asks everybody again. A forwarded "/agree" does not count. The last turns of a chat are stored only while the mark is still there, in one step: the
  account may be deleted on the website while an answer is being written. Without agreeing these still work:
  the language, `/privacy`, `/terms`, `/donate`, `/paysupport`, signing in to the website, `/stop` and `/forget`. If the person has an account on the
  site or signs in later, agreeing here also lets the account agree: see [ADMIN.md](ADMIN.md#first-the-tick).
- `/start` or `/help`: instructions and data processing notice.
- `/chat` or **AI chat**: open the helper, which explains how to use RuFact, then send questions and follow-ups normally without repeating the command. It does not check facts: it sends such questions to `/check`. Follow-ups use the last three exchanges. Chat questions are limited to 2000 characters. See [AI_CHAT.md](AI_CHAT.md).
- `/new` or **New conversation**: clear context and keep chat active.
- `/stop` or **End chat**: clear context and return to fact-check mode. `/check`, with or without text, also exits chat mode.
- `/uz`, `/ru`, `/en`: save the response language for 30 days. Initially the bot uses Telegram's supported language or Uzbek.
- Send or forward a text message: check it against online sources. A forwarded message is checked even while AI chat is on, and chat stays on. "Today" and "yesterday" in it mean the day Telegram says the original was posted, not the day it was forwarded. A text that is only an official Central Bank rate is answered from the bank's table and uses none of the user's checks.
- `/check your text`: explicit text check.
- `/privacy`: explain third-party processing and temporary storage, with a link to the site's `/privacy`.
- `/forget`: remove language preference, chat mode and conversation context, and take the agreement back. Nothing new is recorded about the account from then on, on the website either; what was recorded, with the name and the Telegram ID, ends within 30 days. Texts saved on the website stay until their own time is up; the answer links to `/account`, where they can be deleted at once.
- `/donate` or **❤️ Support RuFact**: voluntary Stars support menu with **5 / 10 / 25** presets. `/donate 7` or another whole-number amount from **1 to 10,000 Stars** creates a one-time invoice only when explicitly enabled; this is an application safety cap. Chat/check mode and conversation history stay unchanged.
- `/paysupport`: monitored payment-help/refund contact, available even after ordinary message quota is exhausted.
- `/terms`: voluntary support, receipt-retention and payment-confirmation notice.

Maximum input: 5000 characters. A longer text, which Telegram Premium allows, gets the answer that it is too long. A message from Telegram's rich text editor (`rich_message`) has blocks instead of `text`. The bot reads them in order as plain text, one line for each paragraph, list item or table row ([rich-message.ts](../src/modules/telegram/application/rich-message.ts)); it leaves out rows of buttons, media and blocks it does not know. Captions are analyzed as text; images, voice, and document contents are not extracted by the bot. Each reply links to the website for file uploads. Private chats only; group, bot and unsupported updates are acknowledged without checking content.

## Reviewed channels

A forwarded post is a source only when its channel's numeric ID is in the reviewed registry (`data/registry`). A name, a handle or a check mark is not enough, and a `t.me` link in search results never counts. No channel has an ID yet, so no post counts yet. To look one up for the two reviewers, with the bot's token in the environment:

```bash
npm run review:registry -- --channel-id uz.cbu
```

It asks Telegram's `getChat` only about handles that the institution's own site links to. It prints a proposal and changes nothing. The bot, the website and the v2 API share one engine; `TELEGRAM_VERIFY_V5` no longer exists.

## Delivery, limits and storage

Replies use escaped Telegram HTML with verdict markers, section headings and compact links. Chat replies omit redundant input quotations and omit sources/disclaimers for local greetings. The persistent, mode-aware reply keyboard offers checking, AI chat, language, help and the website; chat mode adds New conversation and End chat. The support button appears only when Stars support is enabled. Chat mode stays active until explicitly exited, even when its content expires after 30 minutes of inactivity. The mode preference has no TTL; `/stop`, `/check` or `/forget` removes it. See [AI_CHAT.md](AI_CHAT.md) for provider limits and privacy details.

The webhook verifies a 32–256-character secret before reading a JSON body of at most 600,000 bytes ([why so many](#size-of-an-update)). Incoming messages are limited to 10 per minute and 100 per UTC day per hashed Telegram identity; whoever has a plan gets its checks on top. The other photos of an album arrive as messages without text; they are neither counted nor answered. On a used-up day the bot asks the database nothing more, except once in five minutes for a plan while plans are on sale. It still answers `/paysupport`, `/terms`, `/privacy` and `/login`, deletes with `/stop` and `/forget`, and takes payments ([why and how much](SECURITY.md#дневные-лимиты-бота-и-адресов)). Internet checks use the website's configured per-client limit and **the same shared daily provider budget**, so both entry points together stay within that budget. AI chat questions have a separate per-client and daily limit, also shared with the website. No public browser endpoint can supply the Telegram identity.

Redis keys use the application namespace and bot-token fingerprint. Atomic 90-second update and conversation leases serialize processing; a completed marker lasts 48 hours. The webhook acknowledges completion after sending the reply. Failed/in-progress deliveries return 503 so Telegram can retry; every delivery counts in the day of its sender. Cached replies avoid another provider call when sending fails. A person who has blocked the bot (`403`) cannot get the reply, so that delivery counts as finished. A reply cache is removed after successful delivery or expires after 24 hours. Fact-check inputs are not archived; AI chat temporarily retains up to three exchanges, expiring after 30 minutes of inactivity. Language preferences expire after 30 days.

Transport delivery is at-least-once: a crash after Telegram accepts a reply but before Redis records completion can still produce a duplicate reply. This does not guarantee exactly-once messaging. Slow checks may trigger retries while the lease prevents duplicate searches. The function duration is 60 seconds; source checking has a 25-second deadline and Telegram sending an 8-second deadline. At higher traffic, move processing to a durable queue.

### Size of an update

The limit was 24,000 bytes until December 2026, and the bot stayed silent on long Cyrillic posts. What Telegram's published
server source says (read on 2026-12-24):

- It writes every character outside ASCII as `\uXXXX`: six bytes for a Cyrillic letter, twelve for an emoji
  ([JsonBuilder.cpp](https://github.com/tdlib/td/blob/f10611ee1f03f91ddae8185483a1ccfd3d664668/tdutils/td/utils/JsonBuilder.cpp)).
- It keeps no update over 524,288 bytes, `MAX_EVENT_LENGTH`, so it never sends a larger one
  ([TQueue.cpp](https://github.com/tdlib/td/blob/f10611ee1f03f91ddae8185483a1ccfd3d664668/tddb/td/db/TQueue.cpp)).
- It repeats an update after every status outside 200–299, at last every one to two minutes, until the update is 24 hours
  old. The messages of one chat wait in one queue, so nothing the person sends later arrives before that, a
  `successful_payment` included ([WebhookActor.cpp](https://github.com/tdlib/telegram-bot-api/blob/5df614c91dab8662cfbb24a501ec89949fdcfebb/telegram-bot-api/WebhookActor.cpp)).

Calculated with the same escapes, not measured on live updates:

| Update | Bytes |
| --- | --- |
| 4,096 characters of Russian prose, forwarded from a channel | about 21,500 |
| the same with 30 bold parts and 15 links | about 24,700 |
| 4,096 Cyrillic letters without a space | about 25,400 |
| the same with 100 links and 100 custom emoji, as a reply to an equal message, with a quote | about 103,500 |
| 32,768 Cyrillic letters, the most the [rich text editor](https://telegram.org/blog/communities-editor-invisible-messages) takes | about 200,000 |

The limit is a little above what Telegram's server can send, so it only stops a body that is not an ordinary update. Such a
body gets status 200, one line in the log without its content, and no reply: its sender is known only after reading all of it.

## Verify

### Stars payments (disabled until owner approval)

Use the same bot token, secret webhook and Redis. New server-only settings are
`SUPPORT_STARS_ENABLED=false`, `SUPPORT_CONTACT_URL` (a real monitored HTTPS help
contact), `SUPPORT_RATE_LIMIT_MAX=5`, `SUPPORT_RATE_LIMIT_WINDOW_SECONDS=600`,
`SUPPORT_DAILY_LIMIT=100` (the bot has this many invoices a day to itself, and one account gets
a tenth of them) and reserved
`SUPPORT_WALLET_ENABLED=false`.
Strong webhook and rate-limit secrets, Redis credentials and a support contact
are all required before readiness can turn true. The optional AI keys/ML service
are not required by the payment flow.

Invoices use `XTR`, an empty `provider_token`, one price and no subscription.
Pre-checkout performs an atomic reservation and answers within a bounded
Redis/API budget; Telegram requires an answer within 10 seconds, including
delivery and cold-start time. Validate real latency in Telegram's test environment
before enabling acceptance. A verified `successful_payment` must match the
approved transaction, payer, amount, currency and unique charge ID before a
receipt and localized thank-you are produced. Confirmations bypass AI budgets and
remain processable after new invoices are disabled. Pending invoices are usable
for 15 minutes and retained for 24 hours; approved unpaid checkout metadata and
paid receipts are retained for 90 days. `/forget` does not erase those financial
records. Duplicate events cannot record a second receipt; a crash at send time
may still duplicate a thank-you message.

Full activation, isolated testing, reconciliation and manual refund procedure:
[SUPPORT.md](SUPPORT.md). Wallet remains unimplemented and unavailable.

### Existing bot verification

```bash
npm run test:telegram
npm run typecheck
npm run build
npm run telegram:setup -- status
```

Then send `/start`, `/uz`, and a short claim to the real bot. Confirm its response includes source links; compare a source manually. Unit tests mock providers and transport, so they do not validate your live token or provider quotas.

If pending updates increase, confirm Vercel environment values, redeploy, run `register` again, and inspect `status`. A quota/provider failure must say verification was unavailable; it must not label the text true by default.
