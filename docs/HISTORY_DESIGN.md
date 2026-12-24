# Account history (Telegram sign-in)

Server-side history of checked texts and AI chat conversations, for people who are signed in. It is on from the moment they
agree to the privacy policy, and they can switch it off on `/account`. Without the setting below the site saves nothing.

## Switching it on
Vercel variables: `HISTORY_ENABLED=true`, `SESSION_SECRET` (32+ random characters), `TELEGRAM_BOT_USERNAME`,
plus the existing `TELEGRAM_BOT_TOKEN` and Redis (`KV_REST_API_URL` / `KV_REST_API_TOKEN`).
In BotFather: `/setdomain` → the site's domain. Redeploy.

Sign-in: the site opens `t.me/<bot>?start=login`; the bot replies with a `login_url` button that returns to `/account` with signed data. No phone number, code or third-party script. The data arrives as query parameters, so it can appear in the host's request logs until it expires.

## What is stored
- Checks: the submitted text only, not the verdict or sources. At most 20.
- Chats: questions, answers and source links. At most 5 conversations, 20 000 characters each.
- 30 days per item, for a chat from its last message. The user can delete one item, or switch saving off, which deletes everything.

This is longer than the 24-hour retention of decision D2 for submitted texts. It applies only to a signed-in
user who agreed. The period is `HISTORY_RETENTION_SECONDS` in `src/modules/account/domain/history-payload.ts`.

**The site's owner can read these texts** in the [admin panel](ADMIN.md#what-the-admin-sees-and-can-do). The owner decided this
on 24 December 2026, and the policy that people agree to says so. Texts first saved before a person agreed to that policy (version 2)
stay closed: each item carries the time it was first saved.

## When something is saved
The account's row in `<ns>:people:accounts` is the only place that says whether texts are saved: `2` means yes, `2-` means the
person switched it off, anything else means no agreement to the current policy. The script that saves reads this row in the same
step, so nothing can be saved after somebody took the agreement back or deleted the account.

`POST /api/history` answers 409 `off` when saving is switched off, 428 `agree` without the agreement, 507 `full` when there is no
room for the history of one more person (200 people), 412 `changed` when the chat was deleted or continued elsewhere meanwhile, and 400
`invalid`. `GET /api/history` names the same states in `saving`: `on`, `off`, `agree`, `full`.

Of a chat the server takes only the newest question and answer and adds them to what it has. What a tab still holds from before the
sign-in, or from somebody else, therefore never gets into an account.

## Threats and controls
| Threat | Control |
| --- | --- |
| Reading another user's history | The storage key comes only from the signed session cookie; no user id is accepted from the client |
| Cross-site requests | Writes need a same-origin `Origin`; cookie is HttpOnly, SameSite=Lax; no CORS |
| Same avatar twice, or a user changing it | Assigned by one Redis script from unused combinations, and only while the account's row says that the person agreed, so an account deleted a moment ago gets none; no write API. The record (HMAC user key → four words) does not expire and stays after history is switched off; deleting the account removes it |
| Running out of avatars, or rotating `SESSION_SECRET` | 4,096 combinations; add options before they run out. A new secret orphans the avatar records, so delete `avatars` and `avatars-used` when rotating |
| Staying signed in | The cookie lasts 400 days and `/account` renews it. Each sign-in has a random number. Signing out ends that number on the server, so a copied cookie stops working too; `/account` can also end other sign-ins or all of them (`src/modules/account/application/ended-sessions.ts`, kept as hashes for 400 days). Rotating `SESSION_SECRET` signs everyone out |
| Automatic completion | Only when the returning address carries the one-time code this browser made in the last 10 minutes; otherwise the person confirms the account |
| Forged sign-in | Telegram HMAC on the bot's `login_url` data, at most 10 min old, confirmed by the person or matched to this browser's one-time code |
| Leaked Redis contents | Values are AES-256-GCM encrypted (key derived from `SESSION_SECRET`), user ids are HMAC pseudonyms |
| The admin reads texts nobody agreed to show | Only items first saved after the agreement to version 2 are opened; the opening is written down before anything is shown |
| Stored script injection | Rendered as text; source links pass `safeChatSources` |
| Filling the free plan | At most 200 users, size and count caps, expiry; 100 reads, 220 saves and 100 deletions per user and day, fewer for a single sign-in, see [SECURITY.md](SECURITY.md#лимиты-вошедшего-аккаунта) |
| Next person at the same browser | Signing out clears the tab chat and the agreement, so the next person is asked themselves; other open tabs keep their chat until closed |
| Sign-in by a crafted link, to have a visitor's texts saved in the sender's account | Nothing happens by itself. The page shows the name and the Telegram ID, says that texts will be saved in that account, and asks to go on only if it is the visitor's own |
| Save racing "delete everything" | One Lua script checks the account's row before writing |

Limits: the server holds the key, so this is not end-to-end encryption. When the database does not answer, signing out
clears the cookie, but copies of it stay valid until "Sign out everywhere else" after the next sign-in. Changing
`SESSION_SECRET` makes stored history unreadable. The Lua scripts can be tried on the real database with
`npm run check:records -- --live-redis` (see [ADMIN.md](ADMIN.md)).
