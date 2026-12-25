import { expect, test } from "vitest";
import type { z } from "zod";
import {
  addEntry,
  addFile,
  addSchedule,
  addThing,
  changeEntry,
  changeMe,
  changeSchedule,
  changeThing,
  doubtAbout,
  giveConsent,
  markDone,
  period,
  plan,
  read,
  scheduleRule,
  templates,
} from "../index.ts";

const id = "0193f1f0-0000-7000-8000-000000000001";
const wrong = (schema: z.ZodType, input: unknown) => {
  const result = read(schema, input);
  return result.ok ? [] : result.fields.map(({ path, code }) => `${path} ${code}`);
};
const monthly = { mode: "fixed", anchorDate: "2027-01-20", everyN: 1, everyUnit: "month" };
const days = (remindDays: number[]) => ({ version: 1, remindDays });
const add = (content: object) => wrong(addEntry, { clientId: id, thingId: id, content });
const ask = (mode: "fixed" | "from_completion", anchorDate: string | null) =>
  doubtAbout({ mode, anchorDate }, "2027-01-20");
const bill = { clientId: id, title: "Tagihan listrik", rule: monthly };

test("a new bill needs only its name, its day and how often it comes", () => {
  const sent = { clientId: id, kind: "utility", name: "Listrik rumah", schedules: [bill] };
  expect(addThing.parse(sent)).toMatchObject({
    forWhom: null,
    note: null,
    schedules: [{ expectedIdr: null, assigneeId: null, remindDays: [-7, -1, 0, 1, 8, 15, 22] }],
  });
});

test("every ready-made schedule can be added", () => {
  for (const { mode, everyN, everyUnit, remindDays, thenWeekly, id: template } of templates) {
    const anchorDate = "2027-01-20";
    const rule = mode === "once" ? { mode, anchorDate } : { mode, anchorDate, everyN, everyUnit };
    expect(wrong(addSchedule, { ...bill, template, rule, remindDays, thenWeekly }), template).toEqual([]);
  }
});

test("the date engine takes every rule that the contract accepts", () => {
  const missing = { everyN: null, everyUnit: null, everyKm: null, anchorKm: null, endsOn: null };
  for (const rule of [
    { mode: "once", anchorDate: "2027-01-20" },
    monthly,
    { mode: "from_completion", anchorDate: "2027-01-20", everyN: 3, everyUnit: "month" },
    { mode: "from_completion", everyKm: 2000, anchorKm: 10_000 },
    { mode: "from_document", anchorDate: "2027-01-20", everyN: 5, everyUnit: "year" },
    { mode: "estimated", anchorDate: "2027-01-20", everyN: 30 },
  ]) {
    const known = { ...missing, ...scheduleRule.parse(rule), ruleVersion: 1 };
    expect(plan(known, [], "2027-01-10").length, rule.mode).toBeGreaterThan(0);
  }
});

test.each([
  [{ mode: "once", anchorDate: "2027-01-20", everyN: 1 }, " unknown_field"],
  [{ mode: "fixed", anchorDate: "2027-01-20", everyN: 1 }, "everyUnit required"],
  [{ ...monthly, endsOn: "2026-12-20" }, "endsOn too_small"],
  [{ anchorDate: "2027-01-20" }, "mode required"],
  [{ ...monthly, mode: "sometimes" }, "mode not_an_option"],
  [{ ...monthly, everyN: 0 }, "everyN too_small"],
  [{ ...monthly, everyN: 121 }, "everyN too_big"],
  [{ mode: "estimated", anchorDate: "2027-01-20", everyN: 731 }, "everyN too_big"],
  [{ mode: "from_completion", anchorDate: "2027-01-20" }, "everyN required"],
  [{ mode: "from_completion", everyN: 3, everyUnit: "month" }, "anchorDate required"],
  [{ mode: "from_completion", everyKm: 2000 }, "anchorKm required"],
  [{ mode: "from_completion", everyKm: 2000, anchorKm: 1, everyUnit: "month" }, "everyN required"],
])("a rule that is not whole is refused: %o", (rule, problem) => {
  expect(wrong(scheduleRule, rule)).toEqual([problem]);
});

test("a rule of 730 days is fine", () => {
  expect(wrong(scheduleRule, { ...monthly, everyN: 730, everyUnit: "day" })).toEqual([]);
});

test("the mode of a schedule cannot be changed", () => {
  expect(wrong(changeSchedule, { version: 1, rule: { everyN: 2 } })).toEqual([]);
  expect(wrong(changeSchedule, { version: 1, rule: { mode: "once" } })).toEqual(["rule unknown_field"]);
  expect(wrong(changeSchedule, { version: 1, mode: "once" })).toEqual([" unknown_field"]);
});

test("reminder days stay within a year, sorted and without doubles", () => {
  expect(changeSchedule.parse(days([1, -366, 1, 366])).remindDays).toEqual([-366, 1, 366]);
  expect(wrong(changeSchedule, days([-367]))).toEqual(["remindDays.0 too_small"]);
  expect(wrong(changeSchedule, days([367]))).toEqual(["remindDays.0 too_big"]);
});

