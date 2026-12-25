import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { copyJournal, writeRepeat } from "../src/backup/journal.ts";
import { openStorage, type Storage } from "../src/backup/storage.ts";
import { openPool } from "../src/db/pool.ts";
import { emptyBins } from "../src/erase.ts";
import { readSettings } from "../src/settings.ts";
import { newApp } from "./client.ts";
import { query } from "./postgres.ts";

vi.spyOn(process.stdout, "write").mockImplementation(() => true);
const { files, newBrowser, adminUrl, urls } = await newApp({
  now: () => new Date("2027-01-10T03:00:00Z"),
});
const admin = new Pool({ connectionString: adminUrl });
const ask = async (text: string) => (await admin.query<Record<string, string>>(text)).rows;
const worker = openPool(urls.app_worker, "test worker");
let folder: string;
beforeAll(async () => void (folder = await mkdtemp(join(tmpdir(), "test-"))));
afterAll(async () => {
  await worker.end();
  await admin.end();
  await rm(folder, { recursive: true, force: true });
});
const uuid = () => crypto.randomUUID();
const settings = readSettings("ops", {
  APP_ENV: "local",
  PUBLIC_URL: "http://localhost",
  DATABASE_BACKUP_URL: urls.app_backup,
  BACKUP_KEY: randomBytes(32).toString("hex"),
  BACKUP_S3_ENDPOINT: "http://localhost",
  BACKUP_S3_BUCKET: "test",
  BACKUP_S3_ACCESS_KEY_ID: "id",
  BACKUP_S3_SECRET_ACCESS_KEY: "secret",
});

/** A storage in memory. */
const stored = new Map<string, Buffer>();
const storage: Storage = {
  put: async (key, file) => void stored.set(key, await readFile(file)),
  get: async (key, file) => writeFile(file, stored.get(key)!),
  newest: async () => undefined,
  namesAfter: async (from) => [...stored.keys()].filter((key) => key > from).toSorted(),
};
const copy = () => copyJournal(settings, storage, new Date(), join(folder, "journal"));
const count = async (table: string, where = "true") =>
  Number((await ask(`select count(*) from app.${table} where ${where}`))[0]!["count"]);

/** A home with one bill, a payment on it and a proof of each. */
async function newHome(name: string) {
  const browser = await newBrowser().signIn(`${name}@example.com`);
  const me = (await browser.send("GET", "/api/v1/me")).body.id as string;
  const { body: home } = await browser.send("POST", "/api/v1/homes", { name, timeZone: "Asia/Jakarta" });
  const send = async (method: string, path: string, body?: unknown) => {
    const answer = await browser.send(method, `/api/v1/homes/${home.id}${path}`, body);
    if (answer.status >= 300) throw new Error(`${method} ${path}: ${JSON.stringify(answer.body)}`);
    return answer.body;
  };
  const rule = { mode: "fixed", anchorDate: "2027-01-20", everyN: 1, everyUnit: "month" };
  const schedules = [{ clientId: uuid(), title: "Tagihan", rule }];
  const thing = await send("POST", "/things", {
    clientId: uuid(),
    kind: "utility",
    name: "Listrik",
    schedules,
  });
  const [date] = (await send("GET", "/occurrences?from=2027-01-01&to=2027-01-31")).items;
  const { entry } = await send("POST", `/occurrences/${date.id}/done`, {
    clientId: uuid(),
    version: date.version,
    settledOn: "2027-01-09",
    payment: { amountIdr: 100, paidBy: null },
  });
  const proof = async (column: string, id: string) => {
    const own = uuid();
    const [row] = await ask(
      `insert into app.file (id, household_id, ${column}, name, media_type, bytes, status, uploaded_by)
       values ('${own}', '${home.id}', '${id}', 'x.pdf', 'application/pdf', 5, 'ready', '${me}') returning storage_key`,
    );
    const key = row!["storage_key"]!;
    await files.put(key, [Buffer.from("%PDF-")], "application/pdf");
    return { id: own, key };
  };
  const proofs = { ofThing: await proof("thing_id", thing.id), ofEntry: await proof("entry_id", entry.id) };
  return { me, home, send, thing, schedule: thing.schedules[0], entry, date, proofs };
}
const longAgo = (table: string, id: string, days = 31) =>
  query(adminUrl, `update app.${table} set deleted_at = now() - interval '${days} days' where id = '${id}'`);

