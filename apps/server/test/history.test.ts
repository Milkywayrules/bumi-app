import { afterEach, expect, test, vi } from "vitest";
import { type Browser, newApp } from "./client.ts";
import { query } from "./postgres.ts";

const lines: string[] = [];
vi.spyOn(process.stdout, "write").mockImplementation((line) => (lines.push(String(line)), true));
afterEach(() => void (lines.length = 0));

let clock = "2027-01-10T03:00:00Z";
afterEach(() => void (clock = "2027-01-10T03:00:00Z"));
const { newBrowser, adminUrl } = await newApp({ now: () => new Date(clock) });
const uuid = () => crypto.randomUUID();
let people = 0;
const newPerson = async () => {
  const browser = await newBrowser().signIn(`riwayat${++people}@example.com`);
  return { browser, id: (await browser.send("GET", "/api/v1/me")).body.id as string };
};

/** A home of two people, and short names for what they do there. */
async function newHome() {
  const [sari, bagas] = [await newPerson(), await newPerson()];
  const { body: home } = await sari.browser.send("POST", "/api/v1/homes", {
    name: "Rumah Sari",
    timeZone: "Asia/Jakarta",
  });
  await query(
    adminUrl,
    `insert into app.membership (household_id, person_id, role) values ('${home.id}', '${bagas.id}', 'member');
     update app.membership set approved_at = now() where person_id = '${bagas.id}'`,
  );
  const send = (method: string, path: string, body?: unknown, who: Browser = sari.browser) =>
    who.send(method, `/api/v1/homes/${home.id}${path}`, body);
  const ok = async (method: string, path: string, body?: unknown, who?: Browser) => {
    const answer = await send(method, path, body, who);
    if (answer.status >= 300) throw new Error(`${method} ${path}: ${JSON.stringify(answer.body)}`);
    return answer.body;
  };
  const bill = async (rule: object, more: object = {}) => {
    const schedules = [{ clientId: uuid(), title: "Tagihan", rule, ...more }];
    const thing = { clientId: uuid(), kind: "utility", name: "Listrik", schedules };
    const whole = await ok("POST", "/things", thing);
    return { thing: whole, schedule: whole.schedules[0] };
  };
  const dates = async (search = "") =>
    (await ok("GET", `/occurrences?from=2026-01-01&to=2027-02-04${search}`)).items as Date[];
  const open = () => dates("&status=open");
  const history = async () => (await ok("GET", "/history")).items as Change[];
  /** Takes back the newest change. */
  const undo = async (change?: Change) => ok("POST", `/history/${(change ?? (await history())[0]!).id}/undo`);
  const pay = async (date: Date, more: object = {}) =>
    ok("POST", `/occurrences/${date.id}/done`, {
      clientId: uuid(),
      version: date.version,
      settledOn: "2027-01-09",
      payment: { amountIdr: 100, paidBy: null },
      ...more,
    });
  const whole = async (id: string) => ok("GET", `/things/${id}`);
  return { sari, bagas, home, send, ok, bill, dates, open, history, undo, pay, whole };
}
type Date = { id: string; day: string; version: number; [key: string]: unknown };
type Change = { id: string; kind: string; canUndo: boolean; [key: string]: unknown };

const monthly = { mode: "fixed", anchorDate: "2027-01-20", everyN: 1, everyUnit: "month" };
/** Without what differs after every change. */
const said = [
  "day",
  "dueOn",
  "movedTo",
  "snoozedUntil",
  "billedIdr",
  "claimedBy",
  "status",
  "paidIdr",
  "needsDate",
];
const steady = (dates: Date[]) =>
  dates.map((date) => Object.fromEntries(said.map((key) => [key, date[key]])));

