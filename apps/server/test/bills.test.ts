import { afterEach, expect, test, vi } from "vitest";
import { limits } from "@app/contract";
import { type Browser, idOf, newApp, uuid } from "./client.ts";
import { query } from "./postgres.ts";

const lines: string[] = [];
vi.spyOn(process.stdout, "write").mockImplementation((line) => (lines.push(String(line)), true));
afterEach(() => void (lines.length = 0));

let clock = "2027-01-10T03:00:00Z";
afterEach(() => void (clock = "2027-01-10T03:00:00Z"));
const { app, seal, adminUrl, newPerson } = await newApp({ now: () => new Date(clock) });

/** Somebody with a home, and short names for its addresses. */
async function newHome(timeZone = "Asia/Jakarta") {
  const sari = await newPerson();
  const { body: home } = await sari.send("POST", "/api/v1/homes", { name: "Rumah Sari", timeZone });
  const path = `/api/v1/homes/${home.id}`;
  const send = (method: string, rest: string, body?: unknown, who = sari) =>
    who.send(method, path + rest, body);
  /** Sends what has to work, and gives back the answer. */
  const ok = async (method: string, rest: string, body?: unknown, who = sari) => {
    const answer = await send(method, rest, body, who);
    if (answer.status >= 300) throw new Error(`${method} ${rest}: ${JSON.stringify(answer.body)}`);
    return answer.body;
  };
  const bill = async (rule: object, more: object = {}) => {
    const schedules = [{ clientId: uuid(), title: "Tagihan listrik", rule, ...more }];
    const thing = await ok("POST", "/things", {
      clientId: uuid(),
      kind: "utility",
      name: "Listrik",
      schedules,
    });
    return { thing, schedule: thing.schedules[0] };
  };
  const dates = async (search = "") =>
    (await ok("GET", `/occurrences?from=2026-06-01&to=2027-06-30${search}`)).items;
  const days = async (search = "") => (await dates(search)).map((date: { day: string }) => date.day);
  return { sari, home, send, ok, bill, dates, days };
}
async function join(homeId: string, state = "approved_at = now()") {
  const browser = await newPerson();
  const id = await idOf(browser);
  await query(
    adminUrl,
    `insert into app.membership (household_id, person_id, role) values ('${homeId}', '${id}', 'member');
     update app.membership set ${state} where person_id = '${id}'`,
  );
  return { browser, id };
}
const monthly = { mode: "fixed", anchorDate: "2027-01-20", everyN: 1, everyUnit: "month" };

test("a bill is added, paid and comes back next month", async () => {
  const { sari, ok, bill, days } = await newHome();
  const { thing, schedule } = await bill(monthly, { expectedIdr: 300_000 });
  expect(thing).toMatchObject({ name: "Listrik", version: 1, archivedAt: null });
  expect(schedule).toMatchObject({ version: 1, rule: { ...monthly, endsOn: null } });
  expect(await days()).toEqual(["2027-01-20", "2027-02-20"]);

  const overview = await ok("GET", "/overview");
  expect(overview).toMatchObject({
    today: "2027-01-10",
    late: [],
    soon: [{ day: "2027-01-20", schedule: { title: "Tagihan listrik" }, paidIdr: 0 }],
    next: { day: "2027-02-20" },
    month: { paidIdr: 0, openIdr: 300_000, unknown: 0 },
  });
  const me = await idOf(sari);
  const [{ id, version }] = overview.soon;
  const done = {
    clientId: uuid(),
    version,
    settledOn: "2027-01-09",
    payment: { amountIdr: 312_000, paidBy: me },
  };
  const answer = await ok("POST", `/occurrences/${id}/done`, done);
  expect(answer).toMatchObject({
    date: { id, status: "done", settledOn: "2027-01-09", settledBy: me, paidIdr: 312_000, paidUnknown: 0 },
    next: { day: "2027-02-20", status: "open" },
    entry: { dateId: id, createdBy: me, content: { kind: "payment", amountIdr: 312_000, paidBy: me } },
  });
  expect(await ok("POST", `/occurrences/${id}/done`, done)).toEqual(answer);
  expect((await ok("GET", "/overview")).month).toEqual({ paidIdr: 312_000, openIdr: 0, unknown: 0 });
  expect((await ok("GET", "/entries")).items).toHaveLength(1);
});

test("two people who pay at the same moment close it once", async () => {
  const { home, send, bill, dates, ok } = await newHome();
  await bill(monthly);
  const { browser: bagas } = await join(home.id);
  const [{ id, version }] = await dates();
  const pay = (who?: Browser) =>
    send(
      "POST",
      `/occurrences/${id}/done`,
      { clientId: uuid(), version, settledOn: "2027-01-10", payment: { amountIdr: 1, paidBy: null } },
      who,
    );
  const answers = await Promise.all([pay(), pay(bagas), pay()]);
  expect(answers.map(({ status }) => status).toSorted()).toEqual([200, 409, 409]);
  expect(answers.find(({ status }) => status === 409)?.body.code).toBe("already_closed");
  expect((await ok("GET", "/entries")).items).toHaveLength(1);
});

