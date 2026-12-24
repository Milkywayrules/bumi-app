import { z } from "zod";
import { type Day, daysBetween, farthestReminder, type Rule } from "../dates/index.ts";
import { limits } from "../limits.ts";
import { id, kilometres, localDate, rupiah, shortText, templateId, version } from "../values.ts";

const everyN = z.int().positive().max(limits.everyDays);
const everyUnit = z.enum(["day", "week", "month", "year"]);
const everyKm = z.int().positive().max(limits.everyKm);

type Interval = { everyN?: number | null | undefined; everyUnit?: string | null | undefined };

/** 730 days are fine, 730 years are a typing mistake. */
function notTooLong({ value, issues }: z.core.ParsePayload<Interval>) {
  const { everyN: n, everyUnit: unit } = value;
  if (n && unit && unit !== "day" && n > limits.everyOther)
    issues.push({
      code: "too_big",
      origin: "number",
      maximum: limits.everyOther,
      input: n,
      path: ["everyN"],
    });
}

/** Kilometres, months, or both. What is there has to be complete. */
function whole({ value, issues }: z.core.ParsePayload<z.output<typeof fromCompletion>>) {
  const miss = (path: string) =>
    issues.push({ code: "invalid_type", expected: "number", input: undefined, path: [path] });
  if (value.everyN === null && value.everyKm === null) miss("everyN");
  if (value.everyN !== null && value.everyUnit === null) miss("everyUnit");
  if (value.everyN === null && value.everyUnit !== null) miss("everyN");
  if (value.everyN !== null && value.anchorDate === null) miss("anchorDate");
  if (value.everyKm !== null && value.anchorKm === null) miss("anchorKm");
  if (value.everyKm === null && value.anchorKm !== null) miss("everyKm");
}

function endsAfterStart({ value, issues }: z.core.ParsePayload<z.output<typeof fixed>>) {
  if (value.endsOn !== null && value.endsOn < value.anchorDate)
    issues.push({
      code: "too_small",
      origin: "date",
      minimum: 0,
      input: value.endsOn,
      path: ["endsOn"],
    });
}

const once = z.strictObject({ mode: z.literal("once"), anchorDate: localDate });
const fixed = z.strictObject({
  mode: z.literal("fixed"),
  /** The first day that is not paid yet, also when it has passed already. Every date is counted from here. */
  anchorDate: localDate,
  everyN,
  everyUnit,
  endsOn: localDate.nullable().default(null),
});
const fromCompletion = z.strictObject({
  mode: z.literal("from_completion"),
  /** The last time it was done, and the kilometres then. */
  anchorDate: localDate.nullable().default(null),
  everyN: everyN.nullable().default(null),
  everyUnit: everyUnit.nullable().default(null),
  everyKm: everyKm.nullable().default(null),
  anchorKm: kilometres.nullable().default(null),
});
const fromDocument = z.strictObject({
  mode: z.literal("from_document"),
  /** The day on the paper. */
  anchorDate: localDate,
  everyN,
  everyUnit,
});
const estimated = z.strictObject({
  mode: z.literal("estimated"),
  /** The last purchase. */
  anchorDate: localDate,
  /** How many days one purchase usually lasts. We work it out again after each one. */
  everyN,
  everyUnit: z.literal("day").default("day"),
});

/**
 * How a schedule makes its dates. The server also reads the changed rule with this before it saves it,
 * so nobody can take away what the mode needs.
 */
export const scheduleRule = z.discriminatedUnion("mode", [
  once,
  fixed.check(notTooLong, endsAfterStart),
  fromCompletion.check(whole, notTooLong),
  fromDocument.check(notTooLong),
  estimated,
]);
export type ScheduleRule = z.output<typeof scheduleRule>;

const remindDays = z
  .array(z.int().min(-farthestReminder).max(farthestReminder))
  .max(limits.remindDays)
  .transform((days) => [...new Set(days)].toSorted((a, b) => a - b));

const values = {
  title: shortText,
  /** The usual amount. Null means that nobody knows it. */
  expectedIdr: rupiah.nullable(),
  /** Days from the due day: -7 is a week before it. */
  remindDays,
  /** After the last of these days, every week until it is done. */
  thenWeekly: z.boolean(),
  /** The person in charge. Null means that everybody at home is reminded. */
  assigneeId: id.nullable(),
  backupId: id.nullable(),
};

export const schedule = z.object({
  id,
  thingId: id,
  template: templateId.nullable(),
  rule: scheduleRule,
  ...values,
  remindDays: z.array(z.int()),
  version,
});
export type Schedule = z.infer<typeof schedule>;

export const addSchedule = z.strictObject({
  clientId: id,
  template: templateId.nullable().default(null),
  rule: scheduleRule,
  title: values.title,
  expectedIdr: values.expectedIdr.default(null),
  remindDays: values.remindDays.default([-7, -1, 0, 1, 8, 15, 22]),
  thenWeekly: values.thenWeekly.default(false),
  assigneeId: values.assigneeId.default(null),
  backupId: values.backupId.default(null),
});

/**
 * The mode is not here, because it cannot change: a bill can have several late dates, and the other
 * modes have one open date. The page offers a new schedule instead. The server puts the changes into the
 * rule of now and reads the result with `scheduleRule`.
 */
export const changeSchedule = z.strictObject({
  version,
  rule: z
    .strictObject({
      anchorDate: localDate.nullable().optional(),
      everyN: everyN.nullable().optional(),
      everyUnit: everyUnit.nullable().optional(),
      everyKm: everyKm.nullable().optional(),
      anchorKm: kilometres.nullable().optional(),
      endsOn: localDate.nullable().optional(),
    })
    .optional(),
  title: values.title.optional(),
  expectedIdr: values.expectedIdr.optional(),
  remindDays: values.remindDays.optional(),
  thenWeekly: values.thenWeekly.optional(),
  assigneeId: values.assigneeId.optional(),
  backupId: values.backupId.optional(),
});

export const doubts = ["last_time_in_future", "long_ago", "far_ahead"] as const;
export type Doubt = (typeof doubts)[number];

/** What the page asks about before it saves a date that is possible, but probably a typing mistake. */
export function doubtAbout(rule: Pick<Rule, "mode" | "anchorDate">, today: Day): Doubt | null {
  if (rule.anchorDate === null) return null;
  const ahead = daysBetween(today, rule.anchorDate);
  const lastTime = rule.mode === "from_completion" || rule.mode === "estimated";
  if (lastTime && ahead > 0) return "last_time_in_future";
  // A driving licence lasts five years and a passport ten. Nothing that a home adds is due later.
  if (ahead > 11 * 366) return "far_ahead";
  // Of a late bill, the plan goes back one year.
  if (ahead < (lastTime ? -5 * 366 : -farthestReminder)) return "long_ago";
  return null;
}
