import { afterAll, expect, test } from "vitest";
import { type Browser, newApp, publicUrl } from "./client.ts";
import { programsOf } from "./program.ts";
import { query } from "./postgres.ts";
import { openPool } from "../src/db/pool.ts";
import { tidy } from "../src/tidy.ts";

const { app, newBrowser, adminUrl, urls } = await newApp({ now: () => new Date("2027-01-10T03:00:00Z") });
const worker = openPool(urls.app_worker, "test worker");
afterAll(() => worker.end());
const { connect } = programsOf(app);
const uuid = () => crypto.randomUUID();
let people = 0;
const newPerson = () => newBrowser().signIn(`penghapus${++people}@example.com`);

/** A home with one bill that was paid once, and a program that may change it. */
async function newHome() {
  const sari = await newPerson();
  const { body: home } = await sari.send("POST", "/api/v1/homes", {
    name: "Rumah Sari",
    timeZone: "Asia/Jakarta",
  });
  const path = `/api/v1/homes/${home.id}`;
  const addThing = async (name: string, who: Browser = sari, at = path) => {
    const rule = { mode: "fixed", anchorDate: "2027-01-20", everyN: 1, everyUnit: "month" };
    const schedules = [{ clientId: uuid(), title: "Tagihan bulanan", rule }];
    return (await who.send("POST", `${at}/things`, { clientId: uuid(), kind: "utility", name, schedules }))
      .body;
  };
  const thing = await addThing("Listrik");
  const content = { kind: "payment", happenedOn: "2027-01-02", amountIdr: 350_000, note: "lewat bank" };
  const { body: entry } = await sari.send("POST", `${path}/entries`, {
    clientId: uuid(),
    thingId: thing.id,
    content,
  });
  const program = await connect(sari, home.id);
  const ask = (targets: object[], more: object = {}) =>
    program.call("POST", `/homes/${home.id}/deletion-requests`, { clientId: uuid(), targets, ...more });
  const look = async (id: string, who = sari) =>
    (await who.send("GET", `${path}/deletion-requests/${id}`)).body;
  const decide = (id: string, what: "confirm" | "refuse", who = sari) =>
    who.send("POST", `${path}/deletion-requests/${id}/${what}`);
  const names = async () =>
    (await sari.send("GET", `${path}/things`)).body.items.map((one: { name: string }) => one.name);
  return {
    sari,
    home,
    path,
    thing,
    entry,
    schedule: thing.schedules[0],
    addThing,
    program,
    ask,
    look,
    decide,
    names,
  };
}
const target = (type: string, { id, version }: { id: string; version: number }) => ({ type, id, version });