test("a form that is sent twice adds one thing with one schedule", async () => {
  const { ok, days } = await newHome();
  const form = {
    clientId: uuid(),
    kind: "utility",
    name: "Air",
    schedules: [{ clientId: uuid(), title: "Tagihan air", rule: monthly }],
  };
  const [first, second] = await Promise.all([ok("POST", "/things", form), ok("POST", "/things", form)]);
  expect(second).toEqual(first);
  expect((await ok("GET", "/things")).items).toHaveLength(1);
  expect(await days()).toHaveLength(2);
  const more = {
    clientId: uuid(),
    title: "Bersihkan meteran",
    rule: { mode: "once", anchorDate: "2027-03-01" },
  };
  const added = await ok("POST", `/things/${first.id}/schedules`, more);
  expect(await ok("POST", `/things/${first.id}/schedules`, more)).toEqual(added);
  expect((await ok("GET", `/things/${first.id}`)).schedules).toHaveLength(2);
});

test("a bill that is late already is there, and an unknown amount is counted", async () => {
  const { ok, bill } = await newHome();
  await bill({ ...monthly, anchorDate: "2026-12-20" });
  const overview = await ok("GET", "/overview");
  expect(overview.late).toMatchObject([{ day: "2026-12-20" }]);
  expect(overview.month).toEqual({ paidIdr: 0, openIdr: 0, unknown: 1 });
});

test("a bill can be paid in parts", async () => {
  const { ok, send, bill, dates } = await newHome();
  await bill(monthly, { expectedIdr: 100 });
  const [{ id, version }] = await dates();
  const billed = await ok("PATCH", `/occurrences/${id}`, { version, billedIdr: 500 });
  const pay = (amountIdr: number, partial: boolean, seen: number) =>
    send("POST", `/occurrences/${id}/done`, {
      clientId: uuid(),
      version: seen,
      settledOn: "2027-01-10",
      payment: { amountIdr, paidBy: null, partial },
    });
  const { date } = (await pay(200, true, billed.version)).body;
  expect(date).toMatchObject({ status: "open", paidIdr: 200, billedIdr: 500 });
  // Somebody else, whose page is older, does not note the same part again.
  expect(await pay(200, true, billed.version)).toMatchObject({ status: 409, body: { code: "stale" } });
  expect((await ok("GET", "/overview")).month).toEqual({ paidIdr: 200, openIdr: 300, unknown: 0 });
  expect((await pay(300, false, date.version)).body.date).toMatchObject({ status: "done", paidIdr: 500 });
});

test("work, papers and purchases count from the day they were done", async () => {
  const { ok, bill, dates } = await newHome();
  const done = async (id: string, more: object) => {
    const date = (await dates()).find((each: { id: string }) => each.id === id);
    return ok("POST", `/occurrences/${id}/done`, {
      clientId: uuid(),
      version: date?.version ?? 1,
      settledOn: "2027-01-08",
      ...more,
    });
  };
  const first = async (rule: object) => {
    const { thing } = await bill(rule);
    return (await dates(`&thingId=${thing.id}`))[0];
  };
  const oil = await first({
    mode: "from_completion",
    anchorDate: "2026-11-01",
    everyN: 3,
    everyUnit: "month",
    everyKm: 2000,
    anchorKm: 10_000,
  });
  expect(oil).toMatchObject({ day: "2027-02-01", dueKm: 12_000, schedule: { countsKm: true } });
  await expect(done(oil.id, {})).rejects.toThrow('"path":"odometerKm","code":"odometer_required"');
  expect(await done(oil.id, { odometerKm: 11_500 })).toMatchObject({
    next: { day: "2027-04-08", dueKm: 13_500 },
    entry: { content: { kind: "service", odometerKm: 11_500 } },
  });

  const licence = await first({
    mode: "from_document",
    anchorDate: "2027-01-15",
    everyN: 5,
    everyUnit: "year",
  });
  const asked = await done(licence.id, {});
  expect(asked.next).toMatchObject({ day: null, needsDate: true });
  expect((await ok("GET", "/overview")).needsDate).toHaveLength(1);
  const late = { version: asked.next.version, newDueOn: "2027-01-01" };
  await expect(ok("PATCH", `/occurrences/${asked.next.id}`, late)).rejects.toThrow("date_in_past");
  expect(
    await ok("PATCH", `/occurrences/${asked.next.id}`, { ...late, newDueOn: "2032-01-15" }),
  ).toMatchObject({
    day: "2032-01-15",
    needsDate: false,
  });

  const token = await first({ mode: "estimated", anchorDate: "2026-12-20", everyN: 30 });
  expect(token.day).toBe("2027-01-19");
  expect((await done(token.id, { payment: { amountIdr: 100_000, paidBy: null } })).next.day).toBe(
    "2027-01-27",
  );
});

test("one date moves, waits, gets an amount and a person, and the rule stays", async () => {
  const { sari, home, ok, send, bill, dates, days } = await newHome();
  const { schedule } = await bill(monthly);
  const { browser: bagas, id: bagasId } = await join(home.id);
  const [{ id }] = await dates();
  const change = { version: 1, movedTo: "2027-01-22", snoozedUntil: "2027-01-15", claimed: true };
  expect(await ok("PATCH", `/occurrences/${id}`, change, bagas)).toMatchObject({
    day: "2027-01-22",
    dueOn: "2027-01-20",
    claimedBy: bagasId,
    version: 2,
  });
  const stale = await send("PATCH", `/occurrences/${id}`, { version: 1, claimed: false });
  expect(stale).toMatchObject({ status: 409, body: { code: "stale", params: { version: 2 } } });
  // Asking for what it is already writes nothing.
  expect((await ok("PATCH", `/occurrences/${id}`, { version: 2, claimed: true }, bagas)).version).toBe(2);
  expect((await ok("PATCH", `/occurrences/${id}`, { version: 2, claimed: true }, sari)).claimedBy).toBe(
    await idOf(sari),
  );
  expect(await days()).toEqual(["2027-01-22", "2027-02-20"]);
  expect((await ok("GET", `/things/${schedule.thingId}`)).schedules).toEqual([schedule]);
});

