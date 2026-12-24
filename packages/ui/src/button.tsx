import { Button as Base } from "@base-ui/react/button";
import type { ComponentProps } from "react";

const looks = {
  main: "bg-action text-on-action hover:bg-action-hover",
  quiet: "border border-line bg-paper text-ink hover:bg-raised",
} as const;

type Props = Omit<ComponentProps<typeof Base>, "className"> & { look?: keyof typeof looks };

/** 44 pixels high, so that a thumb hits it. */
export function Button({ look = "main", ...props }: Props) {
  return (
    <Base
      className={`inline-flex min-h-11 items-center justify-center rounded-control px-4 font-medium data-disabled:opacity-50 ${looks[look]}`}
      {...props}
    />
  );
}
