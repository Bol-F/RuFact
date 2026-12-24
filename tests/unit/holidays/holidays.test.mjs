import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Redis } from "@upstash/redis";
import { createHolidayService } from "#src/modules/holidays/application/holiday-service.ts";
import { createPublicSchedule, READS_PER_MINUTE } from "#src/modules/holidays/application/public-schedule.ts";
import {
  holidayOn, holidayStatus, isDay, isHolidayId, MAX_HOLIDAYS, msUntilNextTashkentDay, parseHoliday, parseSchedule, publicSchedule, readHoliday, tashkentDay,
} from "#src/modules/holidays/domain/holiday.ts";
import { calendarHoliday, parseCalendarChange, readCalendarDates } from "#src/modules/holidays/domain/calendar.ts";
import { HOLIDAY_CALENDAR } from "#src/modules/holidays/domain/calendar-days.ts";
import { createMemoryHolidayStore, createRedisHolidayStore } from "#src/modules/holidays/infrastructure/holiday-store.ts";
import { createFakeUpstash } from "../../helpers/fake-upstash.mjs";

const names = { uz: "Yangi yil", ru: "Новый год", en: "New Year" };
const winter = { names, decoration: "snow", from: "2026-12-25", to: "2027-01-14", on: true };
const dragon = { names: { uz: "Xitoy yangi yili", ru: "Китайский Новый год", en: "Chinese New Year" }, decoration: "dragon", from: "2027-02-06", to: "2027-02-20", on: true };
const withIds = list => list.map((holiday, index) => ({ id: `holiday-${index}`, ...holiday }));

test("a day begins at midnight in Tashkent, not on the server or in the visitor's time zone", () => {
  assert.equal(tashkentDay(Date.parse("2026-12-31T18:59:59.999Z")), "2026-12-31");
  assert.equal(tashkentDay(Date.parse("2026-12-31T19:00:00Z")), "2027-01-01");
  assert.equal(msUntilNextTashkentDay(Date.parse("2026-12-31T18:59:59Z")), 1_000);
  assert.equal(msUntilNextTashkentDay(Date.parse("2026-12-31T19:00:00Z")), 86_400_000);
  // The fixed offset is a shortcut. It has to agree with the time zone database on every day of the coming years.
  const zone = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent", year: "numeric", month: "2-digit", day: "2-digit" });
  for (let time = Date.UTC(2026, 11, 1, 18, 30); time < Date.UTC(2031, 0, 1); time += 24.5 * 3_600_000) assert.equal(tashkentDay(time), zone.format(time));
});

test("only real calendar days are accepted", () => {
  for (const day of ["2026-12-31", "2028-02-29"]) assert.ok(isDay(day));
  for (const day of ["2027-02-29", "2027-02-30", "2027-13-01", "2027-1-1", "1999-12-31", "2027-01-01T00:00", "", null, 20270101, ["2027-01-01"]]) assert.ok(!isDay(day), String(day));
});

test("a holiday is checked field by field, and says what is wrong", () => {
  assert.deepEqual(readHoliday({ ...winter, extra: "ignored" }), { holiday: winter });
  assert.deepEqual(readHoliday(null), { problems: { uz: "empty", ru: "empty", en: "empty", decoration: "choose", from: "date", to: "date" } });
  assert.deepEqual(readHoliday({ ...winter, names: { ...names, ru: "  \n " } }), { problems: { ru: "empty" } });
  assert.deepEqual(readHoliday({ ...winter, names: { ...names, en: "x".repeat(61) } }), { problems: { en: "long" } });
  assert.deepEqual(readHoliday({ ...winter, to: "2026-12-24" }), { problems: { to: "order" } });
  assert.deepEqual(readHoliday({ ...winter, to: "2072-01-14" }), { problems: { to: "length" } });
  assert.ok("holiday" in readHoliday({ ...winter, to: winter.from }), "one day is a holiday too");
  for (const decoration of ["", "SNOW", "https://example.invalid/x.js", "__proto__", "constructor", { toString: () => "snow" }]) {
    assert.deepEqual(readHoliday({ ...winter, decoration }), { problems: { decoration: "choose" } });
  }
  assert.equal(readHoliday({ ...winter, on: "yes" }).holiday.on, false, "only a real true switches it on");
});