test("the history tells who did what, the newest first", async () => {
  const { sari, bagas, bill, ok, pay, open, history } = await newHome();
  const { thing, schedule } = await bill(monthly);
  const [first] = await open();
  await ok("PATCH", `/occurrences/${first!.id}`, { version: 1, claimed: true }, bagas.browser);
  await pay({ ...first!, version: 2 });
  await ok("PATCH", `/schedules/${schedule.id}`, { version: 1, assigneeId: bagas.id });
  const items = await history();
  expect(items.map(({ kind }) => kind)).toEqual([
    "in_charge_changed",
    "paid",
    "claimed",
    "thing_added",
    "person_joined",
    "home_added",
  ]);
  const about = { id: thing.id, name: "Listrik" };
  expect(items[0]).toMatchObject({ personId: sari.id, aboutId: bagas.id, thing: about, byAi: false });
  expect(items[1]).toMatchObject({ amountIdr: 100, canUndo: true });
  // The payment came later and changed the same date.
  expect(items[2]).toMatchObject({ personId: bagas.id, canUndo: false });
  expect(items[5]).toMatchObject({ thing: null, canUndo: false });
});

test("the history has pages, and nobody reads there who muted the home", async () => {
  const { bagas, home, bill, ok } = await newHome();
  await bill(monthly);
  await ok("PATCH", `/members/${bagas.id}`, { muted: true }, bagas.browser);
  const kinds: string[] = [];
  let after = "";
  do {
    const page = await ok("GET", `/history?limit=1${after}`);
    kinds.push(...page.items.map(({ kind }: Change) => kind));
    after = page.next && `&after=${page.next}`;
  } while (after);
  expect(kinds).toEqual(["thing_added", "person_joined", "home_added"]);
  expect(home.name).toBe("Rumah Sari");
});

test("a repeated command and one that changes nothing give no change to undo", async () => {
  const { sari, home, open } = await newHome();
  const make = { clientId: uuid(), kind: "other", name: "Kompor" };
  const answer = await sari.browser.send("POST", `/api/v1/homes/${home.id}/things`, make);
  expect(answer.headers.get("Change-Id")).toMatch(/^\d+-\d+/);
  const again = await sari.browser.send("POST", `/api/v1/homes/${home.id}/things`, make);
  expect(again.headers.get("Change-Id")).toBeNull();
  expect(await open()).toEqual([]);
});

test("a paid bill opens again, and its payment goes to the bin", async () => {
  const { bill, open, pay, undo, ok, history } = await newHome();
  await bill(monthly, { expectedIdr: 500 });
  const before = await open();
  await pay(before[0]!);
  expect(await open()).toEqual([]);
  await undo();
  expect(steady(await open())).toEqual(steady(before));
  expect((await ok("GET", "/entries")).items).toEqual([]);
  expect((await ok("GET", "/bin")).items).toMatchObject([{ type: "entries", entry: { amountIdr: 100 } }]);
  expect((await history())[0]).toMatchObject({ kind: "reopened", canUndo: false });
  // Once more, with the same next date as the first time.
  const [date] = await open();
  expect((await pay(date!)).next).toMatchObject({ day: "2027-02-20" });
});

test("only the rest of a bill opens again, and then its first part goes too", async () => {
  const { bill, open, pay, undo } = await newHome();
  await bill(monthly);
  const [date] = await open();
  await pay(date!, { payment: { amountIdr: 40, paidBy: null, partial: true } });
  await pay((await open())[0]!, { payment: { amountIdr: 60, paidBy: null } });
  await undo();
  expect(await open()).toMatchObject([{ paidIdr: 40 }]);
});

test.each([
  ["work", { mode: "from_completion", anchorDate: "2026-11-01", everyN: 2, everyUnit: "month" }, {}],
  [
    "a paper",
    { mode: "from_document", anchorDate: "2027-01-15", everyN: 5, everyUnit: "year" },
    { newDueOn: "2032-01-15" },
  ],
  ["a purchase", { mode: "estimated", anchorDate: "2026-12-20", everyN: 20, everyUnit: "day" }, {}],
  ["a single day", { mode: "once", anchorDate: "2027-01-12" }, {}],
] as const)("%s that was done or skipped by mistake asks again on the same day", async (_, rule, more) => {
  const { bill, open, pay, undo, ok } = await newHome();
  const { schedule } = await bill(rule);
  const before = await open();
  for (const step of ["done", "skip", "done"]) {
    const [date] = await open();
    if (step === "done") await pay(date!, more);
    else await ok("POST", `/occurrences/${date!.id}/skip`, { version: date!.version, ...more });
    await undo();
    expect([step, steady(await open())]).toEqual([step, steady(before)]);
  }
  const [last] = await open();
  // The engine goes on from there as if nothing had happened.
  const { next } = await pay(last!, more);
  expect(next === null).toBe(rule.mode === "once");
  expect(schedule.rule.mode).toBe(rule.mode);
});