test("a new rule replaces the dates to come and keeps the late one", async () => {
  const { ok, send, bill, days } = await newHome();
  const { schedule } = await bill({ ...monthly, anchorDate: "2027-01-05" });
  expect(await days()).toEqual(["2027-01-05", "2027-02-05", "2027-03-05"]);
  const path = `/schedules/${schedule.id}`;
  const changed = await ok("PATCH", path, {
    version: 1,
    rule: { anchorDate: "2027-01-15" },
    title: "Internet",
  });
  expect(changed).toMatchObject({
    title: "Internet",
    version: 2,
    rule: { anchorDate: "2027-01-15", everyN: 1 },
  });
  expect(await days()).toEqual(["2027-01-05", "2027-01-15", "2027-02-15"]);
  const { remindDays } = changed;
  const same = { version: 2, rule: { everyN: 1 }, title: "Internet", remindDays };
  expect((await ok("PATCH", path, same)).version).toBe(2);
  expect((await ok("PATCH", path, { version: 2 })).version).toBe(2);
  for (const [rule, problem] of [
    [{ everyN: null }, "rule.everyN"],
    [{ everyKm: 5 }, "rule"],
    [{ endsOn: "2020-01-01" }, "rule.endsOn"],
  ] as const) {
    const refused = await send("PATCH", path, { version: 2, rule });
    expect(refused.body, problem).toMatchObject({ code: "invalid", fields: [{ path: problem }] });
  }
});

test("a new day does not bring back a bill that somebody just paid", async () => {
  const { ok, send, bill, dates, days } = await newHome();
  const { schedule } = await bill(monthly);
  const [{ id, version }] = await dates();
  const change = { version: 1, nextDate: { id, version }, rule: { anchorDate: "2027-01-25" } };
  const payment = { amountIdr: 100, paidBy: null };
  await ok("POST", `/occurrences/${id}/done`, {
    clientId: uuid(),
    version,
    settledOn: "2027-01-10",
    payment,
  });
  const before = await days();
  const refused = await send("PATCH", `/schedules/${schedule.id}`, change);
  expect(refused).toMatchObject({ status: 409, body: { code: "stale" } });
  expect(await days()).toEqual(before);

  const [next] = await dates("&status=open");
  const nextDate = { id: next.id, version: next.version };
  await ok("PATCH", `/schedules/${schedule.id}`, { ...change, nextDate, rule: { anchorDate: "2027-02-25" } });
  expect((await dates("&status=open"))[0]).toMatchObject({ day: "2027-02-25" });
});

test("one date does not go out of sight, or silent for years", async () => {
  const { send, bill, dates } = await newHome();
  await bill(monthly);
  const [{ id, version }] = await dates();
  for (const field of ["movedTo", "snoozedUntil"]) {
    const { body } = await send("PATCH", `/occurrences/${id}`, { version, [field]: "2072-01-20" });
    expect(body.fields).toEqual([{ path: field, code: "date_too_far" }]);
  }
});

test("a new day does not double a bill that somebody just paid in part", async () => {
  const { ok, send, bill, dates, days } = await newHome();
  const { schedule } = await bill(monthly);
  const [{ id, version }] = await dates();
  await ok("POST", `/occurrences/${id}/done`, {
    clientId: uuid(),
    version,
    settledOn: "2027-01-10",
    payment: { amountIdr: 100, paidBy: null, partial: true },
  });
  const before = await days();
  const change = { version: 1, nextDate: { id, version }, rule: { anchorDate: "2027-01-25" } };
  const refused = await send("PATCH", `/schedules/${schedule.id}`, change);
  expect(refused).toMatchObject({ status: 409, body: { code: "stale" } });
  // Also for somebody who has seen the payment, because the money stays with its date.
  const nextDate = { id, version: version + 1 };
  const again = await send("PATCH", `/schedules/${schedule.id}`, { ...change, nextDate });
  expect(again).toMatchObject({ status: 409, body: { code: "stale" } });
  expect(await days()).toEqual(before);
  // An amount changes nothing about the days, and neither does the rule of before.
  const same = { version: 1, nextDate, expectedIdr: 5, rule: { anchorDate: monthly.anchorDate } };
  await ok("PATCH", `/schedules/${schedule.id}`, same);
});

test("a new rule keeps a bill that is paid in part, and what people said about the others", async () => {
  const { sari, ok, bill, dates } = await newHome();
  const { schedule } = await bill(monthly, { expectedIdr: 500 });
  const [first, second] = await dates();
  await ok("PATCH", `/occurrences/${first.id}`, { version: 1, billedIdr: 600 });
  const payment = { amountIdr: 200, paidBy: null, partial: true };
  await ok("POST", `/occurrences/${first.id}/done`, {
    clientId: uuid(),
    version: 2,
    settledOn: "2027-01-10",
    payment,
  });
  const said = { movedTo: "2027-02-22", snoozedUntil: "2027-02-10", billedIdr: 700 };
  await ok("PATCH", `/occurrences/${second.id}`, { version: 1, claimed: true, ...said });

  await ok("PATCH", `/schedules/${schedule.id}`, { version: 1, rule: { endsOn: "2028-01-20" } });
  const [kept, again, ...rest] = await dates();
  expect(kept).toMatchObject({ id: first.id, paidIdr: 200, billedIdr: 600 });
  expect(again).toMatchObject({ dueOn: "2027-02-20", claimedBy: await idOf(sari), ...said });
  expect([again.id === second.id, rest]).toEqual([false, []]);
  expect((await ok("GET", "/overview")).month).toMatchObject({ openIdr: 400 });
});