test("names are one line of plain text", () => {
  const read = readHoliday({ ...winter, names: { uz: " Yangi\u0000 \t yil\r\n", ru: "\u202eНовый\u202c год\u2028", en: "New\u200b Year" } });
  assert.deepEqual(read.holiday.names, { uz: "Yangi yil", ru: "Новый год", en: "New Year" });
});

test("the later start wins when holidays overlap, and switched-off ones never show", () => {
  const feast = { ...winter, decoration: "crescent", from: "2027-01-05", to: "2027-01-06" };
  const all = withIds([winter, feast, dragon]);
  const shown = day => holidayOn(all, day)?.decoration ?? null;
  assert.deepEqual(["2026-12-24", "2026-12-25", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-14", "2027-01-15", "2027-02-06", "2027-02-20", "2027-02-21"].map(shown),
    [null, "snow", "crescent", "crescent", "snow", "snow", null, "dragon", "dragon", null]);
  assert.equal(holidayOn([...all].reverse(), "2027-01-05").decoration, "crescent");
  assert.equal(holidayOn(all.map(holiday => ({ ...holiday, on: false })), "2027-01-05"), null);
  assert.deepEqual(all.map(holiday => holidayStatus(holiday, all, "2027-01-05")), ["covered", "shown", "planned"]);
  assert.deepEqual(all.map(holiday => holidayStatus({ ...holiday, on: false }, all, "2027-01-10")), ["off", "ended", "off"]);
});

/** What the public list shows of a holiday: everything but the switch. */
const shownPart = ({ names, decoration, from, to }) => ({ names, decoration, from, to });

test("the public list holds no drafts, no ids, nothing over and nothing far ahead", () => {
  const all = withIds([winter, { ...winter, on: false }, dragon, { ...winter, from: "2026-11-01", to: "2026-11-02" }]);
  const shown = shownPart(winter);
  assert.deepEqual(publicSchedule(all, "2026-12-24"), [shown]);
  assert.deepEqual(publicSchedule(all, "2026-12-10"), [], "more than two weeks ahead");
  assert.deepEqual(publicSchedule(all, "2027-01-15"), []);
  assert.deepEqual(publicSchedule(all, "2027-01-25").map(holiday => holiday.decoration), ["dragon"]);
});

test("a browser ignores whatever is not a holiday in the answer", () => {
  const shown = shownPart(winter);
  assert.deepEqual(parseSchedule({ holidays: [shown, null, "snow", { ...shown, decoration: "virus" }, { ...shown, from: "soon" }] }), [shown]);
  for (const bad of [null, "", [], {}, { holidays: {} }, { holidays: "x" }]) assert.deepEqual(parseSchedule(bad), []);
});

for (const [name, open] of [
  ["memory", () => ({ store: createMemoryHolidayStore() })],
  ["the database", t => {
    const database = createFakeUpstash();
    t.mock.method(globalThis, "fetch", database.fetch);
    return { store: createRedisHolidayStore(new Redis({ url: "https://redis.example.invalid", token: "fake", retry: false }), "site"), database };
  }],
]) {
  test(`holidays are added, changed, switched and removed in ${name}`, async t => {
    const { store, database } = open(t);
    const service = createHolidayService({ store, newId: randomUUID });
    assert.deepEqual(await service.list(), []);
    const later = await service.save(dragon);
    const first = await service.save(winter);
    assert.equal(first.created, true);
    assert.deepEqual(first.holidays.map(holiday => holiday.decoration), ["snow", "dragon"], "sorted by date");
    assert.deepEqual(await service.list(), first.holidays, "the answer to a change is what is stored");

    const changed = await service.save({ ...winter, to: "2027-01-10" }, first.holiday.id);
    assert.equal(changed.created, false);
    assert.equal((await service.list())[0].to, "2027-01-10");
    assert.equal((await service.setOn(first.holiday.id, false)).holiday.on, false);
    assert.deepEqual((await service.list()).map(holiday => holiday.on), [false, true]);

    assert.deepEqual((await service.remove(later.holiday.id)).holidays.map(holiday => holiday.id), [first.holiday.id]);
    assert.equal(await service.remove(later.holiday.id), null);
    assert.equal(await service.setOn("no-such-holiday", true), null);
    assert.deepEqual(await service.save(winter, "no-such-holiday"), { status: "missing" });
    assert.deepEqual(await service.save({ ...winter, decoration: "x" }), { status: "invalid", problems: { decoration: "choose" } });
    assert.equal((await service.list()).length, 1);

    if (database) {
      assert.deepEqual([...database.data.keys()], ["site:holidays"]);
      database.commands.length = 0;
      await service.list();
      assert.deepEqual(database.commands, [["HGETALL", "site:holidays"]], "the public list costs one command");
    }
  });
}

test("the number of holidays is limited, and broken stored values are skipped", async () => {
  const store = createMemoryHolidayStore();
  const service = createHolidayService({ store, newId: randomUUID });
  for (let index = 0; index < MAX_HOLIDAYS; index += 1) assert.equal((await service.save(winter)).status, "saved");
  assert.deepEqual(await service.save(winter), { status: "full" });
  await store.put("broken-value", { decoration: "snow" });
  await store.put("BAD ID", winter);
  assert.equal((await service.list()).length, MAX_HOLIDAYS);
  assert.equal(parseHoliday("holiday-1", "text"), null);
});

test("requests that get past the stored copy cannot use up the database", async () => {
  let reads = 0, stored = withIds([winter]);
  const schedule = createPublicSchedule(async () => { reads += 1; return stored; });
  const start = Date.parse("2026-12-26T10:00:00Z");
  const answers = await Promise.all(Array.from({ length: 200 }, (_, index) => schedule(start + index)));
  assert.equal(reads, READS_PER_MINUTE);
  for (const answer of answers) assert.deepEqual(answer, [shownPart(winter)], "above the limit they share the last answer");

  stored = [];
  assert.deepEqual(await schedule(start + 60_000), [], "a minute later the list is read again");
  assert.equal(reads, READS_PER_MINUTE + 1);
  // The development server has no database, and the browser tests ask it more often.
  reads = 0;
  const unlimited = createPublicSchedule(async () => { reads += 1; return stored; }, { limit: Infinity });
  for (let index = 0; index < 3 * READS_PER_MINUTE; index += 1) await unlimited(start);
  assert.equal(reads, 3 * READS_PER_MINUTE);
});

test("a database that does not answer never empties the list visitors have", async () => {
  let down = true;
  const list = async () => { if (down) throw new Error("down"); return withIds([winter]); };
  const now = Date.parse("2026-12-26T10:00:00Z");
  const live = createPublicSchedule(list), build = createPublicSchedule(list, { noCopy: true });
  // Next.js keeps its last good copy only when it is told about the failure. A build has no copy and must not fail.
  await assert.rejects(live(now), /down/u);
  assert.deepEqual(await build(now), []);
  down = false;
  assert.deepEqual(await live(now), [shownPart(winter)]);
  assert.deepEqual(await build(now), [shownPart(winter)]);
});

test("a page left open follows the calendar, with or without an answer at midnight, and shows the admin a change at once", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.parse("2026-12-31T18:58:00Z") });
  const party = shownPart({ ...winter, decoration: "fireworks", from: "2027-01-01", to: "2027-01-02" });
  let requests = 0, reply = async () => Response.json({ holidays: [party] });
  t.mock.method(globalThis, "fetch", () => { requests += 1; return reply(); });
  globalThis.window = globalThis;
  t.after(() => { delete globalThis.window; });
  const { holidayNow, setSchedule, subscribeHoliday } = await import("#src/modules/holidays/client/schedule.ts");
  const shown = [];
  subscribeHoliday(() => shown.push(holidayNow()?.decoration ?? null));
  const pass = async ms => { t.mock.timers.tick(ms); for (let turn = 0; turn < 20; turn += 1) await null; await new Promise(resolve => setImmediate(resolve)); };

  await pass(5_000);
  assert.deepEqual([requests, holidayNow()], [1, null], "the day before");
  reply = async () => { throw new TypeError("no network"); };
  await pass(2 * 60_000);
  assert.deepEqual([requests, holidayNow()?.decoration], [2, "fireworks"], "the list looks ahead, so the first day needs no answer");
  reply = async () => new Response("", { status: 500 });
  await pass(24 * 60 * 60_000);
  assert.deepEqual([requests, holidayNow()?.decoration], [3, "fireworks"], "a server error takes nothing down");

  // An answer that was asked for before the admin's change must not undo it.
  let late;
  reply = () => new Promise(resolve => { late = () => resolve(Response.json({ holidays: [] })); });
  await pass(24 * 60 * 60_000);
  assert.deepEqual([requests, holidayNow()], [4, null], "the end does not wait for the answer");
  const [draft, snow] = withIds([{ ...dragon, from: "2027-01-03", on: false }, { ...winter, from: "2027-01-02", to: "2027-01-09" }]);
  setSchedule([draft]);
  assert.equal(holidayNow(), null, "the panel's list has drafts in it");
  setSchedule([draft, snow]);
  assert.equal(holidayNow()?.decoration, "snow");
  late();
  await pass(0);
  assert.equal(holidayNow()?.decoration, "snow");
  assert.deepEqual(shown.filter((value, index) => value !== shown[index - 1]), [null, "fireworks", null, "snow"]);
});

