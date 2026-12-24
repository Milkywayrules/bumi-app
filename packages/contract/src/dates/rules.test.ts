import { expect, test } from "vitest";
import { changeRule, dateAt, fixedDays, giveDate, plan, settle, undo } from "./index.ts";
import type { How, PlannedDate, Rule, StoredDate } from "./index.ts";

const rule = (changes: Partial<Rule>): Rule => ({
  mode: "fixed",
  everyN: 1,
  everyUnit: "month",
  anchorDate: "2027-01-31",
  everyKm: null,
  anchorKm: null,
  endsOn: null,
  ruleVersion: 1,
  ...changes,
});
const oil = rule({
  mode: "from_completion",
  everyN: 3,
  anchorDate: "2027-01-10",
  everyKm: 2000,
  anchorKm: 10_000,
});
const stored = (date: PlannedDate, changes: Partial<StoredDate> = {}): StoredDate => ({
  ...date,
  movedTo: null,
  guessOn: null,
  settledOn: null,
  status: "open",
  ...changes,
});
const days = (dates: PlannedDate[]) => dates.map((date) => date.dueOn);

/** What the server does with "done" or "skip": save the rule, insert `next`, then plan. */
function press(
  now: Rule,
  dates: StoredDate[],
  index: number,
  how: How,
  today: string,
): { rule: Rule; dates: StoredDate[] } {
  const date = dates[index];
  if (!date) throw new Error("no such date");
  const result = settle(now, date, how);
  if (!result.ok) throw new Error(result.code);
  const closed: StoredDate = {
    ...date,
    status: how.type === "done" ? "done" : "skipped",
    settledOn: how.type === "done" ? how.settledOn : null,
  };
  const after = dates.with(index, closed);
  if (result.next) after.push(stored(result.next));
  after.push(...plan(result.rule, after, today).map((next) => stored(next)));
  return { rule: result.rule, dates: after };
}
const open = (dates: StoredDate[]) => dates.filter((date) => date.status === "open");

test("the 31st is cut in a short month and then comes back", () => {
  expect([0, 1, 2, 3].map((seq) => dateAt(rule({}), seq)?.dueOn)).toEqual([
    "2027-01-31",
    "2027-02-28",
    "2027-03-31",
    "2027-04-30",
  ]);
  expect(dateAt(rule({}), 13)?.dueOn).toBe("2028-02-29");
});

test("29 February comes back in a leap year", () => {
  const yearly = rule({ everyUnit: "year", anchorDate: "2028-02-29" });
  expect([1, 4].map((seq) => dateAt(yearly, seq)?.dueOn)).toEqual(["2029-02-28", "2032-02-29"]);
});

test("a rule stops at its last day, and nothing goes past the year 2199", () => {
  expect(dateAt(rule({ endsOn: "2027-02-28" }), 1)?.dueOn).toBe("2027-02-28");
  expect(dateAt(rule({ endsOn: "2027-02-27" }), 1)).toBeNull();
  expect(dateAt(rule({ everyUnit: "year", everyN: 120, anchorDate: "2100-01-01" }), 1)).toBeNull();
});

test("a date that comes once has no second one", () => {
  const once = rule({ mode: "once", everyN: null, everyUnit: null, anchorDate: "2027-05-01" });
  const [first, ...rest] = plan(once, [], "2027-01-01");
  expect(first?.dueOn).toBe("2027-05-01");
  expect(rest).toEqual([]);
  const after = press(
    once,
    [stored(first!)],
    0,
    { type: "done", today: "2027-04-01", settledOn: "2027-04-01" },
    "2027-04-01",
  );
  expect(after.rule).toEqual(once);
  expect(open(after.dates)).toEqual([]);
});

test("a contract that ended before it was added still shows up", () => {
  const once = rule({ mode: "once", everyN: null, everyUnit: null, anchorDate: "2026-12-01" });
  expect(days(plan(once, [], "2027-01-01"))).toEqual(["2026-12-01"]);
});

