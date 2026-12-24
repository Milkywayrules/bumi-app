import { expect, test } from "vitest";
import { errorKind } from "../src/log.ts";

test("the log says where an error happened, and never what somebody typed", () => {
  expect(errorKind(new Error("x")).from).toMatch(/^test\/log\.test\.ts:\d+$/);
  for (const typed of [
    "Budi",
    "x\n    at Budi/0812345678:12:3",
    "at",
    "Error",
    "\n    at Budi/1:2:3\n    at Budi/1:2:3",
  ]) {
    expect(JSON.stringify(errorKind(new TypeError(typed)))).not.toContain("Budi");
  }
  const changed = Object.assign(new Error("a"), { message: "b", stack: "Error: Budi\n    at Budi/1:2:3" });
  expect(errorKind(changed).from).toBeNull();
});

test("the log says what the database said, also when something is wrapped around it", () => {
  const inside = Object.assign(new TypeError("Budi"), { code: "23503" });
  expect(errorKind(new Error("Failed query: Budi", { cause: inside }))).toMatchObject({
    error: "TypeError",
    code: "23503",
  });
});

test("a long text does not hold up the server", () => {
  const started = performance.now();
  errorKind(new Error(`\n at ${"a".repeat(100_000)}`));
  errorKind(new Error("\n    at ".repeat(20_000)));
  expect(performance.now() - started).toBeLessThan(500);
});
