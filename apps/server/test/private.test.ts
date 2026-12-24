import { Pool } from "pg";
import { afterAll, afterEach, expect, test, vi } from "vitest";
import { type Browser, newApp } from "./client.ts";
import { query } from "./postgres.ts";

vi.spyOn(process.stdout, "write").mockImplementation(() => true);
let clock = "2027-01-10T03:00:00Z";
afterEach(() => void (clock = "2027-01-10T03:00:00Z"));
const { newBrowser, adminUrl } = await newApp({ now: () => new Date(clock) });
const admin = new Pool({ connectionString: adminUrl });
afterAll(() => admin.end());
const uuid = () => crypto.randomUUID();
let people = 0;

const ok = async (who: Browser, method: string, path: string, body?: unknown) => {
  const answer = await who.send(method, `/api/v1${path}`, body);
  if (answer.status >= 300) throw new Error(`${method} ${path}: ${JSON.stringify(answer.body)}`);
  return answer.body;
};
const codeOf = async (who: Browser, method: string, path: string, body?: unknown) =>
  (await who.send(method, `/api/v1${path}`, body)).body?.code as string | undefined;

const signIn = async () => newBrowser().signIn(`sendiri${++people}@example.com`);

/** Sari and Bagas live together, and Sari has something of her own. */
async function start() {
  const [sari, bagas] = [await signIn(), await signIn()];
  const bagasId = (await ok(bagas, "GET", "/me")).id;
  const home = await ok(sari, "POST", "/homes", { name: "Rumah Sari", timeZone: "Asia/Makassar" });
  await query(
    adminUrl,
    `insert into app.membership (household_id, person_id, role) values ('${home.id}', '${bagasId}', 'member');
     update app.membership set approved_at = now() where person_id = '${bagasId}'`,
  );
  const mine = await ok(sari, "POST", "/private-space", { timeZone: "Asia/Makassar" });
  const [shared, own] = [`/homes/${home.id}`, `/homes/${mine.id}`];
  const add = (path: string, rule: object = monthly, more: object = {}) =>
    ok(sari, "POST", `${path}/things`, {
      clientId: uuid(),
      kind: "utility",
      name: "Cicilan",
      note: "nomor 77",
      schedules: [{ clientId: uuid(), title: "Tagihan", rule, expectedIdr: 500, ...more }],
    });
  const open = async (who: Browser, path: string) =>
    (await ok(who, "GET", `${path}/occurrences?from=2026-01-01&to=2028-01-04&status=open`)).items;
  const all = async (who: Browser, path: string) =>
    (await ok(who, "GET", `${path}/occurrences?from=2026-12-01&to=2027-12-04`)).items;
  const pay = async (path: string, date: { id: string; version: number }) =>
    ok(sari, "POST", `${path}/occurrences/${date.id}/done`, {
      clientId: uuid(),
      version: date.version,
      settledOn: "2027-01-09",
      payment: { amountIdr: 100, paidBy: null },
    });
  return { sari, bagas, home, mine, shared, own, add, open, all, pay };
}
const monthly = { mode: "fixed", anchorDate: "2027-01-20", everyN: 1, everyUnit: "month" };
const without = (dates: Record<string, unknown>[]) =>
  dates.map(({ day, dueOn, movedTo, billedIdr, paidIdr, status }) => ({
    day,
    dueOn,
    movedTo,
    billedIdr,
    paidIdr,
    status,
  }));

test("a private space is there once, for one person, and takes no place of a home", async () => {
  const { sari, bagas, mine, own } = await start();
  const again = await ok(sari, "POST", "/private-space", { timeZone: "Asia/Jayapura" });
  expect(again).toMatchObject({ id: mine.id, personal: true, timeZone: "Asia/Makassar", role: "owner" });
  expect((await ok(bagas, "GET", "/homes")).items).toHaveLength(1);
  expect(await codeOf(bagas, "GET", `${own}/things`)).toBe("not_found");
  for (let i = 0; i < 19; i++)
    await ok(sari, "POST", "/homes", { name: `Kos ${i}`, timeZone: "Asia/Jakarta" });
  expect(await codeOf(sari, "POST", "/homes", { name: "x", timeZone: "Asia/Jakarta" })).toBe("full");
});