test("fixed dates are planned for 60 days, and there is always a next one", () => {
  expect(days(plan(rule({}), [], "2027-01-10"))).toEqual(["2027-01-31", "2027-02-28"]);
  const tax = rule({ everyUnit: "year", anchorDate: "2026-05-14" });
  expect(plan(tax, [], "2026-12-24")).toMatchObject([{ seq: 1, dueOn: "2027-05-14" }]);
});

test("planning twice adds nothing", () => {
  const dates = plan(rule({}), [], "2027-01-10").map((date) => stored(date));
  expect(plan(rule({}), dates, "2027-01-10")).toEqual([]);
});

test("a bill that is late already can be added too", () => {
  const bill = rule({ anchorDate: "2026-12-20" });
  expect(days(plan(bill, [], "2026-12-24"))).toEqual(["2027-01-20", "2027-02-20"]);
  expect(days(plan(bill, [], "2026-12-24", { from: "2026-12-20" }))).toEqual([
    "2026-12-20",
    "2027-01-20",
    "2027-02-20",
  ]);
});

test("electricity that nobody paid for two months is two open bills, and the next one", () => {
  const bill = rule({ anchorDate: "2027-01-20" });
  const dates = plan(bill, [], "2027-01-01").map((date) => stored(date));
  dates.push(...plan(bill, dates, "2027-03-01").map((date) => stored(date)));
  expect(days(open(dates))).toEqual(["2027-01-20", "2027-02-20", "2027-03-20", "2027-04-20"]);
  expect(open(dates).filter((date) => date.dueOn! < "2027-03-01")).toHaveLength(2);
});

test("a worker that slept for months skips no bill", () => {
  const bill = rule({ anchorDate: "2027-01-20" });
  const [first] = plan(bill, [], "2027-01-01");
  expect(days(plan(bill, [stored(first!)], "2027-05-01"))).toEqual([
    "2027-02-20",
    "2027-03-20",
    "2027-04-20",
    "2027-05-20",
    "2027-06-20",
  ]);
});

test("one run adds at most 100 dates, and the next run goes on without a gap", () => {
  const daily = rule({ everyUnit: "day", anchorDate: "2026-01-01" });
  const first = plan(daily, [], "2027-01-01", { from: "2026-01-01" });
  expect(first).toHaveLength(100);
  const second = plan(
    daily,
    first.map((date) => stored(date)),
    "2027-01-01",
  );
  expect(second[0]).toMatchObject({ seq: 100, dueOn: "2026-04-11" });
});

test.each([
  ["early", "2027-04-20"],
  ["late", "2027-08-03"],
])("vehicle tax paid %s keeps its yearly day", (_, settledOn) => {
  const tax = rule({ everyUnit: "year", anchorDate: "2027-05-14" });
  const dates = plan(tax, [], "2027-04-01").map((date) => stored(date));
  const after = press(tax, dates, 0, { type: "done", today: settledOn, settledOn }, settledOn);
  expect(after.rule).toEqual(tax);
  expect(days(open(after.dates))).toEqual(["2028-05-14"]);
});

test("a bill that is paid months ahead always gets a next one", () => {
  let now = { rule: rule({ anchorDate: "2027-01-20" }), dates: [] as StoredDate[] };
  now.dates = plan(now.rule, [], "2027-01-01").map((date) => stored(date));
  for (const expected of ["2027-02-20", "2027-03-20", "2027-04-20"]) {
    const index = now.dates.findIndex((date) => date.status === "open");
    now = press(
      now.rule,
      now.dates,
      index,
      { type: "done", today: "2027-01-01", settledOn: "2027-01-01" },
      "2027-01-01",
    );
    expect(open(now.dates)[0]?.dueOn).toBe(expected);
  }
});

