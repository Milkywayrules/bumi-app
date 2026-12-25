import { spawnSync } from "node:child_process";
import { expect, test } from "vitest";

const run = (...words: string[]) => runIn("en_US.UTF-8", ...words);
const runIn = (LANG: string, ...words: string[]) => {
  const main = new URL("../src/main.ts", import.meta.url).pathname;
  const { status, stdout, stderr } = spawnSync(process.execPath, [main, ...words], {
    encoding: "utf8",
    env: { LANG },
  });
  return { status, stdout, stderr };
};

test("it prints its version", () => {
  expect(run("--version")).toEqual({
    status: 0,
    stdout: expect.stringMatching(/^\d+\.\d+\.\d+\n$/),
    stderr: "",
  });
});

test("a command that does not exist is named", () => {
  expect(run("dance").stderr).toContain("dance");
});

test("help is a result, so it goes to stdout", () => {
  expect(run("--help")).toEqual({ status: 0, stdout: expect.stringContaining("Usage:"), stderr: "" });
  // The app speaks Indonesian, unless the computer speaks English.
  for (const language of ["id_ID.UTF-8", "C", ""])
    expect(runIn(language, "add", "--help")).toEqual({
      status: 0,
      stdout: expect.stringContaining("Cara pakai:"),
      stderr: "",
    });
});

test.each([["dance"], ["--dance"], []])("wrong use ends with 2 and leaves stdout empty: %s", (...words) => {
  expect(run(...words.filter(Boolean))).toEqual({
    status: 2,
    stdout: "",
    stderr: expect.stringMatching(/.+/),
  });
});
