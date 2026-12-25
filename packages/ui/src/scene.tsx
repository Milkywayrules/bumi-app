import type { ReactNode } from "react";
import { ItemPicture } from "./item-picture.tsx";
import type { ItemName } from "./items.ts";

type Props = {
  item: ItemName;
  /** The heading of the page, such as an `h1`. */
  title: ReactNode;
  detail: string;
  /** Buttons with the look `scene`, and `scene-quiet` for the second one. */
  actions: ReactNode;
};

/** The one thing to do now. A page has at most one, at the top. */
export function Scene({ item, title, detail, actions }: Props) {
  return (
    <section
      data-item={item}
      className="grid items-center overflow-hidden rounded-scene bg-scene px-3.5 pb-3.5 text-center text-on-tint md:grid-cols-[1fr_0.85fr] md:py-2 md:ps-10 md:pe-2 md:text-start"
    >
      {/* The picture grows with the height of the phone, so that more of what follows the scene can be seen. */}
      <ItemPicture
        item={item}
        size="large"
        className="mx-auto max-w-[clamp(11rem,30svh,20rem)] md:order-2 md:max-w-100"
      />
      <div>
        <div className="type-display text-scene wrap-anywhere [&>*]:text-[length:inherit] [&>*]:font-[inherit]">
          {title}
        </div>
        <p className="mt-2.5 mb-4 font-medium md:mt-3.5 md:mb-6 md:text-lg">{detail}</p>
        <div className="flex flex-wrap gap-2 *:flex-auto md:*:flex-none">{actions}</div>
      </div>
    </section>
  );
}
