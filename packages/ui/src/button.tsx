import { Button as Base } from "@base-ui/react/button";
import type { ComponentProps } from "react";
import { Icon, type IconName } from "./icon.tsx";

const looks = {
  main: "bg-action text-on-action hover:bg-action-hover",
  quiet: "border border-line text-ink hover:bg-sunken",
  // These two stand on a tint, which is the same in light and dark.
  scene: "bg-scene-action text-on-scene-action hover:bg-scene-action/85 focus-visible:outline-on-tint",
  "scene-quiet": "bg-scene-quiet text-on-tint hover:bg-scene-quiet/80 focus-visible:outline-on-tint",
} as const;

type Props = Omit<ComponentProps<typeof Base>, "className"> & {
  look?: keyof typeof looks;
  icon?: IconName;
  /** As wide as its place, for the one action of a card. */
  wide?: boolean;
};

/** At least 44 pixels high, so that a thumb hits it. */
export function Button({ look = "main", icon, wide = false, children, ...props }: Props) {
  return (
    <Base
      className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-control px-4 py-2 text-start leading-tight font-bold transition-transform duration-150 active:not-data-disabled:scale-[0.97] data-disabled:opacity-50 ${wide ? "w-full" : ""} ${looks[look]}`}
      {...props}
    >
      {icon && <Icon name={icon} />}
      {children}
    </Base>
  );
}
