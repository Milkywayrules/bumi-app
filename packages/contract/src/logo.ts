import { addDays, type Day, daysBetween } from "./dates/index.ts";

// Without zod, because the page needs these lists and not the schemas. The drawings are in packages/ui,
// and each list is in the order in which a person sees it. A name here never changes and never goes away,
// because somebody has chosen it.
export const logoColorNames = ["forest", "sky", "hibiscus", "grape", "night", "terracotta"] as const;
export const logoFaceNames = ["happy", "calm", "wink", "joy", "love", "cool", "cheeky", "asleep"] as const;
export const logoRoofNames = [
  "sunda",
  "up",
  "joglo",
  "gadang",
  "honai",
  "bolon",
  "limas",
  "betawi",
  "bali",
  "tongkonan",
  "banjar",
  "lamin",
  "sumba",
  "baileo",
] as const;
export const logoStyles = ["flat", "3d"] as const;
export const logoExtraNames = ["ketupat", "tree", "fireworks", "lantern", "flag", "flower"] as const;

export type LogoColor = (typeof logoColorNames)[number];
export type LogoFace = (typeof logoFaceNames)[number];
export type LogoRoof = (typeof logoRoofNames)[number];
export type LogoExtra = (typeof logoExtraNames)[number];

/** What a person chose. In 3D only the color counts. */
export type LogoLook = {
  color: LogoColor;
  face: LogoFace;
  roof: LogoRoof;
  style: (typeof logoStyles)[number];
};

/** Outside the app the logo always looks like this. */
export const officialLogo: LogoLook = { color: "forest", face: "happy", roof: "sunda", style: "flat" };

type Days = { from: Day; until: Day };

// Every year on the same days.
const yearly: [LogoExtra, from: string, until: string][] = [
  ["flag", "08-10", "08-18"],
  ["tree", "12-18", "12-26"],
  ["fireworks", "12-30", "12-31"],
  ["fireworks", "01-01", "01-02"],
];
// These follow the moon. The days come from the same decree as templates/holidays.ts, so they grow with it.
const byDecree: [LogoExtra, Days][] = [
  ["lantern", { from: "2027-01-31", until: "2027-02-20" }], // Imlek on 6 February, until Cap Go Meh
  ["ketupat", { from: "2027-03-06", until: "2027-03-17" }], // Idulfitri on 10 and 11 March
];
// The Balinese calendar repeats after 210 days, from Galungan until Kuningan.
const galungan = { day: "2025-11-19", every: 210, before: 3, after: 10 };

/** The extras that fit this day, each with its last day. After it, the logo is again what the person chose. */
export function logoExtrasOn(day: Day): { extra: LogoExtra; until: Day }[] {
  const year = day.slice(0, 4);
  const found = yearly
    .map(([extra, from, until]) => ({ extra, from: `${year}-${from}`, until: `${year}-${until}` }))
    .concat(byDecree.map(([extra, days]) => ({ extra, ...days })))
    .filter(({ from, until }) => from <= day && day <= until)
    // It starts in one year and ends in the next.
    .map(({ extra, until }) => ({
      extra,
      until: until.endsWith("-12-31") ? addDays(until, 2) : until,
    }));
  const since = daysBetween(galungan.day, day) + galungan.before;
  const into = ((since % galungan.every) + galungan.every) % galungan.every;
  const left = galungan.before + galungan.after - into;
  if (left >= 0) found.push({ extra: "flower", until: addDays(day, left) });
  return found;
}
