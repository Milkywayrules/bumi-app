import { homesOfPerson, notice } from "@app/contract";
import { Pool } from "pg";
import { afterAll, expect, test, vi } from "vitest";
import { openPool } from "../src/db/pool.ts";
import { openDownloads } from "../src/downloads/make.ts";
import { eraseHomes } from "../src/erase.ts";
import type { Mail } from "../src/mail.ts";
import { openSigner } from "../src/reminders/stop-link.ts";
import { sendSummaries } from "../src/reminders/summaries.ts";
import { type Browser, newApp, publicUrl } from "./client.ts";

vi.spyOn(process.stdout, "write").mockImplementation(() => true);
const { files, newBrowser, adminUrl, urls } = await newApp();
const admin = new Pool({ connectionString: adminUrl });
const worker = openPool(urls.app_worker, "test worker");
afterAll(async () => {
  await worker.end();
  await admin.end();
});
const uuid = () => crypto.randomUUID();
const ok = async (who: Browser, method: string, path: string, body?: unknown) => {
  const answer = await who.send(method, `/api/v1${path}`, body);
  if (answer.status >= 300) throw new Error(`${method} ${path}: ${JSON.stringify(answer.body)}`);
  return answer.body;
};
const codeOf = async (...[who, method, path, body]: Parameters<typeof ok>) =>
  (await who.send(method, `/api/v1${path}`, body)).body?.code as string | undefined;
const count = async (from: string) =>
  Number((await admin.query<{ n: string }>(`select count(*) as n from ${from}`)).rows[0]!.n);
/** As if the backups had heard of everything. */
const backUp = () => admin.query("update app.journal set copied_at = now() where copied_at is null");
const homesOf = async (who: Browser) => homesOfPerson.parse(await ok(who, "GET", "/homes")).items;

let people = 0;
async function start() {
  const signIn = async (name: string) => {
    const browser = await newBrowser().signIn(`${name}${++people}@example.com`);
    await ok(browser, "PATCH", "/me", { name });
    return { browser, id: (await ok(browser, "GET", "/me")).id as string };
  };
  const [sari, bagas] = [await signIn("sari"), await signIn("bagas")];
  const home = await ok(sari.browser, "POST", "/homes", { name: "Rumah Lama", timeZone: "Asia/Jakarta" });
  const path = `/homes/${home.id}`;
  const thing = await ok(sari.browser, "POST", `${path}/things`, {
    clientId: uuid(),
    kind: "utility",
    name: "Listrik",
  });
  const { rows } = await admin.query<{ key: string }>(
    `insert into app.file (household_id, thing_id, name, media_type, bytes, status, uploaded_by)
     values ($1, $2, 'x.pdf', 'application/pdf', 5, 'ready', $3) returning storage_key as key`,
    [home.id, thing.id, sari.id],
  );
  const { key } = rows[0]!;
  await files.put(key, [Buffer.from("%PDF-")], "application/pdf");
  const join = () =>
    admin.query(
      "insert into app.membership (household_id, person_id, role, approved_at) values ($1, $2, 'member', now())",
      [home.id, bagas.id],
    );
  return { sari: sari.browser, bagas: bagas.browser, bagasId: bagas.id, home, path, thing, key, join };
}

