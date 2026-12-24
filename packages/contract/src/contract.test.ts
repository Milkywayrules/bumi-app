import { expect, test } from "vitest";
import { z } from "zod";
import * as contract from "./index.ts";
import {
  errorCodes,
  limits,
  localDate,
  moment,
  page,
  pageQuery,
  problem,
  read,
  rupiah,
  shortText,
} from "./index.ts";

test.each(["2027-01-20", "2028-02-29"])("%s is a day", (day) => {
  expect(localDate.parse(day)).toBe(day);
});

test.each(["2027-02-29", "2027-02-30", "2027-13-01", "20-01-2027", "2027-1-2", "2027-01-20T00:00:00Z", ""])(
  "%s is refused as a day",
  (day) => {
    expect(localDate.safeParse(day).success).toBe(false);
  },
);

test("a moment is in UTC, and a day is not a moment", () => {
  expect(moment.safeParse("2027-01-20T00:00:00.000Z").success).toBe(true);
  expect(moment.safeParse("2027-01-20T07:00:00+07:00").success).toBe(false);
  expect(moment.safeParse("2027-01-20").success).toBe(false);
});

test("an amount is whole rupiah, and free is not unknown", () => {
  expect(rupiah.parse(0)).toBe(0);
  for (const wrong of [-1, 0.5, "1000", null, Number.NaN, limits.amountIdr + 1]) {
    expect(rupiah.safeParse(wrong).success).toBe(false);
  }
});

test("an empty name is no name", () => {
  expect(shortText.safeParse("   ").success).toBe(false);
  expect(shortText.parse("  Listrik rumah ")).toBe("Listrik rumah");
});

test("a list has a size of 50, and 200 at most", () => {
  expect(pageQuery.parse({})).toEqual({ limit: 50 });
  expect(pageQuery.parse({ limit: "200" })).toEqual({ limit: 200 });
  expect(pageQuery.safeParse({ limit: "201" }).success).toBe(false);
  expect(page(z.string()).parse({ items: ["a"], next: null })).toEqual({ items: ["a"], next: null });
});

test("a wrong request becomes codes, without what the person typed", () => {
  const thing = z.strictObject({
    name: shortText,
    kind: z.enum(["vehicle", "home"]),
    amountIdr: rupiah,
    dueOn: localDate,
    schedule: z.strictObject({ everyN: z.int().max(120) }),
  });
  const typed = {
    name: "x".repeat(81),
    kind: "secret-kind",
    dueOn: "2027-02-30",
    schedule: { everyN: 500, evry: 1 },
    Name: "a",
  };
  const result = read(thing, typed);
  const fields = result.ok ? [] : result.fields;
  expect(fields).toEqual(
    expect.arrayContaining([
      { path: "name", code: "too_long" },
      { path: "kind", code: "not_an_option" },
      { path: "amountIdr", code: "required" },
      { path: "dueOn", code: "wrong_format" },
      { path: "schedule.everyN", code: "too_big" },
      { path: "schedule.evry", code: "unknown_field" },
      { path: "Name", code: "unknown_field" },
    ]),
  );
  expect(fields).toHaveLength(7);
  expect(JSON.stringify(fields)).not.toContain("secret-kind");
});

test("an error has a known code and nothing extra", () => {
  const error = { type: "about:blank", status: 409, code: "stale", params: { version: 4 }, requestId: "r1" };
  expect(problem.parse(error)).toEqual(error);
  expect(problem.safeParse({ ...error, code: "oops" }).success).toBe(false);
  expect(problem.safeParse({ ...error, stack: "at …" }).success).toBe(false);
  expect(new Set(errorCodes).size).toBe(errorCodes.length);
});

test("every schema can become an OpenAPI file", () => {
  for (const [name, value] of Object.entries(contract)) {
    if (value instanceof z.ZodType) expect(() => z.toJSONSchema(value, { io: "input" }), name).not.toThrow();
  }
});
