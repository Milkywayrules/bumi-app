// How a schedule makes its dates. Pure functions: they read no clock and no database.
// The cases are explained in docs/plan/data-model.md.
import type { FieldCode } from "../errors.ts";
import { limits } from "../limits.ts";
import { addDays, addInterval, daysBetween, intervalsUntil, lastDay } from "./day.ts";
import type { Day, Every, EveryUnit } from "./day.ts";
import { usualGap } from "./estimates.ts";

export const scheduleModes = ["once", "fixed", "from_completion", "from_document", "estimated"] as const;
export type ScheduleMode = (typeof scheduleModes)[number];

/** The part of a schedule that decides its dates. A row of `app.schedule` fits. */
export type Rule = {
  mode: ScheduleMode;
  everyN: number | null;
  everyUnit: EveryUnit | null;
  /** Every date is counted from here, never from the date before. */
  anchorDate: Day | null;
  everyKm: number | null;
  anchorKm: number | null;
  endsOn: Day | null;
  ruleVersion: number;
};

/** A date to add to `app.occurrence`. */
export type PlannedDate = {
  ruleVersion: number;
  seq: number;
  dueOn: Day | null;
  dueKm: number | null;
  needsDate: boolean;
};

/** A date that exists already. */
export type StoredDate = PlannedDate & {
  movedTo: Day | null;
  guessOn: Day | null;
  settledOn: Day | null;
  status: "open" | "done" | "skipped" | "replaced";
};

export type Refusal = {
  ok: false;
  path: "odometerKm" | "newDueOn" | "settledOn";
  code: Extract<FieldCode, "odometer_required" | "date_in_past" | "date_in_future">;
};

const planAhead = 60;
const mostAtOnce = 100;
const longestBack = 366;

const everyOf = (rule: Rule): Every | null =>
  rule.everyN !== null && rule.everyUnit !== null ? { n: rule.everyN, unit: rule.everyUnit } : null;

/** The date with the number `seq`, or null when the rule has ended before it. */
export function dateAt(rule: Rule, seq: number): PlannedDate | null {
  const every = everyOf(rule);
  if (seq > 0 && (rule.mode === "once" || rule.mode === "from_document")) return null;
  let dueOn = rule.anchorDate;
  if (dueOn !== null && seq > 0) dueOn = every && addInterval(dueOn, every, seq);
  if (dueOn !== null && (dueOn > lastDay || (rule.endsOn !== null && dueOn > rule.endsOn))) return null;
  const dueKm =
    rule.everyKm === null ? null : Math.min((rule.anchorKm ?? 0) + seq * rule.everyKm, limits.odometerKm);
  if (dueOn === null && dueKm === null) return null;
  return { ruleVersion: rule.ruleVersion, seq, dueOn, dueKm, needsDate: false };
}

/**
 * The dates to add now. `dates` are all dates of this schedule, in any order.
 * - `fixed`: the next 60 days, and always at least one open date from today on. No date is left out,
 *   however long the worker slept. One run adds 100 at most, and the next run goes on.
 * - Every other mode: one open date at most.
 *
 * The first plan of a rule starts at `from`, which is today. To add a bill that is late already, give its day.
 * It goes back 366 days at most, so that a mistyped year does not make a thousand open bills.
 *
 * A copied schedule has no closed dates, so nothing here knows what was paid in the original.
 */
export function plan(
  rule: Rule,
  dates: readonly StoredDate[],
  today: Day,
  { from = today }: { from?: Day } = {},
): PlannedDate[] {
  const alive = dates.filter((date) => date.status !== "replaced");
  const ownSeqs = dates.filter((date) => date.ruleVersion === rule.ruleVersion).map((date) => date.seq);
  if (rule.mode === "fixed") return planFixed(rule, alive, ownSeqs, today, from);

  // `settle` gives the date after a closed one, so here only the first date of a rule is missing.
  if (alive.some((date) => date.status === "open") || ownSeqs.length > 0) return [];
  if (rule.mode === "once" || rule.mode === "from_document") {
    const date = dateAt(rule, 0);
    const latest = latestOf(alive.map((closed) => closed.dueOn));
    if (!date?.dueOn || latest === null || date.dueOn > latest) return date ? [date] : [];
    return rule.mode === "once" ? [] : [withoutDate(rule)];
  }
  const every = everyOf(rule);
  // Work that was done early or late counts from that day.
  const latest = latestOf(alive.map((closed) => closed.settledOn ?? closed.dueOn));
  let seq = 1;
  if (every && rule.anchorDate !== null && latest !== null)
    seq = Math.max(seq, intervalsUntil(rule.anchorDate, every, addDays(latest, 1)));
  const date = dateAt(rule, seq);
  // The kilometres count from the last service, however many days we had to pass.
  return date ? [{ ...date, dueKm: dateAt(rule, 1)?.dueKm ?? date.dueKm }] : [];
}

