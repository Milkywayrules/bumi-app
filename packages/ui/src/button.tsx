import { Button as Base } from "@base-ui/react/button";
import { useRender } from "@base-ui/react/use-render";
import type { ComponentProps, ReactNode } from "react";
import { Icon, type IconName } from "./icon.tsx";
import type { Opens } from "./open-link.tsx";

const looks = {
  main: "bg-action text-on-action hover:bg-action-hover",
  quiet: "border border-line text-ink hover:bg-sunken",
  // These two stand on a tint, which is the same in light and dark.
  scene: "bg-scene-action text-on-scene-action hover:bg-scene-action/85 focus-visible:outline-on-tint",
  "scene-quiet": "bg-scene-quiet text-on-tint hover:bg-scene-quiet/80 focus-visible:outline-on-tint",
} as const;

type Shape = {
  look?: keyof typeof looks | undefined;
  icon?: IconName;
  /** As wide as its place, for the one action of a card. */
  wide?: boolean | undefined;
};
const classes = ({ look = "main", wide = false }: Shape) =>
  `inline-flex min-h-12 items-center justify-center gap-2 rounded-control px-4 py-2 text-start leading-tight font-bold transition-transform duration-150 active:not-data-disabled:scale-[0.97] data-disabled:opacity-50 ${wide ? "w-full" : ""} ${looks[look]}`;

type Props = Omit<ComponentProps<typeof Base>, "className"> & Shape;

/** 48 pixels high, so that a thumb hits it. */
export function Button({ look, icon, wide, children, ...props }: Props) {
  return (
    <Base className={classes({ look, wide })} {...props}>
      {icon && <Icon name={icon} />}
      {children}
    </Base>
  );
}

/** Looks like a button and goes to another page. It stays a link, so it can be opened in a new tab. */
export function ButtonLink({ look, icon, wide, link, children }: Shape & Opens & { children: ReactNode }) {
  return useRender({
    defaultTagName: "a",
    render: link,
    props: {
      className: classes({ look, wide }),
      children: (
        <>
          {icon && <Icon name={icon} />}
          {children}
        </>
      ),
    },
  });
}