test("a missing field stays as it is, and null clears it", () => {
  expect(changeThing.parse({ version: 3 })).toEqual({ version: 3 });
  expect(changeThing.parse({ version: 3, note: null })).toEqual({ version: 3, note: null });
  expect(wrong(changeThing, { version: 3, name: null })).toEqual(["name wrong_format"]);
  expect(wrong(changeThing, { name: "Listrik" })).toEqual(["version required"]);
});

test("a corrected note leaves the amount alone, and the kind stays", () => {
  const change = { version: 1, content: { note: "Lewat ATM" } };
  expect(changeEntry.parse(change)).toEqual(change);
  expect(changeEntry.parse({ version: 1, content: { amountIdr: null } }).content).toEqual({
    amountIdr: null,
  });
  expect(wrong(changeEntry, { version: 1, content: { kind: "note" } })).toEqual(["content unknown_field"]);
});

test("the name of a file cannot disguise it", () => {
  const proof = { of: { type: "entry", id }, mediaType: "image/png", bytes: 1 };
  expect(wrong(addFile, { ...proof, name: "Struk PLN (Januari).png" })).toEqual([]);
  for (const name of ["../struk.png", "a\\b.png", "a\r\nX: y.png", "a\u202egnp.exe"])
    expect(wrong(addFile, { ...proof, name }), name).toEqual(["name wrong_format"]);
});

test("a consent names a text, and nothing else", () => {
  expect(wrong(giveConsent, { topic: "privacy", textVersion: "2027-01-01" })).toEqual([]);
  expect(wrong(giveConsent, { topic: "privacy", textVersion: "\0" })).toEqual(["textVersion wrong_format"]);
});

test("a payment can have an unknown amount, but it has to say so", () => {
  const done = { clientId: id, version: 1, settledOn: "2027-01-19" };
  expect(wrong(markDone, done)).toEqual([]);
  expect(wrong(markDone, { ...done, payment: { amountIdr: null, paidBy: null } })).toEqual([]);
  expect(wrong(markDone, { ...done, payment: { paidBy: null } })).toEqual(["payment.amountIdr required"]);
});

test("each kind of entry holds only what belongs to it", () => {
  expect(add({ kind: "odometer", happenedOn: "2027-01-19", odometerKm: 12_000 })).toEqual([]);
  expect(add({ kind: "odometer", happenedOn: "2027-01-19" })).toEqual(["content.odometerKm required"]);
  expect(add({})).toEqual(["content.kind required"]);
  expect(add({ kind: "gift" })).toEqual(["content.kind not_an_option"]);
  expect(add({ kind: "note", happenedOn: "2027-01-19" })).toEqual(["content.note required"]);
  expect(add({ kind: "note", happenedOn: "2027-01-19", note: "Bocor", amountIdr: 1 })).toEqual([
    "content unknown_field",
  ]);
});

test("a period has an end after its start, and is not endless", () => {
  expect(wrong(period, { from: "2027-01-01", to: "2027-12-31", status: "open" })).toEqual([]);
  expect(wrong(period, { from: "2027-01-02", to: "2027-01-01" })).toEqual(["to too_small"]);
  expect(wrong(period, { from: "2027-01-01", to: "2030-01-01" })).toEqual(["to too_big"]);
  // Of these there are few, however long it is.
  expect(wrong(period, { from: "2027-01-01", to: "2047-01-01", status: "open" })).toEqual([]);
});

test("the hour, the zone and the icons of a person", () => {
  const fine = { remindAt: "05:00", timeZone: "Asia/Singapore", iconPack: "sticker" };
  expect(wrong(changeMe, fine)).toEqual([]);
  expect(wrong(changeMe, { remindAt: "21:00" })).toEqual([]);
  for (const remindAt of ["04:59", "21:01", "7:00", "07:60"])
    expect(wrong(changeMe, { remindAt }), remindAt).toEqual(["remindAt wrong_format"]);
  for (const timeZone of ["Mars/Base", "+07:00", ""])
    expect(wrong(changeMe, { timeZone }), timeZone).toEqual(["timeZone wrong_format"]);
  expect(wrong(changeMe, { iconPack: "flat" })).toEqual(["iconPack not_an_option"]);
});

test("the page asks about a date that is probably a typing mistake", () => {
  expect(ask("fixed", "2027-02-20")).toBeNull();
  expect(ask("fixed", "2026-12-20")).toBeNull();
  expect(ask("fixed", "2072-02-20")).toBe("far_ahead");
  expect(ask("fixed", "2025-01-20")).toBe("long_ago");
  expect(ask("from_completion", "2025-01-20")).toBeNull();
  expect(ask("from_completion", "2027-01-21")).toBe("last_time_in_future");
  expect(ask("from_completion", null)).toBeNull();
});
