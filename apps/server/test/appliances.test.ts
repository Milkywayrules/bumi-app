import { type TemplateId, templateOn } from "@app/contract";
import { expect, test } from "vitest";
import { newApp } from "./client.ts";

let clock = "2027-06-01T03:00:00Z";
const { newBrowser } = await newApp({ now: () => new Date(clock) });
const uuid = () => crypto.randomUUID();
let people = 0;

/** A home, and a way to add something with the rule of a template. */
async function newHome() {
  const sari = await newBrowser().signIn(`alat${++people}@example.com`);
  const { body: home } = await sari.send("POST", "/api/v1/homes", {
    name: "Rumah Sari",
    timeZone: "Asia/Jakarta",
  });
  const ok = async (method: string, rest: string, body?: unknown) => {
    const answer = await sari.send(method, `/api/v1/homes/${home.id}${rest}`, body);
    if (answer.status >= 300) throw new Error(`${method} ${rest}: ${JSON.stringify(answer.body)}`);
    return answer.body;
  };
  const add = async (id: TemplateId, anchorDate: string, more: object = {}) => {
    const { kind, mode, everyN, everyUnit, remindDays, thenWeekly } = templateOn(id, anchorDate)!;
    const rule = mode === "once" ? { mode, anchorDate } : { mode, anchorDate, everyN, everyUnit };
    const schedule = { clientId: uuid(), template: id, title: id, rule, remindDays, thenWeekly };
    return ok("POST", "/things", { clientId: uuid(), kind, name: id, schedules: [schedule], ...more });
  };
  const next = async (thingId: string) =>
    (await ok("GET", `/occurrences?from=2026-01-01&to=2031-12-31&status=open&thingId=${thingId}`)).items[0];
  const done = async (thingId: string, settledOn: string) => {
    const { id, version } = await next(thingId);
    return ok("POST", `/occurrences/${id}/done`, { clientId: uuid(), version, settledOn });
  };
  return { ok, add, next, done };
}

test("AC that is cleaned late counts from the day it was cleaned", async () => {
  const { add, next, done } = await newHome();
  const ac = await add("air-conditioner-cleaning", "2027-03-01");
  expect(await next(ac.id)).toMatchObject({ day: "2027-06-01" });
  clock = "2027-06-11T03:00:00Z";
  await done(ac.id, "2027-06-11");
  expect(await next(ac.id)).toMatchObject({ day: "2027-09-11" });
});

test.each(["electricity-token", "gas-cylinder"] as const)(
  "%s: the first gap is a guess, and then the purchases count",
  async (template) => {
    clock = "2027-01-02T03:00:00Z";
    const { add, next, done } = await newHome();
    const { id } = await add(template, "2027-01-01");
    expect(await next(id)).toMatchObject({ day: "2027-01-31", schedule: { mode: "estimated" } });
    clock = "2027-01-21T03:00:00Z";
    await done(id, "2027-01-21");
    expect(await next(id)).toMatchObject({ day: "2027-02-10" });
    clock = "2027-02-10T03:00:00Z";
    await done(id, "2027-02-08");
    // From here on the purchases themselves count, and these two are 18 days apart.
    expect(await next(id)).toMatchObject({ day: "2027-02-26" });
  },
);

test("a skipped date, a corrected start and a slip in the year do not count as purchases", async () => {
  clock = "2027-01-02T03:00:00Z";
  const { ok, add, next, done } = await newHome();
  const skipped = await add("electricity-token", "2027-01-01");
  const corrected = await add("electricity-token", "2027-01-01");
  const slip = await add("electricity-token", "2025-12-15");
  const early = await add("electricity-token", "2027-01-01");
  clock = "2027-01-31T03:00:00Z";
  const { id, version } = await next(skipped.id);
  await ok("POST", `/occurrences/${id}/skip`, { version });
  await done(corrected.id, "2027-01-31");
  await done(slip.id, "2027-01-31");
  // Typed with the month of the year before, and not a gap of ten months.
  await done(early.id, "2026-03-31");
  expect(await next(early.id)).toMatchObject({ day: "2026-04-30" });
  expect(await next(slip.id)).toMatchObject({ day: "2027-03-02" });

  const [schedule] = (await ok("GET", `/things/${corrected.id}`)).schedules;
  await ok("PATCH", `/schedules/${schedule.id}`, {
    version: schedule.version,
    rule: { anchorDate: "2027-01-28" },
  });
  clock = "2027-02-10T03:00:00Z";
  await done(skipped.id, "2027-02-10");
  await done(corrected.id, "2027-02-10");
  expect(await next(skipped.id)).toMatchObject({ day: "2027-03-12" });
  expect(await next(corrected.id)).toMatchObject({ day: "2027-02-20" });
});

test("a wrong start of an estimate can be corrected after its day", async () => {
  clock = "2027-01-13T03:00:00Z";
  const { ok, add, next } = await newHome();
  const { id, schedules } = await add("gas-cylinder", "2026-11-10");
  expect(await next(id)).toMatchObject({ day: "2026-12-10" });
  const [{ id: scheduleId, version }] = schedules;
  await ok("PATCH", `/schedules/${scheduleId}`, { version, rule: { anchorDate: "2027-01-10" } });
  expect(await next(id)).toMatchObject({ day: "2027-02-09" });
});

test("a page that does not know a detail leaves it alone", async () => {
  const { ok, add } = await newHome();
  const { id, version } = await add("fridge-cleaning", "2027-01-01", { details: { brand: "Sharp" } });
  const { details } = await ok("PATCH", `/things/${id}`, {
    version,
    details: { plate: null, room: "Dapur" },
  });
  expect(details).toEqual({ plate: null, province: null, brand: "Sharp", room: "Dapur", boughtOn: null });
});

test("a warranty ends once, and asks for nothing after somebody closed it", async () => {
  clock = "2027-06-01T03:00:00Z";
  const { add, next, done } = await newHome();
  const fridge = await add("warranty", "2027-06-20", {
    details: { plate: null, province: null, brand: "Sharp", room: "Dapur", boughtOn: "2026-06-20" },
  });
  expect(fridge).toMatchObject({ details: { brand: "Sharp", room: "Dapur", boughtOn: "2026-06-20" } });
  expect(await next(fridge.id)).toMatchObject({ day: "2027-06-20", schedule: { template: "warranty" } });
  await done(fridge.id, "2027-06-01");
  expect(await next(fridge.id)).toBeUndefined();
});