test("the bin is erased after 30 days, and only when the backups know", async () => {
  const { home, thing, proofs } = await newHome("lama");
  const other = await newHome("baru");
  await longAgo("thing", thing.id);
  await longAgo("thing", other.thing.id, 29);
  await emptyBins(worker, files);
  await emptyBins(worker, files);
  expect(await count("thing")).toBe(2);
  expect(await count("journal", "kind = 'erase'")).toBe(1);
  await copy();
  expect(await count("journal", "copied_at is null")).toBe(0);
  await emptyBins(worker, files);
  for (const table of ["thing", "schedule", "occurrence", "entry", "file"])
    expect(await count(table, `household_id = '${home.id}'`), table).toBe(0);
  const about = `household_id = '${home.id}' and object_type not in ('household', 'membership')`;
  expect(await count("event", about)).toBe(0);
  expect(files.kept.has(proofs.ofThing.key) || files.kept.has(proofs.ofEntry.key)).toBe(false);
  expect(await count("thing", `id = '${other.thing.id}'`)).toBe(1);
  expect(files.kept.has(other.proofs.ofEntry.key)).toBe(true);
  // Nothing new, so nothing is written.
  const before = stored.size;
  await copy();
  expect(stored.size).toBe(before);
});

test("an erased schedule leaves its payments, and an erased payment takes its proof", async () => {
  const { send, schedule, entry, thing, proofs } = await newHome("bagian");
  await send("POST", `/schedules/${schedule.id}/delete`, { version: 1 });
  await send("POST", `/schedules/${schedule.id}/erase`);
  // Written down at once, not when the worker comes by.
  expect(await count("journal", `kind = 'erase' and object ->> 'id' = '${schedule.id}'`)).toBe(1);
  await copy();
  await emptyBins(worker, files);
  expect(await count("schedule", `id = '${schedule.id}'`)).toBe(0);
  expect((await send("GET", `/things/${thing.id}`)).name).toBe("Listrik");
  const items = (await send("GET", "/history")).items as { kind: string; canUndo: boolean }[];
  // The payment is still true. That the app let go of its date is no news.
  expect(items.map(({ kind }) => kind)).toEqual(["entry_added", "thing_added", "home_added"]);
  expect(items[0]!.canUndo).toBe(false);

  const { version } = (await send("GET", `/entries?thingId=${thing.id}`)).items[0];
  await send("POST", `/entries/${entry.id}/delete`, { version });
  await send("POST", `/entries/${entry.id}/erase`);
  await emptyBins(worker, files);
  await copy();
  await emptyBins(worker, files);
  expect(await count("entry", `id = '${entry.id}'`)).toBe(0);
  expect(files.kept.has(proofs.ofEntry.key)).toBe(false);
  expect(files.kept.has(proofs.ofThing.key)).toBe(true);
});

test("a storage that is away, or an upload on its way, keeps the row", async () => {
  const { thing, proofs, home, me } = await newHome("tunggu");
  await longAgo("thing", thing.id);
  await emptyBins(worker, files);
  await copy();
  const away = { ...files, remove: () => Promise.reject(new Error("away")) };
  await emptyBins(worker, away);
  expect(await count("thing", `id = '${thing.id}'`)).toBe(1);
  expect(await count("file", `id = '${proofs.ofThing.id}'`)).toBe(1);
  const upload = uuid();
  await query(
    adminUrl,
    `insert into app.file (id, household_id, thing_id, name, media_type, bytes, uploaded_by)
     values ('${upload}', '${home.id}', '${thing.id}', 'x.pdf', 'application/pdf', 5, '${me}')`,
  );
  await emptyBins(worker, files);
  expect(files.kept.has(proofs.ofThing.key)).toBe(true);
  await query(adminUrl, `delete from app.file where id = '${upload}'`);
  await emptyBins(worker, files);
  expect(await count("thing", `id = '${thing.id}'`)).toBe(0);
});

