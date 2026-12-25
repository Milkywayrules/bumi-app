import { type Day, type TemplateId, templateOn } from "@app/contract";

// Apart from the page that shows them, because the routes need only the names.

// Nearly every home has the first ones, so they get a picture.
export const common = ["electricity", "water", "internet", "ipl"] as const;
export const more = [
  "bpjs-kesehatan",
  "piped-gas",
  "school-fees",
  "helper-pay",
  "holiday-allowance",
  "property-tax",
  "rent",
  "insurance",
  "driving-licence",
  "other",
] as const;
/** What asks for a day and an amount, and no more. */
export const billNames = [...common, ...more] as const;
export type BillName = (typeof billNames)[number];

/** Companies whose rule we know. The last answer is always "another one", and it is chosen first. */
export const variants = {
  water: ["water-bandung", "water-aetra-tangerang", "water"],
  internet: ["internet-indihome-10", "internet-indihome-20", "internet"],
} as const satisfies Partial<Record<BillName, readonly TemplateId[]>>;
export type Variant = (typeof variants)[keyof typeof variants][number];

export const templateOf = (name: Exclude<BillName, "other"> | Variant, day: Day) => templateOn(name, day)!;

/** They ask for more than a date, so each has a longer form. */
export const vehicles = ["motorcycle", "car"] as const;
export type VehicleName = (typeof vehicles)[number];

/** Nobody knows when these run out, so they count from one purchase to the next. */
export const purchases = ["electricity-token", "gas-cylinder"] as const;
export const pictured = ["air-conditioner", "fridge"] as const;
export const appliances = [
  "washing-machine",
  "water-filter",
  "water-heater",
  "water-tank",
  "water-pump",
  "gas-hose",
  "septic-tank",
  "other-appliance",
] as const;
export const homeThings = [...purchases, ...pictured, ...appliances] as const;
export type HomeThing = (typeof homeThings)[number];
export const isPurchase = (what: HomeThing): what is (typeof purchases)[number] =>
  purchases.some((one) => one === what);
