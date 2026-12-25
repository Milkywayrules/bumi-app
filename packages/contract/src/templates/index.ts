import { addDays, addInterval } from "../dates/index.ts";
import type { Day } from "../dates/index.ts";
import { templates } from "./bills.ts";
import type { Template, TemplateId } from "./bills.ts";
import { inForce } from "./vehicle-tax.ts";

export * from "./bills.ts";
export * from "./holidays.ts";
export * from "./vehicle-tax.ts";

/** The template with this id as it holds on this day. An id from an older version can be unknown. */
export const templateOn = (id: TemplateId | (string & {}), day: Day): Template | undefined =>
  inForce<Template>(
    templates.filter((template) => template.id === id),
    day,
  );

/** The first due day from `from` on, for a template that knows its day of the month. */
export function firstDueDay(template: Pick<Template, "dueDay">, from: Day): Day | null {
  if (template.dueDay === null) return null;
  const inThisMonth = addDays(`${from.slice(0, 7)}-01`, template.dueDay - 1);
  return inThisMonth >= from ? inThisMonth : addInterval(inThisMonth, { n: 1, unit: "month" });
}

/** The day when the consequence starts for somebody who has not paid. */
export function consequenceDay(template: Pick<Template, "consequence">, dueOn: Day): Day | null {
  if (!template.consequence) return null;
  if (template.consequence.when === "next_day") return addDays(dueOn, 1);
  return addInterval(`${dueOn.slice(0, 7)}-01`, { n: 1, unit: "month" });
}
export * from "./day-means.ts";
