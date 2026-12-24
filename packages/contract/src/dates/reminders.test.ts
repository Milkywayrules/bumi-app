import { expect, test } from "vitest";
import { calendar } from "../templates/index.ts";
import { guessDay, reminderDays, usualGap } from "./index.ts";
import type { RemindedDate } from "./index.ts";

const monthly = { remindDays: [-7, -1, 0, 1, 8, 15, 22], thenWeekly: false, beforeClosedDay: false };
const service = { remindDays: [-7], thenWeekly: true, beforeClosedDay: false };
const due = (dueOn: string | null, changes: Partial<RemindedDate> = {}): RemindedDate => ({
  dueOn,
  movedTo: null,
  guessOn: null,
  snoozedUntil: null,
  askedSince: null,
  ...changes,
});

test("a monthly bill is reminded before, on the day, and four times after", () => {
  expect(reminderDays(due("2027-01-20"), monthly, "2027-03-31", calendar)).toEqual([
    "2027-01-13",
    "2027-01-19",
    "2027-01-20",
    "2027-01-21",
    "2027-01-28",
    "2027-02-04",
    "2027-02-11",
  ]);
  expect(reminderDays(due("2027-01-20"), monthly, "2027-01-19", calendar)).toHaveLength(2);
});

test("BPJS due on a Sunday also reminds on the Friday before", () => {
  const days = reminderDays(due("2027-01-10"), { ...monthly, beforeClosedDay: true }, "2027-01-10", calendar);
  expect(days).toEqual(["2027-01-03", "2027-01-08", "2027-01-09", "2027-01-10"]);
});

test("a due day that is a working day gets no extra reminder", () => {
  const extra = { ...monthly, beforeClosedDay: true };
  expect(reminderDays(due("2027-01-20"), extra, "2027-01-20", calendar)).toHaveLength(3);
});

test("a service reminds every week until it is done", () => {
  expect(reminderDays(due("2027-06-01"), service, "2027-06-16", calendar)).toEqual([
    "2027-05-25",
    "2027-06-01",
    "2027-06-08",
    "2027-06-15",
  ]);
});

test("a date that moved is reminded for the new day", () => {
  const moved = due("2027-01-20", { movedTo: "2027-02-10" });
  expect(reminderDays(moved, monthly, "2027-02-10", calendar)).toEqual([
    "2027-02-03",
    "2027-02-09",
    "2027-02-10",
  ]);
});

test("of a date and a guess from the kilometres, the earlier one counts", () => {
  const both = due("2027-04-10", { guessOn: "2027-03-08" });
  expect(reminderDays(both, service, "2027-03-08", calendar)).toEqual(["2027-03-01", "2027-03-08"]);
  expect(reminderDays(due(null, { guessOn: "2027-03-08" }), service, "2027-03-01", calendar)).toEqual([
    "2027-03-01",
  ]);
  expect(reminderDays(due(null), service, "2027-03-01", calendar)).toEqual([]);
});

test("nothing comes before the end of a snooze, and that day itself reminds", () => {
  const snoozed = due("2027-01-20", { snoozedUntil: "2027-01-23" });
  expect(reminderDays(snoozed, monthly, "2027-01-22", calendar)).toEqual([]);
  expect(reminderDays(snoozed, monthly, "2027-01-28", calendar)).toEqual(["2027-01-23", "2027-01-28"]);
});

test("a missing date is asked for every week", () => {
  const asked = due(null, { askedSince: "2027-05-02" });
  expect(reminderDays(asked, { ...monthly, remindDays: [-90] }, "2027-05-20", calendar)).toEqual([
    "2027-05-09",
    "2027-05-16",
  ]);
});

test("a rule that reminds nobody stays silent, unless it is weekly", () => {
  const none = { ...monthly, remindDays: [] };
  expect(reminderDays(due("2027-01-20"), none, "2027-02-01", calendar)).toEqual([]);
  expect(reminderDays(due("2027-01-20"), { ...none, thenWeekly: true }, "2027-02-01", calendar)).toEqual([
    "2027-01-27",
  ]);
});

test("the day for the kilometres comes from the last readings", () => {
  const readings = [
    { day: "2027-01-31", km: 10_600 },
    { day: "2027-01-01", km: 10_000 },
  ];
  expect(guessDay(12_000, readings)).toBe("2027-04-11");
  expect(guessDay(10_600, readings)).toBe("2027-01-31");
  expect(guessDay(10_300, readings)).toBe("2027-01-31");
});

test("without two useful readings there is no guess", () => {
  const first = { day: "2027-01-01", km: 10_000 };
  expect(guessDay(12_000, [])).toBeNull();
  expect(guessDay(12_000, [first])).toBeNull();
  expect(guessDay(9_000, [first])).toBe("2027-01-01");
  expect(guessDay(12_000, [first, { day: "2027-02-01", km: 10_000 }])).toBeNull();
  expect(guessDay(12_000, [first, { day: "2027-01-01", km: 10_050 }])).toBeNull();
  expect(guessDay(9_000_000, [first, { day: "2027-02-01", km: 10_001 }])).toBeNull();
});

test("a new odometer starts the count again", () => {
  const readings = [
    { day: "2026-12-01", km: 99_000 },
    { day: "2027-01-01", km: 0 },
    { day: "2027-01-11", km: 100 },
  ];
  expect(guessDay(200, readings)).toBe("2027-01-21");
});

test("the usual gap is the middle one of the last purchases", () => {
  expect(usualGap(["2027-01-01"])).toBeNull();
  expect(usualGap(["2027-01-01", "2027-01-01"])).toBeNull();
  expect(usualGap(["2027-01-01", "2027-01-31"])).toBe(30);
  // 30, 28, 90 (a long holiday) and 32 days. The 200 days before them are too old to count.
  expect(usualGap(["2026-06-15", "2027-01-01", "2027-01-31", "2027-02-28", "2027-05-29", "2027-06-30"])).toBe(
    31,
  );
  expect(usualGap(["2020-01-01", "2027-01-01"])).toBe(730);
});