test("nobody else learns of a private thing, also not the owner of the home", async () => {
  const { sari, bagas, own, shared, add, home } = await start();
  const thing = await add(own);
  for (const path of ["things", "overview", "history", "bin", "entries"])
    for (const who of [sari, bagas])
      expect(JSON.stringify(await ok(who, "GET", `${shared}/${path}`))).not.toContain("Cicilan");
  expect(await codeOf(bagas, "GET", `${own}/things/${thing.id}`)).toBe("not_found");
  expect(await codeOf(bagas, "GET", `${shared}/things/${thing.id}`)).toBe("not_found");
  const share = { keep: "everything", version: 1, to: home.id };
  expect(await codeOf(bagas, "POST", `${own}/things/${thing.id}/share`, share)).toBe("not_found");
});

test("everything goes along: payments, dates and history, and nobody undoes what came before", async () => {
  const { sari, bagas, home, own, shared, add, open, all, pay } = await start();
  const thing = await add(own);
  await pay(own, (await open(sari, own))[0]);
  const before = without(await all(sari, own));
  const to = home.id;
  const place = await ok(sari, "POST", `${own}/things/${thing.id}/share`, {
    keep: "everything",
    version: 1,
    to,
  });
  expect(place).toEqual({ homeId: home.id, thingId: thing.id });
  expect(await ok(sari, "GET", `${own}/things`)).toMatchObject({ items: [] });
  expect(await ok(bagas, "GET", `${shared}/things/${thing.id}`)).toMatchObject({
    note: "nomor 77",
    version: 2,
  });
  expect(without(await all(bagas, shared))).toEqual(before);
  expect((await ok(bagas, "GET", `${shared}/entries?thingId=${thing.id}`)).items).toHaveLength(1);
  const { items } = await ok(sari, "GET", `${shared}/history`);
  expect(items.slice(0, 3)).toMatchObject([
    { kind: "thing_shared", canUndo: false, thing: { name: "Cicilan" } },
    { kind: "paid", canUndo: false },
    { kind: "thing_added", canUndo: false },
  ]);
  expect((await ok(sari, "GET", `${own}/history`)).items).toEqual([]);
  // What happens from now on goes back as always.
  await pay(shared, (await open(sari, shared))[0]);
  const [last] = (await ok(bagas, "GET", `${shared}/history`)).items;
  expect(last).toMatchObject({ kind: "paid", canUndo: true });
  await ok(bagas, "POST", `${shared}/history/${last.id}/undo`);
  expect(
    await codeOf(sari, "POST", `${shared}/things/${thing.id}/share`, { keep: "everything", version: 2, to }),
  ).toBe("not_allowed");
});

test("what was thrown away in private is erased before others could find it", async () => {
  const { sari, bagas, home, own, shared, add } = await start();
  const thing = await add(own);
  const note = (text: string) =>
    ok(sari, "POST", `${own}/entries`, {
      clientId: uuid(),
      thingId: thing.id,
      content: { kind: "note", happenedOn: "2027-01-01", note: text },
    });
  const secret = await note("Rahasia");
  await ok(sari, "POST", `${own}/entries/${secret.id}/delete`, { version: 1 });
  const old = await note("Dulu");
  // A photo that never arrived, on something that has been in the bin for long.
  const of = { type: "entry", id: old.id };
  await ok(sari, "POST", `${own}/files`, { of, name: "dulu.pdf", mediaType: "application/pdf", bytes: 5 });
  await query(
    adminUrl,
    `update app.entry set deleted_at = now() - interval '31 days' where id = '${old.id}'`,
  );
  const share = { keep: "everything", version: 1, to: home.id };
  expect(await codeOf(sari, "POST", `${own}/things/${thing.id}/share`, share)).toBe("bin_not_empty");
  expect((await ok(sari, "GET", `${own}/things/${thing.id}`)).id).toBe(thing.id);
  await ok(sari, "POST", `${own}/things/${thing.id}/share`, { ...share, eraseBin: true });
  expect((await ok(bagas, "GET", `${shared}/entries`)).items).toEqual([]);
  expect((await ok(bagas, "GET", `${shared}/bin`)).items).toEqual([]);
  const { rows } = await admin.query("select object_type from app.event where object_id = any ($1)", [
    [secret.id, old.id],
  ]);
  expect(rows).toEqual([]);
});