test("a program asks, and only the person puts it into the bin", async () => {
  const { sari, home, path, thing, entry, program, ask, look, decide, names } = await newHome();
  const { status, body } = await ask([target("things", thing)], { reason: "Pemiliknya sudah setuju." });
  expect(status).toBe(200);
  expect(body).toEqual({
    id: body.id,
    status: "waiting",
    url: `${publicUrl}/deletion/${home.id}/${body.id}`,
    expiresAt: expect.any(String),
  });
  expect(await names()).toEqual(["Listrik"]);

  // Its key opens neither the page nor the decision.
  for (const [method, rest] of [
    ["GET", ""],
    ["POST", "/confirm"],
    ["POST", "/refuse"],
  ] as const) {
    const answer = await program.call(method, `/homes/${home.id}/deletion-requests/${body.id}${rest}`);
    expect([answer.status, answer.body.code]).toEqual([403, "not_allowed"]);
  }
  expect(
    (await program.call("POST", `/homes/${home.id}/things/${thing.id}/delete`, { version: 1 })).status,
  ).toBe(403);

  expect(await look(body.id)).toEqual({
    id: body.id,
    status: "waiting",
    expiresAt: body.expiresAt,
    program: { personId: expect.any(String), kind: "cli", from: null },
    reason: "Pemiliknya sudah setuju.",
    items: [
      {
        type: "things",
        id: thing.id,
        thing: { id: thing.id, name: "Listrik", kind: "utility" },
        title: null,
        entry: null,
        byProgram: false,
        formerNames: [],
        schedules: 1,
        entries: 1,
        proofs: 0,
      },
    ],
  });
  const done = await decide(body.id, "confirm");
  expect(done.body).toMatchObject({ status: "confirmed", items: [] });
  expect(await names()).toEqual([]);
  const { items: bin } = (await sari.send("GET", `${path}/bin`)).body;
  expect(bin).toMatchObject([{ type: "things", id: thing.id }]);
  // The person did it, and can take it back.
  const { items } = (await sari.send("GET", `${path}/history`)).body;
  expect(items[0]).toMatchObject({ kind: "thing_deleted", byAi: false, canUndo: true });
  expect(done.headers.get("Change-Id")).toBe(items[0].id);
  // Pressed twice, or refused afterwards, it stays as it is.
  expect((await decide(body.id, "refuse")).body.status).toBe("confirmed");
  await sari.send("POST", `${path}/things/${thing.id}/restore`, { version: bin[0].version });
  expect((await decide(body.id, "confirm")).body.status).toBe("confirmed");
  expect(await names()).toEqual(["Listrik"]);
  expect(entry.id).toBeTruthy();
});

test("a schedule and a payment are shown as they are, and go together", async () => {
  const { path, sari, home, thing, entry, schedule, ask, look, decide } = await newHome();
  await query(
    adminUrl,
    `insert into app.file (household_id, entry_id, name, media_type, bytes, status, uploaded_by, storage_key)
     select $1, $2, 'x.pdf', 'application/pdf', 1, 'ready', person_id, $3 from app.membership where household_id = $1`,
    [home.id, entry.id, "c".repeat(64)],
  );
  const { body } = await ask([target("schedules", schedule), target("entries", entry)]);
  expect(await look(body.id)).toMatchObject({
    reason: null,
    items: [
      { type: "schedules", title: "Tagihan bulanan", thing: { name: "Listrik" }, entry: null },
      {
        type: "entries",
        title: null,
        entry: { kind: "payment", happenedOn: "2027-01-02", amountIdr: 350_000, note: "lewat bank" },
        proofs: 1,
      },
    ],
  });
  expect((await decide(body.id, "confirm")).body.status).toBe("confirmed");
  expect((await sari.send("GET", `${path}/things/${thing.id}`)).body.schedules).toEqual([]);
  expect((await sari.send("GET", `${path}/entries`)).body.items).toEqual([]);
});

test("a no changes nothing, and stays a no", async () => {
  const { thing, ask, decide, names } = await newHome();
  const { body } = await ask([target("things", thing)]);
  expect((await decide(body.id, "refuse")).body.status).toBe("refused");
  expect((await decide(body.id, "confirm")).body.status).toBe("refused");
  expect(await names()).toEqual(["Listrik"]);
});

test("a request is over when anything in it changed, and nothing of it is deleted", async () => {
  const { sari, path, thing, addThing, ask, look, decide, names } = await newHome();
  const water = await addThing("Air");
  const both = [target("things", water), target("things", thing)];
  const { body: first } = await ask(both);
  const { body: second } = await ask(both);
  await sari.send("PATCH", `${path}/things/${thing.id}`, { version: 1, name: "Listrik rumah" });
  expect(await look(first.id)).toMatchObject({ status: "outdated", items: [] });
  expect((await decide(first.id, "confirm")).body.status).toBe("outdated");
  expect(await names()).toEqual(expect.arrayContaining(["Air", "Listrik rumah"]));
  await sari.send("POST", `${path}/things/${water.id}/delete`, { version: 1 });
  expect((await look(second.id)).status).toBe("outdated");
});

