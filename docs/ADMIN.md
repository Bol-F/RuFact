# Accounts, admin panel and holidays

This document describes accounts and what is stored about them, the panel at `/admin`, and the holiday decorations. It is
for the person who operates the site and for developers who change these parts.

The code is in `src/modules/account` (sign-in, saved texts, pictures), `src/modules/activity` (visits, actions, account
records), `src/modules/privacy` (agreement, `/privacy`), `src/modules/admin` (access, panel) and `src/modules/holidays`
(calendar, storage, drawings). The panel has the pages `/admin`, `/admin/accounts/<key>` and `/admin/holidays`.

## Switching it on

A changed variable on Vercel reaches new deployments only, so every change needs a redeployment. General deployment steps
are in [OPERATIONS.md](OPERATIONS.md).

### Sign-in, saved texts and recording

| Setting | Value | Needed for |
| --- | --- | --- |
| `SESSION_SECRET` | random text, at least 32 characters; signs the cookies and is the source of the encryption keys | sign-in |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` | token and name of the bot, the name with or without `@`; in BotFather, `/setdomain` must name the site's domain | sign-in |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | database; `KV_REST_API_URL` and `KV_REST_API_TOKEN` also work | sign-in |
| `HISTORY_ENABLED` | `true` | saved texts, sign-in link in the header |
| `PRIVACY_OPERATOR` | name of the person or company that answers for the data, 2 to 120 characters | recording |
| `PRIVACY_CONTACT` | e-mail address or `https://` address, for example `https://t.me/example` | recording |
| `PRIVACY_DATABASE_COUNTRY` | country of the database, two capital letters such as `DE`; Vercel → Storage → database shows the region | recording |

- Without `HISTORY_ENABLED=true` no texts are saved and the header shows no sign-in link. People can still open `/account`,
  sign in and out, and delete their records.
- Visits and actions are recorded only when the privacy policy can say who keeps them. While one of the three `PRIVACY_`
  settings is missing or malformed, nothing is recorded; the site works and still asks for the agreement. Everybody sees
  all three on `/privacy`. Removing one stops the recording; stored data stays until its end and can still be
  deleted, and only the panel shows it. Accounts that agreed earlier can still save texts until `HISTORY_ENABLED` is removed too.

### The panel

1. Sign in on the site and open `/account`. It shows the account's Telegram ID, a number.
2. In Vercel, open Settings → Environment Variables and set `ADMIN_TELEGRAM_IDS` to that number for Production.
3. Redeploy with "Use existing Build Cache" ticked and wait until the deployment is Ready.
4. Open `/account` again and press "Open the panel". The first time, the panel asks for a confirmation in Telegram,
   because the sign-in is older than the setting.

`ADMIN_TELEGRAM_IDS` holds up to ten numbers separated by commas, never usernames, because a username can pass to another
person. One malformed entry empties the whole list, so a typing error lets nobody in. Whoever takes over an admin's Telegram
account can open the panel, so admins should turn on two-step verification (Telegram: Settings → Privacy and Security).

**Before you add a second admin,** change the texts that say that only the site's owner sees the records: the policy, the
account page, the helper and the bot (`copy` in the modules `privacy`, `activity`, `chat` and `telegram`).

### Checking the database

Each record has its own end inside the database. This needs the command `HSETEX`, which Redis has since version 8. The unit
tests run without a database, so check the real one before the first release and after moving to another database:

```bash
npm run check:records -- --live-redis
```

The command (`scripts/check-records-store.mjs`) reads the database address and token from `.env.local`. It creates made-up
people under a random key prefix and tries agreeing, visits, limits, ends, saved texts, pictures, deleting, erasing and ended
sign-ins. It touches only its own keys and removes them. It prints one JSON line without credentials: `status` (`passed`,
`failed`, or `skipped` without `--live-redis`), `checksPassed`, `cleanup` (whether the test keys are gone) and, after a
failure, `problem`: the check that was not true, or the kind of error and the last check that passed. A failure gives exit
code 1. If the database does not know `HSETEX`, the site records nothing: agreeing fails, and the server log says "An
agreement could not be stored."

