import { afterAll, beforeAll, expect, test } from "vitest";
import { addDays, addInterval, dateAt, daysBetween, plan, weekday } from "./index.ts";
import type { EveryUnit, Rule } from "./index.ts";

// Node knows Temporal, and Safari on the iPhone does not. So it checks our own arithmetic here.
type PlainDate = {
  add(duration: Record<string, number>): PlainDate;
  until(other: PlainDate): { days: number };
  dayOfWeek: number;
  toString(): string;
};
type WithTemporal = { Temporal?: { PlainDate: { from(day: string): PlainDate } } };
const globals = globalThis as WithTemporal;
const temporal = globals.Temporal;
if (!temporal) throw new Error("these tests need a Node with Temporal");
const { PlainDate } = temporal;

beforeAll(() => {
  delete globals.Temporal;
});
afterAll(() => {
  globals.Temporal = temporal;
});

// The same numbers in every run, so that a failure can be repeated.
function random(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
}

test("random intervals give the same days as Temporal", () => {
  const next = random(20_270_131);
  const units: EveryUnit[] = ["day", "week", "month", "year"];
  for (let round = 0; round < 5_000; round++) {
    const from = addDays("1950-01-01", next(50_000));
    const unit = units[next(4)]!;
    const n = next(121);
    const expected = PlainDate.from(from).add({ [`${unit}s`]: n });
    const got = addInterval(from, { n, unit });
    expect(got, `${from} + ${n} ${unit}`).toBe(expected.toString());
    expect(daysBetween(from, got)).toBe(PlainDate.from(from).until(expected).days);
    expect(weekday(got)).toBe(expected.dayOfWeek);
  }
});

test("random rules are planned from the first day after today, in order and without a gap", () => {
  const next = random(7);
  const units: EveryUnit[] = ["day", "week", "month", "year"];
  for (let round = 0; round < 1_000; round++) {
    const rule: Rule = {
      mode: "fixed",
      everyN: 1 + next(40),
      everyUnit: units[next(4)]!,
      anchorDate: addDays("2000-01-01", next(12_000)),
      everyKm: null,
      anchorKm: null,
      endsOn: null,
      ruleVersion: 1,
    };
    const today = addDays("2020-01-01", next(6_000));
    const dates = plan(rule, [], today);
    const first = dates[0];
    expect(first!.dueOn! >= today).toBe(true);
    const before = first!.seq === 0 ? null : dateAt(rule, first!.seq - 1);
    if (before) expect(before.dueOn! < today).toBe(true);
    expect(dates.map((date) => date.seq)).toEqual(dates.map((_, index) => first!.seq + index));
  }
});

test("a day that does not exist is a mistake of ours", () => {
  expect(() => addDays("2027-02-30", 1)).toThrow(RangeError);
  expect(() => addDays("20 January", 1)).toThrow(RangeError);
});

test("a day outside our calendar is refused, because it no longer sorts as text", () => {
  expect(() => addDays("2027-01-20", 20_270_120)).toThrow(RangeError);
  expect(() => addDays("2027-01-20", -800_000)).toThrow(RangeError);
});