test("a restored backup learns again what was erased, who left and what ended", async () => {
  const { home, thing, send } = await newHome("pulih");
  const closed = await newHome("tutup");
  const people = [];
  for (const name of ["pergi", "kembali"]) {
    const browser = await newBrowser().signIn(`${name}@example.com`);
    const id = (await browser.send("GET", "/api/v1/me")).body.id as string;
    await query(
      adminUrl,
      `insert into app.membership (household_id, person_id, role) values ('${home.id}', '${id}', 'member');
       update app.membership set approved_at = now() where person_id = '${id}'`,
    );
    people.push(id);
  }
  const [gone, back] = people;
  await query(
    adminUrl,
    `update app.schedule set assignee_id = '${gone}', backup_id = '${back}' where thing_id = '${thing.id}';
     update app.occurrence set claimed_by = '${gone}' where household_id = '${home.id}' and status = 'open';
     update app.household set successor_id = '${gone}' where id = '${home.id}';
     insert into app.channel (person_id, kind, external_id) values ('${back}', 'push', 'browser');
     select app.notify('${back}', '{"code":"no_longer_in_home"}');
     insert into app.telegram_link (token_hash, person_id) values ('\\x00', '${back}')`,
  );
  const ended = (await newHome("akun")).me;
  await query(
    adminUrl,
    `insert into app.household (name, time_zone, personal_of) values ('x', 'Asia/Jakarta', '${ended}')`,
  );
  await send("POST", "/invitations");
  stored.clear();
  // This database is the copy from before. What the storage says happened after it.
  const later = new Date(Date.now() + 60_000).toISOString();
  await query(
    adminUrl,
    `update app.journal set copied_at = now();
     insert into app.journal (kind, object, at) values
       ('erase', '{"type":"thing","id":"${thing.id}"}', '${later}'),
       ('erase', '{"type":"household","id":"${closed.home.id}"}', '${later}'),
       ('erase', '{"type":"account","id":"${ended}"}', '${later}'),
       ('leave', '{"home":"${home.id}","person":"${gone}"}', '${later}'),
       ('leave', '{"home":"${home.id}","person":"${back}"}', '2020-01-01')`,
  );
  await copy();
  const [name] = [...stored.keys()];
  expect(stored.get(name!)!.includes(thing.id)).toBe(false);
  // Somebody with only the key of the storage plants one, or gives a real one another name.
  stored.set("journal/2099-01-01T000000Z-planted", Buffer.from("[]"));
  stored.set("journal/2099-01-01T000000Z-renamed", stored.get(name!)!);

  const file = join(folder, "repeat.sql");
  expect(await writeRepeat(settings, storage, new Date(), file)).toEqual({
    erased: 3,
    left: 2,
    withdrawn: 0,
    unread: 2,
  });
  expect(existsSync(`${file}.open`)).toBe(false);
  const events = await count("event");
  const written = await count("journal");
  await query(adminUrl, await readFile(file, "utf8"));
  await query(adminUrl, await readFile(file, "utf8"));
  expect(await count("thing", `id = '${thing.id}' and deleted_at = '-infinity'`)).toBe(1);
  expect(await count("household", `erase_after = '-infinity' and id = '${closed.home.id}'`)).toBe(1);
  expect(await count("household", "erase_after is not null and personal_of is null")).toBe(1);
  expect(await count("household", `personal_of = '${ended}' and erase_after = '-infinity'`)).toBe(1);
  expect(await count("person_setting", "erase_requested_at is not null")).toBe(1);
  expect(await ask(`select from auth."user" where id = '${ended}'`)).toEqual([]);
  expect(await count("membership", `person_id = '${gone}' and left_at is not null`)).toBe(1);
  expect(await count("membership", `person_id = '${back}' and left_at is null`)).toBe(1);
  expect(await count("schedule", `assignee_id = '${gone}'`)).toBe(0);
  expect(await count("schedule", `backup_id = '${back}'`)).toBe(1);
  expect(await count("occurrence", `claimed_by = '${gone}'`)).toBe(0);
  expect(await count("household", `successor_id = '${gone}'`)).toBe(0);
  expect(await count("channel", "kind <> 'email'")).toBe(0);
  expect(await count("telegram_link")).toBe(0);
  // A row that points at nothing would make every later backup useless.
  expect(await count("delivery d", "not exists (select from app.channel c where c.id = d.channel_id)")).toBe(
    await count("delivery", "channel_id is null"),
  );
  expect(await count("invitation", "revoked_at is null")).toBe(0);
  expect(Number((await ask("select count(*) from auth.session"))[0]!["count"])).toBe(0);
  expect([await count("event"), await count("journal")]).toEqual([events, written]);
});

test("a long journal is read to its end, whatever somebody planted between", async () => {
  const pages = [
    ["journal/2027-01-01T000000Z-a", "journal/2027.planted", "journal/2027&amp;planted"],
    ["journal/2099.planted"],
    ["journal/2027-01-02T000000Z-b"],
  ];
  const asked: (string | null)[] = [];
  vi.stubGlobal("fetch", async (url: URL) => {
    asked.push(new URL(url).searchParams.get("continuation-token"));
    const keys = pages[asked.length - 1]!.map((key) => `<Key>${key}</Key>`).join("");
    const next =
      asked.length < pages.length ? `<NextContinuationToken>${asked.length}</NextContinuationToken>` : "";
    return new Response(`<ListBucketResult>${keys}${next}</ListBucketResult>`);
  });
  const names = await openStorage(settings).namesAfter("journal/2027");
  vi.unstubAllGlobals();
  expect(names).toEqual(["journal/2027-01-01T000000Z-a", "journal/2027-01-02T000000Z-b"]);
  expect(asked).toEqual([null, "1", "2"]);
});

test("the login for backups changes nothing but its own note", async () => {
  for (const change of [
    "update app.journal set kind = 'erase'",
    "delete from app.journal",
    "update app.thing set name = 'x'",
  ])
    await expect(query(urls.app_backup, change)).rejects.toThrow("permission denied");
});