test("a property tax date that moves for one year returns the next year", () => {
  const tax = rule({ everyUnit: "year", anchorDate: "2026-09-30" });
  const dates = [stored(dateAt(tax, 0)!, { movedTo: "2026-10-31" })];
  const after = press(
    tax,
    dates,
    0,
    { type: "done", today: "2026-10-30", settledOn: "2026-10-30" },
    "2026-10-30",
  );
  expect(days(open(after.dates))).toEqual(["2027-09-30"]);
});

test("the AC is counted from the day it was cleaned", () => {
  const ac = rule({ mode: "from_completion", everyN: 3, anchorDate: "2027-03-01" });
  const dates = plan(ac, [], "2027-03-02").map((date) => stored(date));
  expect(days(dates)).toEqual(["2027-06-01"]);
  const after = press(
    ac,
    dates,
    0,
    { type: "done", today: "2027-06-11", settledOn: "2027-06-11" },
    "2027-06-11",
  );
  expect(after.rule).toMatchObject({ anchorDate: "2027-06-11", ruleVersion: 2 });
  expect(open(after.dates)).toMatchObject([{ seq: 1, ruleVersion: 2, dueOn: "2027-09-11" }]);
});

test("work done two weeks late leaves one open date", () => {
  const filter = rule({
    mode: "from_completion",
    everyN: 2,
    everyUnit: "week",
    anchorDate: "2027-01-04",
  });
  const dates = plan(filter, [], "2027-01-05").map((date) => stored(date));
  expect(days(dates)).toEqual(["2027-01-18"]);
  const after = press(
    filter,
    dates,
    0,
    { type: "done", today: "2027-02-01", settledOn: "2027-02-01" },
    "2027-02-01",
  );
  expect(days(open(after.dates))).toEqual(["2027-02-15"]);
});

test("work done early gets a next date, even one before the old date", () => {
  const filter = rule({
    mode: "from_completion",
    everyN: 2,
    everyUnit: "week",
    anchorDate: "2027-01-06",
  });
  const dates = plan(filter, [], "2027-01-06").map((date) => stored(date));
  expect(days(dates)).toEqual(["2027-01-20"]);
  const after = press(
    filter,
    dates,
    0,
    { type: "done", today: "2027-01-03", settledOn: "2027-01-03" },
    "2027-01-03",
  );
  expect(days(open(after.dates))).toEqual(["2027-01-17"]);
});

test("oil is due by kilometres or by date", () => {
  expect(plan(oil, [], "2027-01-11")).toEqual([
    { ruleVersion: 1, seq: 1, dueOn: "2027-04-10", dueKm: 12_000, needsDate: false },
  ]);
  const kmOnly = rule({ ...oil, everyN: null, everyUnit: null, anchorDate: null });
  expect(plan(kmOnly, [], "2027-01-11")).toMatchObject([{ seq: 1, dueOn: null, dueKm: 12_000 }]);
});

test("a service without the odometer is refused, and with it both counters start again", () => {
  const date = stored(dateAt(oil, 1)!);
  expect(settle(oil, date, { type: "done", today: "2027-03-01", settledOn: "2027-03-01" })).toEqual({
    ok: false,
    path: "odometerKm",
    code: "odometer_required",
  });
  expect(
    settle(oil, date, { type: "done", today: "2027-03-01", settledOn: "2027-03-01", odometerKm: 11_900 }),
  ).toMatchObject({
    ok: true,
    rule: { anchorDate: "2027-03-01", anchorKm: 11_900, ruleVersion: 2 },
    next: { seq: 1, dueOn: "2027-06-01", dueKm: 13_900 },
  });
});

test("skipping counts from the date that was due, and gives one after today", () => {
  const ac = rule({ mode: "from_completion", everyN: 1, anchorDate: "2027-01-31" });
  const date = stored(dateAt(ac, 1)!);
  expect(date.dueOn).toBe("2027-02-28");
  expect(settle(ac, date, { type: "skip", today: "2027-02-20" })).toMatchObject({
    next: { seq: 1, dueOn: "2027-03-28" },
  });
  expect(settle(ac, date, { type: "skip", today: "2027-05-28" })).toMatchObject({
    rule: { anchorDate: "2027-05-28", ruleVersion: 2 },
    next: { seq: 1, dueOn: "2027-06-28" },
  });
});

