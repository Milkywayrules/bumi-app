import { expect, test } from "vitest";
import { addDays, calendar, logoExtraNames, logoExtrasOn } from "./index.ts";

const on = (day: string) => logoExtrasOn(day).map(({ extra, until }) => `${extra} ${until}`);

test("an extra is offered around its event and ends by itself", () => {
  expect(on("2026-12-17")).toEqual([]);
  expect(on("2026-12-25")).toEqual(["tree 2026-12-26"]);
  expect(on("2026-12-27")).toEqual([]);
  expect([on("2026-12-31"), on("2027-01-01")]).toEqual([["fireworks 2027-01-02"], ["fireworks 2027-01-02"]]);
  expect(on("2027-02-06")).toEqual(["lantern 2027-02-20"]);
  expect(on("2027-03-10")).toEqual(["ketupat 2027-03-17"]);
  // Galungan on 13 January and 11 August, and Kuningan ten days later.
  expect([on("2027-01-09"), on("2027-01-10"), on("2027-01-23"), on("2027-01-24")]).toEqual([
    [],
    ["flower 2027-01-23"],
    ["flower 2027-01-23"],
    [],
  ]);
  expect(on("2027-08-11")).toEqual(["flag 2027-08-18", "flower 2027-08-21"]);
  expect(on("2025-04-23")).toEqual(["flower 2025-05-03"]);
});

test("a year whose holidays we know has every extra, on the day that the offer says", () => {
  for (const year of calendar.years) {
    const seen = new Set<string>();
    for (let day = `${year}-01-01`; day.startsWith(`${year}`); day = addDays(day, 1))
      for (const { extra, until } of logoExtrasOn(day)) {
        seen.add(extra);
        expect(logoExtrasOn(until)).toContainEqual({ extra, until });
        expect(logoExtrasOn(addDays(until, 1)).map((one) => one.extra)).not.toContain(extra);
      }
    expect([...seen].toSorted()).toEqual([...logoExtraNames].toSorted());
  }
});
