import { Client } from "pg";
import { expect, test } from "vitest";
import { newApp } from "./client.ts";

let clock = "2027-01-10T03:00:00Z";
const { newBrowser, adminUrl } = await newApp({ now: () => new Date(clock) });
const uuid = () => crypto.randomUUID();
let people = 0;

const oil = {
  mode: "from_completion",
  anchorDate: "2027-01-01",
  everyN: 3,
  everyUnit: "month",
  everyKm: 2000,
  anchorKm: 10_000,
};

/** Somebody with a motorbike that wants new oil every 2,000 km or 3 months, whichever comes first. */
async function newBike() {
  clock = "2027-01-10T03:00:00Z";
  const sari = await newBrowser().signIn(`motor${++people}@example.com`);
  const { body: home } = await sari.send("POST", "/api/v1/homes", {
    name: "Rumah Sari",
    timeZone: "Asia/Jakarta",
  });
  let change: string | null = null;
  const ok = async (method: string, rest: string, body?: unknown) => {
    const answer = await sari.send(method, `/api/v1/homes/${home.id}${rest}`, body);
    if (answer.status >= 300) throw new Error(`${method} ${rest}: ${JSON.stringify(answer.body)}`);
    change = answer.headers.get("Change-Id") ?? change;
    return answer.body;
  };
  const bike = await ok("POST", "/things", {
    clientId: uuid(),
    kind: "vehicle",
    name: "Motor Beat",
    schedules: [{ clientId: uuid(), title: "Ganti oli", rule: oil }],
  });
  const read = (happenedOn: string, odometerKm: number, more: object = { kind: "odometer" }) =>
    ok("POST", "/entries", {
      clientId: uuid(),
      thingId: bike.id,
      content: { ...more, happenedOn, odometerKm },
    });
  const next = async () =>
    (await ok("GET", "/occurrences?from=2026-01-01&to=2028-12-31&status=open")).items[0];
  return { sari, home, ok, bike, read, next, lastChange: () => change };
}

test("a reading moves the day of the next oil, and no page becomes old by that", async () => {
  const { ok, read, next, lastChange } = await newBike();
  const before = await next();
  expect(before).toMatchObject({ day: "2027-04-01", dueKm: 12_000, guessOn: null });

  // 100 km a day, so 12,000 km come on the 21st and long before April.
  const reading = await read("2027-01-10", 10_900);
  const change = lastChange();
  expect(await next()).toMatchObject({ day: "2027-01-21", guessOn: "2027-01-21", dueOn: "2027-04-01" });
  expect((await next()).version).toBe(before.version);
  const { items } = await ok("GET", "/history");
  expect(items.map((one: { id: string }) => one.id)).toHaveLength(3); // the home, the bike and the reading
  expect(items[0]).toMatchObject({ id: change });

  // A mistyped number is corrected, goes to the bin and comes back.
  await ok("PATCH", `/entries/${reading.id}`, { version: 1, content: { odometerKm: 10_090 } });
  expect(await next()).toMatchObject({ day: "2027-04-01" });
  await ok("POST", `/history/${lastChange()}/undo`, {});
  expect(await next()).toMatchObject({ day: "2027-01-21" });
});

test("a vehicle keeps its plate and province, and undo brings the old ones back", async () => {
  const { ok, bike, lastChange } = await newBike();
  expect(bike.details).toEqual({ plate: null, province: null, brand: null, room: null, boughtOn: null });
  const details = { ...bike.details, plate: "D 1234 ABC", province: "ID-JB" };
  const path = `/things/${bike.id}`;
  expect(await ok("PATCH", path, { version: 1, details })).toMatchObject({ version: 2, details });
  // Nothing is different, so nobody gets a new version for it.
  expect(await ok("PATCH", path, { version: 2, details })).toMatchObject({ version: 2 });
  await ok("POST", `/history/${lastChange()}/undo`, {});
  expect((await ok("GET", path)).details).toEqual(bike.details);
});

test("a guess that hardly moves stays, and one that is reached does not", async () => {
  const { read, next } = await newBike();
  await read("2027-01-10", 10_900);
  const fuel = { kind: "fuel", amountIdr: 35_000, litreMilli: 3500 };
  await read("2027-01-11", 11_050, fuel);
  expect(await next()).toMatchObject({ day: "2027-01-21" });
  clock = "2027-01-16T03:00:00Z";
  await read("2027-01-16", 12_004, fuel);
  expect(await next()).toMatchObject({ day: "2027-01-16" });
});

test("a service starts both counters again", async () => {
  const { ok, read, next } = await newBike();
  await read("2027-01-05", 10_500);
  const { id, version } = await next();
  const { next: after } = await ok("POST", `/occurrences/${id}/done`, {
    clientId: uuid(),
    version,
    settledOn: "2027-01-10",
    odometerKm: 11_000,
  });
  // The answer has the new guess already: 500 km in 5 days.
  expect(after).toMatchObject({ dueOn: "2027-04-10", dueKm: 13_000, guessOn: "2027-01-30" });
});