test("nobody decides after 30 minutes, and a week later the request is gone", async () => {
  const { thing, ask, look, decide, names } = await newHome();
  const { body } = await ask([target("things", thing)]);
  const minutes = (Date.parse(body.expiresAt) - Date.now()) / 60_000;
  expect(minutes).toBeGreaterThan(29);
  expect(minutes).toBeLessThan(31);
  await query(adminUrl, `update app.deletion_request set expires_at = now() where id = '${body.id}'`);
  expect(await look(body.id)).toMatchObject({ status: "expired", items: [] });
  expect((await decide(body.id, "confirm")).body.status).toBe("expired");
  expect(await names()).toEqual(["Listrik"]);
  await tidy(worker);
  expect((await look(body.id)).status).toBe("expired");
  await query(
    adminUrl,
    `update app.deletion_request set expires_at = now() - interval '8 days' where id = '${body.id}'`,
  );
  await tidy(worker);
  expect((await decide(body.id, "confirm")).status).toBe(404);
});

test("a program cannot ask for what it does not see, or what it saw differently", async () => {
  const { sari, home, path, thing, schedule, ask } = await newHome();
  const other = await newHome();
  const code = async (targets: object[]) => (await ask(targets)).body.code;
  expect(await code([target("things", other.thing)])).toBe("not_found");
  expect(await code([{ ...target("things", thing), version: 2 }])).toBe("stale");
  expect(await code([target("things", schedule)])).toBe("not_found");
  expect(await code([target("things", thing), target("things", thing)])).toBe("invalid");
  expect(await code([{ ...target("things", thing), type: "files" }])).toBe("invalid");
  // An id of somebody else's request gives nothing away.
  const { body: theirs } = await other.ask([target("things", other.thing)]);
  const again = await ask([target("things", thing)], { clientId: theirs.id });
  expect([again.status, again.body.code]).toEqual([404, "not_found"]);
  // Asked twice, it is one request.
  const clientId = uuid();
  const [one, two] = [
    await ask([target("things", thing)], { clientId }),
    await ask([target("things", thing)], { clientId }),
  ];
  expect(two.body).toEqual(one.body);
  const mine = await sari.send("POST", `${path}/deletion-requests`, {
    clientId: uuid(),
    targets: [target("things", thing)],
  });
  expect([mine.status, mine.body.code]).toEqual([403, "not_allowed"]);
  await sari.send("POST", `${path}/things/${thing.id}/delete`, { version: 1 });
  expect(await code([target("schedules", schedule)])).toBe("not_found");
  // One that only looks cannot even ask.
  const looks = await connect(sari, home.id, false);
  const refused = await looks.call("POST", `/homes/${home.id}/deletion-requests`, {
    clientId: uuid(),
    targets: [target("things", thing)],
  });
  expect(refused.body.code).toBe("only_reads");
});

test("everybody at home can decide, and nobody else", async () => {
  const { sari, path, thing, ask, look, decide, names } = await newHome();
  const bagas = await newPerson();
  const { body: me } = await bagas.send("GET", "/api/v1/me");
  const { body: invitation } = await sari.send("POST", `${path}/invitations`);
  await bagas.send("POST", "/api/v1/invitations/accept", { token: invitation.token });
  const { body } = await ask([target("things", thing)]);
  expect((await decide(body.id, "confirm", bagas)).status).toBe(404);
  await sari.send("POST", `${path}/members/${me.id}/approve`);
  // Which program it is stays between her and the owner.
  expect(await look(body.id, bagas)).toMatchObject({
    status: "waiting",
    program: null,
    items: [{ type: "things" }],
  });
  const both = await Promise.all([decide(body.id, "confirm", bagas), decide(body.id, "refuse")]);
  const [status] = new Set(both.map((one) => one.body.status));
  expect(both.map((one) => one.body.status)).toEqual([status, status]);
  expect(await names()).toEqual(status === "confirmed" ? [] : ["Listrik"]);
});