function planFixed(rule: Rule, alive: StoredDate[], ownSeqs: number[], today: Day, from: Day): PlannedDate[] {
  const every = everyOf(rule);
  if (!every || rule.anchorDate === null) return [];
  const latest = latestOf(alive.map((date) => date.dueOn));
  const earliest = addDays(today, -longestBack);
  const start = from < earliest ? earliest : from;
  const first = Math.max(
    ownSeqs.length > 0 ? Math.max(...ownSeqs) + 1 : intervalsUntil(rule.anchorDate, every, start),
    latest === null ? 0 : intervalsUntil(rule.anchorDate, every, addDays(latest, 1)),
  );
  let hasNext = alive.some((date) => date.status === "open" && date.dueOn !== null && date.dueOn >= today);
  const until = addDays(today, planAhead);
  const added: PlannedDate[] = [];
  for (let seq = first; added.length < mostAtOnce; seq++) {
    const date = dateAt(rule, seq);
    if (!date?.dueOn || (hasNext && date.dueOn > until)) break;
    added.push(date);
    if (date.dueOn >= today) hasNext = true;
  }
  return added;
}

const latestOf = (days: (Day | null)[]): Day | null =>
  days.reduce((latest, day) => (day !== null && (latest === null || day > latest) ? day : latest), null);

const withoutDate = (rule: Rule): PlannedDate => ({
  ruleVersion: rule.ruleVersion,
  seq: 0,
  dueOn: null,
  dueKm: null,
  needsDate: true,
});

export type How =
  | {
      type: "done";
      today: Day;
      settledOn: Day;
      odometerKm?: number | undefined;
      /** `from_document`: the date on the new paper. */
      newDueOn?: Day | undefined;
      /** `estimated`: the days of all purchases that we know. */
      purchases?: readonly Day[] | undefined;
    }
  | { type: "skip"; today: Day; odometerKm?: number | undefined; newDueOn?: Day | undefined };

/**
 * What "done" and "skip" do to the schedule. Save `rule`, add `next` when there is one, and then run `plan`,
 * which adds what a `fixed` rule still needs.
 */
export function settle(
  rule: Rule,
  date: PlannedDate,
  how: How,
): { ok: true; rule: Rule; next: PlannedDate | null } | Refusal {
  // A mistyped year would move the next date out of sight.
  if (how.type === "done" && how.settledOn > how.today)
    return { ok: false, path: "settledOn", code: "date_in_future" };
  const ruleVersion = rule.ruleVersion + 1;
  switch (rule.mode) {
    case "once":
    case "fixed":
      return { ok: true, rule, next: null };

    case "from_completion": {
      if (how.type === "skip") {
        const after = skipWork({ ...rule, ruleVersion }, date, how);
        return { ok: true, rule: after, next: dateAt(after, 1) };
      }
      if (rule.everyKm !== null && how.odometerKm === undefined)
        return { ok: false, path: "odometerKm", code: "odometer_required" };
      const anchorKm = rule.everyKm === null ? rule.anchorKm : (how.odometerKm ?? null);
      const after = { ...rule, ruleVersion, anchorDate: how.settledOn, anchorKm };
      return { ok: true, rule: after, next: dateAt(after, 1) };
    }

    case "from_document": {
      if (how.newDueOn === undefined) {
        const after = { ...rule, ruleVersion };
        return { ok: true, rule: after, next: withoutDate(after) };
      }
      const settledOn = how.type === "done" ? how.settledOn : how.today;
      const old = date.dueOn ?? rule.anchorDate;
      if (how.newDueOn <= settledOn || (old !== null && how.newDueOn <= old))
        return { ok: false, path: "newDueOn", code: "date_in_past" };
      const after = { ...rule, ruleVersion, anchorDate: how.newDueOn };
      return { ok: true, rule: after, next: dateAt(after, 0) };
    }

    case "estimated": {
      const purchases =
        how.type === "done"
          ? [...(how.purchases ?? []), how.settledOn].filter((day) => day <= how.today)
          : [];
      const anchorDate = how.type === "done" ? latestOf(purchases) : how.today;
      const after = { ...rule, ruleVersion, anchorDate, everyN: usualGap(purchases) ?? rule.everyN };
      return { ok: true, rule: after, next: dateAt(after, 1) };
    }
  }
}

/**
 * Counts from the date that was due. The new anchor is such that the next date is the first one after today,
 * and the next kilometres are the first ones after those on the clock. The two never pull each other along.
 */
function skipWork(rule: Rule, date: PlannedDate, how: { today: Day; odometerKm?: number | undefined }): Rule {
  const every = everyOf(rule);
  let anchorDate = rule.anchorDate;
  if (every) {
    const due = date.dueOn ?? how.today;
    const tomorrow = addDays(how.today, 1);
    let passed = Math.max(0, intervalsUntil(due, every, tomorrow) - 1);
    // A short month can cut the anchor, and then one more interval is needed.
    while (addInterval(addInterval(due, every, passed), every) < tomorrow) passed++;
    anchorDate = addInterval(due, every, passed);
  }
  let anchorKm = rule.anchorKm;
  if (rule.everyKm !== null) {
    const due = date.dueKm ?? anchorKm ?? 0;
    const passed = Math.max(0, Math.floor(((how.odometerKm ?? 0) - due) / rule.everyKm));
    anchorKm = due + passed * rule.everyKm;
  }
  return { ...rule, anchorDate, anchorKm };
}

