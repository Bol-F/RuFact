# Admin panel and holidays

`/admin` is a page only the site's owner can open. There the owner adds a holiday: its names, its days and one of the
decorations that ship with the site. The site puts the decoration up and takes it down by itself, on Tashkent time. No
release is needed.

The panel stores nothing about visitors. Accounts and their activity are a second part, which is not built yet.

- Code: `src/modules/admin` (who gets in, the panel) and `src/modules/holidays` (rules, storage, drawings).
- Pages and routes: `src/app/admin`, `src/app/api/admin/holidays`, `src/app/holidays.json`.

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

**Left the panel open somewhere?** Confirm in another browser. That closes the earlier one. Signing out in the other browser
is not enough.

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
  account by itself: 10 sign-ins a minute. Made-up requests cost no database command.
- **Other sites cannot act for the admin**: `SameSite=Strict`, an exact `Origin`, JSON only, no CORS, no framing.
- The admin is also held to 120 requests a minute.

The 404 hides the panel's data, not its existence. Next.js names the script files of the page even in the 404 answer, so a
curious person can find out that a panel exists and read its interface code. That code holds no data and no secret, and
the protection does not rest on it. Methods that no browser uses, such as TRACE, get an error from Next.js itself instead
of the 404.

## Holidays

A holiday has a name in Uzbek, Russian and English, a decoration, a first and a last day (both included) and a switch.
Limits: 40 holidays, 60 characters a name, 120 days. The rules are in `src/modules/holidays/domain/holiday.ts`; the form
and the server run the same ones, and the server decides.

- **Days follow Tashkent** (UTC+5 all year), wherever the visitor is. A page left open changes at midnight there.
- **When two overlap**, the one that starts later is shown: a short feast inside a long winter. The panel then says
  "Another holiday is showing" next to the other one.
- **Preview** shows a decoration to the admin alone, in that tab, until a reload. Nothing is saved.
- **A change shows** to visitors on their next page load, usually at once and at the latest after about five minutes. The
  admin's own tab follows at once.

The dates are always the admin's own. The names of decorations are only a suggestion: "Hayit" moves with the moon, so its
days have to be entered every year.

### What visitors get

`/holidays.json` holds the names, the decoration and the days of holidays that are switched on and running or
starting within 14 days. No ids, no drafts and nothing about the admin are in it. It is built once and served from the
CDN like a file, so opening a page costs no server work and no database command. A change in the panel has it built again
(`revalidatePath`); otherwise that happens at most every five minutes.

Somebody can deliberately ask past that copy, and each such request reaches the server. So one server reads the list at
most ten times a minute and answers everything above that from its last read (`application/public-schedule.ts`).

When the database does not answer, `createPublicSchedule` throws on purpose: Next.js then keeps the last good copy and asks
again later. Only a build and the development server get an empty list instead: they have no earlier copy to keep. In
the browser, a page left open starts and ends a holiday from the list it already has. No list at all, a broken answer or a
drawing that cannot be loaded means an ordinary page without a decoration, never an error.

Everybody can switch decorations off in the site's settings (`/profile`). The switch is there during a holiday, and at any
time for those who have switched them off. The choice stays in that browser (`rufact.holidays` in its storage) and is not
sent anywhere.

## Decorations

| Name in the code | What it shows | Drawn for |
| --- | --- | --- |
| `snow` | falling snow, a string of lights under the header | New Year |
| `dragon` | a red paper dragon circling the pearl, lanterns | Chinese New Year |
| `blossom` | an apricot branch, falling petals | Navruz |
| `fireworks` | fireworks in the band | Independence Day |
| `crescent` | a crescent, stars on threads | Hayit |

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
| the same with `"id"` | changes that holiday |
| `{ "action": "switch", "id", "on" }` | switches it on or off |
| `{ "action": "remove", "id" }` | deletes it |

It answers `{ holidays, log }`, the whole list as it now is. Errors: 400 `invalid` (with `problems` by field), 401 `confirm`,
403 `rejected`, 405 `method`, 409 `full`, 410 `missing`, 413 `large`, 415 `json`, 429 `limited`, 503 `unavailable`, and an
empty 404 for everybody who is not the admin.

## What is stored

Everything is in the site's Redis under `RATE_LIMIT_NAMESPACE` (`rufact` by default).

| Key | Holds | Kept |
| --- | --- | --- |
| `<ns>:holidays` | the holidays | until deleted |
| `<ns>:admin:session:<id>` | a hash of the admin's open session | 12 hours, or until signing out |
| `<ns>:admin:login:<hash>` | that this Telegram sign-in was used | 15 minutes |
| `<ns>:admin:rate:<id>` | a counter | 1 minute |
| `<ns>:admin:log` | time, admin's ID, action, holiday's names | 1 year, at most 1,000 entries |

The log records sign-ins to the panel and changes to holidays; the panel shows the last 20. Server logs get no names, IDs
or texts.

Measured with a counting stand-in for the database: opening the panel takes 3 commands. A change takes 14: 10 for the
change itself, 3 for the panel's own refresh and 1 for building the public file again. A visitor who opens a page, and a
stranger at the panel, take 0.

## Tests

- `tests/admin.test.mjs`, `tests/holidays.test.mjs`: the rules, the cookie, the answers to strangers, the storage.
- `tests/session.test.mjs`: the sign-in itself and its limit.
- `tests/e2e/admin.spec.ts`: strangers, the 12-hour sign-in, the whole life of a holiday, failed changes, signing out.
- `tests/e2e/holidays.spec.ts`: every decoration on a phone and a desktop, clicks and typing, reduced motion, midnight, a
  drawing that gets lost on the way.

Without a database the development server keeps holidays and sessions in memory. A production build never does: there the
panel stays shut.
