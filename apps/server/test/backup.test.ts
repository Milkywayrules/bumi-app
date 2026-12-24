import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterAll, beforeAll, expect, test } from "vitest";
import { seal, unseal } from "../src/backup/seal.ts";
import { keyOf, timeOf } from "../src/backup/storage.ts";

// deploy/test.sh tries the whole way with a real database and a real storage.
let folder: string;
beforeAll(async () => void (folder = await mkdtemp(join(tmpdir(), "test-"))));
afterAll(() => rm(folder, { recursive: true, force: true }));

const key = randomBytes(32);
const name = "2027-01-20T080000Z";
const content = randomBytes(300_000);

test("a sealed copy opens with its key and name, and with nothing else", async () => {
  const [sealed, opened] = [join(folder, "sealed"), join(folder, "opened")];
  await seal(Readable.from([content.subarray(0, 7), content.subarray(7)]), sealed, key, name);
  await unseal(sealed, opened, key, name);
  expect((await readFile(opened)).equals(content)).toBe(true);

  const whole = await readFile(sealed);
  expect(whole.includes(content.subarray(0, 16))).toBe(false);
  const changed = Buffer.from(whole);
  changed[1000]! ^= 1;
  const cases: [Buffer, Buffer, string][] = [
    [whole, randomBytes(32), name],
    [whole, key, "2027-01-20T090000Z"],
    [changed, key, name],
    [whole.subarray(0, -1), key, name],
    [whole.subarray(0, 20), key, name],
  ];
  for (const [bytes, withKey, withName] of cases) {
    const [bad, never] = [join(folder, "bad"), join(folder, "never")];
    await writeFile(bad, bytes);
    await expect(unseal(bad, never, withKey, withName)).rejects.toThrow();
    expect(existsSync(never)).toBe(false);
  }
});

test("the name of a copy is its time", () => {
  const time = new Date("2027-01-20T08:09:10Z");
  expect(keyOf("weekly", time)).toBe("weekly/2027-01-20T080910Z");
  expect(timeOf(keyOf("weekly", time))).toEqual(time);
  for (const other of ["journal/2027-01-20T080910Z", "hourly/2027-13-20T080910Z", "hourly/../x", ""])
    expect(timeOf(other)).toBeUndefined();
});