const calendarOn = (today, id, change = null) => calendarHoliday(HOLIDAY_CALENDAR.find(holiday => holiday.id === id), change, today);
const span = holiday => holiday && `${holiday.from} ${holiday.to}`;

test("the calendar holds the ten Uzbek holidays and the four others, each with a drawing and three names", () => {
  assert.deepEqual(HOLIDAY_CALENDAR.map(({ id }) => id.slice(5)).sort(), [
    "chinese-new-year", "constitution", "defenders", "diwali", "halloween", "independence", "memory", "navruz", "new-year",
    "qurbon-hayit", "ramazon-hayit", "teachers", "valentine", "women",
  ]);
  for (const today of ["2026-12-24", "2028-02-29", "2031-06-15"]) for (const holiday of HOLIDAY_CALENDAR) {
    const { id, ...next } = calendarHoliday(holiday, null, today);
    delete next.auto;
    assert.deepEqual(readHoliday(next), { holiday: next }, `${id} obeys the same rules as one that the admin adds`);
    assert.ok(isHolidayId(id) && next.on && next.to >= today);
  }
});

test("moving feasts stand on the days that were looked up", () => {
  // Hong Kong Observatory; India's list of holidays and drikpanchang.com; the president's resolutions and the calendars of Diyanet and Umm al-Qura.
  assert.deepEqual(["2026-12-24", "2027-02-13", "2028-06-01"].map(today => span(calendarOn(today, "auto-chinese-new-year"))),
    ["2027-02-05 2027-02-12", "2028-01-25 2028-02-01", "2029-02-12 2029-02-19"]);
  assert.equal(span(calendarOn("2026-12-24", "auto-ramazon-hayit")), "2027-03-09 2027-03-11");
  assert.equal(span(calendarOn("2026-12-24", "auto-qurbon-hayit")), "2027-05-16 2027-05-18");
  assert.equal(span(calendarOn("2026-12-24", "auto-diwali")), "2027-10-28 2027-10-30");
  assert.equal(calendarOn("2026-12-24", "auto-ramazon-hayit").auto, "expected", "the exact day is announced shortly before");
  assert.equal(calendarOn("2026-12-24", "auto-navruz").auto, "usual");
  assert.equal(calendarOn("2032-06-01", "auto-ramazon-hayit"), null, "no day is made up when the list ends");
});

