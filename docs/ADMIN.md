# Admin panel: accounts and holidays

Only the site's owner can open `/admin`. It has two parts:

- **Accounts** (`/admin`). The people who signed in and agreed to the privacy policy: who they are, when they come, from
  which IP address, with which device, what they did, the texts they checked and their AI chats. See
  [Accounts and their activity](#accounts-and-their-activity).
- **Holidays** (`/admin/holidays`). Fourteen holidays come by themselves every year. The owner can switch one off, move its
  dates and add holidays of their own. The site puts the decoration up and takes it down by itself, on Tashkent time. No
  release is needed.

- Code: `src/modules/admin` (who gets in, the panel), `src/modules/holidays` (rules, storage, drawings),
  `src/modules/activity` (visits, actions, the list on the account page) and `src/modules/privacy` (the tick, `/privacy`).
- Pages and routes of the panel: `src/app/admin`, `src/app/api/admin/holidays`, `src/app/api/admin/accounts`.
- Routes for everybody: `src/app/holidays.json`, `src/app/api/agreement`, `src/app/api/account`, `src/app/api/visit`.

## Switching it on

1. Sign in on the site and open `/account`. It shows your Telegram ID, a number.
2. In Vercel, Settings → Environment Variables, add `ADMIN_TELEGRAM_IDS` with that number, for Production.
3. Redeploy with "Use existing Build Cache" ticked, and wait until the deployment is Ready. Vercel gives a changed variable
   only to new deployments.
4. Open `/account` again and press "Open the panel". Because you signed in before the number was there, it asks for a
   confirmation in Telegram once.

The panel also needs what the sign-in needs: `SESSION_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`,
`HISTORY_ENABLED=true` and Redis. Several admins are possible: `111,222`, at most ten.

Turn on two-step verification in Telegram (Settings → Privacy and Security). Whoever takes over the admin's Telegram
account can open the panel.

**To take the panel away from somebody**, remove the number from the variable, redeploy and wait until it is Ready. Vercel keeps earlier
deployments at addresses of their own, with the settings they were built with and the same database. So check that
Deployment Protection is on for the project, or delete those deployments.

**Left the panel open somewhere?** Confirm in another browser. That closes the panel in the earlier one. Signing out in the
other browser is not enough. "Sign out everywhere else" on `/account` ends the ordinary sign-in there as well.

**Lost a phone or computer?** If Telegram was signed in there, first end that device's session in Telegram (Settings →
Devices). Otherwise whoever has it can confirm again. Then open the panel in another browser and confirm there.
Telegram may refuse to end other sessions for about a day after you sign in on a new device. Until then, take your number out
of the variable and redeploy.

## Who gets in

| Visitor | Page `/admin` | `/api/admin/*`, every method |
| --- | --- | --- |
| Not signed in, or signed in without being the admin | "page not found", 404 | empty 404 |
| The admin with the ordinary sign-in only | asks for a confirmation in Telegram | 401 |
| The admin, confirmed in the last 12 hours | the panel | works |
| The admin, confirmed in the last 12 hours, while the database does not answer | "the database isn't answering" | 503 |

The server decides this on every request, in `adminAccessFor` (`src/modules/admin/server/admin.ts`). Every admin page and
every admin route asks it first, and a unit test fails when a new one does not.

- **The admin is a number, never a name.** A `@username` can pass to somebody else. One malformed entry in the variable
  empties the whole list, so a slip lets nobody in.
- **The ordinary sign-in is not enough.** It lasts 400 days. The panel has a cookie of its own, `rufact_admin`: 12 hours,
  HttpOnly, SameSite=Strict, Secure, signed with a separate key and bound to the admin's Telegram ID. Every new sign-in of
  the admin through the bot gives it. So signing in on somebody else's computer opens the panel there and closes it here:
  sign out before you leave.
- **The panel is open in one browser at a time.** The server remembers one session for each admin, as a hash. A new
  confirmation closes the earlier session. Signing out where the panel is open ends it on the server, so a copied cookie
  stops working. A copy of an older cookie can neither open the panel nor close it.
