import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterAll, beforeAll, expect, test } from "vitest";
import { startBackups } from "../src/backup/round.ts";
import { seal, unseal } from "../src/backup/seal.ts";
import { type Kind, keyOf, type Storage, timeOf } from "../src/backup/storage.ts";
import { StorageError } from "../src/bucket.ts";
import { readSettings } from "../src/settings.ts";

// deploy/test.sh tries the whole way with a real database and a real storage.
let folder: string;
beforeAll(async () => void (folder = await mkdtemp(join(tmpdir(), "test-"))));
afterAll(() => rm(folder, { recursive: true, force: true }));

const key = randomBytes(32);
const name = "hourly/2027-01-20T080000Z";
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
    [whole, key, "hourly/2027-01-20T090000Z"],
    [whole, key, "weekly/2027-01-20T080000Z"],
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
  for (const other of [
    "journal/2027-01-20T080910Z",
    "hourly/2027-13-20T080910Z",
    "hourly/2027-01-20T240000Z",
    "hourly/../x",
    "",
  ])
    expect(timeOf(other)).toBeUndefined();
});

const minute = 60_000;
const now = new Date("2027-01-20T08:00:00Z");
const before = (minutes: number) => new Date(now.getTime() - minutes * minute);
const settings = readSettings("ops", {
  APP_ENV: "local",
  PUBLIC_URL: "http://localhost",
  // Nobody answers there, so a round that wants to make a copy fails with ECONNREFUSED.
  DATABASE_BACKUP_URL: "postgres://app_backup:secret@127.0.0.1:1/app",
  BACKUP_KEY: key.toString("hex"),
  BACKUP_S3_ENDPOINT: "http://localhost",
  BACKUP_S3_BUCKET: "test",
  BACKUP_S3_ACCESS_KEY_ID: "id",
  BACKUP_S3_SECRET_ACCESS_KEY: "secret",
});
const makesOne = { code: "ECONNREFUSED" };

/** A storage with these copies. What it gives for one is the name it was really sealed with, or an error. */
const holding = (copies: Partial<Record<Kind, [Date, string | Error]>>): Storage => ({
  put: () => Promise.reject(new Error("nothing to store")),
  namesAfter: async () => [],
  newest: async (kind, since) => {
    const time = copies[kind]?.[0];
    return time && time >= since ? time : undefined;
  },
  get: async (wanted, file) => {
    const [, sealedAs] = copies[wanted.split("/")[0] as Kind]!;
    if (sealedAs instanceof Error) throw sealedAs;
    await seal(Readable.from([content]), file, key, sealedAs);
  },
});
const real = (kind: Kind, time: Date): [Date, string] => [time, keyOf(kind, time)];
const round = (copies: Parameters<typeof holding>[0]) =>
  startBackups(settings, holding(copies), join(folder, "work"))(now);

test("after a start, fresh copies that our key opens are enough", async () => {
  const hourly = real("hourly", before(10));
  await expect(round({ hourly, weekly: real("weekly", before(60)) })).resolves.toBe(true);
  // The next test waits for the next hourly copy, and that is no reason for an alarm.
  const sevenDays = 7 * 24 * 60;
  await expect(round({ hourly, weekly: real("weekly", before(sevenDays + 30)) })).resolves.toBe(true);
  await expect(round({ hourly, weekly: real("weekly", before(sevenDays + 200)) })).resolves.toBe(false);
  await expect(round({ hourly })).resolves.toBe(false);
  await expect(round({ hourly: real("hourly", before(61)) })).rejects.toMatchObject(makesOne);
  expect(existsSync(join(folder, "work"))).toBe(false);
});

test("a planted copy neither stops the backups nor passes as tested", async () => {
  const time = before(10);
  for (const planted of ["hourly/2027-01-19T080000Z", new StorageError("400")])
    await expect(round({ hourly: [time, planted] })).rejects.toMatchObject(makesOne);
  const hourly = real("hourly", time);
  await expect(round({ hourly, weekly: [time, keyOf("hourly", time)] })).resolves.toBe(false);
});
