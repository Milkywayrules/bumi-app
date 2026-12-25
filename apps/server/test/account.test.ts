import { goingAway } from "@app/contract";
import { Pool } from "pg";
import { afterAll, beforeEach, expect, test, vi } from "vitest";
import { openPool } from "../src/db/pool.ts";
import { eraseAccounts, eraseHomes } from "../src/erase.ts";
import { type Browser, newApp } from "./client.ts";

vi.spyOn(process.stdout, "write").mockImplementation(() => true);
const { files, newBrowser, adminUrl, urls } = await newApp();
const admin = new Pool({ connectionString: adminUrl });
const worker = openPool(urls.app_worker, "test worker");
afterAll(async () => {
  await worker.end();
  await admin.end();
});
beforeEach(() => admin.query("delete from app.rate_limit"));

type Someone = { browser: Browser; id: string; email: string };
const ok = async ({ browser }: Someone, method: string, path: string, body?: unknown) => {
  const answer = await browser.send(method, `/api/v1${path}`, body);
  if (answer.status >= 300) throw new Error(`${method} ${path}: ${JSON.stringify(answer.body)}`);
  return answer.body;
};
const codeOf = async ({ browser }: Someone, method: string, path: string, body?: unknown) =>
  (await browser.send(method, `/api/v1${path}`, body)).body?.code as string | undefined;
const count = async (what: string) =>
  Number((await admin.query(`select count(*) as n from ${what}`)).rows[0].n);

let people = 0;
async function signIn(name: string): Promise<Someone> {
  const email = `${name}${++people}@example.com`;
  const browser = await newBrowser().signIn(email);
  await browser.send("PATCH", "/api/v1/me", { name });
  return { browser, email, id: (await browser.send("GET", "/api/v1/me")).body.id };
}
const newHome = (who: Someone, name: string) =>
  ok(who, "POST", "/homes", { name, timeZone: "Asia/Jakarta" }) as Promise<{ id: string }>;
const letIn = ({ id }: { id: string }, who: Someone, role = "member") =>
  admin.query(
    "insert into app.membership (household_id, person_id, role, approved_at) values ($1, $2, $3, now())",
    [id, who.id, role],
  );
const goes = async (who: Someone) =>
  Object.fromEntries(
    goingAway.parse(await ok(who, "GET", "/me/delete")).homes.map(({ name, ending }) => [name, ending]),
  );
/** What the worker does in some hours, with the backups in between. */
async function work() {
  for (let hour = 0; hour < 2; hour++) {
    await eraseHomes(worker, files);
    await eraseAccounts(worker, files);
    await admin.query("update app.journal set copied_at = now()");
  }
}

test("an account ends with what only that person had, and the others keep theirs", async () => {
  const [sari, bagas] = [await signIn("sari"), await signIn("bagas")];
  const [shared, alone] = [await newHome(bagas, "Bersama"), await newHome(sari, "Sendiri")];
  await letIn(shared, sari);
  const personal = (await ok(sari, "POST", "/private-space", { timeZone: "Asia/Jakarta" })).id;
  const key = "a".repeat(64);
  await files.put(key, [Buffer.from("x")], "application/pdf");
  await admin.query(
    `insert into app.file (household_id, name, media_type, bytes, status, uploaded_by, storage_key)
     values ($1, 'x.pdf', 'application/pdf', 1, 'ready', $2, $3)`,
    [personal, sari.id, key],
  );
  const copyKey = "b".repeat(64);
  await files.put(copyKey, [Buffer.from("x")], "application/zip");
  await admin.query(
    `insert into app.export (person_id, household_id, status, storage_key) values ($1, $2, 'ready', $3), ($1, $2, 'waiting', null)`,
    [sari.id, personal, copyKey],
  );
  const thing = await ok(sari, "POST", `/homes/${shared.id}/things`, {
    clientId: crypto.randomUUID(),
    kind: "utility",
    name: "Listrik",
    schedules: [],
  });

  expect(await goes(sari)).toEqual({ Bersama: "leave", Sendiri: "erase" });
  await admin.query("update auth.session set created_at = now() - interval '1 hour'");
  expect(await codeOf(sari, "POST", "/me/delete")).toBe("fresh_code_needed");
  await admin.query("update auth.session set created_at = now()");
  const other = await newBrowser().signIn(sari.email);
  await admin.query(
    `insert into app.ai_connection (household_id, person_id, via, oauth_client, client_name, can_write)
     values ($1, $2, 'cli', 'x', 'Laptop Sari', false)`,
    [shared.id, sari.id],
  );
  await ok(sari, "POST", "/me/delete");
  expect(await count(`app.person where id = '${sari.id}' and name is null`)).toBe(1);

  // Out everywhere at once, and the address can start again with nothing.
  for (const browser of [sari.browser, other])
    expect((await browser.send("GET", "/api/v1/me")).status).toBe(401);
  const again = await newBrowser().signIn(sari.email);
  const { body: fresh } = await again.send("GET", "/api/v1/me");
  expect(fresh.id).not.toBe(sari.id);
  expect((await again.send("GET", "/api/v1/homes")).body.items).toEqual([]);

  // The backups learn it first.
  await eraseHomes(worker, files);
  await eraseAccounts(worker, files);
  expect(await count(`app.household where id = '${personal}'`)).toBe(1);
  await work();
  expect([files.kept.has(key), files.kept.has(copyKey)]).toEqual([false, false]);
  expect(await count(`app.household where id in ('${personal}', '${alone.id}')`)).toBe(0);
  for (const table of ["person_setting", "channel", "delivery", "consent", "export"])
    expect(await count(`app.${table} where person_id = '${sari.id}'`), table).toBe(0);
  expect(await count(`app.person where id = '${sari.id}' and name is null and erased_at is not null`)).toBe(
    1,
  );
  expect(await count("app.ai_connection where client_name <> ''")).toBe(0);
  // What the others see stays.
  expect((await ok(bagas, "GET", `/homes/${shared.id}/things/${thing.id}`)).name).toBe("Listrik");
  const { items } = await ok(bagas, "GET", `/homes/${shared.id}/members`);
  expect(items.find(({ personId }: { personId: string }) => personId === sari.id)).toMatchObject({
    name: null,
    state: "left",
  });
  expect(await count(`app.person_setting where person_id in ('${fresh.id}', '${bagas.id}')`)).toBe(2);
  await work(); // twice does no harm
});