### Taking access away

- **Remove an admin.** Remove the number, redeploy and wait until the deployment is Ready. Earlier Vercel deployments keep
  their old settings and use the same database, so keep Deployment Protection on or delete those deployments.
- **The panel is open in another browser.** Confirm in a new browser; this closes the earlier session. Signing out in the
  new browser alone does not. "Sign out everywhere else" on `/account` also ends the ordinary sign-in there.
- **A device is lost.** First end its Telegram session (Settings → Devices), otherwise its holder can confirm again. Then
  confirm in another browser. Telegram may refuse to end other sessions for about a day after a sign-in on a new
  device. Until then, remove the number from the setting and redeploy.
- **Close the panel for everybody.** Holidays that were added keep showing, so switch them off in the panel first.

## Who gets into the panel

| Visitor | Pages under `/admin` | `/api/admin/*` |
| --- | --- | --- |
| Not signed in, not an admin, or an ended sign-in | "page not found", 404 | empty 404 for every method |
| Admin with the ordinary sign-in only | asks for a confirmation in Telegram | 401 `confirm` |
| Admin, confirmed in the last 12 hours | the panel | works |
| Admin, while the database does not answer | "the database isn't answering" | 503 `unavailable` |

The server decides this on every request in `adminAccessFor` (`src/modules/admin/server/admin.ts`). Every admin page and
route asks it first, and a unit test fails when a new one does not.

- **A cookie of its own.** The ordinary sign-in lasts 400 days, which is too long for the panel. `rufact_admin` lasts 12
  hours and is HttpOnly, SameSite=Strict, Secure in production, signed with a separate key and bound to the admin's ID.
- **Every new Telegram sign-in of an admin opens the panel**, also on somebody else's computer. Sign out before leaving it.
- **One browser at a time.** The server remembers one session for each admin, as a hash. A new confirmation closes the
  earlier session, and signing out ends it for copied cookies too. A replaced cookie can neither open nor close the panel.
- **One Telegram confirmation opens the panel once**, because its signed data could remain in an address or a log.
- **Requests from other sites are refused**: exact `Origin`, JSON only, at most 4,000 bytes, no CORS, no framing.
- **Limits**: 120 API requests a minute and 40 sign-ins a day for each admin. Telegram's signature is checked before
  anything is counted, so made-up requests cannot use up the admin's sign-ins.

The 404 hides the data, not the existence of the panel: Next.js names the page's script files even in the 404 answer. That
code holds no data and no secret. Methods that no browser uses, such as TRACE, get an error from Next.js itself.

## Sign-in

Telegram confirms who a person is; the site has no passwords and sees no phone number. The site opens the bot with a one-time
code, and the bot answers with a button that leads back to `/account` with data signed by Telegram. The server accepts this
data for ten minutes, and the page removes it from the address bar at once. The sign-in completes by itself only in the
browser that started it. Any other browser shows the name and Telegram ID and asks first, so a crafted link cannot sign a
person into somebody else's account. The bot's side is in [TELEGRAM.md](TELEGRAM.md).

The cookie `rufact_session` lasts 400 days and is HttpOnly, SameSite=Lax and Secure in production. It holds the Telegram ID,
its end, and the time and number of the sign-in, all signed. The number is derived from Telegram's signed data, so the same
data cannot bring an ended sign-in back. Opening `/account` renews a cookie older than a day; time and number stay the same.
Signing out ends that number on the server, so a copied cookie stops working. Signing in again ends the earlier sign-in of
the same browser.

## The agreement

Nobody can use the site's services before agreeing to the privacy policy. A box stands wherever a person checks a text,
uploads a file, asks the helper, signs in or buys a plan. The bot has a button and the command `/agree`.

- **The server decides.** Without the cookie `rufact_agreed`, checks, uploads, chat questions, buying a plan and saving
  texts answer `428 {"error":"agree"}`. This check comes before every limit and database command.