- **One Telegram sign-in opens the panel once.** The signed data that Telegram sends back could be left in an address or
  a log; using it a second time opens nothing.
- **Nobody can use up the admin's sign-ins.** The site checks Telegram's signature first and counts afterwards, each
  account by itself: 10 sign-ins a day, an admin 40. Made-up requests cost no database command.
- **Other sites cannot act for the admin**: `SameSite=Strict`, an exact `Origin`, JSON only, no CORS, no framing.
- The admin is also held to 120 requests a minute.

The 404 hides the panel's data, not its existence. Next.js names the script files of the page even in the 404 answer, so a
curious person can find out that a panel exists and read its interface code. That code holds no data and no secret, and
the protection does not rest on it. Methods that no browser uses, such as TRACE, get an error from Next.js itself instead
of the 404.

## Holidays

### The ones that come by themselves

They stand in `src/modules/holidays/domain/calendar-days.ts` and are on from the start. The database holds only what the admin
changed about them.

| Holiday | Days with the decoration | Decoration |
| --- | --- | --- |
| New Year | 25 December to 5 January | `snow` |
| Defenders of the Motherland Day | 14 January | `ribbons` |
| Chinese New Year | the eve and the first seven days | `dragon` |
| Valentine's Day | 13 and 14 February | `hearts` |
| Women's Day | 7 and 8 March | `tulips` |
| Navruz | 20 to 23 March | `blossom` |
| Ramazon Hayit | three days | `crescent` |
| Qurbon Hayit | three days | `crescent` |
| Day of Memory and Honour | 9 May | `storks` |
| Independence Day | 31 August to 2 September | `fireworks` |
| Teachers' and Mentors' Day | 1 October | `leaves` |
| Diwali | the day, the one before and the one after | `lamps` |
| Halloween | 30 and 31 October | `pumpkins` |
| Constitution Day | 8 December | `ribbons` |

