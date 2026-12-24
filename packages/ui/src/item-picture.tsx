import type { iconPacks, Thing } from "@app/contract";
import { createContext, type ReactNode, use } from "react";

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

/** The person chooses a pack, and 3D is the first. Both have a picture for every name. */
export type PicturePack = (typeof iconPacks)[number];

// The start of the template decides, so "water-bandung" and one that we don't know yet find "water".
const ofTemplate: [start: string, item: ItemName][] = [
  ["electricity", "electricity"],
  ["water", "water"],
  ["internet", "router"],
  ["ipl", "gatehouse"],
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

const files = import.meta.glob<string>("./items/*/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
});
const Pack = createContext<PicturePack>("3d");

/** Stands once around the app, with the choice of the person. */
export function PicturePackProvider({ pack, children }: { pack: PicturePack; children: ReactNode }) {
  return <Pack value={pack}>{children}</Pack>;
}

type Props = {
  item: ItemName;
  /** `large` is for a scene. A list and a card load the light file. */
  size?: "small" | "large";
  className?: string;
};

/** Only decoration, because the name of the thing always stands next to it. */
export function ItemPicture({ item, size = "small", className = "" }: Props) {
  const pack = use(Pack);
  const light = pack === "3d" && size === "small" ? "-small" : "";
  const pixels = size === "large" ? 640 : 240;
  return (
    <img
      src={files[`./items/${pack}/${item}${light}.webp`]}
      alt=""
      width={pixels}
      height={pixels}
      decoding="async"
      draggable={false}
      className={`pointer-events-none block aspect-square h-auto w-full object-contain ${pack === "sticker" ? "p-[7%]" : ""} ${className}`}
    />
  );
}