test("New Year begins in December, and a holiday gives way to next year's once it is over", () => {
  for (const today of ["2026-02-01", "2026-12-24", "2026-12-31", "2027-01-05"]) assert.equal(span(calendarOn(today, "auto-new-year")), "2026-12-25 2027-01-05", today);
  assert.equal(span(calendarOn("2027-01-06", "auto-new-year")), "2027-12-25 2028-01-05");
  assert.equal(span(calendarOn("2027-03-23", "auto-navruz")), "2027-03-20 2027-03-23");
  assert.equal(span(calendarOn("2027-03-24", "auto-navruz")), "2028-03-20 2028-03-23");
});

test("the admin's dates count for one year only, also when they lie after the usual ones", () => {
  const change = { on: true, dates: { year: 2027, from: "2027-03-10", to: "2027-03-12" } };
  assert.deepEqual([span(calendarOn("2027-03-12", "auto-ramazon-hayit", change)), calendarOn("2027-03-12", "auto-ramazon-hayit", change).auto], ["2027-03-10 2027-03-12", "changed"]);
  assert.equal(span(calendarOn("2027-03-13", "auto-ramazon-hayit", change)), "2028-02-26 2028-02-28");
  const usual = { year: 2027, from: "2027-03-09", to: "2027-03-11" };
  assert.deepEqual(readCalendarDates({ from: "2027-03-10", to: "2027-03-12", extra: 1 }, usual), { dates: change.dates });
  assert.deepEqual(readCalendarDates({ from: "2028-03-10", to: "2027-03-12" }, usual), { problems: { from: "far", to: "order" } });
  assert.deepEqual(readCalendarDates({ from: "2027-03-10", to: "2028-03-12" }, usual), { problems: { to: "far" } });
  assert.deepEqual(readCalendarDates(null, usual), { problems: { from: "date", to: "date" } });
  for (const bad of [null, "on", {}, { on: "yes" }]) assert.equal(parseCalendarChange(bad), null);
  assert.deepEqual(parseCalendarChange({ on: false, dates: { year: "2027", from: "2027-03-10", to: "2027-03-12" } }), { on: false });
});