The Uzbek ones are the nine of [article 208 of the Labour Code](https://lex.uz/uz/docs/-6257288) and
[14 January](https://lex.uz/docs/112115), which is an official date but not a day off.

**Feasts that follow the moon** have a date for each year in that file, looked up on 24 December 2026:

- Chinese New Year up to 2036, from the [Hong Kong Observatory](https://www.hko.gov.hk/en/gts/time/calendar/text/files/T2027e.txt).
  Do not calculate it with the calendar built into Node.js: that is a day off for 2027.
- Diwali up to 2036, compared with [Drik Panchang](https://www.drikpanchang.com/hindu-festivals/diwali/diwali.html).
- The two Hayits up to 2032. **These dates are expected ones.** Uzbekistan names the day shortly before, by a
  [decision of the President](https://president.uz/oz/lists/view/9019), and it can be a day earlier or later. The panel says
  "expected". When the day is announced, change the dates in the panel.

When a list ends, that holiday simply stops coming and leaves the panel. Add the next years before that; the first lists to
end are those of the two Hayits, in 2032.

In the panel the admin can switch such a holiday off and on, give it other dates (at most 45 days away from the usual ones),
and go back to the usual ones. Changed dates count for one year only; the next year has its usual dates again. "Off" stays off
until the admin switches it on. Such a holiday cannot be renamed or deleted.

### The admin's own

A holiday has a name in Uzbek, Russian and English, a decoration, a first and a last day (both included) and a switch.
Limits: 40 holidays, 60 characters a name, 120 days. The rules are in `src/modules/holidays/domain/holiday.ts`; the form
and the server run the same ones, and the server decides. These come once: for the next year they need new dates.

### Both

- **Days follow Tashkent** (UTC+5 all year), wherever the visitor is. A page left open changes at midnight there.
- **When two overlap**, the one that starts later is shown: a short feast inside a long winter. The panel then says
  "Another holiday is showing" next to the other one.
- **Preview** shows a decoration to the admin alone, in that tab, until a reload. Nothing is saved.
- **A change shows** to visitors on their next page load, usually at once and at the latest after about five minutes. The
  admin's own tab follows at once.

### What visitors get

`/holidays.json` holds the names, the decoration and the days of holidays that are switched on and running or
starting within 14 days. No ids, no drafts and nothing about the admin are in it. It is built once and served from the
CDN like a file, so opening a page costs no server work and no database command. A change in the panel has it built again
(`revalidatePath`); otherwise that happens at most every five minutes.

Somebody can deliberately ask past that copy, and each such request reaches the server. So one server reads the list at
most ten times a minute and answers everything above that from its last read (`application/public-schedule.ts`). All servers
together read it at most 1,000 times in a UTC day (`server/holidays.ts`); the site itself needs up to 288 and one after each
change. When somebody has used that up on purpose, visitors keep the list they have until 05:00 in Tashkent.

When the database does not answer, `createPublicSchedule` throws on purpose: Next.js then keeps the last good copy and asks
again later. In both cases that holds only as long as nobody changes anything. A change in the panel removes the copy, so after
it there is no decoration at all until the list can be read again: what was switched off never comes back. Only a build and the development server get an empty list instead: they have no earlier copy to keep. In
the browser, a page left open starts and ends a holiday from the list it already has. No list at all, a broken answer or a
drawing that cannot be loaded means an ordinary page without a decoration, never an error.

Everybody can switch decorations off in the site's settings (`/profile`). The switch is there during a holiday, and at any
time for those who have switched them off. The choice stays in that browser (`rufact.holidays` in its storage) and is not
sent anywhere.

## Accounts and their activity

### First the tick

Nobody can use the site before they agree to the privacy policy. Where somebody would check a text, upload a file, ask the
helper, sign in or buy a plan, there is a box to tick with a link to `/privacy`. In the bot there is a button and `/agree`.

- **The server decides, not the page.** `/api/analyze`, `/api/extract`, `/api/chat`, buying a plan and saving a text answer
  `428 {"error":"agree"}` without the cookie `rufact_agreed`. That check comes right after the one for other sites and costs
  no database command.
- **What works without it:** reading every page, the settings, supporting the project, and signing in to see and delete what is
  stored already. Nothing new is stored about somebody who signs in without the tick.
- **The cookie** holds the version of the policy, not a name, and lives for 365 days. Signing out, deleting the account and taking
  the agreement back clear it: the next person at the same computer has to agree for themselves.
- **For somebody who is signed in, the account agrees too.** Its row in the database is the only thing that says so. Every
  script that records or saves something asks this row in the same step.
- **Signing in agrees only with a tick of its own.** The box next to the sign-in button counts for the account, for ten minutes. A cookie from
  before may be somebody else's, so it only renews an agreement that the account already has. When there is none, the sign-in
  works, the browser forgets the cookie, and `/account` shows the box.
- **When the policy changes in substance**, raise `NOTICE_VERSION` in `src/modules/activity/domain/activity.ts`. Everybody is
  then asked again, on the site and in the bot, and nothing new is recorded until they agree. Version 2 is from December 2026. Whoever
  agreed only to version 1 keeps that version's promise: one button deletes their records at once, and their older texts stay
  closed to the admin.
- **Taking it back** is on `/privacy` and as easy as agreeing. Saved texts go at once, visits and the name after 30 days, as after deleting
  the account. The person is signed out. `/forget` in the bot does the same for the account, except that texts saved on the site stay
  until their own time is up or the person deletes them there; nothing more is recorded, and the site asks again.

### Settings

Records are kept only when the policy can say who keeps them. So three settings in Vercel are needed, for Production, and a
redeploy as above:

| Setting | Holds | Example |
| --- | --- | --- |
| `PRIVACY_OPERATOR` | the name of the person or company that answers for the data | `Example Person` |
| `PRIVACY_CONTACT` | an e-mail address or an `https://` address, shown to everybody on `/privacy` | `https://t.me/example` |
| `PRIVACY_DATABASE_COUNTRY` | two capital letters: the country of the database. Vercel → Storage → the database shows its region | `DE` |

While one of them is missing or malformed, nothing is recorded. The tick is asked for all the same, and the site works.

**Taking one of these settings away stops the recording** at the next deployment. What is stored stays until its time is
up, and people can still see and delete it. The same holds when the text history is switched off (`HISTORY_ENABLED`): people can still
sign in and out on `/account` then.

### Try the database once

Each record has an end of its own inside the database, which needs a command Redis has only since version 8 (`HSETEX`).
The unit tests run without a database, so check the real one before the first release and after moving to another:

```bash
npm run check:records -- --live-redis
```

It needs the database's address and token in `.env.local`, as the site itself does. It makes up a few people under a
random name, goes through agreeing, visits, limits, ends, signing out, history, deleting and erasing, touches only its own keys and
removes them. It prints `"status":"passed"` or what was not true, never a credential.

If the command is missing, the site is safe but records nothing: agreeing fails with a message and the server's log says
"The database gave a record no end".

### Who is recorded

Everybody who is signed in and agreed, from that moment on, without a further question. Visitors who are not signed in leave no
record: the site does not know who they are, and their checks are only counted (see [SECURITY.md](SECURITY.md)). At most 500
accounts, deleted ones included for their 30 days. After that the site works for new people, but records nothing about them; nobody is
removed to make room.

### What is recorded

| What | Fields | Kept |
| --- | --- | --- |
| Account | Telegram ID, first name and @username as Telegram shows them, day of the agreement, last visit | until 12 months without a visit, or 30 days after deleting |
| Visit | time, IP address, approximate country and city, browser, system, phone or computer with its model if the browser tells it, language, first page | 30 days, the latest 100 |
| Action | time and kind: sign-in, sign-out, check, chat, upload, plan, history on or off, check or chat in the bot; for signing in and out also the address and the device | 30 days, the latest 200 |
| Browser | a hash of the sign-in's number, when it signed in, last visit, device | as the account, the latest 20 |
| Checked texts and AI chats | the text, encrypted, see [HISTORY_DESIGN.md](HISTORY_DESIGN.md) | 30 days, the latest 20 and 5 |

Saving texts is on from the agreement; the person can switch it off on `/account`, which deletes them. Texts from the bot are not
saved here, only the time.

Never recorded: the value of any cookie, addresses with their parameters (only the site's own pages by name, anything else is
"other"), and characteristics collected behind the person's back, such as fonts or screen size.

A visit begins with the first page after 30 minutes without one. If that page is left before its request has gone out, the
next page sends it. City and country come from Vercel's own headers and are
often wrong for phones. The model comes from the browser (`userAgentData`); Safari and Firefox do not give it. Telegram
gives a bot neither an address nor a device, so the bot adds only times.

### What people can do themselves, on `/account`

- See everything the panel shows about them. The IP address is shortened until they confirm in Telegram again: whoever sits
  at an open computer should not learn the addresses of its owner.
- Switch off saving texts, or delete single ones.
- Take the agreement back, on `/privacy`, see above. This needs no confirmation, because stopping must be as easy as agreeing.
- End one other sign-in, or all others. This needs a Telegram confirmation of the last ten minutes. The list is not
  complete: sign-ins from before the agreement are missing. The page says so and advises "sign out everywhere else" when in doubt.
- Delete the account, after the same confirmation.

Every change on this page, the tick included, names the account that the page shows. If somebody else has signed in since then in the same browser, the server
does nothing and the page loads again.

### After an account is deleted

The person reads this on the button's own question, before they press:

| At once | For 30 more days, visible to the admin | For their own time |
| --- | --- | --- |
| saved texts and chats, picture, settings in the bot, list of browsers; every sign-in ends | Telegram ID, name, @username, visits with IP addresses, devices and actions | receipts of payments and an active plan, limit counts, codes of ended sign-ins, the admin's log |

The 30 days are an end inside the database, not a job that has to run. The panel shows the date and has "Erase now" for somebody who asks
for it. When the person comes back within the 30 days, they get a new account; both they and the admin see the old records with the
date on which they go, and "Erase now" takes only the old ones.

### What the admin sees and can do

`/admin` lists people with their plan, last visit, IP address and device. `/admin/accounts/<key>` shows one of them: devices, everything
they did in one list, checked texts, chats, and which cookies the site uses. The key is a hash, so no Telegram ID ever stands
in an address. The admin can end one sign-in or all of them, and erase what is left of a deleted account. The admin cannot
change an account or act for it.

- **Texts from before the agreement stay closed.** They were saved while the site promised that nobody else reads them. The page
  says how many there are. A chat that goes on counts as old as its first question.
- **Cookies are shown by name and purpose, never by value.** The value of `rufact_session` works like a password: whoever saw it could enter
  that person's account. The site does not store it, so it cannot show it.

**Looking is written down.** Opening somebody's page is noted once a day for each person, before anything is shown; when the
note cannot be written, the page shows nothing. Ending a sign-in and erasing go to the ordinary log. Both name the account by its
hash, so after the 30 days the log no longer leads to a person. The list itself, with the last address and device of everybody, is not
noted. `/privacy` tells people all of this.

**Going back shows nobody.** The pages with accounts are kept in no cache. When the admin leaves one and comes back with the
Back button, the browser asks the server again, and without an open panel the answer is 404 (`client/fresh-page.ts`).

### What a lawyer should look at

The code keeps what the policy promises. Whether the policy is enough is a legal question. Open points under Uzbekistan's
[law on personal data](https://lex.uz/docs/4396428): agreeing as a condition for using the site, reading people's texts, keeping data for
30 days after deletion, people under 18, registration, and a database in the USA.

## Decorations

| Name in the code | What it shows | Drawn for |
| --- | --- | --- |
| `snow` | falling snow, a string of lights under the header | New Year |
| `ribbons` | ribbons in the colours of the flag | Defenders of the Motherland Day, Constitution Day |
| `dragon` | a red paper dragon circling the pearl, lanterns | Chinese New Year |
| `hearts` | paper hearts | Valentine's Day |
| `tulips` | tulips | Women's Day |
| `blossom` | an apricot branch, falling petals | Navruz |
| `crescent` | a crescent, stars on threads | the two Hayits |
| `storks` | flying storks | Day of Memory and Honour |
| `fireworks` | fireworks in the band | Independence Day |
| `leaves` | autumn leaves | Teachers' and Mentors' Day |
| `pumpkins` | carved pumpkins with a light inside | Halloween |
| `lamps` | small oil lamps | Diwali |

They are drawn by the site's own code. The panel picks one by name; it accepts no files, addresses or scripts, so the
security headers stay as they are.

Rules every decoration keeps:

- It lies behind the text, lets every click through and is hidden from screen readers.
- It moves nothing on the page and scrolls away with it. The chat stays plain, and so does the panel outside a preview.
- With "reduce motion" it is a still picture. The switch in the settings removes it.
- Nothing flashes.
- It loads only on its own holiday and weighs 3 to 5 KB. On other days the site carries about 5 KB for the schedule and the
  switch.

### Movement

Movement starts in `src/modules/holidays/ui/motion.ts`, not in the stylesheet, and this is deliberate. React listens for
the events of CSS animations, so each new round of each snowflake would wake the page. With the first version a decorated
page at rest kept up to two thirds of a slow phone's processor busy; now it is under one percent. To keep it that way:

- do not write `animation:` in `holiday.css`; the stylesheet draws the still picture only;
- put an HTML element around a drawing that turns or grows as a whole; Chrome cannot leave a moving `<svg>` to the graphics
  side;
- animate `translate`, `rotate`, `scale`, `transform` and `opacity`, nothing else.

`tests/e2e/holidays.spec.ts` counts style recalculations at rest and fails when one of these rules is broken.

### Adding a decoration

1. Add its name to `DECORATIONS` in `domain/holiday.ts`. The compiler then lists every place that needs it.
2. Give it a name in three languages and a suggested holiday in `copy/holiday-copy.ts`.
3. Draw it in `ui/<Name>Scene.tsx` inside `HolidayStage`, with its still picture in `ui/holiday.css`.
4. Register it in `ui/HolidayLayer.tsx`.
5. Look at it at 360, 390, 820, 1024 and 1440 pixels, light and dark, in all three languages. The browser tests pick it up
   by themselves.

## API

`POST /api/admin/holidays`, JSON up to 4 KB:

| Body | Does |
| --- | --- |
| `{ "action": "save", "holiday": { "names": { "uz", "ru", "en" }, "decoration", "from", "to", "on" } }` | adds a holiday |
| the same with `"id"` | changes that holiday, one of the admin's own |
| `{ "action": "dates", "id", "dates": { "from", "to" } }` | gives a yearly holiday other dates for the next time it comes; `null` for `dates` brings the usual ones back |
| `{ "action": "switch", "id", "on" }` | switches any holiday on or off |
| `{ "action": "remove", "id" }` | deletes one of the admin's own |

It answers `{ holidays, log }`, the whole list as it now is.

`POST /api/admin/accounts`, JSON up to 1 KB:

| Body | Does |
| --- | --- |
| `{ "action": "end-session", "account", "session" }` | ends one sign-in that is on this account's list |
| `{ "action": "end-all", "account" }` | ends every sign-in of this account |
| `{ "action": "erase", "account" }` | erases what is left of a deleted account; it answers `{ "erased": true }` |

The first two answer `{ signIns }`, the ones still open. The admin's own account answers 409 `own`: that is done on `/account`.

Errors of both: 400 `invalid` (for holidays with `problems` by field), 401 `confirm`, 403 `rejected`, 405 `method`, 409 `full`,
410 `missing`, 413 `large`, 415 `json`, 429 `limited`, 503 `unavailable`, and an empty 404 for everybody who is not the admin.
All routes go through `adminRequest` (`src/modules/admin/server/admin-request.ts`).

The person's own routes. Who is signed in comes only from the signed cookie:

| Route | Does |
| --- | --- |
| `POST /api/agreement` | `{ "agree": true, "version", "page", "locale", "model"? }` sets `rufact_agreed` and lets the account agree when somebody is signed in; `{ "agree": false }` takes it back. An older `version` answers 409 `notice` |
| `GET /api/account` | what is stored about the account, for the list on the page |
| `POST /api/account` | `{ "action", "id" }` with `end-session`, `end-others`, `delete`, and `withdraw` for somebody who agreed only to version 1; `id` is the account on the page, and 409 `account` means that the cookie belongs to another one |
| `POST /api/visit` | tells the server about a visit, only from a browser with the cookies `rufact_visits` and `rufact_agreed`: a sign-in renews only the first, so after a year the agreement can be missing. Then nothing is recorded and the site asks again |

## What is stored

Everything is in the site's Redis under `RATE_LIMIT_NAMESPACE` (`rufact` by default).

| Key | Holds | Kept |
| --- | --- | --- |
| `<ns>:holidays` | the admin's own holidays, and what the admin changed about the yearly ones | until deleted |
| `<ns>:admin:session:<id>` | a hash of the admin's open session | 12 hours, or until signing out |
| `<ns>:admin:login:<hash>` | that this Telegram sign-in was used | 15 minutes |
| `<ns>:admin:rate:<id>` | a counter | 1 minute |
| `<ns>:admin:log` | time, admin's ID, action, holiday's names or the account's hash | 1 year, at most 1,000 entries |
| `<ns>:admin:openings` | day, admin's ID, hash of the account that was opened | 1 year, at most 5,000 entries |
| `<ns>:people:accounts` | one field for each person who agreed: version of the policy (with `-` when saving texts is off), times, and the ID, name and @username sealed | 12 months after the last visit |
| `<ns>:people:deleted` | the same for deleted accounts, with the time of deletion | 30 days |
| `<ns>:people:last` | IP address and device of the last visit, sealed, for the panel's list | 30 days |
| `<ns>:people:log:<hash>` | visits, actions and browsers of one person; places, devices and pages sealed | 30 days, browsers 12 months |
| `<ns>:history:…` | saved texts, see [HISTORY_DESIGN.md](HISTORY_DESIGN.md) | 30 days |
| `<ns>:requests:<kind>:<hash>:<day>` | how many requests an account made that day, see [SECURITY.md](SECURITY.md#лимиты-вошедшего-аккаунта) | 2 days |
| `<ns>:ended:<hash>` | that one sign-in no longer counts; no account and no time | 400 days, as long as its cookie could live |
| `<ns>:ended-all:<hash>` | when all sign-ins of an account ended, and which one was kept | 400 days |

"Sealed" means AES-256-GCM with a key made from `SESSION_SECRET`, bound to the place where the value lies. Whoever sees only
the database sees times and hashes. **A new `SESSION_SECRET`** signs everybody out and makes all of this unreadable: delete
`<ns>:people:*` then (and the avatars, see [HISTORY_DESIGN.md](HISTORY_DESIGN.md)).

The log records sign-ins to the panel, changes to holidays, ended sign-ins and erased accounts; the panel shows the last 20. Server logs get
no names, IDs, addresses or texts.

Measured on the production build with a stand-in database that runs the site's own scripts:

| What happens | Commands |
| --- | --- |
| The list of accounts opens | 8 |
| One person's page opens | 14 |
| A holiday is changed | 19: 13 for the change, 5 for the panel's refresh, 1 for building the public file again |
| The admin ends sign-ins; erases what is left of a deleted account | 19; 15 |
| Somebody signs in | 17 to 23 with the tick, 8 to 10 without |
| Somebody signs out | 6; 4 when the account has not agreed, 2 without the tick |
| Somebody agrees; again | 17; 9 |
| Somebody takes the agreement back; `/forget` in the bot | 12; 5 |
| A visit begins | 10 or 11; the next pages within half an hour: 0 |
| A check, chat or upload of somebody who agreed | 4 more for the record |
| `/account` reads the records; the saved texts | 6; 8 |
| Somebody deletes the account | 17 |
| A visitor opens a page; a stranger tries the panel; somebody whose day is used up asks again | 0 |

The first request of a day costs one more. The free plan has 500,000 commands a month. A thousand visits a day by people who
agreed take about 270,000 of them.

## Tests

- `tests/admin.test.mjs`, `tests/holidays.test.mjs`: the rules, the cookie, the answers to strangers, the storage.
- `tests/admin-accounts.test.mjs`: accounts in the panel, the note before looking, ending sign-ins.
- `tests/agreement.test.mjs`: the tick: versions, the account behind it, taking it back. That every route asks for it stands in
  `tests/account-routes.test.mjs` and `tests/plans.test.mjs`.
- `tests/activity.test.mjs`, `tests/activity-records.test.mjs`, `tests/account-api.test.mjs`, `tests/privacy.test.mjs`: recording, limits, deleting, the 30 days; the texts against the constants.
- `tests/session.test.mjs`, `tests/ended-sessions.test.mjs`: the sign-in itself, its limit and its end.
- `tests/account-routes.test.mjs`: the real routes with everything behind them: an ended sign-in gets no paid checks, signing in
  replaces the old sign-in, deleting the account empties the database.
- `tests/account-limits.test.mjs`: what one account can cost in a day, by every route, against a stand-in database that bills
  like the real one.
- `tests/records-store-diagnostic.test.mjs`: the check of the real database touches only its own keys.
- `tests/e2e/agreement.spec.ts`, `tests/e2e/admin-accounts.spec.ts`, `tests/e2e/account-records.spec.ts`, `tests/e2e/privacy.spec.ts`: the same in a browser.
- `tests/e2e/admin.spec.ts`: strangers, the 12-hour sign-in, the whole life of a holiday, failed changes, signing out.
- `tests/e2e/holidays.spec.ts`: every decoration on a phone and a desktop, clicks and typing, reduced motion, midnight, a
  drawing that gets lost on the way.

Without a database the development server keeps holidays, sessions and records in memory. A production build never does: there the
panel stays shut.
