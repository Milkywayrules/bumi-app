import type { ItemName } from "./items.ts";

type Props = {
  title: string;
  /** Already written as money. */
  total: string;
  /** The largest first. Put what is left into one part without an item, so that at most seven remain. */
  parts: readonly { key: string; name: string; share: number; item?: ItemName }[];
};

/** What the home needs to set aside, and what it is for. The bar only repeats the names below it. */
export function MoneyPanel({ title, total, parts }: Props) {
  return (
    <section className="@container rounded-scene bg-panel p-5 text-on-tint">
      <h2 className="font-medium">{title}</h2>
      <p className="type-display type-figure mt-1 mb-4 text-[min(3rem,13cqi)] leading-tight">{total}</p>
      <div aria-hidden="true" className="flex h-5.5 gap-1">
        {parts.map(({ key, share, item }) => (
          <span
            key={key}
            data-item={item}
            style={{ flexGrow: share }}
            className={`min-w-2 basis-0 rounded-md ${item ? "bg-tint-glow" : "bg-rest-on-panel"}`}
          />
        ))}
      </div>
      <ul className="mt-3 flex list-none flex-wrap gap-x-3.5 gap-y-1">
        {parts.map(({ key, name, item }) => (
          <li key={key} data-item={item} className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className={`size-2.5 shrink-0 rounded-[3px] ${item ? "bg-tint-glow" : "bg-rest-on-panel"}`}
            />
            {name}
          </li>
        ))}
      </ul>
    </section>
  );
}