test("nobody leaves others without an owner, unless the home is closing", async () => {
  const [sari, bagas] = [await signIn("sari"), await signIn("bagas")];
  const home = await newHome(sari, "Kos");
  await letIn(home, bagas);
  expect(await goes(sari)).toEqual({ Kos: "needs_owner" });
  expect(await codeOf(sari, "POST", "/me/delete")).toBe("last_owner");
  expect((await ok(sari, "GET", "/homes")).items).toHaveLength(1); // and nothing else happened
  await ok(sari, "POST", `/homes/${home.id}/close`, { atOnce: false });
  expect(await goes(sari)).toEqual({ Kos: "leave" });
  await ok(sari, "POST", "/me/delete");
  expect((await ok(bagas, "GET", "/homes")).items).toHaveLength(1);
  // It keeps nobody, although it has no owner.
  await ok(bagas, "POST", `/homes/${home.id}/members/${bagas.id}/leave`);
});

test("with another owner it goes, and a home where somebody just left keeps its 30 days", async () => {
  const [sari, bagas] = [await signIn("sari"), await signIn("bagas")];
  const closing = await newHome(sari, "Tutup");
  await ok(sari, "POST", `/homes/${closing.id}/close`, { atOnce: false });
  const [two, empty] = [await newHome(sari, "Berdua"), await newHome(sari, "Kosong")];
  await letIn(two, bagas, "owner");
  await letIn(empty, bagas);
  await ok(bagas, "POST", `/homes/${empty.id}/members/${bagas.id}/leave`);
  expect(await goes(sari)).toEqual({ Tutup: "erase", Berdua: "leave", Kosong: "erase" });
  await ok(sari, "POST", "/me/delete");
  // The backups hear of it at once, also when the home was closing already.
  expect(await count(`app.journal where object ->> 'id' = '${closing.id}'`)).toBe(1);
  await work();
  const open = "erase_after between now() + interval '29 days' and now() + interval '31 days'";
  expect(await count(`app.household where id = '${empty.id}' and ${open}`)).toBe(1);
  expect(await count(`app.household where id = '${two.id}' and deleted_at is null`)).toBe(1);
  expect(await count(`app.person_setting where person_id = '${sari.id}'`)).toBe(0);
});

test("nothing stays that a running command made, or that broke halfway", async () => {
  const sari = await signIn("sari");
  const personal = (await ok(sari, "POST", "/private-space", { timeZone: "Asia/Jakarta" })).id;
  const home = await newHome(sari, "Rumah");
  // The step in the database is done, and the one after it broke. A second try finishes it.
  const erase = async (who: Someone) => {
    const client = await admin.connect();
    await client.query("select set_config('app.person_id', $1, false)", [who.id]);
    await client.query("select app.erase_me()");
    client.release(true);
  };
  await erase(sari);
  expect((await sari.browser.send("GET", "/api/v1/me")).status).toBe(200);
  await ok(sari, "POST", "/me/delete");
  expect((await sari.browser.send("GET", "/api/v1/me")).status).toBe(401);

  // Or nobody tries again, and two commands were late.
  const bagas = await signIn("bagas");
  await erase(bagas);
  const { rows } = await admin.query(
    `insert into app.household (name, time_zone, personal_of)
     values ('x', 'Asia/Jakarta', $1), ('y', 'Asia/Jakarta', null) returning id`,
    [bagas.id],
  );
  const late = rows.map(({ id }) => id as string);
  for (const id of late) await letIn({ id }, bagas, "owner");
  await work();
  await work();
  await work();
  expect((await bagas.browser.send("GET", "/api/v1/me")).status).toBe(401);
  expect(await count(`app.person_setting where person_id in ('${sari.id}', '${bagas.id}')`)).toBe(0);
  expect(await count(`app.household where id in ('${personal}', '${home.id}', '${late[0]}')`)).toBe(0);
  expect(await count(`app.household where id = '${late[1]}' and erase_after > now()`)).toBe(1);
});
