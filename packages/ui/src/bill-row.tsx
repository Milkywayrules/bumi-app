import type { ReactNode } from "react";
import { Icon } from "./icon.tsx";
import { ItemPicture } from "./item-picture.tsx";
import type { ItemName } from "./items.ts";
import { CardLink, type Opens } from "./open-link.tsx";
import { type State, Status } from "./status.tsx";

type Props = Opens & {
  item: ItemName;
  name: string;
  detail: string;
  /** Gives the detail its icon and color, for what must stand out. */
  state?: State | undefined;
  /** Already written as money. A thing without a price has none. */
  amount?: string;
  /** Says that nobody else sees this one. */
  onlyMe?: string | undefined;
  /** One wide button at most. */
  action?: ReactNode;
};

/** One line in the list of bills. With a very long name the amount moves below it. */
export function BillRow({ item, name, detail, state, amount, onlyMe, action, link }: Props) {
  return (
    <li
      data-item={item}
      className="relative flex list-none flex-wrap items-center gap-x-3.5 gap-y-2 rounded-card bg-raised p-2.5"
    >
      <span className="w-14 shrink-0 rounded-control bg-tint p-0.5">
        <ItemPicture item={item} />
      </span>
      <span className="grid flex-[1_1_5.5rem] leading-snug">
        <CardLink link={link} className="rounded-card text-lg font-bold wrap-anywhere">
          {name}
        </CardLink>
        {state ? <Status state={state}>{detail}</Status> : <span className="text-ink-quiet">{detail}</span>}
        {onlyMe && (
          <span className="inline-flex items-center gap-1.5 text-ink-quiet">
            <Icon name="lock" className="size-[1.1em]" />
            {onlyMe}
          </span>
        )}
      </span>
      {amount && <strong className="type-figure ms-auto pe-1.5 text-lg">{amount}</strong>}
      {action && <span className="relative z-1 flex basis-full">{action}</span>}
    </li>
  );
}
