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
