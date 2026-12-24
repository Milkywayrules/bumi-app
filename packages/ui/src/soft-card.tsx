import { ItemPicture } from "./item-picture.tsx";
import type { ItemName } from "./items.ts";
import { CardLink, type Opens } from "./open-link.tsx";

type Props = Opens & { item: ItemName; name: string; detail?: string };

/** A calm card with its thing on a hill: for what is still far away, and for choosing what to add. */
export function SoftCard({ item, name, detail, link }: Props) {
  return (
    <li
      data-item={item}
      className="relative flex list-none flex-col overflow-hidden rounded-scene bg-tint-soft px-4 pt-4 leading-tight has-focus-visible:overflow-visible"
    >
      <CardLink link={link} className="rounded-scene text-lg font-bold wrap-anywhere">
        {name}
      </CardLink>
      {detail && <span>{detail}</span>}
      <span className="pointer-events-none relative isolate -mx-4 mt-auto overflow-hidden rounded-b-scene pt-2 pb-2.5">
        <span className="absolute top-1/2 left-1/2 -z-1 aspect-square w-[150%] -translate-x-1/2 rounded-full bg-tint-hill" />
        <ItemPicture item={item} className="mx-auto max-w-32" />
      </span>
    </li>
  );
}
