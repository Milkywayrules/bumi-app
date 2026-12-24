import { type Day, daysBetween } from "./day.ts";
import { farthestReminder } from "./reminders.ts";
import type { Rule } from "./rules.ts";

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