test("skipping passes the date and the kilometres each on its own", () => {
  const date = stored(dateAt(oil, 1)!); // 10 April 2027 or 12,000 km
  const skip = (today: string, odometerKm?: number) => {
    const result = settle(oil, date, { type: "skip", today, odometerKm });
    return result.ok && [result.next?.seq, result.next?.dueOn, result.next?.dueKm];
  };
  expect(skip("2027-04-11")).toEqual([1, "2027-07-10", 14_000]);
  expect(skip("2027-04-11", 14_500)).toEqual([1, "2027-07-10", 16_000]);
  expect(skip("2028-01-11", 12_100)).toEqual([1, "2028-04-10", 14_000]);
  expect(skip("2027-04-11", 20_100)).toEqual([1, "2027-07-10", 22_000]);
  // A mistyped odometer cannot push the date away.
  expect(skip("2027-04-11", 9_999_999)).toEqual([1, "2027-07-10", 9_999_999]);
});

test("a skipped 31st is still after today when a short month cuts it", () => {
  const ac = rule({ mode: "from_completion", anchorDate: "2026-12-31" });
  const date = stored(dateAt(ac, 1)!);
  expect(date.dueOn).toBe("2027-01-31");
  expect(settle(ac, date, { type: "skip", today: "2027-03-30" })).toMatchObject({
    next: { dueOn: "2027-04-30" },
  });
});

test("changing a rule after a late skip does not bring an old date back", () => {
  const ac = rule({ mode: "from_completion", everyN: 3, anchorDate: "2027-01-10" });
  const dates = plan(ac, [], "2027-01-11").map((date) => stored(date));
  const after = press(ac, dates, 0, { type: "skip", today: "2028-01-11" }, "2028-01-11");
  expect(days(open(after.dates))).toEqual(["2028-04-10"]);
  const changed = changeRule(after.rule, { endsOn: "2030-01-01" }, after.dates, "2028-01-12");
  const kept = after.dates.map((date): StoredDate =>
    changed.replace.includes(date) ? { ...date, status: "replaced" } : date,
  );
  expect(days(plan(changed.rule, kept, "2028-01-12"))).toEqual(["2028-04-10"]);
});

test("a day in the future cannot be the day when it was done", () => {
  const how = { type: "done", today: "2027-04-10", settledOn: "2062-04-10" } as const;
  for (const each of [oil, rule({}), token])
    expect(settle(each, stored(dateAt(each, 1)!), how)).toEqual({
      ok: false,
      path: "settledOn",
      code: "date_in_future",
    });
});

const licence = rule({ mode: "from_document", everyN: 5, everyUnit: "year", anchorDate: "2027-05-14" });

test("a licence takes its next date from the new card", () => {
  const dates = plan(licence, [], "2027-01-01").map((date) => stored(date));
  expect(dates).toMatchObject([{ seq: 0, dueOn: "2027-05-14" }]);
  const how = { type: "done", today: "2027-05-02", settledOn: "2027-05-02", newDueOn: "2032-05-02" } as const;
  const after = press(licence, dates, 0, how, "2027-05-02");
  expect(after.rule).toMatchObject({ anchorDate: "2032-05-02", ruleVersion: 2 });
  expect(open(after.dates)).toMatchObject([{ seq: 0, dueOn: "2032-05-02", needsDate: false }]);
});

