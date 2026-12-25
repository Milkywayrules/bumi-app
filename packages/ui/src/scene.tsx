import type { ReactNode } from "react";
import { ItemPicture } from "./item-picture.tsx";
import type { ItemName } from "./items.ts";
import { CardLink, type Opens } from "./open-link.tsx";

type Props = {
  item: ItemName;
  /** The heading of the page, such as an `h1`. */
  title: ReactNode;
  detail: string;
  /** Where the scene leads, when its buttons leave no room for this one. Then the whole scene can be pressed. */
  more?: (Opens & { label: string }) | undefined;
  /** Buttons with the look `scene`, and `scene-quiet` for the second one. */
  actions: ReactNode;
};

/** The one thing to do now. A page has at most one, at the top. */
export function Scene({ item, title, detail, more, actions }: Props) {
  return (
    <section
      data-item={item}
      className="relative grid items-center overflow-hidden has-[.covers-card:focus-visible]:overflow-visible rounded-scene bg-scene px-3.5 pb-3.5 text-center text-on-tint md:grid-cols-[1fr_0.85fr] md:py-2 md:ps-10 md:pe-2 md:text-start"
    >
      {/* The picture grows with the height of the phone, so that more of what follows the scene can be seen.
          Every drawing has empty room above and below it, and the margins take some of that.
          They are in px, because larger text would make them larger than that room and cut the drawing. */}
      <ItemPicture
        item={item}
        size="large"
        className="mx-auto -mt-[24px] -mb-[8px] max-w-[clamp(11rem,30svh,20rem)] md:order-2 md:my-0 md:max-w-100"
      />
      <div>
        <div className="type-display text-scene wrap-anywhere [&>*]:text-[length:inherit] [&>*]:font-[inherit]">
          {title}
        </div>
        {/* A little wider than the buttons, or a usual sentence with its link just misses one line at 360 px.
            In px, because larger text would push the words past the edge. */}
        <p className="-mx-[8px] mt-2.5 mb-4 font-medium md:mx-0 md:mt-3.5 md:mb-6 md:text-lg">
          <span>{detail}</span>
          {more && (
            <>
              {detail && ". "}
              <CardLink link={more.link} className="rounded-scene font-bold whitespace-nowrap underline">
                {more.label}
              </CardLink>
            </>
          )}
        </p>
        <div className="relative z-1 flex flex-wrap gap-2 *:flex-auto md:*:flex-none">{actions}</div>
      </div>
    </section>
  );
}