test("a bill with one day that is paid in part moves, and is over when the rest is paid", async () => {
  const { ok, bill, dates } = await newHome();
  const { schedule } = await bill({ mode: "once", anchorDate: "2027-02-01" });
  const pay = async (partial: boolean) => {
    const [{ id, version }] = await dates();
    const payment = { amountIdr: 100, paidBy: null, partial };
    const done = { clientId: uuid(), version, settledOn: "2027-01-10", payment };
    return ok("POST", `/occurrences/${id}/done`, done);
  };
  const { date } = await pay(true);
  await ok("PATCH", `/occurrences/${date.id}`, { version: date.version, movedTo: "2027-02-03" });
  const [{ version }] = await dates();
  const nextDate = { id: date.id, version };
  await ok("PATCH", `/schedules/${schedule.id}`, {
    version: 1,
    nextDate,
    rule: { anchorDate: "2027-03-01" },
  });
  expect(await dates()).toMatchObject([{ id: date.id, day: "2027-03-01", movedTo: null, paidIdr: 100 }]);
  expect(await pay(false)).toMatchObject({ date: { status: "done", paidIdr: 200 }, next: null });
  expect(await dates("&status=open")).toEqual([]);
});

test("one person can make a limited number of changes in a day", async () => {
  const { sari, home, ok, send, bill } = await newHome();
  const { thing } = await bill(monthly);
  await query(
    adminUrl,
    `update app.rate_limit set hits = ${limits.changesPerDay} where key = '${seal("changes", await idOf(sari))}'`,
  );
  const change = { version: 1, name: "x" };
  const refused = await send("PATCH", `/things/${thing.id}`, change);
  expect(refused).toMatchObject({
    status: 429,
    body: { code: "too_many", params: { seconds: expect.any(Number) } },
  });
  expect((await ok("GET", `/things/${thing.id}`)).name).toBe("Listrik");
  const { browser: bagas } = await join(home.id);
  expect((await send("PATCH", `/things/${thing.id}`, change, bagas)).status).toBe(200);
});

test("two people who change the same thing never overwrite each other", async () => {
  const { bill, send, ok } = await newHome();
  const { thing } = await bill(monthly);
  const path = `/things/${thing.id}`;
  for (const version of [1, 2, 3]) {
    const answers = await Promise.all([
      send("PATCH", path, { version, name: `A${version}` }),
      send("PATCH", path, { version, note: `B${version}` }),
      send("PATCH", path, { version, forWhom: `C${version}` }),
    ]);
    expect(answers.map(({ status }) => status).toSorted()).toEqual([200, 409, 409]);
  }
  const { name } = await ok("GET", path);
  expect((await ok("PATCH", path, { version: 4, name })).version).toBe(4);
  const answers = await Promise.all([
    send("PATCH", path, { version: 4, name: "Lain" }),
    send("POST", `${path}/archive`, { version: 4, archived: true }),
  ]);
  expect(answers.map(({ status }) => status).toSorted()).toEqual([200, 409]);
});

test("a date of a thing that was just archived can still be changed and paid", async () => {
  const { bill, dates, ok } = await newHome();
  const { thing } = await bill(monthly);
  const [{ id }] = await dates();
  await ok("POST", `/things/${thing.id}/archive`, { version: 1, archived: true });
  expect((await ok("PATCH", `/occurrences/${id}`, { version: 1, claimed: true })).version).toBe(2);
  const paid = {
    clientId: uuid(),
    version: 2,
    settledOn: "2027-01-10",
    payment: { amountIdr: 5, paidBy: null, partial: true },
  };
  expect((await ok("POST", `/occurrences/${id}/done`, paid)).date.paidIdr).toBe(5);
});

test("what cannot be kept is refused, and never lost without a word", async () => {
  const { bill, dates, send, ok } = await newHome();
  const clientId = uuid();
  const { thing } = await bill(monthly, { clientId });
  const [{ id }] = await dates();
  const paper = await bill({ mode: "from_document", anchorDate: "2027-01-15", everyN: 5, everyUnit: "year" });
  const [licence] = await dates(`&thingId=${paper.thing.id}`);
  const day = { version: 1, newDueOn: "2032-01-15" };
  const done = { clientId: uuid(), settledOn: "2027-01-10", ...day };
  const partial = { payment: { amountIdr: 5, paidBy: null, partial: true } };
  const problem = [{ path: "newDueOn", code: "not_an_option" }];
  expect((await send("POST", `/occurrences/${id}/done`, done)).body.fields).toEqual(problem);
  expect((await send("POST", `/occurrences/${id}/skip`, day)).body.fields).toEqual(problem);
  expect(
    (await send("POST", `/occurrences/${licence.id}/done`, { ...done, ...partial })).body.fields,
  ).toEqual(problem);
  const { next } = await ok("POST", `/occurrences/${licence.id}/skip`, { version: 1 });
  expect(
    (await send("PATCH", `/occurrences/${next.id}`, { version: 1, movedTo: "2027-02-01" })).body.fields,
  ).toEqual([{ path: "movedTo", code: "not_an_option" }]);

  const one = { clientId, title: "x", rule: monthly };
  const other = { clientId: uuid(), kind: "other", name: "Lain" };
  expect((await send("POST", "/things", { ...other, schedules: [one] })).body.fields).toEqual([
    { path: "schedules.0.clientId", code: "not_an_option" },
  ]);
  const twice = { ...one, clientId: uuid() };
  expect((await send("POST", "/things", { ...other, schedules: [twice, twice] })).body.fields).toEqual([
    { path: "schedules", code: "not_an_option" },
  ]);
  expect((await ok("GET", "/things")).items.map((each: { id: string }) => each.id)).toEqual([
    thing.id,
    paper.thing.id,
  ]);
});