test("a closed home can be read for 30 days, everybody hears of it, and it can open again", async () => {
  const { sari, bagas, home, path, thing, join } = await start();
  await join();
  expect(await codeOf(bagas, "POST", `${path}/close`, { atOnce: false })).toBe("not_allowed");
  await admin.query("update auth.session set created_at = now() - interval '1 hour'");
  expect(await codeOf(sari, "POST", `${path}/close`, { atOnce: false })).toBe("fresh_code_needed");
  await admin.query("update auth.session set created_at = now()");
  // Not at once, because somebody else lives there.
  const { erasedOn } = await ok(sari, "POST", `${path}/close`, { atOnce: true });
  expect(Date.parse(erasedOn) - Date.now()).toBeGreaterThan(29 * 24 * 60 * 60_000);

  expect(await homesOf(bagas)).toMatchObject([{ id: home.id, erasedOn }]);
  expect((await ok(bagas, "GET", `${path}/things/${thing.id}`)).name).toBe("Listrik");
  expect(await codeOf(sari, "PATCH", `${path}/things/${thing.id}`, { version: 1, name: "x" })).toBe(
    "home_is_closing",
  );
  expect(await codeOf(sari, "POST", `${path}/close`, { atOnce: false })).toBe("home_is_closing");
  const news = async () => notice.array().parse((await ok(bagas, "GET", "/notices")).items);
  expect(await news()).toMatchObject([
    { code: "home_is_closing", on: erasedOn, home: { name: "Rumah Lama" } },
  ]);

  const sent: Mail[] = [];
  const how = {
    sendMail: async (mail: Mail) => void sent.push(mail),
    bot: null,
    sendPush: async () => undefined,
    mailPerDay: 1000,
    publicUrl,
    tokenFor: await openSigner(worker),
    now: () => new Date(),
  };
  const day = new Intl.DateTimeFormat("id", { dateStyle: "long", timeZone: "Asia/Jakarta" }).format(
    new Date(erasedOn),
  );
  await sendSummaries(worker, how);
  expect(sent.splice(0)).toMatchObject([
    { subject: "Sebuah rumah akan ditutup", text: expect.stringContaining(`sampai ${day}.`) },
  ]);

  expect(await codeOf(bagas, "POST", `${path}/reopen`)).toBe("not_allowed");
  await ok(sari, "POST", `${path}/reopen`);
  await ok(sari, "POST", `${path}/reopen`); // the answer was lost
  expect(await homesOf(bagas)).toMatchObject([{ erasedOn: null }]);
  expect((await news()).map(({ code }) => code)).toEqual(["home_stays_open", "home_is_closing"]);
  await ok(sari, "PATCH", `${path}/things/${thing.id}`, { version: 1, name: "Listrik PLN" });
  // Closed and opened again before the email left.
  await admin.query("delete from app.delivery");
  await ok(sari, "POST", `${path}/close`, { atOnce: false });
  await ok(sari, "POST", `${path}/reopen`);
  await sendSummaries(worker, how);
  expect(sent).toEqual([]);
  // The second time it is true again, on the same day.
  await ok(sari, "POST", `${path}/close`, { atOnce: false });
  await sendSummaries(worker, how);
  await sendSummaries(worker, how);
  expect(sent.map(({ subject }) => subject)).toEqual(["Sebuah rumah akan ditutup"]);
  // However many homes somebody closes, reminders and other news keep theirs.
  const { rows } = await admin.query("select key from app.rate_limit where key like 'mail %' order by key");
  expect(rows).toEqual([{ key: "mail closing" }, { key: "mail code" }]);
});

test("after 30 days everything is erased, but first the copies that somebody asked for", async () => {
  const { sari, bagas, bagasId, home, path, key, join } = await start();
  await join();
  await ok(sari, "POST", `${path}/close`, { atOnce: false });
  const { id } = await ok(bagas, "POST", `${path}/downloads`);
  await eraseHomes(worker, files);
  expect(await count(`app.journal where object ->> 'id' = '${home.id}'`)).toBe(0);
  await admin.query("update app.household set erase_after = now() - interval '2 minutes' where id = $1", [
    home.id,
  ]);
  // Gone for everybody at that moment.
  expect([await homesOf(sari), await homesOf(bagas)]).toEqual([[], []]);
  for (const [method, what] of [
    ["GET", "things"],
    ["GET", "members"],
    ["POST", "reopen"],
    ["POST", "downloads"],
    ["POST", `members/${bagasId}/leave`],
  ] as const)
    expect(await codeOf(sari, method, `${path}/${what}`), what).toBe("not_found");
  await eraseHomes(worker, files);
  await backUp();
  await eraseHomes(worker, files);
  expect(await count(`app.household where id = '${home.id}'`)).toBe(1);
  await openDownloads(worker, files).make();
  await eraseHomes(worker, files);
  for (const from of ["household where id", "thing where household_id", "event where household_id"])
    expect(await count(`app.${from} = '${home.id}'`), from).toBe(0);
  expect(files.kept.has(key)).toBe(false);
  expect((await ok(bagas, "GET", "/downloads")).items).toMatchObject([{ id, status: "ready" }]);
  expect((await ok(bagas, "GET", "/notices")).items).toMatchObject([{ home: null }]);
});

test("somebody who lives alone can erase the home at once, but not when somebody just left", async () => {
  const { sari, bagas, bagasId, home, path, join } = await start();
  await join();
  await ok(bagas, "POST", `${path}/members/${bagasId}/leave`);
  const { erasedOn } = await ok(sari, "POST", `${path}/close`, { atOnce: true });
  expect(Date.parse(erasedOn)).toBeGreaterThan(Date.now() + 60_000);

  const alone = await start();
  await ok(alone.sari, "POST", `${alone.path}/close`, { atOnce: true });
  expect(await homesOf(alone.sari)).toEqual([]);
  // The backups hear of it within a minute, and the worker does not write it twice.
  const lines = `app.journal where object = '{"type": "household", "id": "${alone.home.id}"}'`;
  expect(await count(lines)).toBe(1);
  await eraseHomes(worker, files);
  expect(await count(lines)).toBe(1);
  expect(await count(`app.household where id = '${alone.home.id}'`)).toBe(1);
  await backUp();
  await eraseHomes(worker, files);
  expect(await count(`app.household where id in ('${alone.home.id}', '${home.id}')`)).toBe(1);
  // The private space does not end this way.
  const own = await ok(alone.sari, "POST", "/private-space", { timeZone: "Asia/Jakarta" });
  expect(await codeOf(alone.sari, "POST", `/homes/${own.id}/close`, { atOnce: true })).toBe("not_allowed");
});
