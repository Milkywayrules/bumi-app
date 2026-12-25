import { limits } from "@app/contract";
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
  const add = (path: string, rule: object = monthly, more: object = {}, name = "Cicilan") =>
    ok(sari, "POST", `${path}/things`, {
      clientId: uuid(),
      kind: "utility",
      name,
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
type Dated = { id: string; version: number; day: string; thing: { id: string } };
const daysOf = (dates: Dated[]) => dates.map(({ day }) => day).toSorted();
const homeWith = (thingId: string) => ({ clientId: uuid(), name: "x", thingIds: [thingId] });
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
  // Another one on the thing itself, which stays.
  const lost = { of: { type: "thing", id: thing.id }, name: "x.pdf", mediaType: "application/pdf", bytes: 5 };
  await ok(sari, "POST", `${own}/files`, lost);
  await query(
    adminUrl,
    `update app.entry set deleted_at = now() - interval '31 days' where id = '${old.id}'`,
  );
  const share = { keep: "everything", version: 1, to: home.id };
  expect(await codeOf(sari, "POST", `${own}/things/${thing.id}/share`, share)).toBe("bin_not_empty");
  expect((await ok(sari, "GET", `${own}/things/${thing.id}`)).id).toBe(thing.id);
  const place = await ok(sari, "POST", `${own}/things/${thing.id}/share`, { ...share, eraseBin: true });
  // A lost answer is asked for again, also by a page that still has the old version.
  expect(await ok(sari, "POST", `${own}/things/${thing.id}/share`, share)).toEqual(place);
  const kept = await admin.query("select from app.file where household_id = $1 and deleted_at is null", [
    home.id,
  ]);
  expect(kept.rows).toHaveLength(0);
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

test("two people go separate ways, and neither can touch what the other has", async () => {
  const { sari, bagas, home, shared, add, open, pay } = await start();
  const listrik = await add(shared);
  const air = await add(shared, monthly, { title: "Air bulanan" }, "Air");
  const kos = await add(shared);
  await pay(
    shared,
    (await open(sari, shared)).find((date: Dated) => date.thing.id === listrik.id),
  );
  await ok(sari, "POST", `${shared}/things/${kos.id}/archive`, { version: 1, archived: true });
  const make = { clientId: uuid(), name: "Kos Bagas", thingIds: [listrik.id, air.id, air.id] };
  const old = await add(shared);
  await ok(sari, "POST", `${shared}/things/${old.id}/delete`, { version: 1 });
  for (const gone of [kos, old])
    expect(await codeOf(bagas, "POST", `${shared}/copy`, { ...make, thingIds: [air.id, gone.id] })).toBe(
      "not_found",
    );
  // The same request twice at once, as when an answer is lost, makes one home.
  const [made, again] = await Promise.all([
    ok(bagas, "POST", `${shared}/copy`, make),
    ok(bagas, "POST", `${shared}/copy`, make),
  ]);
  expect(again).toEqual(made);
  expect(made).toMatchObject({
    name: "Kos Bagas",
    role: "owner",
    personal: false,
    timeZone: "Asia/Makassar",
  });
  const his = `/homes/${made.id}`;
  const { items } = await ok(bagas, "GET", `${his}/things`);
  expect(items).toMatchObject([{ note: "nomor 77" }, { note: "nomor 77" }]);
  const whole = items.map((one: { id: string }) => ok(bagas, "GET", `${his}/things/${one.id}`));
  expect((await Promise.all(whole)).toSorted((a, b) => a.name.localeCompare(b.name))).toMatchObject([
    { name: "Air", schedules: [{ title: "Air bulanan" }] },
    { name: "Cicilan", schedules: [{ title: "Tagihan" }] },
  ]);
  // Each goes on where it stood: one month is paid already, and the payment itself stays behind.
  expect(daysOf(await open(bagas, his))).toEqual(daysOf(await open(bagas, shared)));
  expect((await ok(bagas, "GET", `${his}/entries`)).items).toEqual([]);

  // Sari sees nothing of it, and what happens in one home does not reach the other.
  expect(await codeOf(sari, "GET", `${his}/things`)).toBe("not_found");
  expect((await ok(sari, "GET", "/homes")).items).toHaveLength(2);
  expect(JSON.stringify(await ok(sari, "GET", `${shared}/history`))).not.toContain("Kos Bagas");
  await ok(bagas, "POST", `${his}/things/${items[0].id}/delete`, { version: 1 });
  expect((await ok(sari, "GET", `${shared}/things`)).items).toHaveLength(3);
  await ok(sari, "POST", `${shared}/close`, { atOnce: false });
  expect((await ok(bagas, "GET", `${his}/things`)).items).toHaveLength(1);
  // While the old home is closing there is still time to take something along.
  await ok(bagas, "POST", `${shared}/copy`, { ...make, clientId: uuid(), thingIds: [air.id] });
  const { id: bagasId } = await ok(bagas, "GET", "/me");
  await ok(bagas, "POST", `/homes/${home.id}/members/${bagasId}/leave`);
  expect(await codeOf(bagas, "POST", `${shared}/copy`, { ...make, clientId: uuid() })).toBe("not_found");
  expect((await ok(bagas, "GET", "/homes")).items).toHaveLength(2);
});

test("a copy with far too many open dates is refused before it holds anybody up", async () => {
  const { sari, shared, add } = await start();
  const thing = await add(shared);
  await query(
    adminUrl,
    `insert into app.occurrence (household_id, schedule_id, rule_version, seq, due_on)
     select household_id, id, 1, 1000 + nr, date '2020-01-01' + nr from app.schedule, generate_series(1, ${limits.datesCopied}) nr
     where thing_id = '${thing.id}'`,
  );
  expect(await codeOf(sari, "POST", `${shared}/copy`, homeWith(thing.id))).toBe("full");
  expect(await codeOf(sari, "POST", `${shared}/things/${thing.id}/copy`, { clientId: uuid() })).toBe("full");
  expect((await ok(sari, "GET", "/homes")).items).toHaveLength(2);
});

test("a copy counts on from the newest work, whatever day it was planned for", async () => {
  const { sari, shared, add } = await start();
  const oil = { mode: "from_completion", anchorDate: "2027-01-20", everyN: 2, everyUnit: "month" };
  const thing = await add(shared, oil);
  await query(
    adminUrl,
    `insert into app.occurrence (household_id, schedule_id, rule_version, seq, due_on, status, settled_on)
     select household_id, id, 1, 900 + nr, due, 'done', done from app.schedule,
       (values (1, date '2026-09-01', date '2026-12-24'), (2, '2026-11-01', '2026-10-30')) v (nr, due, done)
     where thing_id = '${thing.id}'`,
  );
  const made = await ok(sari, "POST", `${shared}/copy`, homeWith(thing.id));
  const closed = await query(
    adminUrl,
    `select due_on::text as day from app.occurrence where household_id = '${made.id}' and status = 'skipped'`,
  );
  expect(closed).toEqual([{ day: "2026-12-24" }]);
});

test("a private space makes no home, and nobody has more than 20", async () => {
  const { sari, own, shared, add } = await start();
  const [mine, ours] = [await add(own), await add(shared)];
  expect(await codeOf(sari, "POST", `${own}/copy`, homeWith(mine.id))).toBe("not_allowed");
  expect(await codeOf(sari, "POST", `${shared}/copy`, homeWith(mine.id))).toBe("not_found");
  for (let i = 0; i < 18; i++)
    await ok(sari, "POST", "/homes", { name: `Kos ${i}`, timeZone: "Asia/Jakarta" });
  await ok(sari, "POST", `${shared}/copy`, homeWith(ours.id));
  for (let i = 0; i < limits.homeCopiesPerDay - 3; i++)
    expect(await codeOf(sari, "POST", `${shared}/copy`, homeWith(ours.id))).toBe("full");
  expect(await codeOf(sari, "POST", `${shared}/copy`, homeWith(ours.id))).toBe("too_many");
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

test("upkeep that is copied counts from the day of the work, as the original does", async () => {
  const { sari, home, own, shared, add, open } = await start();
  clock = "2027-02-15T03:00:00Z";
  const upkeep = { mode: "from_completion", anchorDate: "2026-12-20", everyN: 1, everyUnit: "month" };
  const thing = await add(own, upkeep);
  const [first] = await open(sari, own);
  await ok(sari, "POST", `${own}/occurrences/${first.id}/done`, {
    clientId: uuid(),
    version: first.version,
    settledOn: "2027-02-15",
  });
  const place = await ok(sari, "POST", `${own}/things/${thing.id}/share`, {
    keep: "fresh_start",
    version: 1,
    to: home.id,
    clientId: uuid(),
  });
  const copy = await ok(sari, "GET", `${shared}/things/${place.thingId}`);
  await ok(sari, "PATCH", `${shared}/schedules/${copy.schedules[0].id}`, {
    version: copy.schedules[0].version,
    rule: { anchorDate: "2027-01-10" },
  });
  // Not 10 February, because the work was done after it.
  expect((await open(sari, shared)).map(({ day }: { day: string }) => day)).toEqual(["2027-03-10"]);
});

test("whom it is for stays private, and goes along in one's own copy", async () => {
  const { sari, home, own, shared, add } = await start();
  const thing = await add(own);
  const details = { plate: "D 1234 ABC", province: "ID-JB" };
  await ok(sari, "PATCH", `${own}/things/${thing.id}`, { version: 1, forWhom: "Rani", details });
  const place = await ok(sari, "POST", `${own}/things/${thing.id}/share`, {
    keep: "fresh_start",
    version: 2,
    to: home.id,
    clientId: uuid(),
  });
  expect(await ok(sari, "GET", `${shared}/things/${place.thingId}`)).toMatchObject({
    forWhom: null,
    details: { plate: null, province: null },
  });
  await ok(sari, "PATCH", `${shared}/things/${place.thingId}`, { version: 1, forWhom: "Bagas" });
  const mine = await ok(sari, "POST", `${shared}/things/${place.thingId}/copy`, { clientId: uuid() });
  expect(await ok(sari, "GET", `${own}/things/${mine.thingId}`)).toMatchObject({ forWhom: "Bagas" });
});

test("a home that is closing still gives a copy, and a full one takes nothing", async () => {
  const { sari, bagas, home, own, shared, add } = await start();
  const [thing, mine] = [await add(shared), await add(own)];
  await query(
    adminUrl,
    `insert into app.thing (household_id, kind, name) select '${home.id}', 'other', 'x' from generate_series(1, ${limits.things - 1})`,
  );
  const share = { version: 1, to: home.id };
  for (const how of [{ keep: "everything" }, { keep: "fresh_start", clientId: uuid() }])
    expect(await codeOf(sari, "POST", `${own}/things/${mine.id}/share`, { ...share, ...how })).toBe("full");
  expect(await ok(sari, "GET", `${own}/things/${mine.id}`)).toMatchObject({ archivedAt: null });
  // The same for proofs that come along.
  await query(adminUrl, `delete from app.thing where household_id = '${home.id}' and name = 'x'`);
  const proofs = (thingId: string, homeId: string, count: number) =>
    query(
      adminUrl,
      `insert into app.file (household_id, thing_id, name, media_type, bytes, status, uploaded_by)
       select '${homeId}', '${thingId}', 'x.pdf', 'application/pdf', 1, 'ready', (select person_id from app.membership where household_id = '${homeId}' limit 1)
       from generate_series(1, ${count})`,
    );
  await proofs(thing.id, home.id, limits.files);
  await proofs(mine.id, own.split("/")[2]!, 1);
  const { version } = await ok(sari, "GET", `${own}/things/${mine.id}`);
  const everything = { ...share, version, keep: "everything" };
  expect(await codeOf(sari, "POST", `${own}/things/${mine.id}/share`, everything)).toBe("full");
  await query(
    adminUrl,
    `update app.household set deleted_at = now(), erase_after = now() + interval '30 days' where id = '${home.id}'`,
  );
  const copy = await ok(bagas, "POST", `${shared}/things/${thing.id}/copy`, { clientId: uuid() });
  expect(copy.homeId).not.toBe(home.id);
  expect(await codeOf(bagas, "PATCH", `${shared}/things/${thing.id}`, { version: 1, name: "y" })).toBe(
    "home_is_closing",
  );
});

test("what is thrown away while the thing is being shared is not left for others", async () => {
  const { sari, bagas, home, own, shared, add } = await start();
  const thing = await add(own);
  const secret = await ok(sari, "POST", `${own}/entries`, {
    clientId: uuid(),
    thingId: thing.id,
    content: { kind: "note", happenedOn: "2027-01-01", note: "Rahasia" },
  });
  const slow = await admin.connect();
  await slow.query("begin");
  await slow.query("update app.entry set deleted_at = now() where id = $1", [secret.id]);
  const answer = codeOf(sari, "POST", `${own}/things/${thing.id}/share`, {
    keep: "everything",
    version: 1,
    to: home.id,
  });
  await vi.waitFor(async () => {
    const { rows } = await admin.query("select from pg_stat_activity where wait_event_type = 'Lock'");
    expect(rows.length).toBeGreaterThan(0);
  });
  await slow.query("commit");
  slow.release();
  expect(await answer).toBe("bin_not_empty");
  expect((await ok(bagas, "GET", `${shared}/bin`)).items).toEqual([]);
});