test("a licence without the new date stays on the list until somebody gives it", () => {
  const dates = plan(licence, [], "2027-01-01").map((date) => stored(date));
  const after = press(
    licence,
    dates,
    0,
    { type: "done", today: "2027-05-02", settledOn: "2027-05-02" },
    "2027-05-02",
  );
  expect(open(after.dates)).toMatchObject([{ ruleVersion: 2, seq: 0, dueOn: null, needsDate: true }]);
  expect(plan(after.rule, after.dates, "2028-01-01")).toEqual([]);
  const given = giveDate(after.rule, open(after.dates)[0]!, "2032-05-02", after.dates);
  expect(given).toMatchObject({
    ok: true,
    rule: { anchorDate: "2032-05-02", ruleVersion: 2 },
    date: { ruleVersion: 2, seq: 0, dueOn: "2032-05-02", needsDate: false },
  });
});

test("the date on the new card must be later than the old one and the day of renewal", () => {
  const date = stored(dateAt(licence, 0)!);
  for (const [settledOn, newDueOn] of [
    ["2027-05-02", "2027-05-14"],
    ["2028-06-01", "2028-06-01"],
  ] as const)
    expect(settle(licence, date, { type: "done", today: settledOn, settledOn, newDueOn })).toEqual({
      ok: false,
      path: "newDueOn",
      code: "date_in_past",
    });
});

const token = rule({ mode: "estimated", everyN: 30, everyUnit: "day", anchorDate: "2027-01-01" });

test("a token is estimated from the last purchases", () => {
  const dates = plan(token, [], "2027-01-02").map((date) => stored(date));
  expect(days(dates)).toEqual(["2027-01-31"]);
  const how = {
    type: "done",
    today: "2027-01-21",
    settledOn: "2027-01-21",
    purchases: ["2026-12-12", "2027-01-01", "2027-01-21"],
  } as const;
  const after = press(token, dates, 0, how, "2027-01-21");
  expect(after.rule).toMatchObject({ anchorDate: "2027-01-21", everyN: 20, ruleVersion: 2 });
  expect(open(after.dates)).toMatchObject([{ seq: 1, dueOn: "2027-02-10" }]);
});

test("the first purchase keeps the gap that the person gave", () => {
  const result = settle(token, stored(dateAt(token, 1)!), {
    type: "done",
    today: "2027-01-28",
    settledOn: "2027-01-28",
  });
  expect(result).toMatchObject({ rule: { everyN: 30 }, next: { dueOn: "2027-02-27" } });
});

test("a purchase that is written down later does not move the count back", () => {
  const how = {
    type: "done",
    today: "2027-01-22",
    settledOn: "2027-01-11",
    purchases: ["2027-01-01", "2027-01-21"],
  } as const;
  expect(settle(token, stored(dateAt(token, 1)!), how)).toMatchObject({
    rule: { anchorDate: "2027-01-21", everyN: 10 },
  });
});

test("skipping an estimate is not a purchase", () => {
  const result = settle(token, stored(dateAt(token, 1)!), { type: "skip", today: "2027-02-03" });
  expect(result).toMatchObject({
    rule: { anchorDate: "2027-02-03", everyN: 30 },
    next: { dueOn: "2027-03-05" },
  });
});

test.each([
  ["once", rule({ mode: "once", everyN: null, everyUnit: null, anchorDate: "2027-04-10" }), {}],
  ["fixed", rule({ anchorDate: "2027-04-10" }), {}],
  ["from_completion", oil, { odometerKm: 12_100 }],
  ["from_document", licence, { newDueOn: "2032-05-14" }],
  ["estimated", token, { purchases: ["2027-01-01", "2027-04-10"] }],
] as const)("%s: done, undone and done again gives the same next date, once", (_, start, more) => {
  const today = "2027-04-10";
  const how = { type: "done", today, settledOn: today, ...more } as const;
  const dates = plan(start, [], start.anchorDate!).map((date) => stored(date));
  const first = press(start, dates, 0, how, today);

  const back = undo(first.rule, start);
  const undone = first.dates.map((date, index): StoredDate => {
    if (index === 0) return { ...date, ...back.reopened, status: "open", settledOn: null };
    return back.replaceNext && date.status === "open" ? { ...date, status: "replaced" } : date;
  });
  expect(back.rule).toMatchObject({
    anchorDate: start.anchorDate,
    anchorKm: start.anchorKm,
    everyN: start.everyN,
  });
  expect(plan(back.rule, undone, today)).toEqual([]);
  expect(undone[0]?.dueOn).toBe(dates[0]?.dueOn);

  const second = press(back.rule, undone, 0, how, today);
  expect(days(open(second.dates))).toEqual(days(open(first.dates)));
  const keys = second.dates.map((date) => `${date.ruleVersion}/${date.seq}`);
  expect(new Set(keys).size).toBe(keys.length);
});