test("calendar holidays come by themselves, can be switched off and moved, and never count as the admin's own", async () => {
  const store = createMemoryHolidayStore();
  let today = "2026-12-24";
  const service = createHolidayService({ store, newId: randomUUID, calendar: HOLIDAY_CALENDAR, today: () => today });
  const all = await service.list();
  assert.equal(all.length, 14);
  assert.deepEqual(await store.all(), {}, "nothing is stored until the admin changes something");
  assert.deepEqual(publicSchedule(all, today).map(({ decoration }) => decoration), ["snow"]);

  const off = await service.setOn("auto-new-year", false);
  assert.equal(off.holiday.on, false);
  assert.deepEqual(publicSchedule(await service.list(), today), []);
  assert.deepEqual(await store.all(), { "auto-new-year": { on: false } });
  today = "2027-12-26";
  assert.deepEqual(publicSchedule(await service.list(), today), [], "it stays off in the years after");
  await service.setOn("auto-new-year", true);

  today = "2027-03-01";
  const moved = await service.setDates("auto-ramazon-hayit", { from: "2027-03-10", to: "2027-03-12" });
  assert.deepEqual([moved.status, span(moved.holiday), moved.holiday.auto], ["saved", "2027-03-10 2027-03-12", "changed"]);
  await service.setOn("auto-ramazon-hayit", false);
  assert.equal(span((await service.list()).find(({ id }) => id === "auto-ramazon-hayit")), "2027-03-10 2027-03-12", "a switch keeps the dates");
  const back = await service.setDates("auto-ramazon-hayit", { from: "2027-03-09", to: "2027-03-11" });
  assert.deepEqual([back.holiday.on, back.holiday.auto], [false, "expected"]);
  assert.deepEqual((await store.all())["auto-ramazon-hayit"], { on: false });

  assert.deepEqual(await service.setDates("auto-ramazon-hayit", { from: "2027-08-09", to: "2027-08-11" }), { status: "invalid", problems: { from: "far" } });
  assert.deepEqual(await service.setDates("auto-nothing", {}), { status: "missing" });
  assert.equal(await service.setOn("auto-nothing", true), null);
  assert.deepEqual(await service.save(winter, "auto-new-year"), { status: "missing" }, "its name and drawing are fixed");
  assert.equal(await service.remove("auto-new-year"), null);

  for (let index = 0; index < MAX_HOLIDAYS; index += 1) assert.equal((await service.save(winter)).status, "saved");
  assert.equal((await service.save(winter)).status, "full");
  assert.equal((await service.list()).length, 14 + MAX_HOLIDAYS);
});

test("a build without a database still gets the calendar, and a live site never swaps the admin's list for it", async () => {
  const now = Date.parse("2026-12-26T12:00:00Z");
  const silent = async () => { throw new Error("no answer"); };
  const usual = day => HOLIDAY_CALENDAR.flatMap(holiday => calendarHoliday(holiday, null, day) ?? []);
  assert.deepEqual((await createPublicSchedule(silent, { noCopy: true, usual })(now)).map(({ decoration }) => decoration), ["snow"]);
  await assert.rejects(createPublicSchedule(silent, { usual })(now));
});