test("a very large home stays quick, and has an end", async () => {
  const { sari, home, bill, ok, send, dates } = await newHome();
  const daily = { mode: "fixed", anchorDate: "2026-06-01", everyN: 1, everyUnit: "day" };
  await bill(daily);
  await bill(daily);
  const { thing } = await bill(daily);
  const overview = await ok("GET", "/overview");
  expect(overview.complete).toBe(false);
  expect(overview.late).toHaveLength(limits.pageSizeMax);
  const first = await ok("GET", "/occurrences?from=2026-06-01&to=2027-06-30&limit=150");
  const second = await ok("GET", `/occurrences?from=2026-06-01&to=2027-06-30&limit=150&after=${first.next}`);
  const ids = [...first.items, ...second.items].map(({ id }: { id: string }) => id);
  expect([ids.length, new Set(ids).size, second.next]).toEqual([300, 300, null]);
  expect(await dates()).toHaveLength(limits.pageSize);

  await query(
    adminUrl,
    `insert into app.thing (household_id, kind, name)
       select '${home.id}', 'other', 'x' from generate_series(4, ${limits.things});
     insert into app.schedule (household_id, thing_id, title, mode, anchor_date)
       select '${home.id}', '${thing.id}', 'x', 'once', '2027-01-01' from generate_series(4, ${limits.schedules});
     insert into app.entry (household_id, thing_id, kind, happened_on, amount_idr)
       select '${home.id}', '${thing.id}', 'payment', '2027-01-01', ${limits.amountIdr} from generate_series(1, 9100)`,
  );
  const more = { clientId: uuid(), kind: "other", name: "Satu lagi" };
  const full = { status: 409, body: { code: "full", params: { most: 500 } } };
  expect(await send("POST", "/things", more)).toMatchObject(full);
  const schedule = { clientId: uuid(), title: "x", rule: monthly };
  expect(await send("POST", `/things/${thing.id}/schedules`, schedule)).toMatchObject(full);
  expect((await ok("GET", "/overview")).month.paidIdr).toBe(Number.MAX_SAFE_INTEGER);

  for (let i = 1; i < limits.homes; i++)
    expect((await sari.send("POST", "/api/v1/homes", { name: "x", timeZone: "Asia/Jakarta" })).status).toBe(
      200,
    );
  expect(await sari.send("POST", "/api/v1/homes", { name: "x", timeZone: "Asia/Jakarta" })).toMatchObject({
    status: 409,
    body: { code: "full", params: { most: limits.homes } },
  });
});

test("one person with many requests at once does not stop the others", async () => {
  const [busy, other] = [await newPerson(), await newPerson()];
  const many = Array.from({ length: 60 }, () => busy.send("GET", "/api/v1/homes"));
  expect((await other.send("GET", "/api/v1/homes")).status).toBe(200);
  const answers = await Promise.all(many);
  expect(new Set(answers.map(({ status }) => status))).toEqual(new Set([200, 429]));
  expect((await busy.send("GET", "/api/v1/homes")).status).toBe(200);
});

test("a skipped date is closed without a payment", async () => {
  const { ok, bill, dates, send } = await newHome();
  await bill(monthly);
  const [{ id, version }] = await dates();
  const skipped = await ok("POST", `/occurrences/${id}/skip`, { version });
  expect(skipped).toMatchObject({
    date: { status: "skipped", settledOn: null },
    next: { day: "2027-02-20" },
    entry: null,
  });
  expect(await ok("POST", `/occurrences/${id}/skip`, { version })).toEqual(skipped);
  const pay = { clientId: uuid(), version: 2, settledOn: "2027-01-10" };
  expect((await send("POST", `/occurrences/${id}/done`, pay)).body.code).toBe("already_closed");
});

test("a day in the future cannot be the day it was done", async () => {
  // It is still 10 January in Jakarta, and already the 11th in Jayapura.
  clock = "2027-01-10T16:00:00Z";
  for (const [zone, status] of [
    ["Asia/Jakarta", 400],
    ["Asia/Jayapura", 200],
  ] as const) {
    const { bill, dates, send } = await newHome(zone);
    await bill(monthly);
    const [{ id, version }] = await dates();
    for (const payment of [undefined, { amountIdr: 1, paidBy: null, partial: true }]) {
      const done = { clientId: uuid(), version, settledOn: "2027-01-11", ...(payment && { payment }) };
      if (payment && status === 200) continue;
      expect((await send("POST", `/occurrences/${id}/done`, done)).status, zone).toBe(status);
    }
  }
});

