import { expect, test } from "vitest";
import { isClosedDay, plan, weekday } from "../dates/index.ts";
import { limits } from "../limits.ts";
import { localDate } from "../values.ts";
import {
  aboutTaxDay,
  calendar,
  consequenceDay,
  firstDueDay,
  holidaySources,
  inForce,
  lateTaxInterest,
  lateTaxMonths,
  provinceRules,
  templateOn,
  templates,
  vehicleTaxDates,
} from "./index.ts";
import type { Template } from "./index.ts";

const all: readonly Template[] = templates;

test.each(all.map((template) => [template.id, template] as const))("%s is complete", (_, template) => {
  expect(template.remindDays.length).toBeLessThanOrEqual(limits.remindDays);
  expect([...template.remindDays]).toEqual([...new Set(template.remindDays)].toSorted((a, b) => a - b));
  // Either we know the day or we ask for it. A day after the 28th would be cut in February.
  expect(template.dueDay === null).toBe(template.askFor !== null);
  if (template.dueDay !== null) {
    expect(template.dueDay).toBeLessThanOrEqual(28);
    expect(template.sources, "a day that we claim to know needs a source").not.toEqual([]);
  }
  if (template.onClosedDay || template.consequence || template.validFrom)
    expect(template.sources).not.toEqual([]);
  if (template.everyKm !== null) expect(template.mode).toBe("from_completion");
  if (template.mode === "estimated") expect(template.everyUnit).toBe("day");
});

test("every source has an address and the day when it was checked", () => {
  const sources = [
    ...all.flatMap((template) => template.sources),
    ...provinceRules.map((rule) => rule.source),
    ...holidaySources,
  ];
  expect(sources.length).toBeGreaterThan(10);
  for (const source of sources) {
    expect(source.url).toMatch(/^https:\/\/[^\s]+$/);
    expect(localDate.parse(source.checkedOn)).toBe(source.checkedOn);
  }
});

test("an id names one rule on each day", () => {
  const keys = all.map((template) => `${template.id} ${template.validFrom}`);
  expect(new Set(keys).size).toBe(keys.length);
  for (const template of all) expect(templateOn(template.id, "2027-01-01")?.id).toBe(template.id);
  expect(templateOn("water-bandung", "2022-03-17")).toBeUndefined();
  expect(templateOn("something-old", "2027-01-01")).toBeUndefined();
});

test("a new rule leaves the old one for older days", () => {
  const entries = [
    { validFrom: "2027-07-01", n: 2 },
    { validFrom: null, n: 0 },
    { validFrom: "2027-01-01", n: 1 },
  ];
  expect(inForce(entries, "2026-12-31")?.n).toBe(0);
  expect(inForce(entries, "2027-06-30")?.n).toBe(1);
  expect(inForce(entries, "2027-07-01")?.n).toBe(2);
});

test("electricity starts on the next 20th", () => {
  const electricity = templateOn("electricity", "2027-01-01")!;
  expect(firstDueDay(electricity, "2027-01-20")).toBe("2027-01-20");
  expect(firstDueDay(electricity, "2027-01-21")).toBe("2027-02-20");
  const rule = {
    mode: electricity.mode,
    everyN: electricity.everyN,
    everyUnit: electricity.everyUnit,
    anchorDate: firstDueDay(electricity, "2027-01-21"),
    everyKm: null,
    anchorKm: null,
    endsOn: null,
    ruleVersion: 1,
  };
  expect(plan(rule, [], "2027-01-21").map((date) => date.dueOn)).toEqual(["2027-02-20", "2027-03-20"]);
  expect(firstDueDay(templateOn("ipl", "2027-01-01")!, "2027-01-01")).toBeNull();
});

