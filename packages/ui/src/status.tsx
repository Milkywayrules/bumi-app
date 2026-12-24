import type { ReactNode } from "react";
import { Icon } from "./icon.tsx";

const states = {
  late: { icon: "alert", color: "text-late" },
  soon: { icon: "clock", color: "text-soon" },
  done: { icon: "check", color: "text-done" },
} as const;
export type State = keyof typeof states;

/** A word with its icon. The color only repeats what both already say. */
export function Status({ state, children }: { state: State; children: ReactNode }) {
  const { icon, color } = states[state];
  return (
    <span className={`inline-flex items-center gap-1.5 font-bold ${color}`}>
      <Icon name={icon} className="size-[1.1em]" />
      {children}
    </span>
  );
}
