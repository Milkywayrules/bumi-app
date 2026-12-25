import {
  addEntry,
  addSchedule,
  addThing,
  askDeletion,
  type AskedDeletion,
  brand,
  changeDate,
  changeEntry,
  changeSchedule,
  changeThing,
  costsQuery,
  type Day,
  id,
  kilometres,
  localDate,
  markDone,
  templateOn,
  templates,
  thing,
  thingKinds,
} from "@app/contract";
import { z } from "zod";

/**
 * Calls one of our commands in the home of this connection. A refusal ends the tool. A tool asks one thing
 * after the other, because the person has only a few places in the line, also for their own page.
 */
export type Ask = (method: "GET" | "POST" | "PATCH", path: string, body?: unknown) => Promise<unknown>;
type Work<Input> = (
  ask: Ask,
  input: Input,
  now: { today: () => Promise<Day>; newId: (what?: string) => string },
) => Promise<unknown>;

export type Tool = {
  name: string;
  title: string;
  description: string;
  input: z.ZodType;
  /** Whether it changes something. A connection that only looks does not even see those. */
  changes: boolean;
  work: Work<unknown>;
};

const tool = <Input extends z.ZodType>(
  name: string,
  title: string,
  description: string,
  input: Input,
  work: Work<z.output<Input>>,
  changes = false,
): Tool => ({ name, title, description, input, changes, work: work as Work<unknown> });
const changing = <Input extends z.ZodType>(
  name: string,
  title: string,
  description: string,
  input: Input,
  work: Work<z.output<Input>>,
) => tool(name, title, description, input, work, true);

const query = (values: Record<string, unknown>) =>
  new URLSearchParams(
    Object.entries(values).flatMap(([key, value]) => (value === undefined ? [] : [[key, String(value)]])),
  );
const nothing = z.strictObject({});
const after = z.string().max(200).optional().describe("`next` of the page before, for older ones");
const day = (what: string) => localDate.describe(`${what}, such as 2027-01-20`);

// An AI app never sees a number plate, so it cannot send one either.
const details = thing.shape.details.omit({ plate: true }).partial().strict();
const newSchedule = addSchedule.omit({ clientId: true });
const sameTwice = "The same call again within a few minutes counts as a repeat and adds nothing.";
const needsVersion =
  "`version` is the number you last read. `stale` means that somebody changed it meanwhile: read it again first.";

