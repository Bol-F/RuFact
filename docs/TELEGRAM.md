# Telegram bot

This document describes how [@RuFact_bot](https://t.me/RuFact_bot) is set up, what it accepts, what it stores and how it
handles deliveries from Telegram.

The bot runs inside the Next.js application, at `POST /api/telegram/webhook`. It checks pasted and forwarded texts with
the same engine as the website ([VERIFICATION.md](VERIFICATION.md)), offers the RuFact helper ([AI_CHAT.md](AI_CHAT.md))
and takes Telegram Stars payments ([PAYMENTS.md](PAYMENTS.md)). It answers in Uzbek, Russian or English and reads Uzbek
in the Latin and the Cyrillic script. It does not need the Python ML service. The code is in `src/modules/telegram`
(`application`: parsing, dialogue and formatting; `server`: wiring and the daily count; `infrastructure`: Bot API and
Redis; `copy`: texts and keyboards) and in `src/app/api/telegram/webhook/route.ts`.

## Settings

All settings are server-only. Never give them the prefix `NEXT_PUBLIC_` and never commit their values.

| Variable | Meaning |
| --- | --- |
| `TELEGRAM_BOT_TOKEN` | token from [@BotFather](https://t.me/BotFather) |
| `TELEGRAM_WEBHOOK_SECRET` | independent random secret, 32–256 characters from `A–Z a–z 0–9 _ -` |
| `TELEGRAM_WEB_APP_URL` | HTTPS origin of the website, used in buttons and links; default `https://rufact.vercel.app` |
| `TELEGRAM_BOT_USERNAME` | with `SESSION_SECRET`, turns on `/login`, the sign-in to the website |
| `TELEGRAM_FORWARD_ORIGIN_ENABLED` | only `true` adds a note about the channel of a forwarded post; off by default |

Checks also need the Gemini and Tavily settings. Production needs the Redis credentials and a `RATE_LIMIT_HASH_SECRET`
of at least 32 characters; without them the bot answers no message. See [OPERATIONS.md](OPERATIONS.md).

## Set up and register

One bot serves checks, chat and payments. Create another one only for a separate installation.

1. Print a webhook secret with `node scripts/setup-telegram.mjs secret`. Store it, the bot token and
   `TELEGRAM_WEB_APP_URL` in `.env.local`.
2. Set the same values in the production environment and deploy.
3. Run `npm run telegram:setup -- register`, then `npm run telegram:setup -- status` to read the state of the webhook.

`register` changes the live bot. It first sends an empty update to the deployed address, to prove that the secret there
is the same. Then it stores the command menus and sets the webhook for the updates `message` and `pre_checkout_query`,
with at most four connections. Confirmed payments and refunds arrive inside `message`. Waiting updates are not dropped.
Telegram chooses the menu by the language of the app, with Uzbek for every language other than Uzbek, Russian and
English; `/uz`, `/ru` and `/en` change only the language of the replies. Until a person chooses, the replies follow the
language of the app in the same way. `/agree`, `/language` and `/login` work but are not in the menus.

## Commands

| Command | Effect |
| --- | --- |
| `/start`, `/help` | instructions; any unknown command gives the same text |
| `/agree` | accepts the privacy policy; the button below the question does the same |
| `/check`, `/check <text>` | leaves the chat; with a text, checks it |
| `/chat`, `/chat <question>` | opens the helper; the next messages are questions to it |
| `/new`, `/stop` | both clear the conversation; `/new` starts another one, `/stop` ends the chat |
| `/uz`, `/ru`, `/en`, `/language` | language of the replies; `/language` shows the three buttons |
| `/login` | button that signs the person in to the website, when sign-in is configured |
| `/donate`, `/donate <number>` | voluntary support in Telegram Stars |
| `/paysupport`, `/terms` | payment help; terms of voluntary support |
| `/privacy` | what is sent, stored and for how long, with a link to the full policy |
| `/forget` | deletes the settings and the conversation, and takes the agreement back |

**The agreement comes first.** Until the person agrees to the privacy policy, the bot does not look at the text and
keeps nothing of it. Only the language, `/privacy`, `/terms`, `/donate`, `/paysupport`, `/login`, `/stop` and `/forget`
work. A new version of the policy asks everybody again. A forwarded `/agree` or `/forget` has no effect, because the
words are somebody else's. `/forget` also ends the recording of the account on the website; [SECURITY.md](SECURITY.md)
describes these records.

## What is checked and answered

- Only private chats with people. Groups, bots, edited messages and other updates are acknowledged and ignored.
- Text and captions up to 5,000 characters. A longer text, which the rich text editor allows, gets the answer that it is
  too long. Questions in the chat may have 2,000 characters.
- A message from Telegram's rich text editor has nested blocks (`rich_message`) instead of `text`. The bot reads them in
  order as plain text, one line for each paragraph, list item or table row. It reads the captions of media, but leaves
  out the media, rows of buttons and unknown blocks. Above its size limits it reads nothing, because a check of a part
  would look like a check of the whole.
- Images, voice messages and documents are not read. The reply points to the website, where files can be uploaded.
- A forwarded message is always checked, even while the chat is on, and the chat stays on. "Today" and "yesterday" in a
  channel post mean the day Telegram gives for the original post.
- An arithmetic equation, for example `2+2=5`, is calculated exactly, with no search and no model. A text that is only
  an official exchange rate is answered from the table of the Central Bank. Neither uses up a source check. While the
  chat is on, the helper calculates nothing and points to `/check`.

**Channels are not collected.** The bot checks only posts that a person sends or forwards; the owner decided this on
13 December 2026. The Bot API cannot read the history of a channel. As read on that day, section 1.5 of the
[Telegram API terms](https://core.telegram.org/api/terms) forbids applying AI to collected Telegram data, and section
4.3 of the [terms for bot developers](https://telegram.org/tos/bot-developers) forbids building AI products from the
content of channels, but allows data that people send themselves with a consent they can withdraw. A bot inside a
partner's channel is possible only by agreement and after legal advice. This is a reading of the terms, not a legal
opinion.

With `TELEGRAM_FORWARD_ORIGIN_ENABLED=true` the reply also says whether the channel of a forwarded post is in the
reviewed registry. A channel counts only by its numeric ID, never by its name, handle or check mark. The note does not
change the verdict. No channel in the registry has an ID yet, so every channel is reported as not verified.
`npm run review:registry -- --channel-id uz.cbu`, with `TELEGRAM_BOT_TOKEN` in the environment, asks Telegram for an ID
and prints a proposal for the reviewers ([data/review/README.md](../data/review/README.md)); it changes nothing.

Replies are escaped Telegram HTML of at most about 4,000 characters. Claims appear whole, with the reason, the
correction and the quotation; one that does not fit is left out, and the reply says so, because a cut sentence could
lose the word "not". When the search or the model fails, the reply says that the sources could not be checked and gives
no verdict.

## Limits

| Counted | One Telegram account | Everybody, website and bot together |
| --- | --- | --- |
| Messages | 10 in 60 seconds; 100 in a UTC day, plus the daily checks of a paid plan | no common limit |
| Source checks | 5 in 300 seconds | 30 a day |
| Questions that need the model | 5 in 300 seconds | 100 a day |

- The daily limit protects the free database, which allows 500,000 commands a month for the whole site
  ([SECURITY.md](SECURITY.md)). The last two rows are defaults; paid plans have limits of their own
  ([PAYMENTS.md](PAYMENTS.md)).
- Every delivery counts, also a repeated one, but not the other photos of an album, which arrive without text.
- On a used-up day the bot still answers `/paysupport`, `/terms`, `/privacy` and `/login`, deletes with `/stop` and
  `/forget` (10 more times a day), and takes payments. Each server mentions the limit at most once a minute.
- A firewall rule that counts by address must leave out the webhook: all messages come from Telegram's addresses.

## What is stored

Redis keys start with the namespace and a hash of the bot token, and name a person only by a keyed hash. After a new
token the bot therefore starts with empty settings and asks for the agreement again. Payment records do not depend on
it.

| Data | Kept for |
| --- | --- |
| Agreement to the policy | 365 days |
| Language | 30 days |
| Chat mode | until `/stop`, `/check` or `/forget` |
| Last three exchanges of the chat | 30 minutes after the last answer |
| Prepared reply, until Telegram has accepted it | at most 24 hours |
| Mark that an update is finished, without any text | 48 hours |
| Daily counters | 2 days |

Texts sent for a check are not archived. The conversation is saved only while the agreement is still there, in one
atomic step, because the account may be deleted on the website while an answer is being written.

## Delivery and retries

The route compares the secret header in constant time before it reads the body. Payments are handled first, because
Telegram waits only 10 seconds for the answer to a checkout. Then the message is counted, and two leases of 90 seconds,
one for the update and one for the conversation, keep the same work from running twice.

The status is 200 for an update that is finished, ignored or [too large](#size-of-an-update), 401 for a wrong secret,
415 or 400 for a body that is not JSON, and 503 when the bot is not configured, still busy with the update, or failed.

- After 503 Telegram delivers the update again. The repeated delivery reuses a stored reply and does not search again.
  If the person has blocked the bot (`403` from Telegram), the delivery counts as finished.
- Delivery is at least once. If the process stops after Telegram has accepted a reply and before Redis has stored the
  mark, the person gets the reply twice.
- The function may run for 60 seconds, a source check for 25 and sending a reply for 8. A job queue, which much more
  traffic would need, is not implemented.

### Size of an update

The route accepts a body of at most 600,000 bytes. A limit of 24,000 bytes, used until December 2026, left long Cyrillic
posts without an answer. Telegram's published server source says (read on 2026-12-24):

- It writes every character outside ASCII as `\uXXXX`: six bytes for a Cyrillic letter, twelve for an emoji
  ([JsonBuilder.cpp](https://github.com/tdlib/td/blob/f10611ee1f03f91ddae8185483a1ccfd3d664668/tdutils/td/utils/JsonBuilder.cpp)).
- It keeps no update over 524,288 bytes (`MAX_EVENT_LENGTH`), so it never sends a larger one
  ([TQueue.cpp](https://github.com/tdlib/td/blob/f10611ee1f03f91ddae8185483a1ccfd3d664668/tddb/td/db/TQueue.cpp)).
- It repeats an update after every status outside 200–299, at last every one to two minutes, until the update is 24
  hours old. The messages of one chat wait in one queue, so nothing the person sends later arrives before that, not even
  a `successful_payment`
  ([WebhookActor.cpp](https://github.com/tdlib/telegram-bot-api/blob/5df614c91dab8662cfbb24a501ec89949fdcfebb/telegram-bot-api/WebhookActor.cpp)).

Sizes calculated on 2026-12-24 with the same escapes, not measured on live updates:

| Update | Bytes |
| --- | --- |
| 4,096 characters of Russian prose, forwarded from a channel | about 21,500 |
| the same with 30 bold parts and 15 links | about 24,700 |
| 4,096 Cyrillic letters without a space | about 25,400 |
| the same with 100 links and 100 custom emoji, as a reply to an equal message, with a quote | about 103,500 |
| 32,768 Cyrillic letters, the most the [rich text editor](https://telegram.org/blog/communities-editor-invisible-messages) takes | about 200,000 |

The limit is a little above what Telegram's server can send, so it stops only a body that is not an ordinary update.
Such a body gets status 200, because any other status would make Telegram repeat it for a day and hold back later
messages. It leaves one log line without its content and gets no reply, because its sender is known only after reading
all of it.

## Tests and checks after a release

```bash
npm run test:unit -- telegram
npm run test:e2e -- tests/e2e/telegram-webhook.spec.ts
```

The tests replace Telegram and the providers, so they do not prove that the live token or the quotas work. After a
release, send `/start`, `/uz` and a short claim to the real bot, and compare one of the linked sources by hand. If
`pendingUpdates` in the status grows, read `lastError`, compare the production settings with `.env.local`, deploy again
and run `register`.