test("each thing that went stands in the history, with its own way back", async () => {
  const { sari, path, thing, entry, schedule, addThing, ask, decide, names } = await newHome();
  const [water, net] = [await addThing("Air"), await addThing("Internet")];
  const { body } = await ask([target("things", water), target("entries", entry), target("things", net)]);
  expect((await decide(body.id, "confirm")).body.status).toBe("confirmed");
  const history = async () => (await sari.send("GET", `${path}/history`)).body.items;
  const told = (await history()).slice(0, 3);
  expect(
    told.map((one: { kind: string; thing: { name: string } }) => `${one.kind} ${one.thing.name}`).toSorted(),
  ).toEqual(["entry_deleted Listrik", "thing_deleted Air", "thing_deleted Internet"]);
  const ofWater = told.find((one: { thing: { id: string } }) => one.thing.id === water.id);
  expect(ofWater.canUndo).toBe(true);
  expect((await sari.send("POST", `${path}/history/${ofWater.id}/undo`)).status).toBe(204);
  expect((await names()).toSorted()).toEqual(["Air", "Listrik"]);
  // What is erased leaves the history, and the rest stays there.
  const [bin] = (await sari.send("GET", `${path}/bin`)).body.items.filter(
    (one: { id: string }) => one.id === net.id,
  );
  await sari.send("POST", `${path}/things/${bin.id}/erase`);
  const left = (await history()).filter((one: { kind: string }) => one.kind.endsWith("_deleted"));
  expect(left).toMatchObject([{ thing: { name: "Air" } }, { kind: "entry_deleted", canUndo: true }]);

  // A schedule that is asked for beside its thing goes with it, and comes back with it.
  const { body: both } = await ask([target("schedules", schedule), target("things", thing)]);
  expect((await decide(both.id, "confirm")).body.status).toBe("confirmed");
  const [last] = await history();
  expect(last).toMatchObject({ kind: "thing_deleted", canUndo: true });
  await sari.send("POST", `${path}/history/${last.id}/undo`);
  expect((await sari.send("GET", `${path}/things/${thing.id}`)).body.schedules).toHaveLength(1);
});

test("a program that is switched off, or whose person left, takes its requests along", async () => {
  const { sari, home, path, thing, program, ask, look, decide, names } = await newHome();
  const { body } = await ask([target("things", thing)]);
  await sari.send("POST", `/api/v1/connections/${program.id}/off`);
  expect((await look(body.id)).status).toBe("outdated");
  expect((await decide(body.id, "confirm")).body.status).toBe("outdated");

  const bagas = await newPerson();
  const { body: me } = await bagas.send("GET", "/api/v1/me");
  const { body: invitation } = await sari.send("POST", `${path}/invitations`);
  await bagas.send("POST", "/api/v1/invitations/accept", { token: invitation.token });
  await sari.send("POST", `${path}/members/${me.id}/approve`);
  const his = await connect(bagas, home.id);
  const asked = await his.call("POST", `/homes/${home.id}/deletion-requests`, {
    clientId: uuid(),
    targets: [target("things", thing)],
  });
  expect((await look(asked.body.id)).status).toBe("waiting");
  await bagas.send("POST", `${path}/members/${me.id}/leave`, {});
  expect((await decide(asked.body.id, "confirm")).body.status).toBe("outdated");
  expect(await names()).toEqual(["Listrik"]);
});