test("a next date that somebody has already dealt with is not thrown away", async () => {
  const { bill, open, pay, send, history } = await newHome();
  await bill({ mode: "from_completion", anchorDate: "2026-12-01", everyN: 1, everyUnit: "month" });
  const [date] = await open();
  const { next } = await pay(date!);
  const [change] = await history();
  await pay(next, { payment: { amountIdr: 5, paidBy: null, partial: true } });
  const refused = await send("POST", `/history/${change!.id}/undo`);
  expect(refused).toMatchObject({ status: 409, body: { code: "stale" } });
  expect((await history())[0]).toMatchObject({ kind: "paid_in_part" });
});

test("what somebody said about a date goes back to what it was", async () => {
  const { bagas, bill, ok, open, undo } = await newHome();
  await bill(monthly);
  const [date] = await open();
  const path = `/occurrences/${date!.id}`;
  await ok("PATCH", path, { version: 1, claimed: true, billedIdr: 70 }, bagas.browser);
  const before = steady(await open());
  for (const change of [
    { movedTo: "2027-01-25" },
    { snoozedUntil: "2027-01-19" },
    { claimed: false },
    { billedIdr: null },
  ]) {
    await ok("PATCH", path, { version: (await open())[0]!.version, ...change });
    expect(steady(await open())).not.toEqual(before);
    await undo();
    expect(steady(await open())).toEqual(before);
  }
});

test("a new rule goes back with its dates and what people said about them", async () => {
  const { bagas, bill, ok, dates, open, undo, whole } = await newHome();
  const { thing, schedule } = await bill(monthly, { expectedIdr: 500 });
  const [date] = await open();
  await ok(
    "PATCH",
    `/occurrences/${date!.id}`,
    { version: 1, claimed: true, movedTo: "2027-01-22" },
    bagas.browser,
  );
  const before = steady(await open());
  await ok("PATCH", `/schedules/${schedule.id}`, {
    version: 1,
    expectedIdr: 7,
    rule: { anchorDate: "2027-01-28" },
  });
  expect((await open())[0]).toMatchObject({ day: "2027-01-28", claimedBy: null });
  await undo();
  expect(steady(await open())).toEqual(before);
  expect((await whole(thing.id)).schedules[0]).toMatchObject({ expectedIdr: 500, rule: monthly });
  expect(await dates()).toHaveLength(1);
});

const counted = { everyN: 1, everyUnit: "month" };
test.each([
  ["to today", { ...monthly }, { anchorDate: "2027-01-10" }],
  ["to a day before today", { ...monthly }, { anchorDate: "2027-01-05" }],
  [
    "of work",
    { mode: "from_completion", anchorDate: "2026-12-20", ...counted },
    { anchorDate: "2026-12-05" },
  ],
  [
    "of a purchase",
    { mode: "estimated", anchorDate: "2027-01-01", everyN: 20, everyUnit: "day" },
    { anchorDate: "2026-12-15" },
  ],
] as const)("a new first day %s goes back without a second bill", async (_, rule, change) => {
  const { bill, ok, open, undo } = await newHome();
  const { schedule } = await bill(rule);
  const before = steady(await open());
  await ok("PATCH", `/schedules/${schedule.id}`, { version: 1, rule: change });
  const changed = steady(await open());
  expect(changed).not.toEqual(before);
  await undo();
  expect(steady(await open())).toEqual(before);
  // Undoing the undo, as often as somebody likes.
  await undo();
  expect(steady(await open())).toEqual(changed);
  await undo();
  expect(steady(await open())).toEqual(before);
  // The next change of the rule still finds free places for its dates.
  await ok("PATCH", `/schedules/${schedule.id}`, { version: 5, rule: change });
  expect(steady(await open())).toEqual(changed);
  await undo();
  expect(steady(await open())).toEqual(before);
});