test("entries have their own fields, and a correction leaves the rest alone", async () => {
  const { sari, ok, send, bill } = await newHome();
  const { thing } = await bill(monthly);
  const me = await idOf(sari);
  const add = (content: object, clientId = uuid()) =>
    ok("POST", "/entries", { clientId, thingId: thing.id, content });
  const token = {
    kind: "payment",
    happenedOn: "2027-01-03",
    amountIdr: 50_000,
    paidBy: me,
    kwhMilli: 33_300,
  };
  const entry = await add(token);
  expect(entry).toMatchObject({ content: { ...token, note: null }, dateId: null, files: [] });
  const fuel = {
    kind: "fuel",
    happenedOn: "2027-01-04",
    amountIdr: 30_000,
    litreMilli: 2500,
    fullTank: true,
    odometerKm: 9,
  };
  expect((await add(fuel)).content).toMatchObject(fuel);
  await add({ kind: "note", happenedOn: "2027-01-03", note: "Meteran bocor" });

  const change = (content: object, version = 1) =>
    send("PATCH", `/entries/${entry.id}`, { version, content });
  expect((await change({ note: "Lewat ATM" })).body).toMatchObject({
    version: 2,
    content: { ...token, note: "Lewat ATM" },
  });
  expect((await change({ note: "Lewat ATM" }, 2)).body.version).toBe(2);
  expect((await change({}, 2)).body.version).toBe(2);
  expect((await change({ litreMilli: 1 }, 2)).body.fields).toEqual([
    { path: "content", code: "unknown_field" },
  ]);
  expect((await change({ paidBy: uuid() }, 2)).body.fields).toEqual([
    { path: "content.paidBy", code: "not_an_option" },
  ]);

  const page = await ok("GET", "/entries?limit=2");
  const rest = await ok("GET", `/entries?limit=2&after=${page.next}`);
  const ids = [...page.items, ...rest.items].map(({ id }: { id: string }) => id);
  expect([page.items.length, rest.items.length, new Set(ids).size, rest.next]).toEqual([2, 1, 3, null]);
  expect((await send("GET", "/entries?after=2027-01-01")).body.fields).toEqual([
    { path: "after", code: "wrong_format" },
  ]);
  expect((await send("GET", `/entries?limit=${limits.pageSizeMax + 1}`)).status).toBe(400);
});

test("only somebody who lives here now can be in charge, and somebody who left can have paid", async () => {
  const { home, bill, ok, send } = await newHome();
  const { schedule, thing } = await bill(monthly);
  const here = await join(home.id);
  const gone = await join(home.id, "approved_at = now(), left_at = now(), was_home_until = now()");
  const waiting = await join(home.id, "muted = false");
  const path = `/schedules/${schedule.id}`;
  expect((await ok("PATCH", path, { version: 1, assigneeId: here.id })).assigneeId).toBe(here.id);
  for (const id of [gone.id, waiting.id, await idOf(await newPerson())]) {
    const refused = await send("PATCH", path, { version: 2, backupId: id });
    expect(refused.body.fields).toEqual([{ path: "backupId", code: "not_an_option" }]);
  }
  const paidBy = (id: string) =>
    send("POST", "/entries", {
      clientId: uuid(),
      thingId: thing.id,
      content: { kind: "payment", happenedOn: "2027-01-01", paidBy: id },
    });
  expect((await paidBy(gone.id)).status).toBe(200);
  expect((await paidBy(waiting.id)).body.fields).toEqual([{ path: "content.paidBy", code: "not_an_option" }]);
  expect((await ok("GET", "/members")).items.map(({ state }: { state: string }) => state)).toEqual([
    "at_home",
    "at_home",
    "left",
    "waiting",
  ]);
});

test("costs count both days, say what is unknown, and leave the bin and private things out", async () => {
  const { sari, ok, send, bill } = await newHome();
  const { thing } = await bill(monthly);
  const { thing: water } = await bill(monthly, { title: "Air" });
  const pay = (thingId: string, happenedOn: string, amountIdr: number | null, kind = "payment") =>
    ok("POST", "/entries", { clientId: uuid(), thingId, content: { kind, happenedOn, amountIdr } });
  await pay(thing.id, "2026-11-30", 1);
  await pay(thing.id, "2026-12-01", 200_000);
  await pay(thing.id, "2026-12-31", null);
  await pay(water.id, "2027-01-02", 300_000, "service");
  await pay(water.id, "2027-01-03", 7);
  await ok("POST", "/entries", {
    clientId: uuid(),
    thingId: water.id,
    content: { kind: "note", happenedOn: "2027-01-01", note: "Meteran diganti" },
  });
  const gone = await pay(water.id, "2027-01-02", 5);
  await ok("POST", `/entries/${gone.id}/delete`, { version: gone.version });
  const { body: mine } = await sari.send("POST", "/api/v1/private-space", { timeZone: "Asia/Jakarta" });
  const secret = await sari.send("POST", `/api/v1/homes/${mine.id}/things`, {
    clientId: uuid(),
    kind: "other",
    name: "Kado",
  });
  await sari.send("POST", `/api/v1/homes/${mine.id}/entries`, {
    clientId: uuid(),
    thingId: secret.body.id,
    content: { kind: "payment", happenedOn: "2027-01-02", amountIdr: 9 },
  });

  const range = "from=2026-12-01&to=2027-01-02";
  expect(await ok("GET", `/costs?${range}`)).toEqual({
    items: [
      { month: "2026-12", thing: null, paidIdr: 200_000, unknown: 1 },
      { month: "2027-01", thing: null, paidIdr: 300_000, unknown: 0 },
    ],
  });
  expect(await ok("GET", `/costs?${range}&by=thing`)).toEqual({
    items: [
      { month: null, thing: { id: water.id, name: "Listrik" }, paidIdr: 300_000, unknown: 0 },
      { month: null, thing: { id: thing.id, name: "Listrik" }, paidIdr: 200_000, unknown: 1 },
    ],
  });
  expect((await send("GET", "/costs?from=2027-01-02&to=2027-01-01")).status).toBe(400);
});

