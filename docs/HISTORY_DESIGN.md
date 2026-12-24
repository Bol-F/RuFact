# Account history (Telegram sign-in)

Optional server-side history of checked texts and AI chat conversations. Off by default.

## Switching it on
Vercel variables: `HISTORY_ENABLED=true`, `SESSION_SECRET` (32+ random characters), `TELEGRAM_BOT_USERNAME`,
plus the existing `TELEGRAM_BOT_TOKEN` and Redis (`KV_REST_API_URL` / `KV_REST_API_TOKEN`).
In BotFather: `/setdomain` → the site's domain. Redeploy.

Sign-in: the site opens `t.me/<bot>?start=login`; the bot replies with a `login_url` button that returns to `/account` with signed data. No phone number, code or third-party script. The data arrives as query parameters, so it can appear in the host's request logs until it expires.

## What is stored
- Checks: the submitted text only, not the verdict or sources. At most 20.
- Chats: questions, answers and source links. At most 5 conversations, 20 000 characters each.
- 30 days per item. The user can delete one item, or switch history off, which deletes everything.

This is longer than the 24-hour retention of decision D2 for submitted texts. It applies only to a signed-in
user who switched history on. The period is `HISTORY_RETENTION_SECONDS` in `src/modules/account/domain/history-payload.ts`.

## Threats and controls
| Threat | Control |
| --- | --- |
| Reading another user's history | The storage key comes only from the signed session cookie; no user id is accepted from the client |
| Cross-site requests | Writes need a same-origin `Origin`; cookie is HttpOnly, SameSite=Lax; no CORS |
| Same avatar twice, or a user changing it | Assigned by one Redis script from unused combinations; no write API. The record (HMAC user key → four words) does not expire and stays after history is switched off; deleting the account removes it |
| Running out of avatars, or rotating `SESSION_SECRET` | 4,096 combinations; add options before they run out. A new secret orphans the avatar records, so delete `avatars` and `avatars-used` when rotating |
| Staying signed in | The cookie lasts 400 days and `/account` renews it. Each sign-in has a random number. Signing out ends that number on the server, so a copied cookie stops working too; `/account` can also end other sign-ins or all of them (`src/modules/account/application/ended-sessions.ts`, kept as hashes for 400 days). Rotating `SESSION_SECRET` signs everyone out |
| Automatic completion | Only when the returning address carries the one-time code this browser made in the last 10 minutes; otherwise the person confirms the account |
| Forged sign-in | Telegram HMAC on the bot's `login_url` data, at most 10 min old, confirmed by the person or matched to this browser's one-time code |
| Leaked Redis contents | Values are AES-256-GCM encrypted (key derived from `SESSION_SECRET`), user ids are HMAC pseudonyms |
| Stored script injection | Rendered as text; source links pass `safeChatSources` |
| Filling the free plan | At most 200 users, size and count caps, expiry; 100 reads, 300 saves and 100 deletions per user and day, fewer for a single sign-in, see [SECURITY.md](SECURITY.md#лимиты-вошедшего-аккаунта) |
| Next person at the same browser | Signing out clears the tab chat; other open tabs keep theirs until closed |
| Silent sign-in by a crafted link | The visitor confirms the Telegram account before it is used |
| Save racing "delete everything" | One Lua script checks the consent flag before writing |

Limits: the server holds the key, so this is not end-to-end encryption. When the database does not answer, signing out
clears the cookie, but copies of it stay valid until "Sign out everywhere else" after the next sign-in. Changing
`SESSION_SECRET` makes stored history unreadable. The Lua scripts can be tried on the real database with
`npm run check:records -- --live-redis` (see [ADMIN.md](ADMIN.md)).