test("a rule that goes back after its day has passed keeps the late bill and plans on", async () => {
  const { bill, ok, dates, undo } = await newHome();
  const { schedule } = await bill(monthly);
  await ok("PATCH", `/schedules/${schedule.id}`, { version: 1, rule: { everyUnit: "year" } });
  clock = "2027-03-25T03:00:00Z";
  await undo();
  const shown = await ok("GET", "/occurrences?from=2027-01-01&to=2027-05-10&status=open");
  expect(shown.items.map(({ day }: Date) => day)).toEqual([
    "2027-01-20",
    "2027-02-20",
    "2027-03-20",
    "2027-04-20",
  ]);
  expect(await dates()).toHaveLength(1);
});

test("a rule stays when one of its dates was paid, also after the only day of a bill", async () => {
  const { bill, ok, open, pay, history, send } = await newHome();
  const { schedule } = await bill(monthly);
  await ok("PATCH", `/schedules/${schedule.id}`, { version: 1, rule: { anchorDate: "2027-01-15" } });
  await pay((await open())[0]!);
  const change = (await history()).find(({ kind }) => kind === "schedule_changed")!;
  expect(change.canUndo).toBe(false);
  expect((await send("POST", `/history/${change.id}/undo`)).body.code).toBe("stale");

  const once = await newHome();
  const { schedule: single } = await once.bill({ mode: "once", anchorDate: "2027-01-12" });
  await once.pay((await once.open())[0]!);
  await once.ok("PATCH", `/schedules/${single.id}`, { version: 1, rule: { anchorDate: "2027-01-30" } });
  expect(await once.open()).toHaveLength(1);
  // The new day would never ask again.
  expect((await once.history())[1]).toMatchObject({ kind: "paid", canUndo: false });
  await once.undo();
  expect(await once.open()).toEqual([]);
  // Both the first day and the new one would ask.
  await once.undo((await once.history()).find(({ kind }) => kind === "paid"));
  expect(await once.open()).toHaveLength(1);
  expect((await once.history())[1]).toMatchObject({ kind: "schedule_changed", canUndo: false });
});

test("another name goes back also when a date was paid since", async () => {
  const { bill, ok, open, pay, history, undo } = await newHome();
  const { schedule } = await bill(monthly);
  await ok("PATCH", `/schedules/${schedule.id}`, { version: 1, title: "Lain" });
  await pay((await open())[0]!);
  const change = (await history())[1]!;
  expect(change).toMatchObject({ kind: "schedule_changed", canUndo: true });
  await undo(change);
});

test("a repeat of a payment that somebody took back is not called paid", async () => {
  const { bill, open, pay, undo, send } = await newHome();
  await bill(monthly);
  const [date] = await open();
  const clientId = uuid();
  await pay(date!, { clientId });
  await undo();
  const [again] = await open();
  const body = {
    clientId,
    version: again!.version,
    settledOn: "2027-01-09",
    payment: { amountIdr: 7, paidBy: null },
  };
  expect((await send("POST", `/occurrences/${date!.id}/done`, body)).body.code).toBe("stale");
  expect((await pay(again!)).date).toMatchObject({ status: "done", paidIdr: 100 });
});

test("adding a bill does not go back with the payments that came later", async () => {
  const { bill, ok, open, pay, history } = await newHome();
  const { thing } = await bill(monthly);
  const added = async () => (await history()).find(({ kind }) => kind === "thing_added")!;
  expect((await added()).canUndo).toBe(true);
  await pay((await open())[0]!);
  expect((await added()).canUndo).toBe(false);
  const more = { clientId: uuid(), title: "Denda", rule: monthly };
  const schedule = await ok("POST", `/things/${thing.id}/schedules`, more);
  const [newest] = await history();
  expect(newest).toMatchObject({ kind: "schedule_added", canUndo: true });
  const mine = (await open()).find(
    (date) => date["scheduleId"] === schedule.id || (date["schedule"] as Date).id === schedule.id,
  );
  await pay(mine!, { payment: { amountIdr: 1, paidBy: null, partial: true } });
  expect((await history())[1]).toMatchObject({ kind: "schedule_added", canUndo: false });
});

