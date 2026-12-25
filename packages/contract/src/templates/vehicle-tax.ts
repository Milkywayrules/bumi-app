// What differs between provinces for the yearly vehicle tax. A province that is not here has no known
// rule: the person reads the date from the tax sheet, and we promise nothing about paying early.
import { addDays, addInterval, intervalsUntil } from "../dates/index.ts";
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

/**
 * The interest on tax that is paid late: 1% for each month that began, for 24 months at most. It holds for the
 * tax and for the part of the city or regency ("opsen"). The fine on the accident insurance comes on top.
 * That a month counts in full once it began, and that the "opsen" follows, stands in articles 12 and 39 of
 * https://peraturan.bpk.go.id/Download/372890/Pergub%20DIY%20Nomor%2083%20Tahun%202024.pdf
 */
export const lateTaxRule = {
  percentPerMonth: 1,
  mostMonths: 24,
  /** Older tax can fall under the older rules of its province. */
  validFrom: "2025-01-05",
  source: {
    title: "PP 35/2023",
    url: "https://jdih.kemenkeu.go.id/download/06195e1e-c66b-4254-b3b0-877cfa443aa3/35TAHUN2023PP.pdf",
    checkedOn: "2026-12-25",
  },
} as const satisfies { percentPerMonth: number; mostMonths: number; validFrom: Day; source: Source };

/** How many months of interest somebody pays on this day. */
export const lateTaxMonths = (dueOn: Day, paidOn: Day): number =>
  Math.min(intervalsUntil(dueOn, { n: 1, unit: "month" }, paidOn), lateTaxRule.mostMonths);

export const lateTaxInterest = (taxIdr: number, months: number): number =>
  Math.round((taxIdr * months * lateTaxRule.percentPerMonth) / 100);

/** The newest entry that holds on this day. */
export const inForce = <Entry extends { validFrom: Day | null }>(
  entries: readonly Entry[],
  day: Day,
): Entry | undefined =>
  entries
    .filter((entry) => entry.validFrom === null || entry.validFrom <= day)
    .toSorted((a, b) => ((a.validFrom ?? "") < (b.validFrom ?? "") ? 1 : -1))[0];
