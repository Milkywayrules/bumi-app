import type { Thing } from "@app/contract";

// Every name has a picture in both packs, and its own color in tokens.css.
export const itemNames = [
  "water",
  "electricity",
  "gatehouse",
  "router",
  "receipt",
  "scooter",
  "scooter-orange",
  "car",
  "air-conditioner",
  "fridge",
  "washing-machine",
] as const;
export type ItemName = (typeof itemNames)[number];

// The start of the template decides, so "water-bandung" and one that we don't know yet find "water".
const ofTemplate: [start: string, item: ItemName][] = [
  ["electricity", "electricity"],
  ["water", "water"],
  ["internet", "router"],
  ["ipl", "gatehouse"],
  ["property-tax", "receipt"],
  ["helper-pay", "receipt"],
  ["holiday-allowance", "receipt"],
  // No picture of its own yet, and a gatehouse or a fridge would mislead.
  ["gas", "receipt"],
  ["other-appliance", "receipt"],
  ["septic-tank", "water"],
  ["air-conditioner", "air-conditioner"],
  ["fridge", "fridge"],
  ["washing-machine", "washing-machine"],
  ["motorcycle", "scooter"],
  ["car", "car"],
];
const ofKind: Record<Thing["kind"], ItemName> = {
  utility: "receipt",
  vehicle: "scooter",
  appliance: "fridge",
  home: "gatehouse",
  document: "receipt",
  other: "receipt",
};

/** The picture of a thing: from its template, and else from its kind. */
export function itemOf({ template, kind }: Pick<Thing, "template" | "kind">): ItemName {
  const known = ofTemplate.find(([start]) => template === start || template?.startsWith(`${start}-`));
  return known?.[1] ?? ofKind[kind] ?? "receipt";
}