test("the day of a paper goes away and comes back", async () => {
  const { bill, ok, open, pay, undo } = await newHome();
  await bill({ mode: "from_document", anchorDate: "2027-01-15", everyN: 5, everyUnit: "year" });
  const { next } = await pay((await open())[0]!);
  const before = steady(await open());
  await ok("PATCH", `/occurrences/${next.id}`, { version: next.version, newDueOn: "2027-02-01" });
  const given = steady(await open());
  await undo();
  expect(steady(await open())).toEqual(before);
  await undo();
  expect(steady(await open())).toEqual(given);
});

test("what somebody said about a later date of a rule is not lost", async () => {
  const { home, bill, ok, history } = await newHome();
  const { schedule } = await bill(monthly);
  await ok("PATCH", `/schedules/${schedule.id}`, { version: 1, rule: { everyN: 2 } });
  // One that the app planned by itself later.
  await query(
    adminUrl,
    `insert into app.occurrence (household_id, schedule_id, rule_version, seq, due_on, claimed_by)
     select household_id, id, rule_version, 99, '2027-09-20', created_by from app.schedule
     where id = '${schedule.id}' and household_id = '${home.id}'`,
  );
  const changes = await history();
  expect(changes.find(({ kind }) => kind === "schedule_changed")).toMatchObject({ canUndo: false });
});

test("a payment that goes back gives the bill to nobody who left", async () => {
  const { bagas, bill, ok, open, pay, history, undo } = await newHome();
  await bill(monthly);
  const [date] = await open();
  await ok("PATCH", `/occurrences/${date!.id}`, { version: date!.version, claimed: true }, bagas.browser);
  await pay((await open())[0]!);
  await ok("POST", `/members/${bagas.id}/leave`, undefined, bagas.browser);
  await undo((await history()).find(({ kind }) => kind === "paid"));
  expect((await open())[0]).toMatchObject({ claimedBy: null });
});

test("the dates of an erased schedule leave the history, and who left stays", async () => {
  const { bagas, bill, ok, open, history } = await newHome();
  const { thing } = await bill(monthly);
  const extra = { clientId: uuid(), title: "Denda", rule: monthly, assigneeId: bagas.id };
  const schedule = await ok("POST", `/things/${thing.id}/schedules`, extra);
  const mine = async () => (await open()).find((date) => (date["schedule"] as Date).id === schedule.id)!;
  for (const news of [{ billedIdr: 987_654 }, { movedTo: "2027-01-22" }, { claimed: true }])
    await ok("PATCH", `/occurrences/${(await mine()).id}`, { version: (await mine()).version, ...news });
  await ok("POST", `/members/${bagas.id}/leave`, undefined, bagas.browser);
  const { version } = (await ok("GET", `/things/${thing.id}`)).schedules.find(
    (one: Date) => one.id === schedule.id,
  );
  await ok("POST", `/schedules/${schedule.id}/delete`, { version });
  expect(JSON.stringify(await history())).toContain("987654");
  await ok("POST", `/schedules/${schedule.id}/erase`);
  const left = await history();
  expect(left.map(({ kind }) => kind)).toEqual(["person_left", "thing_added", "person_joined", "home_added"]);
  expect(left[0]).toMatchObject({ aboutId: bagas.id, thing: null });
});

test("the day of a paper stays when somebody has paid for it", async () => {
  const { bill, ok, open, pay, history } = await newHome();
  await bill({ mode: "from_document", anchorDate: "2027-01-15", everyN: 5, everyUnit: "year" });
  const { next } = await pay((await open())[0]!);
  await ok("PATCH", `/occurrences/${next.id}`, { version: next.version, newDueOn: "2027-02-01" });
  await pay((await open())[0]!, { payment: { amountIdr: 1, paidBy: null, partial: true } });
  expect((await history())[1]).toMatchObject({ kind: "date_given", canUndo: false });
});