test("a changed rule keeps closed, late and today's dates, and replaces the future ones", () => {
  const bill = rule({ anchorDate: "2027-01-20" });
  const dates = [0, 1, 2, 3].map((seq) => stored(dateAt(bill, seq)!));
  dates[0] = { ...dates[0]!, status: "done", settledOn: "2027-01-19" };
  const changed = changeRule(bill, { anchorDate: "2027-03-25" }, dates, "2027-03-01");
  expect(changed.rule).toMatchObject({ anchorDate: "2027-03-25", ruleVersion: 2 });
  expect(changed.replace.map((date) => date.dueOn)).toEqual(["2027-03-20", "2027-04-20"]);
  const kept = dates.filter((date) => !changed.replace.includes(date));
  expect(days(plan(changed.rule, kept, "2027-03-01"))).toEqual(["2027-03-25", "2027-04-25"]);
  expect(changeRule(bill, {}, dates, "2027-02-20").replace.map((date) => date.seq)).toEqual([2, 3]);
});

test("a changed rule keeps a date that somebody began to pay", () => {
  const bill = rule({ anchorDate: "2027-01-20" });
  const dates = [0, 1].map((seq) => stored(dateAt(bill, seq)!));
  const changed = changeRule(bill, { endsOn: "2028-01-20" }, dates, "2027-01-10", (date) => date.seq === 0);
  expect(changed.replace).toEqual([dates[1]]);
  expect(days(plan(changed.rule, [dates[0]!], "2027-01-10"))).toEqual(["2027-02-20"]);
});

test("a bill with one day moves with its rule, and never comes twice", () => {
  const once = rule({ mode: "once", everyN: null, everyUnit: null, anchorDate: "2027-02-01" });
  const date = stored(dateAt(once, 0)!);
  for (const today of ["2027-01-10", "2027-02-10"]) {
    const { rule: after, replace, move } = changeRule(once, { anchorDate: "2027-03-01" }, [date], today);
    expect([replace, move?.date]).toEqual([[], date]);
    const moved = stored({ ...date, ...move!.to }, { status: "done", settledOn: "2027-02-20" });
    expect(moved.dueOn).toBe("2027-03-01");
    expect(plan(after, [moved], "2027-02-20")).toEqual([]);
  }
  const closed = stored(date, { status: "done", settledOn: "2027-02-01" });
  expect(changeRule(once, { anchorDate: "2027-03-01" }, [closed], "2027-02-10").move).toBeNull();
});

test("a late date that was moved ahead is still the same bill after a change", () => {
  const bill = rule({ anchorDate: "2027-01-20" });
  const dates = [stored(dateAt(bill, 0)!, { movedTo: "2027-02-10" })];
  expect(changeRule(bill, { everyN: 2 }, dates, "2027-01-25").replace).toEqual([]);
});

test("a new rule does not repeat a day that is closed already", () => {
  const ac = rule({ mode: "from_completion", everyN: 3, anchorDate: "2027-03-01", ruleVersion: 2 });
  const closed = stored(
    { ruleVersion: 1, seq: 5, dueOn: "2027-06-01", dueKm: null, needsDate: false },
    { status: "done", settledOn: "2027-06-11" },
  );
  expect(days(plan(ac, [closed], "2027-06-12"))).toEqual(["2027-09-01"]);
});

