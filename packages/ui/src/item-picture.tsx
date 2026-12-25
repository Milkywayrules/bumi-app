import type { iconPacks } from "@app/contract";
import { createContext, type ReactNode, use } from "react";
import type { ItemName } from "./items.ts";

/** The person chooses a pack, and 3D is the first. Both have a picture for every name. */
export type PicturePack = (typeof iconPacks)[number];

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

/** The address of a picture in the pack of the person. */
export function usePicture(item: ItemName, size: "small" | "large"): string {
  const pack = use(Pack);
  const light = pack === "3d" && size === "small" ? "-small" : "";
  return files[`./items/${pack}/${item}${light}.webp`]!;
}

/** Only decoration, because the name of the thing always stands next to it. */
export function ItemPicture({ item, size = "small", className = "" }: Props) {
  const pack = use(Pack);
  const source = usePicture(item, size);
  const pixels = size === "large" ? 640 : 240;
  return (
    <img
      src={source}
      alt=""
      width={pixels}
      height={pixels}
      decoding="async"
      draggable={false}
      className={`pointer-events-none block aspect-square h-auto w-full object-contain ${pack === "sticker" ? "p-[7%]" : ""} ${className}`}
    />
  );
}