test("what is in the bin or sold asks for nothing", async () => {
  const { ok, send, bill, days } = await newHome();
  const { thing, schedule } = await bill(monthly);
  const late = async () => (await ok("GET", "/overview")).soon.length;
  expect(await ok("POST", `/schedules/${schedule.id}/delete`, { version: 1 })).toBeNull();
  expect([await late(), await days()]).toEqual([0, []]);
  expect((await send("PATCH", `/schedules/${schedule.id}`, { version: 2, title: "x" })).status).toBe(404);
  await ok("POST", `/schedules/${schedule.id}/restore`, { version: 2 });
  expect(await late()).toBe(1);

  const sold = await ok("POST", `/things/${thing.id}/archive`, { version: 1, archived: true });
  expect(sold.archivedAt).toEqual(expect.any(String));
  expect(await late()).toBe(0);
  await ok("POST", `/things/${thing.id}/archive`, { version: 2, archived: false });
  const content = { kind: "note", happenedOn: "2027-01-05", note: "meteran baru" };
  const entry = await ok("POST", "/entries", { clientId: uuid(), thingId: thing.id, content });
  await ok("POST", `/things/${thing.id}/delete`, { version: 3 });
  expect((await ok("GET", "/things")).items).toEqual([]);
  // What hangs on it is away too, although nobody threw that away by itself.
  const changed = { version: 1, content: { note: "x" } };
  expect((await send("PATCH", `/entries/${entry.id}`, changed)).status).toBe(404);
  const proof = { name: "a.pdf", mediaType: "application/pdf", bytes: 5 };
  const of = { type: "entry", id: entry.id };
  expect((await send("POST", "/files", { ...proof, of })).status).toBe(404);
  expect((await send("GET", `/things/${thing.id}`)).status).toBe(404);
  expect((await send("PATCH", `/schedules/${schedule.id}`, { version: 3, title: "x" })).status).toBe(404);
  expect((await send("POST", `/things/${thing.id}/delete`, { version: 4 })).status).toBe(404);
  await ok("POST", `/things/${thing.id}/restore`, { version: 4 });
  expect(await late()).toBe(1);
});

test("what was erased, or lay in the bin for 30 days, does not come back", async () => {
  const { bill, send, ok } = await newHome();
  const { thing } = await bill(monthly);
  await ok("POST", `/things/${thing.id}/delete`, { version: 1 });
  for (const gone of ["'-infinity'", "now() - interval '31 days'"]) {
    await query(
      adminUrl,
      `alter table app.thing disable trigger user;
      update app.thing set deleted_at = ${gone} where id = '${thing.id}';
      alter table app.thing enable trigger user`,
    );
    expect((await send("POST", `/things/${thing.id}/restore`, { version: 2 })).status).toBe(404);
  }
});

test("a file in an answer never says where it is stored", async () => {
  const { sari, home, bill, ok } = await newHome();
  const { thing } = await bill(monthly);
  const entry = await ok("POST", "/entries", {
    clientId: uuid(),
    thingId: thing.id,
    content: { kind: "note", happenedOn: "2027-01-01", note: "Struk" },
  });
  await query(
    adminUrl,
    `insert into app.file (household_id, entry_id, name, media_type, bytes, status, storage_key, uploaded_by)
     values ('${home.id}', '${entry.id}', 'struk.jpg', 'image/jpeg', 5, 'ready', 'rahasia/1', '${await idOf(sari)}')`,
  );
  const [{ files }] = (await ok("GET", "/entries")).items;
  expect(files).toHaveLength(1);
  expect(Object.keys(files[0]).toSorted()).toEqual(["bytes", "createdAt", "id", "mediaType", "name"]);
});

test("a home has a name that only its owner changes, and a closing home can only be read", async () => {
  const { home, ok, send, bill, sari } = await newHome();
  const { thing } = await bill(monthly);
  const { browser: bagas } = await join(home.id);
  expect((await send("PATCH", "", { version: 1, name: "x" }, bagas)).body.code).toBe("not_allowed");
  expect(await ok("PATCH", "", { version: 1, name: "Rumah Kita" })).toMatchObject({
    name: "Rumah Kita",
    version: 2,
    role: "owner",
  });
  expect((await bagas.send("GET", "/api/v1/homes")).body.items).toMatchObject([
    { name: "Rumah Kita", role: "member" },
  ]);
  await query(
    adminUrl,
    `update app.household set deleted_at = now(), erase_after = now() + interval '30 days' where id = '${home.id}'`,
  );
  expect((await ok("GET", "/things")).items).toHaveLength(1);
  expect((await send("PATCH", `/things/${thing.id}`, { version: 1, name: "x" })).body.code).toBe(
    "home_is_closing",
  );
  expect((await sari.send("GET", "/api/v1/homes")).body.items[0].erasedOn).toEqual(expect.any(String));
});