test("a new interval after early work counts from that work", () => {
  const filter = rule({
    mode: "from_completion",
    everyUnit: "week",
    anchorDate: "2027-01-03",
    ruleVersion: 3,
  });
  const closed = stored(
    { ruleVersion: 1, seq: 1, dueOn: "2027-01-20", dueKm: null, needsDate: false },
    { status: "done", settledOn: "2027-01-03" },
  );
  expect(days(plan(filter, [closed], "2027-01-05"))).toEqual(["2027-01-10"]);
});

test("the calendar can show later fixed dates that are not stored", () => {
  expect(fixedDays(rule({}), "2027-02-28", "2027-04-30")).toEqual(["2027-02-28", "2027-03-31", "2027-04-30"]);
  expect(fixedDays(oil, "2027-01-01", "2027-12-31")).toEqual([]);
  expect(() => fixedDays(rule({}), "2027-01-01", "2030-01-01")).toThrow(RangeError);
});

test("a changed bill does not ask again for a day that was paid early", () => {
  const paid = stored(dateAt(rule({ anchorDate: "2027-01-20" }), 1)!, {
    status: "done",
    settledOn: "2027-02-05",
  });
  const changed = rule({ anchorDate: "2027-01-20", everyN: 1, ruleVersion: 2 });
  expect(days(plan(changed, [paid], "2027-02-10"))).toEqual(["2027-03-20"]);
});

test("a number is used once in each version of a rule", () => {
  const bill = rule({ anchorDate: "2027-01-20" });
  const replaced = stored(dateAt(bill, 0)!, { status: "replaced" });
  expect(plan(bill, [replaced], "2027-01-01")).toMatchObject([{ seq: 1, dueOn: "2027-02-20" }]);
});

test("the 60th day still belongs to the plan, and a bill due today is still the next one", () => {
  const bill = rule({ anchorDate: "2027-01-01", everyN: 60, everyUnit: "day" });
  expect(days(plan(bill, [], "2027-01-01"))).toEqual(["2027-01-01", "2027-03-02"]);
  const tax = rule({ anchorDate: "2027-05-14", everyUnit: "year" });
  const dates = [stored(dateAt(tax, 0)!)];
  expect(plan(tax, dates, "2027-05-14")).toEqual([]);
  expect(days(plan(tax, dates, "2027-05-15"))).toEqual(["2028-05-14"]);
});

test("an oil change that the kilometres made late stays after a change of the rule", () => {
  const date = stored(dateAt(oil, 1)!, { guessOn: "2027-02-20" });
  expect(changeRule(oil, { everyKm: 3000 }, [date], "2027-02-21").replace).toEqual([]);
  expect(changeRule(oil, { everyKm: 3000 }, [date], "2027-02-19").replace).toEqual([date]);
});

test("a missing date must be later than the old date and the day of renewal", () => {
  const how = { type: "done", today: "2028-06-01", settledOn: "2028-06-01" } as const;
  const after = press(licence, [stored(dateAt(licence, 0)!)], 0, how, "2028-06-01");
  const asked = open(after.dates)[0]!;
  for (const wrong of ["2027-05-14", "2028-01-01", "2028-06-01"])
    expect(giveDate(after.rule, asked, wrong, after.dates)).toEqual({
      ok: false,
      path: "newDueOn",
      code: "date_in_past",
    });
  // The rule may hold any anchor by now. Only what was closed counts.
  const edited = { ...after.rule, anchorDate: "2033-06-01" };
  expect(giveDate(edited, asked, "2033-06-01", after.dates)).toMatchObject({ ok: true });
});

