import { type Day, doubtAbout, type Doubt, type ScheduleRule, type Template } from "@app/contract";
import { useState } from "react";
import { useAmounts } from "./amount-field.tsx";

type Typed = { day: Day; km: string; everyN: string; everyKm: string };
type How<Name extends string> = {
  names: readonly Name[];
  today: Day;
  templateOf: (name: Name) => Template;
  titleOf: (name: Name) => string;
  /** The day that the rule counts from, when it is not the one that somebody typed. */
  anchorOf?: (name: Name, day: Day) => Day;
};

/** What somebody types about the reminders of one thing, and what the server gets of it. */
export function useRules<Name extends string>({ names, today, templateOf, titleOf, anchorOf }: How<Name>) {
  const { readWhole: read, write } = useAmounts();
  // The same ids again after a lost answer.
  const [ids] = useState(() => Object.fromEntries(names.map((name) => [name, crypto.randomUUID()])));
  const [typed, setTyped] = useState(
    () =>
      Object.fromEntries(
        names.map((name) => {
          const { everyN, everyKm } = templateOf(name);
          return [name, { day: "", km: "", everyN: write(everyN), everyKm: write(everyKm) }];
        }),
      ) as Record<Name, Typed>,
  );
  const [tried, setTried] = useState(false);
  const [doubted, setDoubted] = useState<string | null>(null);

  const doubtOf = (name: Name): Doubt | null => {
    const { day } = typed[name];
    return day ? doubtAbout({ mode: templateOf(name).mode, anchorDate: day }, today) : null;
  };
  // What somebody confirmed is confirmed for these days only.
  const daysOf = (chosen: readonly Name[]) => chosen.map((name) => typed[name].day).join(" ");
  const isWhole = (name: Name) => {
    const { day, km, everyN, everyKm } = typed[name];
    if (day === "") return false;
    // These count from the last time, and people say how often.
    const { mode } = templateOf(name);
    if (mode === "estimated") return read(everyN) !== null;
    return (
      mode !== "from_completion" || (read(everyN) !== null && (read(km) === null || read(everyKm) !== null))
    );
  };
  const ruleOf = (name: Name): ScheduleRule => {
    const { day, km, everyN, everyKm } = typed[name];
    const { mode, ...template } = templateOf(name);
    const every = { everyN: template.everyN, everyUnit: template.everyUnit };
    switch (mode) {
      case "from_completion": {
        const anchorKm = read(km);
        return {
          mode,
          anchorDate: day,
          everyN: read(everyN),
          everyUnit: "month",
          // Without a start there is nothing to count the kilometres from.
          ...(anchorKm === null ? { anchorKm: null, everyKm: null } : { anchorKm, everyKm: read(everyKm) }),
        };
      }
      case "estimated":
        return { mode, anchorDate: day, everyN: read(everyN)!, everyUnit: "day" };
      case "once":
        return { mode, anchorDate: day };
      case "from_document":
        return { mode, anchorDate: day, ...every };
      case "fixed":
        return { mode, anchorDate: anchorOf?.(name, day) ?? day, ...every, endsOn: null };
    }
  };

  return {
    typed,
    tried,
    today,
    change: (name: Name, values: Partial<Typed>) =>
      setTyped((before) => ({ ...before, [name]: { ...before[name], ...values } })),
    /** Whether these can be saved. The first time with a strange day, the page asks again. */
    canSave: (chosen: readonly Name[]) => {
      setTried(true);
      if (!chosen.every(isWhole)) return false;
      if (!chosen.some(doubtOf) || doubted === daysOf(chosen)) return true;
      setDoubted(daysOf(chosen));
      return false;
    },
    doubtOf: (name: Name, chosen: readonly Name[]) => (doubted === daysOf(chosen) ? doubtOf(name) : null),
    scheduleOf: (name: Name) => ({
      clientId: ids[name]!,
      template: templateOf(name).id,
      title: titleOf(name),
      rule: ruleOf(name),
      remindDays: [...templateOf(name).remindDays],
      thenWeekly: templateOf(name).thenWeekly,
    }),
  };
}
export type Rules<Name extends string> = ReturnType<typeof useRules<Name>>;
