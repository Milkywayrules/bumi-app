import type { Calendar } from "../dates/index.ts";

/** The decree of the three ministers for each year, copied by hand. A new one comes out every autumn. */
export const holidaySources = [
  {
    year: 2027,
    title: "SKB 3 Menteri 1205/2026, 3/2026, 2/2026",
    url: "https://www.setneg.go.id/baca/index/inilah_skb_3_menteri_libur_nasional_dan_cuti_bersama_2027/",
    checkedOn: "2026-12-24",
  },
] as const;

const holidays = [
  "2027-01-01", // New Year
  "2027-01-05", // Isra Mikraj 1448 H
  "2027-02-06", // Imlek 2578
  "2027-03-08", // Nyepi 1949
  "2027-03-10", // Idulfitri 1448 H
  "2027-03-11", // Idulfitri 1448 H
  "2027-03-26", // Good Friday
  "2027-03-28", // Easter
  "2027-05-01", // Labour Day
  "2027-05-06", // Ascension of Jesus
  "2027-05-17", // Iduladha 1448 H
  "2027-05-20", // Waisak 2571
  "2027-06-01", // Pancasila Day
  "2027-06-06", // Islamic New Year 1449 H
  "2027-08-15", // Maulid Nabi
  "2027-08-17", // Independence Day
  "2027-12-25", // Christmas
  "2027-12-26", // Isra Mikraj 1449 H, the second one of this year
];

const collectiveLeave = [
  "2027-02-05",
  "2027-03-09",
  "2027-03-12",
  "2027-03-15",
  "2027-03-25",
  "2027-05-18",
  "2027-05-19",
  "2027-12-24",
];

// These are on the same day each year, so we know them before the decree of that year.
const eachYear = ["01-01", "05-01", "06-01", "08-17", "12-25"];
/** True also in a year whose decree we don't have. The other holidays of such a year stay unknown. */
export const isYearlyHoliday = (day: string): boolean => eachYear.includes(day.slice(5));

export const calendar: Calendar = {
  years: holidaySources.map((source) => source.year),
  holidays: new Set(holidays),
  collectiveLeave: new Set(collectiveLeave),
  // Private companies decide for themselves, and no rule for bills or taxes that we read names these days.
  leave: "unknown",
};