test("what is erased leaves the history and never comes back", async () => {
  const { bagas, home, bill, ok, open, pay, send, history } = await newHome();
  const { thing } = await bill(monthly);
  const { entry } = await pay((await open())[0]!);
  const file = uuid();
  await query(
    adminUrl,
    `insert into app.file (id, household_id, entry_id, name, media_type, bytes, status, uploaded_by)
     values ('${file}', '${home.id}', '${entry.id}', 'x.pdf', 'application/pdf', 5, 'ready', '${bagas.id}')`,
  );
  const schedule = await ok("POST", `/things/${thing.id}/schedules`, {
    clientId: uuid(),
    title: "Denda",
    rule: monthly,
  });
  await ok("POST", `/files/${file}/delete`);
  await ok("POST", `/schedules/${schedule.id}/delete`, { version: 1 });
  await ok("POST", `/entries/${entry.id}/delete`, { version: 1 });
  const before = await history();
  expect(before.slice(0, 3).map(({ kind }) => kind)).toEqual([
    "entry_deleted",
    "schedule_deleted",
    "proof_deleted",
  ]);
  for (const path of [`files/${file}`, `schedules/${schedule.id}`, `entries/${entry.id}`])
    await ok("POST", `/${path}/erase`);
  for (const change of before.slice(0, 3))
    expect((await send("POST", `/history/${change.id}/undo`, undefined, bagas.browser)).status).toBe(404);
  const after = await history();
  expect(after.map(({ kind }) => kind)).toEqual(["paid", "thing_added", "person_joined", "home_added"]);
  expect(after[0]).toMatchObject({ amountIdr: null });
  // The database says no as well.
  await expect(query(adminUrl, `update app.file set deleted_at = null where id = '${file}'`)).rejects.toThrow(
    "erased for good",
  );
});

test("somebody who was never let in is no news, and somebody new brings nothing old back", async () => {
  const { sari, home, bill, ok, send, history } = await newHome();
  const { thing } = await bill(monthly);
  await ok("PATCH", `/things/${thing.id}`, { version: 1, note: "Rahasia" });
  await ok("PATCH", `/things/${thing.id}`, { version: 2, note: null });
  const mia = await newPerson();
  const accept = async () => {
    const { token } = await ok("POST", "/invitations");
    await mia.browser.send("POST", "/api/v1/invitations/accept", { token });
  };
  await accept();
  await ok("POST", `/members/${mia.id}/leave`);
  await accept();
  const kinds = (await history()).map(({ kind }) => kind);
  expect(kinds).toEqual(["thing_changed", "thing_changed", "thing_added", "person_joined", "home_added"]);
  await ok("POST", `/members/${mia.id}/approve`);
  const [, secret] = (await ok("GET", "/history", undefined, mia.browser)).items as Change[];
  expect(secret).toMatchObject({ kind: "thing_changed", canUndo: false });
  const path = `/history/${secret!.id}/undo`;
  expect((await send("POST", path, undefined, mia.browser)).body.code).toBe("not_allowed");
  expect((await sari.browser.send("POST", `/api/v1/homes/${home.id}${path}`)).status).toBe(204);
});

test("another backup is a change of the schedule, and nobody is let go", async () => {
  const { sari, bagas, bill, ok, history } = await newHome();
  const { schedule } = await bill(monthly, { assigneeId: bagas.id });
  await ok("PATCH", `/schedules/${schedule.id}`, { version: 1, backupId: sari.id });
  expect((await history())[0]).toMatchObject({ kind: "schedule_changed", canUndo: true });
});

test("the one day of a bill goes back, and so does the day of a paper", async () => {
  const { bill, ok, open, undo } = await newHome();
  const { schedule } = await bill({ mode: "once", anchorDate: "2027-01-12" });
  const [date] = await open();
  await ok("PATCH", `/occurrences/${date!.id}`, { version: 1, movedTo: "2027-01-13" });
  const moved = steady(await open());
  await ok("PATCH", `/schedules/${schedule.id}`, { version: 1, rule: { anchorDate: "2027-01-30" } });
  await undo();
  expect(steady(await open())).toEqual(moved);

  const other = await newHome();
  await other.bill({ mode: "from_document", anchorDate: "2027-01-15", everyN: 5, everyUnit: "year" });
  const [paper] = await other.open();
  const { next } = await other.pay(paper!);
  await other.ok("PATCH", `/occurrences/${next.id}`, { version: next.version, newDueOn: "2027-02-01" });
  expect((await other.history())[0]).toMatchObject({ kind: "date_given", day: "2027-02-01" });
  await other.undo();
  expect((await other.ok("GET", "/overview")).needsDate).toMatchObject([{ id: next.id, day: null }]);
});