/**
 * Takes back "done" or "skip". `before` is the schedule as it was. Give the closed date the values in
 * `reopened`, and when `replaceNext` is true, the date that followed becomes `replaced`. Like every undo, it
 * is only for a schedule that nobody changed since.
 */
export function undo(
  now: Rule,
  before: Pick<Rule, "anchorDate" | "anchorKm" | "everyN">,
): { rule: Rule; reopened: { ruleVersion?: number; seq?: number }; replaceNext: boolean } {
  if (now.mode === "once" || now.mode === "fixed") return { rule: now, reopened: {}, replaceNext: false };
  const { anchorDate, anchorKm } = before;
  const everyN = now.mode === "estimated" ? before.everyN : now.everyN;
  const rule = { ...now, anchorDate, anchorKm, everyN, ruleVersion: now.ruleVersion + 1 };
  return { rule, reopened: { ruleVersion: rule.ruleVersion, seq: 0 }, replaceNext: true };
}

/** Fills in the date of a paper that was still missing. `dates` are all dates of the schedule. */
export function giveDate(
  rule: Rule,
  date: PlannedDate,
  dueOn: Day,
  dates: readonly StoredDate[],
): { ok: true; rule: Rule; date: PlannedDate } | Refusal {
  const closed = dates.filter((each) => each.status === "done" || each.status === "skipped");
  const latest = latestOf(closed.flatMap((each) => [each.dueOn, each.settledOn]));
  if (latest !== null && dueOn <= latest) return { ok: false, path: "newDueOn", code: "date_in_past" };
  return { ok: true, rule: { ...rule, anchorDate: dueOn }, date: { ...date, dueOn, needsDate: false } };
}

/**
 * Changes the rule. The dates in `replace` become `replaced`, and then `plan` adds the new ones.
 * Closed dates, late ones and the one of today stay, because somebody has to deal with them.
 * So does one that `begun` names, such as a bill that is paid in part, and an open bill that is older
 * than one of those, because `plan` only adds dates after them. An estimate never stays for its day alone.
 *
 * `once` and `from_document` have a single day, so a new day is for the same bill. Give the date in `move`
 * what stands in `to`. A second date would ask for the same money again.
 *
 * The mode cannot change: a bill can have several late dates, and the other modes have one open date.
 */
export function changeRule<Stored extends StoredDate>(
  before: Rule,
  changes: Partial<Omit<Rule, "ruleVersion" | "mode">>,
  dates: readonly Stored[],
  today: Day,
  begun: (date: Stored) => boolean = () => false,
): { rule: Rule; replace: Stored[]; move: { date: Stored; to: PlannedDate } | null } {
  const rule = { ...before, ...changes, ruleVersion: before.ruleVersion + 1 };
  if (rule.mode === "once" || rule.mode === "from_document") {
    const date = dates.find((each) => each.status === "open");
    if (!date) return { rule, replace: [], move: null };
    const others = dates.filter((each) => each !== date);
    // `plan` knows when a paper still waits for its day.
    const to = rule.mode === "once" ? dateAt(rule, 0) : plan(rule, others, today)[0];
    return { rule, replace: [], move: to ? { date, to } : null };
  }
  const reached = (day: Day | null) => day !== null && day <= today;
  const future = dates.filter(
    (date) =>
      date.status === "open" &&
      !begun(date) &&
      // An estimate is no promise to anybody, so a corrected purchase moves it also after its day.
      (rule.mode === "estimated" ||
        (!reached(date.dueOn) && !reached(date.movedTo) && !reached(date.guessOn))),
  );
  const staying = dates.filter((date) => date.status !== "replaced" && !future.includes(date));
  const latest = rule.mode === "fixed" ? latestOf(staying.map((date) => date.dueOn)) : null;
  return {
    rule,
    replace: future.filter((date) => latest === null || date.dueOn === null || date.dueOn > latest),
    move: null,
  };
}

/**
 * The days of a `fixed` rule in a period, for a calendar. The other modes depend on what people do.
 * The period is limited, because a rule of one day has a day for each of them.
 */
export function fixedDays(rule: Rule, from: Day, to: Day): Day[] {
  if (daysBetween(from, to) > limits.periodDays) throw new RangeError("a period that is too long");
  const every = everyOf(rule);
  if (rule.mode !== "fixed" || !every || rule.anchorDate === null) return [];
  const days: Day[] = [];
  for (let seq = intervalsUntil(rule.anchorDate, every, from); ; seq++) {
    const day = dateAt(rule, seq)?.dueOn;
    if (!day || day > to) return days;
    days.push(day);
  }
}