- **Without agreement** people can read every page, change settings, support the project, and sign in to delete
  stored data. Nothing new is recorded about them.
- **The cookie** holds the version of the policy, not a name, and lasts 365 days. Signing out, deleting the account and
  taking the agreement back clear it, so that the next person at the same computer is asked too.
- **For an account, its row in the database is the only proof.** Every script that records or saves checks it in the same step.
- **Signing in agrees only with a tick made next to that button** in the last ten minutes. An older cookie may belong to
  somebody else, so it only renews an agreement that the account already has.
- **Taking it back** is on `/privacy`. The page asks once, but wants no confirmation in Telegram, because stopping must be as
  easy as agreeing. Saved texts and the list of browsers go at once, visits and the name after 30 days, and this browser is
  signed out. The picture and the bot's language stay. `/forget` in the bot also ends the records, but it signs nobody out
  on the site, and texts saved there stay until their end or until the person deletes them.

**When the policy changes in substance**, raise `NOTICE_VERSION` in `src/modules/activity/domain/activity.ts`. Everybody is
then asked again on the site and in the bot, and nothing new is recorded until they agree. The present version is 2, from
December 2026. Version 1 promised that nobody else reads saved texts. People who agreed only to version 1 can delete their
records at once with one button, and their older texts stay closed to admins.

A new kind of data, recipient or period must first be added to `src/modules/privacy/copy/privacy-texts.ts` and
`src/modules/activity/copy/activity-copy.ts`, in three languages. A new route that takes a text or a file, sells something or
saves something must call `hasAgreed` after the origin check, before limits and database, and must be added to the list in
`tests/unit/account/account-routes.test.mjs`.

## What is stored

Records exist only for people who agreed, on the site while signed in or in the bot, from that moment on. Other visitors
leave no record; their requests are only counted (see [SECURITY.md](SECURITY.md)).

| Record | Contents | Kept |
| --- | --- | --- |
| Account | Telegram ID, first name, @username, day of the agreement, last visit | 365 days after the last visit |
| Visit | time, IP address, approximate country and city, browser, system, kind of device, model if the browser tells it, language, first page | 30 days, the latest 100 |
| Action | time and kind: sign-in, sign-out, check, chat, upload, plan, saving on or off, check or chat in the bot; for sign-in and sign-out also address and device | 30 days, the latest 200 |
| Browser | hash of the sign-in's number, time of the sign-in, last visit, device | 365 days, the latest 20 |
| Checked text | the text only, up to 5,000 characters; no verdict and no sources | 30 days, the latest 20 |
| Chat | questions, answers and source links, up to 20,000 characters; the oldest turns are dropped | 30 days after the last message, the latest 5 |
| Picture | a random pattern that no other account has, one of 4,096; add options in `src/modules/account/domain/avatar.ts` before they run out | as long as the account |

- **Room.** At most 500 accounts are recorded, deleted ones included for their 30 days, and at most 200 people can have saved
  texts. After that the site works for new people but stores nothing about them. Nobody is removed to make room. The numbers
  stand in `src/modules/activity/domain/activity.ts` and `src/modules/account/domain/history-payload.ts`.
- **Visits.** A visit begins with the first page after 30 minutes without one. If that page is left before its report goes
  out, the next page sends it. Only the site's own public pages are named; any other address is stored as "other", and
  parameters are never stored. Country and city come from Vercel's headers and are often wrong for phones. Safari and Firefox
  do not tell the model.
- **The bot** gets neither an address nor a device from Telegram. It adds only the time and kind, never the text.
- **Never recorded:** cookie values, the full browser identification, and hidden characteristics such as fonts or screen size.
- **Saving texts** is on from the agreement. Switching it off on `/account` deletes all saved texts.

### Encryption and keys

