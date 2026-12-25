import type { ScheduleMode } from "../dates/index.ts";

/**
 * What the day of a date means, because the words differ: a bill is due, a token probably runs out, and a
 * warranty ends.
 */
export const dayMeans = ({
  mode,
  template,
}: {
  mode: ScheduleMode;
  template: string | null;
}): "due" | "runsOut" | "ends" =>
  mode === "estimated" ? "runsOut" : template === "warranty" ? "ends" : "due";