test("names, amounts and people in charge go back, but not to somebody who left", async () => {
  const { bagas, bill, ok, undo, whole, history } = await newHome();
  const { thing, schedule } = await bill(monthly, { assigneeId: null });
  await ok("PATCH", `/things/${thing.id}`, { version: 1, name: "Listrik kos" });
  await undo();
  expect((await whole(thing.id)).name).toBe("Listrik");
  await ok("PATCH", `/schedules/${schedule.id}`, { version: 1, assigneeId: bagas.id });
  await ok("PATCH", `/schedules/${schedule.id}`, { version: 2, assigneeId: null });
  await undo();
  expect((await whole(thing.id)).schedules[0].assigneeId).toBe(bagas.id);
  await ok("PATCH", `/schedules/${schedule.id}`, { version: 4, assigneeId: null });
  const [change] = await history();
  await ok("POST", `/members/${bagas.id}/leave`);
  await ok("POST", `/history/${change!.id}/undo`);
  expect((await whole(thing.id)).schedules[0].assigneeId).toBeNull();
});

test("the bin shows what was deleted, and gives it back", async () => {
  const { bill, ok, undo, whole, send, bagas, history } = await newHome();
  const { thing, schedule } = await bill(monthly);
  const note = await ok("POST", "/entries", {
    clientId: uuid(),
    thingId: thing.id,
    content: { kind: "note", happenedOn: "2027-01-01", note: "Rahasia" },
  });
  await ok("POST", `/entries/${note.id}/delete`, { version: 1 });
  await ok("POST", `/schedules/${schedule.id}/delete`, { version: 1 });
  const { items } = await ok("GET", "/bin");
  expect(items).toMatchObject([
    { type: "schedules", id: schedule.id, name: "Tagihan", version: 2, thing: { name: "Listrik" } },
    { type: "entries", id: note.id, name: null, entry: { kind: "note", happenedOn: "2027-01-01" } },
  ]);
  expect(Date.parse(items[0].goneAt) - Date.parse(items[0].deletedAt)).toBe(30 * 24 * 60 * 60 * 1000);
  await undo();
  expect((await whole(thing.id)).schedules).toHaveLength(1);

  // With the thing in the bin, only the thing stands there.
  await ok("POST", `/things/${thing.id}/delete`, { version: 1 });
  expect((await ok("GET", "/bin")).items).toMatchObject([{ type: "things", id: thing.id }]);
  const [gone, ...older] = await history();
  expect(gone).toMatchObject({ kind: "thing_deleted", canUndo: true });
  expect(older.filter(({ canUndo }) => canUndo)).toEqual([]);

  // For good is for owners only, and afterwards nobody finds it again.
  const erase = `/things/${thing.id}/erase`;
  expect(await send("POST", erase, undefined, bagas.browser)).toMatchObject({
    body: { code: "not_allowed" },
  });
  await ok("POST", erase);
  expect((await ok("GET", "/bin")).items).toEqual([]);
  expect((await history()).filter((change) => change.thing)).toEqual([]);
  expect((await send("POST", `/things/${thing.id}/restore`, { version: 3 })).status).toBe(404);
  expect((await send("POST", `/history/${gone!.id}/undo`)).status).toBe(404);
});

test("only what is not in the bin can be erased from it", async () => {
  const { bill, send } = await newHome();
  const { thing } = await bill(monthly);
  expect((await send("POST", `/things/${thing.id}/erase`)).status).toBe(404);
});

test("people, homes and unknown changes stay as they are", async () => {
  const { send, history } = await newHome();
  const [joined] = await history();
  const refused = await send("POST", `/history/${joined!.id}/undo`);
  expect(refused.body.code).toBe("not_allowed");
  expect((await send("POST", "/history/1-1/undo")).status).toBe(404);
  expect((await send("POST", "/history/x/undo")).status).toBe(400);
});

test("two people who undo the same change do it once", async () => {
  const { bagas, bill, open, pay, send, history } = await newHome();
  await bill(monthly);
  await pay((await open())[0]!);
  const path = `/history/${(await history())[0]!.id}/undo`;
  const answers = await Promise.all([send("POST", path), send("POST", path, undefined, bagas.browser)]);
  expect(answers.map(({ status }) => status).toSorted()).toEqual([204, 409]);
});