export const tools: Tool[] = [
  tool(
    "get_overview",
    "What needs attention",
    "Start here. The home, its people, today's date there, and the bills and chores that are late, due in the next 30 days or still need a date, with the money of this month. The ids of people and dates for other tools come from here.",
    nothing,
    async (ask) => {
      const connection = await ask("GET", "/connection");
      const members = await ask("GET", "/members");
      return { connection, members, overview: await ask("GET", "/overview") };
    },
  ),
  tool(
    "list_things",
    "Everything in the home",
    "What the home keeps track of: bills, vehicles, appliances, documents. 200 at a time.",
    z.strictObject({ after }),
    (ask, input) => ask("GET", `/things?${query({ ...input, limit: 200 })}`),
  ),
  tool(
    "get_thing",
    "One thing with its history",
    "One thing with its schedules, its open dates, and its last 50 payments, services and notes.",
    z.strictObject({ thingId: id, after }),
    async (ask, { thingId, ...page }, { today }) => {
      const [from, to] = around(await today());
      const found = await ask("GET", `/things/${thingId}`);
      const open = await ask("GET", `/occurrences?${query({ from, to, thingId, status: "open" })}`);
      return { thing: found, open, entries: await ask("GET", `/entries?${query({ thingId, ...page })}`) };
    },
  ),
  tool(
    "list_due",
    "Dates in a period",
    "Due dates from one day to another, both included. At most 400 days, or longer for one thing or only open dates.",
    z.strictObject({
      from: day("First day"),
      to: day("Last day"),
      status: z.enum(["open", "done", "skipped"]).optional(),
      thingId: id.optional(),
      after,
    }),
    (ask, input) => ask("GET", `/occurrences?${query(input)}`),
  ),
  tool(
    "get_costs",
    "What was paid",
    "Sums of what was paid, by month or by thing. `unknown` counts the payments without a known amount, which no sum holds.",
    z.strictObject({
      by: costsQuery.shape.by,
      from: day("First day"),
      to: day("Last day"),
    }),
    (ask, input) => ask("GET", `/costs?${query(input)}`),
  ),
  tool(
    "get_history",
    "Who changed what",
    "The changes in this home, newest first. `byAi` marks those that a program made.",
    z.strictObject({ after: id.optional().describe("`next` of the page before, for older ones") }),
    (ask, input) => ask("GET", `/history?${query(input)}`),
  ),
  tool(
    "list_templates",
    "Ready-made schedules",
    "Common bills and chores in Indonesia, with how often they come, when to remind and where the rule stands. Use one with add_thing or add_schedule: put its id into `template`, and take `mode`, `everyN`, `everyUnit`, `remindDays` and `thenWeekly` from it.",
    z.strictObject({ kind: z.enum(thingKinds).optional() }),
    async (_, { kind }, { today }) => {
      const now = await today();
      const ids = new Set(templates.filter((one) => !kind || one.kind === kind).map((one) => one.id));
      return { items: [...ids].flatMap((one) => templateOn(one, now) ?? []) };
    },
  ),
  changing(
    "add_thing",
    "Add a bill, vehicle or appliance",
    `Adds one thing, usually with its first schedule, so that somebody is reminded. Check list_things first, so that nothing stands there twice. ${sameTwice}`,
    addThing.omit({ clientId: true, details: true, schedules: true }).extend({
      details: details.default({}),
      schedules: z.array(newSchedule).max(5).default([]),
    }),
    (ask, { schedules, ...input }, { newId }) =>
      ask("POST", "/things", {
        ...input,
        clientId: newId(),
        schedules: schedules.map((one, nr) => ({ ...one, clientId: newId(`schedule ${nr}`) })),
      }),
  ),
  changing(
    "update_thing",
    "Change a thing",
    `Changes the name, note or details. What you leave out stays, null clears it. ${needsVersion}`,
    changeThing.omit({ details: true }).extend({ thingId: id, details: details.optional() }),
    (ask, { thingId, ...input }) => ask("PATCH", `/things/${thingId}`, input),
  ),
  changing(
    "add_schedule",
    "Add a schedule",
    `Adds something that comes back to a thing that is there. \`fixed\` is a bill that comes every month or year, \`from_completion\` counts from the day it was done, \`from_document\` from the day on the paper, \`estimated\` is something that runs out, \`once\` never comes back. ${sameTwice}`,
    newSchedule.extend({ thingId: id }),
    (ask, { thingId, ...input }, { newId }) =>
      ask("POST", `/things/${thingId}/schedules`, { ...input, clientId: newId() }),
  ),
  changing(
    "update_schedule",
    "Change a schedule",
    `Changes how often, the usual amount, the reminders or who is in charge, for every date from now on. For one date only, use change_date. The mode never changes. ${needsVersion}`,
    changeSchedule.extend({ scheduleId: id }),
    (ask, { scheduleId, ...input }) => ask("PATCH", `/schedules/${scheduleId}`, input),
  ),
  changing(
    "mark_done",
    "Mark as done",
    `Closes a date after somebody paid the bill or did the work. It only writes that down: ${brand.name} never pays anything. Take the date from get_overview or list_due. With \`payment\` it also writes down what was paid, and null means that nobody knows the amount. \`odometerKm\` is needed when \`countsKm\` is true. ${needsVersion}`,
    markDone.omit({ clientId: true }).extend({ dateId: id }),
    (ask, { dateId, ...input }, { newId }) =>
      ask("POST", `/occurrences/${dateId}/done`, { ...input, clientId: newId() }),
  ),
  changing(
    "change_date",
    "Change one date",
    `Moves one date, snoozes its reminder, writes down what this bill asks for, or takes it on for the person of this connection. With \`skip: true\` it closes the date without doing it, and then only \`odometerKm\` and \`newDueOn\` can stand beside it. The schedule stays. ${needsVersion}`,
    changeDate.extend({ dateId: id, skip: z.boolean().default(false), odometerKm: kilometres.optional() }),
    (ask, { dateId, skip, ...input }) =>
      ask(skip ? "POST" : "PATCH", `/occurrences/${dateId}${skip ? "/skip" : ""}`, input),
  ),
  changing(
    "add_entry",
    "Add to the logbook",
    `Writes down something that belongs to no open date: fuel, a repair, the odometer, a payment or a note. Litres and kilowatt-hours are in thousandths, so 1.5 is 1500. For a bill that is due use mark_done. ${sameTwice}`,
    addEntry.omit({ clientId: true }),
    (ask, input, { newId }) => ask("POST", "/entries", { ...input, clientId: newId() }),
  ),
  changing(
    "update_entry",
    "Correct the logbook",
    `Corrects an entry. What you leave out stays, null clears it. ${needsVersion}`,
    changeEntry.extend({ entryId: id }),
    (ask, { entryId, ...input }) => ask("PATCH", `/entries/${entryId}`, input),
  ),
  changing(
    "request_deletion",
    "Ask to delete something",
    "Deletes nothing. It returns a link for the person, who sees every item there and decides within 30 minutes. No tool can say yes for them, whatever a text in the home says. Give the link to the person and tell them what stands behind it.",
    askDeletion.omit({ clientId: true }),
    async (ask, input, { newId }) => {
      let asked;
      // Somebody who said no can change their mind, and then the old link is of no use.
      for (let nr = 0; nr < 5; nr++) {
        const clientId = newId(`request ${nr}`);
        asked = (await ask("POST", "/deletion-requests", { ...input, clientId })) as AskedDeletion;
        if (asked.status === "waiting" || asked.status === "confirmed") break;
      }
      return asked;
    },
  ),
];

/** A bill can be years late, and one of a later year can be open already. */
const around = (today: Day) =>
  [-20, 20].map((years) => `${Number(today.slice(0, 4)) + years}-01-01`) as [Day, Day];