Names, addresses, devices, pages and texts are sealed with AES-256-GCM (`src/modules/account/application/sealing.ts`). The keys
are derived from `SESSION_SECRET`, one for texts and one for records, and each value is bound to the place where it lies.
Somebody who sees only the database sees times and hashes. This is not end-to-end encryption: whoever has the database and the
secret can read everything. A new `SESSION_SECRET` signs everybody out and makes stored data unreadable. After such a change,
delete `<ns>:people:*`, `<ns>:history:avatars` and `<ns>:history:avatars-used`. In all keys, `<ns>` is the setting
`RATE_LIMIT_NAMESPACE`, by default `rufact`.

| Key | Holds | Kept |
| --- | --- | --- |
| `<ns>:people:accounts` | one field for each account: agreed version (with `-` when saving is off), times, sealed name and ID | 365 days after the last visit |
| `<ns>:people:deleted`, `<ns>:people:last` | deleted accounts; sealed address and device of the last visit, for the panel's list | 30 days |
| `<ns>:people:log:<hash>` | visits, actions and browsers of one account | 30 days, browsers 365 days |
| `<ns>:history:<hash>`, `<ns>:history:users` | saved texts and chats; who has some | 30 days for each item |
| `<ns>:history:avatars`, `<ns>:history:avatars-used` | pictures of accounts | until the account is deleted |
| `<ns>:ended:<hash>`, `<ns>:ended-all:<hash>` | one ended sign-in, without account or time; when all sign-ins of an account ended | 400 days |
| `<ns>:requests:<kind>:<hash>:<day>` | number of requests of one account on a day | 2 days |
| `<ns>:admin:session:<id>`, `<ns>:admin:login:<hash>`, `<ns>:admin:rate:<id>` | hash of the open panel session; used confirmation; request counter | 12 hours; 15 minutes; 1 minute |
| `<ns>:admin:log`, `<ns>:admin:openings` | what admins did; which accounts they opened; both with the admin's Telegram ID | 1 year, at most 1,000 and 5,000 entries |
| `<ns>:holidays` | own holidays and changes to the calendar | until deleted |

## What people can do themselves