test("a fresh start shares the dates to come, and nothing of the past", async () => {
  const { sari, bagas, home, own, shared, add, open, all, pay } = await start();
  const thing = await add(own);
  await pay(own, (await open(sari, own))[0]);
  clock = "2027-01-22T03:00:00Z";
  const [next] = await open(sari, own);
  await ok(sari, "PATCH", `${own}/occurrences/${next.id}`, {
    version: next.version,
    movedTo: "2027-02-22",
    billedIdr: 700,
  });
  const share = { keep: "fresh_start", version: 1, to: home.id, clientId: uuid() };
  const place = await ok(sari, "POST", `${own}/things/${thing.id}/share`, share);
  expect(await ok(sari, "POST", `${own}/things/${thing.id}/share`, share)).toEqual(place);
  const copy = await ok(bagas, "GET", `${shared}/things/${place.thingId}`);
  expect(copy).toMatchObject({ name: "Cicilan", note: null, archivedAt: null });
  expect(copy.schedules).toMatchObject([{ title: "Tagihan", expectedIdr: 500, rule: monthly }]);
  expect(without(await all(bagas, shared))).toEqual([
    { day: "2027-01-20", dueOn: "2027-01-20", movedTo: null, billedIdr: null, paidIdr: 0, status: "skipped" },
    {
      day: "2027-02-22",
      dueOn: "2027-02-20",
      movedTo: "2027-02-22",
      billedIdr: 700,
      paidIdr: 0,
      status: "open",
    },
  ]);
  expect((await ok(bagas, "GET", `${shared}/entries`)).items).toEqual([]);
  expect((await ok(sari, "GET", `${own}/things/${thing.id}`)).archivedAt).not.toBeNull();
  // Another rule does not bring back the month that is paid.
  await ok(bagas, "PATCH", `${shared}/schedules/${copy.schedules[0].id}`, {
    version: 1,
    rule: { anchorDate: "2027-01-25" },
  });
  expect((await open(bagas, shared)).map(({ day }: { day: string }) => day)).not.toContain("2027-01-20");
});

test("anybody can keep a private copy, and the shared one stays as it is", async () => {
  const { sari, bagas, shared, add, open, pay } = await start();
  const thing = await add(shared, monthly, { assigneeId: null });
  await ok(sari, "POST", `${shared}/things/${thing.id}/schedules`, {
    clientId: uuid(),
    title: "Sekali",
    rule: { mode: "once", anchorDate: "2027-01-15" },
  });
  const once = (await open(sari, shared)).find(({ day }: { day: string }) => day === "2027-01-15");
  await pay(shared, once);
  const make = { clientId: uuid() };
  const place = await ok(bagas, "POST", `${shared}/things/${thing.id}/copy`, make);
  expect(await ok(bagas, "POST", `${shared}/things/${thing.id}/copy`, make)).toEqual(place);
  const { items } = await ok(bagas, "GET", "/homes");
  const mine = items.find(({ personal }: { personal: boolean }) => personal);
  expect(mine).toMatchObject({ id: place.homeId, timeZone: "Asia/Makassar" });
  const copy = await ok(bagas, "GET", `/homes/${mine.id}/things/${place.thingId}`);
  // The bill that is paid for good does not come back.
  expect(copy).toMatchObject({ note: "nomor 77", schedules: [{ title: "Tagihan" }] });
  expect(copy.schedules).toHaveLength(1);
  expect(await codeOf(sari, "GET", `/homes/${mine.id}/things`)).toBe("not_found");
  const [added] = (await ok(bagas, "GET", `/homes/${mine.id}/history`)).items;
  expect(added).toMatchObject({ kind: "thing_added", canUndo: true });
  await ok(bagas, "POST", `/homes/${mine.id}/history/${added.id}/undo`);
  expect((await ok(bagas, "GET", `/homes/${mine.id}/things`)).items).toEqual([]);
  await ok(bagas, "POST", `/homes/${mine.id}/things/${place.thingId}/restore`, { version: 2 });
  expect(JSON.stringify(await ok(sari, "GET", `${shared}/history`))).not.toContain(place.thingId);
  expect(
    await codeOf(bagas, "POST", `/homes/${mine.id}/things/${place.thingId}/copy`, { clientId: uuid() }),
  ).toBe("not_allowed");
});

test("the same client id in both homes does not stop a thing from moving", async () => {
  const { sari, home, own, shared } = await start();
  const body = {
    clientId: uuid(),
    kind: "other",
    name: "Kado",
    schedules: [{ clientId: uuid(), title: "Beli", rule: { mode: "once", anchorDate: "2027-02-01" } }],
  };
  await ok(sari, "POST", `${shared}/things`, body);
  const thing = await ok(sari, "POST", `${own}/things`, body);
  await ok(sari, "POST", `${own}/things/${thing.id}/share`, { keep: "everything", version: 1, to: home.id });
  expect((await ok(sari, "GET", `${shared}/things`)).items).toHaveLength(2);
});
