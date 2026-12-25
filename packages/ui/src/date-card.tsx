import type { ReactNode } from "react";
import { ItemPicture } from "./item-picture.tsx";
import type { ItemName } from "./items.ts";
import { CardLink, type Opens } from "./open-link.tsx";

type Props = Opens & {
  item: ItemName;
  name: string;
  /** The day of the month, or what is left, such as 290. */
  number: number;
  /** What the number counts: the month, or "km lagi". */
  unit: string;
};

/** What comes next. The number is huge, because the date is the news. */
export function DateCard({ item, name, number, unit, link }: Props) {
  return (
    <li data-item={item} className="flex shrink-0 list-none snap-start items-end">
      <span aria-hidden="true" className="type-outline ps-0.5 pe-3 text-[8.75rem] select-none">
        {number}
      </span>
      <span className="relative flex min-h-43 w-31 self-stretch flex-col items-center justify-between rounded-control bg-poster px-2 py-2.5 text-center leading-tight text-on-tint">
        <span className="text-sm font-semibold">
          <span className="sr-only">{number} </span>
          {unit}
        </span>
        <ItemPicture item={item} />
        <CardLink link={link} className="rounded-control type-display text-lg wrap-anywhere">
          {name}
        </CardLink>
      </span>
    </li>
  );
}

/** The row of date cards. It slides sideways, by touch and with the arrow keys of its links. */
export function DateShelf({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul
      aria-label={label}
      className="-mx-4 flex snap-x scroll-px-4 list-none gap-4 overflow-x-auto overflow-y-hidden px-4 py-1.5 [scrollbar-width:none]"
    >
      {children}
    </ul>
  );
}