- **See** on `/account` their saved texts and chats, whether and since when they have agreed, and after a deletion the day when
  the rest is erased. Visits, IP addresses, places, devices, actions and the list of browsers are shown only in the panel
  (the owner's decision of 27 December 2026). The page says that they are recorded, that only the site's owner sees them, and
  where to ask.
- **Switch off saving**, or delete single texts and chats. This works without an agreement.
- **Sign out everywhere else.** This needs a Telegram confirmation from the last ten minutes. It also ends sign-ins that no
  list shows. A single browser can be signed out only in the panel.
- **Delete the account**, after the same confirmation. The page first says what happens:

| Gone at once | Visible to admins for 30 more days | Kept for its own time |
| --- | --- | --- |
| saved texts and chats, picture, settings in the bot, list of browsers; every sign-in ends | Telegram ID, name, @username, visits with IP addresses, devices, actions | payment receipts and an active plan ([PAYMENTS.md](PAYMENTS.md)), request counts, codes of ended sign-ins, admin log |

The 30 days are an end inside the database, not a job that has to run, and deleting again does not extend them. The panel
shows the date and has "Erase now" for a person who asks for it. Whoever returns within the 30 days gets a new account;
"Erase now" then removes only the old records. If a deletion fails midway, the person is still signed in and can repeat it.
Every change names the account that the page shows. If somebody else has signed in since then in the same browser, the
server does nothing and the page loads again.

### When somebody asks what is recorded about them

The policy tells people to write to `PRIVACY_CONTACT`, and Uzbekistan's law on personal data (ZRU-547) gives them a right to
an answer. Nobody but an admin can look it up:

1. Make sure that the request comes from the person themselves. Ask them to sign out on the site, tick the box and sign in with
   Telegram again at a minute that you name. Send something only if the panel shows "Signed in" for that account at that
   minute. A name, a Telegram ID and a @username prove nothing: others can know them, and a @username can pass to another
   person while the panel still shows the old one.
2. Open the account in the panel and send what it shows: who, visits, actions, browsers. Opening it is logged as always.
3. To correct or delete something, let the person delete the account on `/account`, then use "Erase now" if they want the rest
   gone before the 30 days are over.

## What an admin sees and can do

`/admin` lists the accounts with plan, last visit, IP address and device, and searches by name, @username or ID. The page of
one account shows devices, activity, checked texts, chats and the names of the site's cookies. Its address holds a hash,
never a Telegram ID. The admin can end one or all sign-ins of an account and erase what is left of a deleted one. The admin
cannot change an account or act for it; the admin's own account is managed on `/account`.

- **Older texts stay closed.** Only items first saved after the agreement to version 2 can be read; the page shows how many
  are closed. A chat counts as old as its first question. The site's owner decided on 24 December 2026 that admins can read
  saved texts, and the policy says so.
- **Cookie values are never shown.** The value of `rufact_session` works like a password, and the site does not store it.
- **Looking is logged.** Opening an account is written down once a day for each admin and account, before anything is shown.
  If the note cannot be written, the page shows nothing. Not logged are the admin's own account and the list, which shows the
  last address and device of everybody; `/privacy` tells people about the list.
- **Changes are logged**: sign-ins to the panel, changes to holidays, ended sign-ins and erased accounts. The log names an
  account by its hash, so it no longer leads to a person once the records are gone. The panel shows the last 20 entries.
- **No traces elsewhere.** The pages are kept in no cache, the Back button asks the server again, and server logs get no
  names, IDs, addresses or texts.

**Further protection.** The account always comes from the signed cookie, never from the request. Saved texts are shown as text
only, and the source links of a chat are checked again. Of a chat the server takes only the newest question and answer and
adds them to what is stored, so what a tab holds from before the sign-in or from somebody else never gets into the account.
One database script checks the account and writes, so a save cannot undo a deletion. Daily limits for each account and
sign-in protect the database's monthly allowance; see [SECURITY.md](SECURITY.md).

**Known limits:**

- If the database does not answer while somebody signs out, the browser forgets the cookie but a copy stays valid until "Sign
  out everywhere else". A panel session then lasts until its 12 hours are over or until the next confirmation.
- Signing out clears the chat of that tab; other open tabs keep theirs until they are closed.
- Telegram's signed data can stay in the host's request logs, where it is useless after ten minutes.
- How long the database supplier keeps its own backups was not found in its documents.

**Questions for a lawyer.** The code keeps what the policy promises. Whether the policy is enough under Uzbekistan's
[law on personal data](https://lex.uz/docs/4396428) is an open legal question. A lawyer should look at the agreement as a
condition for using the site, admins reading people's texts, keeping data for 30 days after a deletion, people under 18,
registration, and a database outside Uzbekistan.

## Holidays

On a holiday the site shows a decoration. It appears and disappears by itself, without a release. Fourteen holidays come
every year, the ten of Uzbekistan and four others. They stand in `src/modules/holidays/domain/calendar-days.ts`, switched on.

| Holiday | Days with the decoration | Decoration | Drawing |
| --- | --- | --- | --- |
| New Year | 25 December to 5 January | `snow` | falling snow, a string of lights |
| Defenders of the Motherland Day | 14 January | `ribbons` | ribbons in the colours of the flag |
| Chinese New Year | the eve and the first seven days | `dragon` | a red paper dragon, lanterns |
| Valentine's Day | 13 and 14 February | `hearts` | paper hearts |
| Women's Day | 7 and 8 March | `tulips` | tulips |
| Navruz | 20 to 23 March | `blossom` | an apricot branch, falling petals |
| Ramazon Hayit, Qurbon Hayit | three days each | `crescent` | a crescent, stars on threads |
| Day of Memory and Honour | 9 May | `storks` | white storks |
| Independence Day | 31 August to 2 September | `fireworks` | fireworks |
| Teachers' and Mentors' Day | 1 October | `leaves` | plane leaves and a book |
| Diwali | the day, the one before and the one after | `lamps` | small oil lamps |
| Halloween | 30 and 31 October | `pumpkins` | carved pumpkins with a light inside |
| Constitution Day | 8 December | `ribbons` | the same as on 14 January |

### Sources of the dates

Nine of the Uzbek holidays are those of [article 208 of the Labour Code](https://lex.uz/uz/docs/-6257288). The tenth,
[14 January](https://lex.uz/docs/112115), is an official date but not a day off. Feasts that follow the moon have one date for
each year in the file, looked up on 24 December 2026:

- **Chinese New Year**, until 2036, from the
  [Hong Kong Observatory](https://www.hko.gov.hk/en/gts/time/calendar/text/files/T2027e.txt). Do not calculate it with the
  calendar built into Node.js, which is wrong by one day for 2027.
- **Diwali**, until 2036, compared with [Drik Panchang](https://www.drikpanchang.com/hindu-festivals/diwali/diwali.html).
- **Ramazon Hayit and Qurbon Hayit**, until 2032. These dates are expected ones, and the panel marks them so. Uzbekistan
  names the day shortly before, by a [decision of the President](https://president.uz/oz/lists/view/9019). It can be a day
  earlier or later. When it is announced, change the dates in the panel.

**When a list ends**, the holiday stops coming and leaves the panel; no date is invented. The two Hayits end first, after
their dates of 2032. Before that, look up the next years, add them to the `day` record of the holiday in `calendar-days.ts`,
and run `npm run test:unit -- holidays`.

### What an admin can change

- **Calendar holidays** can be switched off, which also holds for later years, and on again. They can get other dates for
  one year: the first day at most 45 days from the usual one, the last day at most 45 days after the first. "Usual dates"
  brings the calendar back. They cannot be renamed or deleted. The database holds only these changes.
- **Own holidays**, up to 40, have a name in Uzbek, Russian and English (up to 60 characters each), a decoration, a first and
  a last day (both included, up to 120 days) and a switch. They come once and need new dates for another year. The form and
  the server use the same rules (`src/modules/holidays/domain/holiday.ts`), and the server decides.
- **Days follow Tashkent time** (UTC+5 all year), wherever the visitor is. An open page changes at midnight there.
- **When two holidays overlap**, the one that starts later is shown. The panel then says "Another holiday is showing".
- **A preview** shows a decoration to the admin only, in that tab, until a reload. Nothing is saved.

### What visitors get

`/holidays.json` holds the names, decoration and days of holidays that are switched on and run or start within 14 days,
without ids or drafts. It is built once and served as a file, so opening a page costs no database command. A change in the
panel rebuilds it, otherwise this happens at most every five minutes. So visitors see a change on their next page load, at
the latest after about five minutes; the admin's own tab follows at once.

- **Requests that bypass the stored copy** are limited: one server reads the list at most 10 times a minute, all servers
  together at most 1,000 times a UTC day. When the day is used up, visitors keep the present list until 05:00 in Tashkent.
- **When the database does not answer**, the route fails on purpose, and Next.js keeps the last good copy. After a change in
  the panel there is no copy, so no decoration shows until the list can be read again. What was switched off never returns.
  A build and the development server have no copy to keep, so they use the calendar without the admin's changes.
- **A missing list or a drawing that cannot be loaded** gives an ordinary page, never an error.
- **Visitors can switch decorations off** on `/profile`. The switch shows only during a holiday or while decorations are
  off. The choice stays in the browser and is sent nowhere.

### Decorations

The site's own code draws all twelve decorations. The panel accepts no files, addresses or scripts, so the content security
policy stays strict. A decoration lies behind the text, lets clicks through, is hidden from screen readers and moves nothing
on the page. The chat stays plain, and so does the panel outside a preview. With reduced motion it is a still picture. It is
hidden in print and in forced colours. Nothing flashes. Its code loads only on its own holiday.

**Movement** starts in `src/modules/holidays/ui/motion.ts` through the Web Animations API. Do not write `animation:` in the
holiday stylesheets: React listens for the events of CSS animations, so every new round of a snowflake would wake the page. Put
an HTML element around a drawing that turns or grows as a whole, because Chrome cannot hand a moving `<svg>` to the graphics
side. Animate only `translate`, `rotate`, `scale`, `transform` and `opacity`. On 23 December 2026, on a processor slowed down
four times, the CSS version used up to 66 % of the processor at rest and the present approach under 1 % (sample size not
recorded). `tests/e2e/holidays.spec.ts` counts style recalculations at rest to guard this.

**To add a decoration** (paths are under `src/modules/holidays`):

1. Add its name to `DECORATIONS` in `domain/holiday.ts`. The compiler then lists the places that need it.
2. Add its name and the suggested holiday, in three languages, to `copy/holiday-copy.ts`.
3. Draw it in `ui/<Name>Scene.tsx` inside `HolidayStage`, with the still picture in its own stylesheet, as in `ui/tulips.css`.
4. Register it in `ui/HolidayLayer.tsx`.
5. Look at it at 360, 390, 820, 1024 and 1440 pixels, light and dark, in three languages. The browser tests pick it up.

## Routes, database cost and tests

Request bodies, answers and error codes are in [API.md](API.md).

| Route | Purpose |
| --- | --- |
| `POST /api/auth/telegram`, `POST /api/auth/logout` | sign in with Telegram's signed data; sign out |
| `POST /api/agreement`, `POST /api/visit` | agree or take the agreement back; report a visit |
| `GET` and `POST /api/account` | whether the account has agreed; sign out everywhere else, delete the account |
| `GET` and `POST /api/history` | read, save and delete texts; switch saving on or off |
| `POST /api/admin/accounts`, `POST /api/admin/holidays` | act on an account; change holidays |
| `GET /holidays.json` | public list of holidays |

| Action (counted on 24 December 2026 on the production build with a stand-in database) | Database commands |
| --- | --- |
| Panel: list of accounts; one account; changing a holiday; ending sign-ins; erasing | 8; 14; 19; 19; 15 |
| Sign-in with the tick; without; sign-out | 17 to 23; 8 to 10; 2 to 6 |
| Agreeing; agreeing again; taking it back; `/forget` | 17; 9; 12; 5 |
| Start of a visit; next pages within 30 minutes; record of a check, chat question or upload | 10 or 11; 0; 4 |
| `/account`: the agreement (counted on 27 December); saved texts; deleting the account | 5; 8; 17 |

The first request of a day costs one more. A page view without a visit to report and a stranger at the panel cost nothing. By
calculation (10 or 11 commands, 30 days), 1,000 visits a day by people who agreed take 300,000 to 330,000 of the 500,000
commands that the free plan has in a month.

**Rules for new code**, besides those in [API.md](API.md):

- Record an action with `recordAction(id, kind)`. It takes a word from `ACTION_KINDS`, never a text, and runs after the
  answer, so its failure does not disturb the person.
- Do not count sign-ins with `rateLimitSupportRequest`. It shares a daily budget with invoices, so a stranger could use up
  everybody's sign-ins.
- Send `POST /api/visit` only from a browser with the cookie `rufact_visits`, so that other page views cost nothing.

```bash
npm run test:unit -- account activity admin holidays privacy tooling
npm run test:e2e -- tests/e2e/admin.spec.ts tests/e2e/admin-accounts.spec.ts tests/e2e/holidays.spec.ts
npm run test:e2e -- tests/e2e/account-signin.spec.ts tests/e2e/account-records.spec.ts tests/e2e/agreement.spec.ts
```

The unit tests also compare the periods named in the policy with the constants in the code. The browser tests show every
decoration on a phone and a desktop, with reduced motion and at midnight. `privacy.spec.ts`, `saved-history.spec.ts` and
`daily-limits.spec.ts` cover the policy page, saved texts and used-up days. Without a database the development server keeps
accounts, sessions and holidays in memory. A production build never does; there the panel stays closed.