test("oil and service that are done at the same moment both count", async () => {
  const { ok, bike, read, next } = await newBike();
  await ok("POST", `/things/${bike.id}/schedules`, {
    clientId: uuid(),
    title: "Servis",
    rule: { ...oil, everyN: 4 },
  });
  await read("2027-01-05", 10_500);
  const { items } = await ok("GET", "/occurrences?from=2026-01-01&to=2028-12-31&status=open");
  expect(items).toHaveLength(2);
  const finish = ({ id, version }: { id: string; version: number }) =>
    ok("POST", `/occurrences/${id}/done`, {
      clientId: uuid(),
      version,
      settledOn: "2027-01-10",
      odometerKm: 11_000,
    });
  await Promise.all(items.map(finish));
  expect(await next()).toMatchObject({ dueKm: 13_000, guessOn: "2027-01-30" });
});

test("two readings at the same moment both count, and make no page old", async () => {
  const { read, next } = await newBike();
  await Promise.all([read("2027-01-05", 10_100), read("2027-01-10", 11_800)]);
  // 1,800 km in 9 days, with the kilometres that came with the rule.
  expect(await next()).toMatchObject({ guessOn: "2027-01-11", version: 1 });
});

test("a change waits until the one before it in this home is done", async () => {
  const { home, read, next } = await newBike();
  const other = new Client(adminUrl);
  await other.connect();
  await other.query("begin");
  await other.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [home.id]);
  let isDone = false;
  const reading = read("2027-01-10", 10_900).then(() => (isDone = true));
  await expect
    .poll(
      async () =>
        (await other.query("select from pg_locks where locktype = 'advisory' and not granted")).rowCount,
    )
    .toBe(1);
  // Looking does not wait.
  expect(await next()).toMatchObject({ guessOn: null });
  expect(isDone).toBe(false);
  await other.query("commit");
  await other.end();
  await reading;
  expect(await next()).toMatchObject({ guessOn: "2027-01-21" });
});

test("a mistyped reading that goes out of its entry takes its guess along", async () => {
  const { ok, read, next, lastChange } = await newBike();
  const fuel = { kind: "fuel", amountIdr: 35_000 };
  const entry = await read("2027-01-10", 11_990, fuel);
  expect(await next()).toMatchObject({ guessOn: "2027-01-10" });
  await ok("PATCH", `/entries/${entry.id}`, { version: 1, content: { odometerKm: null } });
  expect(await next()).toMatchObject({ guessOn: null });
  await ok("PATCH", `/entries/${entry.id}`, { version: 2, content: { odometerKm: 12_500 } });
  expect(await next()).toMatchObject({ guessOn: "2027-01-10" });
  await ok("POST", `/history/${lastChange()}/undo`, {});
  expect(await next()).toMatchObject({ guessOn: null });
});

test("a copy keeps its guess until it has a reading of its own", async () => {
  const { ok, bike, read, sari } = await newBike();
  await read("2027-01-10", 10_900);
  const { body: own } = await sari.send("POST", "/api/v1/private-space", { timeZone: "Asia/Jakarta" });
  await ok("POST", `/things/${bike.id}/copy`, { clientId: uuid() });
  const mine = `/api/v1/homes/${own.id}`;
  await sari.send("POST", `${mine}/things`, { clientId: uuid(), kind: "other", name: "Lain" });
  const dates = async () =>
    (await sari.send("GET", `${mine}/occurrences?from=2026-01-01&to=2028-12-31&status=open`)).body.items;
  const [copied] = await dates();
  expect(copied).toMatchObject({ guessOn: "2027-01-21" });
  // Fuel without kilometres is no reading.
  const fuel = { kind: "fuel", happenedOn: "2027-01-10", amountIdr: 35_000 };
  const { status } = await sari.send("POST", `${mine}/entries`, {
    clientId: uuid(),
    thingId: copied.thing.id,
    content: fuel,
  });
  expect(status).toBe(200);
  expect(await dates()).toMatchObject([{ guessOn: "2027-01-21" }]);
});

test("after skipping, only real readings count", async () => {
  const { ok, read, next } = await newBike();
  clock = "2027-04-05T03:00:00Z";
  const { id, version } = await next();
  await ok("POST", `/occurrences/${id}/skip`, { version, odometerKm: 13_400 });
  await read("2027-04-05", 13_400);
  await read("2027-04-10", 13_500);
  // 20 km a day.
  const { dueKm, guessOn } = await next();
  expect({ dueKm, guessOn }).toEqual({ dueKm: 14_000, guessOn: "2027-05-05" });
});