test("a licence that waits for its date still waits after a change of the rule", () => {
  const how = { type: "done", today: "2027-05-02", settledOn: "2027-05-02" } as const;
  const after = press(licence, [stored(dateAt(licence, 0)!)], 0, how, "2027-05-02");
  const changed = changeRule(after.rule, { everyN: 4 }, after.dates, "2027-05-03");
  expect(changed.replace).toEqual([]);
  expect(changed.move).toMatchObject({
    date: { needsDate: true },
    to: { dueOn: null, needsDate: true, ruleVersion: changed.rule.ruleVersion },
  });
});

test("a licence can be skipped with its new date, and not with an old one", () => {
  const date = stored(dateAt(licence, 0)!);
  expect(settle(licence, date, { type: "skip", today: "2027-05-20", newDueOn: "2027-05-20" })).toMatchObject({
    code: "date_in_past",
  });
  expect(settle(licence, date, { type: "skip", today: "2027-05-20", newDueOn: "2032-05-20" })).toMatchObject({
    next: { dueOn: "2032-05-20" },
  });
});

test("a purchase day in the future does not count", () => {
  const how = {
    type: "done",
    today: "2027-01-21",
    settledOn: "2027-01-21",
    purchases: ["2027-01-01", "2062-01-01"],
  } as const;
  expect(settle(token, stored(dateAt(token, 1)!), how)).toMatchObject({
    rule: { anchorDate: "2027-01-21", everyN: 20 },
  });
});

test("a mistyped year makes no thousand open bills", () => {
  const bill = rule({ anchorDate: "1926-12-20" });
  const dates = plan(bill, [], "2026-12-24", { from: "1926-12-20" });
  expect(dates[0]?.dueOn).toBe("2026-01-20");
  expect(dates).toHaveLength(14);
});

test("undo brings the old gap back only where doing it had changed the gap", () => {
  const before = { anchorDate: "2027-01-10", anchorKm: 10_000, everyN: 3 };
  expect(undo({ ...oil, everyN: 90, everyUnit: "day" }, before).rule.everyN).toBe(90);
  expect(undo({ ...token, everyN: 20 }, { ...before, everyN: 30 }).rule.everyN).toBe(30);
});

test("a corrected day of the last service does not move the kilometres", () => {
  const done = stored(dateAt(oil, 1)!, { status: "done", settledOn: "2027-06-11" });
  for (const [anchorDate, dueOn] of [
    ["2027-03-11", "2027-09-11"],
    ["2026-06-11", "2027-09-11"],
  ] as const) {
    const corrected = { ...oil, anchorDate, anchorKm: 12_000, ruleVersion: 3 };
    expect(plan(corrected, [done], "2027-06-12")).toMatchObject([{ dueOn, dueKm: 14_000 }]);
  }
});

test("an unpaid bill stays when a later one is paid and then the rule changes", () => {
  const bill = rule({ anchorDate: "2027-01-20" });
  const dates = [1, 2, 3].map((seq) => stored(dateAt(bill, seq)!));
  dates[1] = { ...dates[1]!, status: "done", settledOn: "2027-02-01" };
  const { replace } = changeRule(bill, {}, dates, "2027-02-02");
  expect(days(replace)).toEqual(["2027-04-20"]);
});

test("a future date that somebody moved to today stays after a change", () => {
  const bill = rule({ anchorDate: "2027-01-20" });
  const dates = [1, 2].map((seq) => stored(dateAt(bill, seq)!));
  dates[1] = { ...dates[1]!, movedTo: "2027-02-01" };
  expect(changeRule(bill, {}, dates, "2027-02-01").replace).toEqual([]);
  expect(changeRule(bill, {}, dates, "2027-01-31").replace).toHaveLength(2);
});

test("a waiting licence refuses the old period also when it is closed with a date", () => {
  const how = { type: "done", today: "2027-05-02", settledOn: "2027-05-02" } as const;
  const after = press(licence, [stored(dateAt(licence, 0)!)], 0, how, "2027-05-02");
  const asked = open(after.dates)[0]!;
  expect(settle(after.rule, asked, { ...how, newDueOn: "2027-05-10" })).toMatchObject({
    code: "date_in_past",
  });
});
