import { expect, test } from "vitest";
import { calendar } from "../templates/index.ts";
import { lastDayToPay, paidLate, workDayBefore } from "./index.ts";

test("a West Java due day on a Sunday can be paid on Monday", () => {
  expect(lastDayToPay("2027-06-13", "later", calendar)).toEqual({ day: "2027-06-14", sure: true });
  expect(workDayBefore("2027-06-13", calendar)).toBe("2027-06-11");
});

test("the Monday after Sunday 16 May 2027 is a holiday, and collective leave decides the rest", () => {
  // 17 May Idul Adha, 18 and 19 May collective leave, 20 May Waisak.
  expect(lastDayToPay("2027-05-16", "later", { ...calendar, leave: "closed" })).toEqual({
    day: "2027-05-21",
    sure: true,
  });
  expect(lastDayToPay("2027-05-16", "later", { ...calendar, leave: "open" })).toEqual({
    day: "2027-05-18",
    sure: true,
  });
  // Nobody pays too late because of us: the earlier day, and we say that we are not sure.
  expect(lastDayToPay("2027-05-16", "later", calendar)).toEqual({ day: "2027-05-18", sure: false });
});

test("where a holiday means paying earlier, the working day before counts", () => {
  expect(lastDayToPay("2027-06-20", "earlier", calendar)).toEqual({ day: "2027-06-18", sure: true });
  // 18 and 19 May are collective leave, so the safe day is Friday 14 May.
  expect(lastDayToPay("2027-05-20", "earlier", calendar)).toEqual({ day: "2027-05-14", sure: false });
});

test("without a rule for holidays the due day stays, and we are not sure", () => {
  expect(lastDayToPay("2027-06-20", null, calendar)).toEqual({ day: "2027-06-20", sure: false });
  expect(lastDayToPay("2027-06-21", null, calendar)).toEqual({ day: "2027-06-21", sure: true });
});

test("a year without a holiday list is never sure", () => {
  expect(lastDayToPay("2031-06-11", "later", calendar)).toEqual({ day: "2031-06-11", sure: false });
  expect(lastDayToPay("2027-12-31", "later", calendar)).toEqual({ day: "2027-12-31", sure: true });
});

test("paying on the Monday that the rule allows is not late", () => {
  expect(paidLate("2027-06-13", "2027-06-14", "later", calendar)).toBe(false);
  expect(paidLate("2027-06-13", "2027-06-15", "later", calendar)).toBe(true);
  expect(paidLate("2027-05-14", "2027-04-20", "later", calendar)).toBe(false);
  expect(paidLate("2027-05-14", "2027-08-03", "later", calendar)).toBe(true);
});