test("for a stranger, somebody who left and somebody who waits, the home does not exist", async () => {
  const { sari, home, bill, dates, ok } = await newHome();
  const { thing, schedule } = await bill(monthly);
  const [{ id: dateId }] = await dates();
  const entry = await ok("POST", "/entries", {
    clientId: uuid(),
    thingId: thing.id,
    content: { kind: "note", happenedOn: "2027-01-01", note: "Rahasia" },
  });
  const of = { type: "entry", id: entry.id };
  const about = { of, name: "x.pdf", mediaType: "application/pdf", bytes: 5 };
  const file = await ok("POST", "/files", about);
  const other = await newHome();
  const others = [
    other.sari,
    (await join(home.id, "approved_at = now(), left_at = now(), was_home_until = now()")).browser,
  ];
  others.push((await join(home.id, "muted = false")).browser);
  const rule = monthly;
  const change = { version: 1 };
  const member = `/members/${await idOf(sari)}`;
  const invitation = await ok("POST", "/invitations");
  const history = await ok("GET", "/history");
  const requests: Record<string, unknown> = {
    "GET /things": undefined,
    "POST /things": { clientId: uuid(), kind: "other", name: "x" },
    [`GET /things/${thing.id}`]: undefined,
    [`PATCH /things/${thing.id}`]: { ...change, name: "x" },
    [`POST /things/${thing.id}/archive`]: { ...change, archived: true },
    [`POST /things/${thing.id}/share`]: { ...change, keep: "everything", to: home.id },
    [`POST /things/${thing.id}/copy`]: { clientId: uuid() },
    "POST /copy": { clientId: uuid(), name: "x", thingIds: [thing.id] },
    [`POST /things/${thing.id}/schedules`]: { clientId: uuid(), title: "x", rule },
    [`PATCH /schedules/${schedule.id}`]: { ...change, title: "x" },
    "GET /occurrences?from=2027-01-01&to=2027-02-01": undefined,
    [`PATCH /occurrences/${dateId}`]: { ...change, claimed: true },
    [`POST /occurrences/${dateId}/done`]: { clientId: uuid(), version: 1, settledOn: "2027-01-01" },
    [`POST /occurrences/${dateId}/skip`]: change,
    "GET /entries": undefined,
    "GET /costs?from=2027-01-01&to=2027-12-31": undefined,
    "POST /entries": { clientId: uuid(), thingId: thing.id, content: entry.content },
    [`PATCH /entries/${entry.id}`]: { ...change, content: { note: "x" } },
    [`GET /files?thingId=${thing.id}`]: undefined,
    "POST /files": about,
    [`POST /files/${file.id}/content`]: {},
    [`GET /files/${file.id}/content`]: undefined,
    "POST /downloads": undefined,
    "GET /overview": undefined,
    "GET /members": undefined,
    [`PATCH ${member}`]: { role: "member" },
    [`POST ${member}/approve`]: undefined,
    [`POST ${member}/leave`]: undefined,
    "GET /invitations": undefined,
    "POST /invitations": undefined,
    [`POST /invitations/${invitation.id}/revoke`]: undefined,
    "PATCH ": { ...change, name: "x" },
    "POST /close": { atOnce: true },
    "POST /reopen": undefined,
    "GET /claim": undefined,
    "POST /claim": undefined,
    "POST /claim/cancel": undefined,
    "POST /claim/take-back": undefined,
    "GET /history": undefined,
    [`POST /history/${history.items[0].id}/undo`]: undefined,
    "GET /bin": undefined,
    "POST /deletion-requests": {
      clientId: uuid(),
      targets: [{ type: "things", id: thing.id, version: thing.version }],
    },
    [`GET /deletion-requests/${uuid()}`]: undefined,
    [`POST /deletion-requests/${uuid()}/confirm`]: undefined,
    [`POST /deletion-requests/${uuid()}/refuse`]: undefined,
    [`POST /files/${file.id}/delete`]: undefined,
    [`POST /files/${file.id}/restore`]: undefined,
  };
  for (const [kind, id] of Object.entries({ things: thing.id, schedules: schedule.id, entries: entry.id }))
    for (const verb of ["delete", "restore"]) requests[`POST /${kind}/${id}/${verb}`] = change;
  for (const [kind, id] of Object.entries({
    things: thing.id,
    schedules: schedule.id,
    entries: entry.id,
    files: file.id,
  }))
    requests[`POST /${kind}/${id}/erase`] = undefined;

  // Every address of a home is here, so a new one cannot be forgotten.
  const shapes = new Set(
    Object.keys(requests).map((key) =>
      key.replace(/\?.*/, "").replaceAll(/[0-9a-f-]{36}|\d+-\d+\.\d+/g, ":id"),
    ),
  );
  const served = app.routes.filter(({ path }) => path.startsWith("/api/v1/homes/:homeId"));
  expect([...shapes].toSorted()).toEqual(
    [
      ...new Set(
        served.map(
          ({ method, path }) =>
            `${method} ${path.replace("/api/v1/homes/:homeId", "").replaceAll(/:\w+/g, ":id")}`,
        ),
      ),
    ].toSorted(),
  );
  for (const [key, body] of Object.entries(requests)) {
    const [method, path] = key.split(" ") as [string, string];
    for (const who of others) {
      const answer = await who.send(method, `/api/v1/homes/${home.id}${path}`, body);
      expect([key, answer.status, answer.body.code]).toEqual([key, 404, "not_found"]);
    }
    // Their own home does not open what belongs to this one.
    if (!/[0-9a-f-]{36}|history\//.test(path) && key !== "POST /entries") continue;
    const crossed = await other.sari.send(method, `/api/v1/homes/${other.home.id}${path}`, body);
    expect([key, crossed.status]).toEqual([key, 404]);
  }
  expect(await ok("GET", `/things/${thing.id}`)).toEqual(thing);
  expect((await ok("GET", "/entries")).items).toEqual([entry]);
});
