// What differs between provinces for the yearly vehicle tax. A province that is not here has no known
// rule: the person reads the date from the tax sheet, and we promise nothing about paying early.
import { addDays, addInterval } from "../dates/index.ts";
import type { Day, OnClosedDay } from "../dates/index.ts";
import type { Source } from "./bills.ts";

export type ProvinceRule = {
  /** ISO 3166-2, such as ID-JB. */
  province: string;
  /** How many months before the end of the tax period one can pay. */
  payMonthsAhead: number;
  /** How many days before the end of the tax period it is due. */
  dueDaysBefore: number;
  onClosedDay: OnClosedDay;
  validFrom: Day | null;
  source: Source;
};

export const provinceRules: readonly ProvinceRule[] = [
  {
    province: "ID-JB", // West Java
    payMonthsAhead: 6,
    dueDaysBefore: 0,
    onClosedDay: "later",
    validFrom: null,
    source: {
      title: "Pergub Jawa Barat 3/2025, pasal 8 dan 14",
      url: "https://jdih.jabarprov.go.id/page/eksekusi_download/32/2025pg00320003.pdf",
      checkedOn: "2026-12-24",
    },
  },
  {
    province: "ID-KB", // West Kalimantan
    payMonthsAhead: 3,
    dueDaysBefore: 1,
    onClosedDay: "later",
    validFrom: "2024-12-13",
    source: {
      title: "Pergub Kalimantan Barat 41/2024, pasal 13",
      url: "https://pasal.id/peraturan/pergub/pergub-prov-kalimantan-barat-41-2024",
      checkedOn: "2026-12-24",
    },
  },
];

const ruleFor = (province: string | null, day: Day) =>
  inForce(
    provinceRules.filter((each) => each.province === province),
    day,
  );

/** What we know about a due day that is saved already: from when one can pay, and what a closed day does. */
export function aboutTaxDay(
  dueOn: Day,
  province: string | null,
): { payFrom: Day | null; onClosedDay: OnClosedDay | null } {
  const { payFrom, onClosedDay } = vehicleTaxDates(
    addDays(dueOn, ruleFor(province, dueOn)?.dueDaysBefore ?? 0),
    province,
  );
  return { payFrom, onClosedDay };
}

/** The dates of one tax period. `payFrom` and `onClosedDay` are null where we know no rule. */
export function vehicleTaxDates(
  periodEnd: Day,
  province: string | null,
): { dueOn: Day; payFrom: Day | null; onClosedDay: OnClosedDay | null } {
  const rule = ruleFor(province, periodEnd);
  if (!rule) return { dueOn: periodEnd, payFrom: null, onClosedDay: null };
  return {
    dueOn: addDays(periodEnd, -rule.dueDaysBefore),
    payFrom: addInterval(periodEnd, { n: -rule.payMonthsAhead, unit: "month" }),
    onClosedDay: rule.onClosedDay,
  };
}

/** The newest entry that holds on this day. */
export const inForce = <Entry extends { validFrom: Day | null }>(
  entries: readonly Entry[],
  day: Day,
): Entry | undefined =>
  entries
    .filter((entry) => entry.validFrom === null || entry.validFrom <= day)
    .toSorted((a, b) => ((a.validFrom ?? "") < (b.validFrom ?? "") ? 1 : -1))[0];
