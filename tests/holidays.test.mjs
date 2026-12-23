import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Redis } from "@upstash/redis";
import { createHolidayService } from "#src/modules/holidays/application/holiday-service.ts";
import {
  holidayOn, holidayStatus, isDay, MAX_HOLIDAYS, msUntilNextTashkentDay, parseHoliday, parseSchedule, publicSchedule, readHoliday, tashkentDay,
} from "#src/modules/holidays/domain/holiday.ts";
import { createMemoryHolidayStore, createRedisHolidayStore } from "#src/modules/holidays/infrastructure/holiday-store.ts";
import { createFakeUpstash } from "./helpers/fake-upstash.mjs";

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
    return { store: createRedisHolidayStore(new Redis({ url: "https://redis.example.invalid", token: "fake", retry: false }), "site:holidays"), database };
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