test("BPJS is due on the 10th, and the cover stops on the 1st", () => {
  const bpjs = templateOn("bpjs-kesehatan", "2027-01-01")!;
  expect(firstDueDay(bpjs, "2027-12-01")).toBe("2027-12-10");
  expect(consequenceDay(bpjs, "2027-12-10")).toBe("2028-01-01");
  expect(consequenceDay(templateOn("driving-licence", "2027-01-01")!, "2027-02-28")).toBe("2027-03-01");
  expect(consequenceDay(templateOn("water", "2027-01-01")!, "2027-02-28")).toBeNull();
});

test("West Kalimantan wants the vehicle tax one day before the period ends", () => {
  expect(vehicleTaxDates("2027-05-14", "ID-KB")).toEqual({
    dueOn: "2027-05-13",
    payFrom: "2027-02-14",
    onClosedDay: "later",
  });
});

test("West Java takes the vehicle tax six months ahead", () => {
  expect(vehicleTaxDates("2027-05-14", "ID-JB")).toEqual({
    dueOn: "2027-05-14",
    payFrom: "2026-11-14",
    onClosedDay: "later",
  });
});

test("a province without a known rule promises nothing", () => {
  for (const province of ["ID-JT", null])
    expect(vehicleTaxDates("2027-05-14", province)).toEqual({
      dueOn: "2027-05-14",
      payFrom: null,
      onClosedDay: null,
    });
});

test("the holidays of 2027 fall on the weekdays that the decree names", () => {
  // Friday, Tuesday, Saturday and so on, copied from the decree apart from the dates.
  const inYear = [...calendar.holidays].filter((day) => day.startsWith("2027"));
  expect(inYear.map(weekday)).toEqual([5, 2, 6, 1, 3, 4, 5, 7, 6, 4, 1, 4, 2, 7, 7, 2, 6, 7]);
  expect([...calendar.collectiveLeave].map(weekday)).toEqual([5, 2, 5, 1, 4, 2, 3, 5]);
  expect(isClosedDay("2026-12-25", calendar)).toBe(true);
  for (const day of [...inYear, ...calendar.collectiveLeave])
    expect(calendar.years).toContain(Number(localDate.parse(day).slice(0, 4)));
});

test("the rules that a biller publishes are the ones that we copied", () => {
  const facts = all
    .filter((template) => template.dueDay !== null || template.onClosedDay || template.consequence)
    .map((template) => [
      template.id,
      template.dueDay,
      template.onClosedDay,
      template.consequence?.code ?? null,
    ]);
  expect(facts).toEqual([
    ["electricity", 20, null, null],
    ["water-bandung", 20, "later", null],
    ["water-aetra-tangerang", null, "earlier", null],
    ["internet-indihome-20", 20, null, "blocked"],
    ["internet-indihome-10", 10, null, "blocked"],
    ["bpjs-kesehatan", 10, null, "cover_stops"],
    ["driving-licence", null, null, "apply_again"],
  ]);
  expect(consequenceDay(templateOn("internet-indihome-10", "2027-01-01")!, "2027-02-10")).toBe("2027-02-11");
});

test("a saved tax day still says from when it can be paid", () => {
  for (const [periodEnd, province] of [
    ["2027-05-14", "ID-JB"],
    ["2027-05-14", "ID-KB"],
    ["2027-05-14", null],
  ] as const) {
    const { dueOn, payFrom, onClosedDay } = vehicleTaxDates(periodEnd, province);
    expect(aboutTaxDay(dueOn, province)).toEqual({ payFrom, onClosedDay });
  }
});

test.each([
  ["2027-05-14", 0],
  ["2027-05-15", 1],
  ["2027-06-14", 1],
  ["2027-06-15", 2],
  ["2028-05-14", 12],
  ["2029-05-14", 24],
  ["2035-01-01", 24],
])("vehicle tax due 14 May 2027 and paid on %s costs %i months of interest", (paidOn, months) => {
  expect(lateTaxMonths("2027-05-14", paidOn)).toBe(months);
  expect(lateTaxInterest(250_000, months)).toBe(months * 2_500);
});
