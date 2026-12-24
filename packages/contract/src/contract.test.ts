import { OpenAPIHono } from "@hono/zod-openapi";
import { expect, test } from "vitest";
import { z } from "zod";
import * as contract from "./index.ts";
import {
  errorCodes,
  limits,
  localDate,
  locale,
  moment,
  note,
  page,
  pageQuery,
  problem,
  read,
  rupiah,
  shortText,
  version,
} from "./index.ts";

test.each(["2027-01-20", "2028-02-29"])("%s is a day", (day) => {
  expect(localDate.parse(day)).toBe(day);
});

test.each([
  "2027-02-29",
  "2027-02-30",
  "2027-13-01",
  "20-01-2027",
  "2027-1-2",
  "0000-01-01",
  "0227-01-20",
  "20270-01-20",
  "2027-01-20T00:00:00Z",
  "",
])("%s is refused as a day", (day) => {
  expect(localDate.safeParse(day).success).toBe(false);
});

test("a wrong day or moment is one problem, not two", () => {
  for (const schema of [localDate, moment])
    expect(read(schema, "garbage")).toMatchObject({
      ok: false,
      fields: [{ path: "", code: "wrong_format" }],
    });
  for (const schema of [localDate, moment]) expect(schema.safeParse("garbage").error?.issues).toHaveLength(1);
});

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
    schedule: { everyN: 500, "Budi, pin 1234": 1 },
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
      { path: "schedule", code: "unknown_field" },
      { path: "", code: "unknown_field" },
    ]),
  );
  expect(fields).toHaveLength(7);
  expect(JSON.stringify(fields)).not.toMatch(/secret-kind|Budi/);
});

test("an empty choice is missing, not wrong", () => {
  expect(read(z.strictObject({ locale }), {})).toEqual({
    ok: false,
    fields: [{ path: "locale", code: "required" }],
  });
});

test("what the database cannot store is refused", () => {
  expect(shortText.safeParse("a\0b").success).toBe(false);
  expect(note.safeParse("a\0b").success).toBe(false);
  expect(note.parse("a\nb")).toBe("a\nb");
  expect(version.safeParse(3_000_000_000).success).toBe(false);
  expect(moment.safeParse("0000-01-01T00:00:00Z").success).toBe(false);
});

test("an error has a known code and nothing extra", () => {
  const error = { type: "about:blank", status: 409, code: "stale", params: { version: 4 }, requestId: "r1" };
  expect(problem.parse(error)).toEqual(error);
  expect(problem.safeParse({ ...error, code: "oops" }).success).toBe(false);
  expect(problem.safeParse({ ...error, stack: "at …" }).success).toBe(false);
  expect(new Set(errorCodes).size).toBe(errorCodes.length);
});

test("the server's library can write an OpenAPI file from every schema", () => {
  const schemas = Object.entries<unknown>(contract).flatMap(([name, value]) =>
    value instanceof z.ZodType ? [{ name, schema: value }] : [],
  );
  expect(schemas.length).toBeGreaterThan(10);
  const app = new OpenAPIHono();
  for (const { name, schema } of schemas) {
    const content = { "application/json": { schema: z.object({ value: schema }) } };
    app.openAPIRegistry.registerPath({
      method: "post",
      path: `/${name}`,
      request: { body: { content } },
      responses: { 200: { description: name, content } },
    });
  }
  const file = app.getOpenAPI31Document({ openapi: "3.1.0", info: { title: "test", version: "1" } });
  expect(Object.keys(file.paths ?? {})).toHaveLength(schemas.length);
  for (const whole of ["/version", "/rupiah", "/kilometres"])
    expect(JSON.stringify(file.paths?.[whole])).toMatch(/"integer".*"maximum"|"maximum".*"integer"/);
});