test("the page says what a program renamed before it asked", async () => {
  const { sari, home, path, thing, entry, program, ask, look } = await newHome();
  await sari.send("PATCH", `${path}/things/${thing.id}`, { version: 1, name: "Listrik rumah" });
  const { body: named } = await program.call("PATCH", `/homes/${home.id}/things/${thing.id}`, {
    version: 2,
    name: "Percobaan",
  });
  const { body } = await ask([target("things", named)]);
  expect((await look(body.id)).items).toMatchObject([{ byProgram: true, formerNames: ["Listrik rumah"] }]);
  const { body: his } = await ask([target("entries", entry)]);
  expect((await look(his.id)).items).toMatchObject([
    { byProgram: true, formerNames: ["Listrik rumah"], thing: { name: "Percobaan" } },
  ]);
  // Back to its name, so there is nothing to compare any more.
  await program.call("PATCH", `/homes/${home.id}/things/${thing.id}`, { version: 3, name: "Listrik rumah" });
  const { body: back } = await ask([target("entries", entry)]);
  expect((await look(back.id)).items).toMatchObject([{ byProgram: true, formerNames: ["Percobaan"] }]);
  await query(adminUrl, "update app.event set at = now() - interval '31 days' where object_id = $1", [
    thing.id,
  ]);
  expect((await look(back.id)).items).toMatchObject([{ byProgram: false, formerNames: [] }]);
});

test("the page does not tell others at home the names from before somebody shared the thing", async () => {
  const { sari, home, path, addThing, program, ask, look } = await newHome();
  const { body: own } = await sari.send("POST", "/api/v1/private-space", { timeZone: "Asia/Jakarta" });
  const mine = await addThing("Kado untuk Bagas", sari, `/api/v1/homes/${own.id}`);
  const inPrivate = await connect(sari, own.id);
  const { body: renamed } = await inPrivate.call("PATCH", `/homes/${own.id}/things/${mine.id}`, {
    version: 1,
    name: "Paket",
  });
  const shared = await sari.send("POST", `/api/v1/homes/${own.id}/things/${mine.id}/share`, {
    keep: "everything",
    version: renamed.version,
    to: home.id,
  });
  expect(shared.status).toBe(200);
  const { body: now } = await sari.send("GET", `${path}/things/${mine.id}`);
  const { body } = await ask([target("things", now)]);
  expect((await look(body.id)).items).toMatchObject([{ byProgram: false, formerNames: [] }]);
  await program.call("PATCH", `/homes/${home.id}/things/${mine.id}`, { version: now.version, name: "Kotak" });
  const { body: later } = await ask([target("things", { ...now, version: now.version + 1 })]);
  expect((await look(later.id)).items).toMatchObject([{ byProgram: true, formerNames: ["Paket"] }]);
});

test("a program that is switched off in the same moment asks for nothing", async () => {
  const { program, thing, home } = await newHome();
  const row = `insert into app.deletion_request (household_id, connection_id, targets) values ($1, $2, $3)`;
  const values = [home.id, program.id, JSON.stringify([target("things", thing)])];
  await query(adminUrl, row, values);
  await query(adminUrl, "update app.ai_connection set revoked_at = now() where id = $1", [program.id]);
  await expect(query(adminUrl, row, values)).rejects.toThrow("switched off");
});

test("more than ten things need a fresh code", async () => {
  const { sari, addThing, ask, decide, names } = await newHome();
  const targets = [];
  for (let nr = 0; nr < 11; nr++) targets.push(target("things", await addThing(`Tagihan ${nr}`)));
  const { body } = await ask(targets);
  await query(adminUrl, "update auth.session set created_at = now() - interval '1 hour', fresh_until = null");
  const refused = await decide(body.id, "confirm");
  expect(refused.body.code).toBe("fresh_code_needed");
  expect(await names()).toHaveLength(12);
  await query(adminUrl, "update auth.session set fresh_until = now() + interval '10 minutes'");
  expect((await decide(body.id, "confirm")).body.status).toBe("confirmed");
  expect(await names()).toEqual(["Listrik"]);
  // Ten, or a no, need none.
  const { body: few } = await ask([target("things", await addThing("Air"))]);
  await query(adminUrl, "update auth.session set fresh_until = null");
  expect((await decide(few.id, "confirm", sari)).body.status).toBe("confirmed");
});
