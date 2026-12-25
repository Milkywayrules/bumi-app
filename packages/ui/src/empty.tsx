import { officialLogo } from "@app/contract";
import type { ReactNode } from "react";
import { Logo } from "./logo.tsx";

type Props = {
  /** Asleep where there is nothing to do, and calm where somebody got lost. */
  face: "asleep" | "calm";
  children: ReactNode;
  /** One next step at most. */
  action?: ReactNode;
};

/** What stands on a page that has nothing to show. The words say why, and what comes here. */
export function Empty({ face, children, action }: Props) {
  return (
    <div className="grid max-w-2xl justify-items-center gap-4 rounded-scene bg-raised px-5 py-8 text-center">
      <Logo look={{ ...officialLogo, face }} className="size-24" />
      <p className="max-w-sm text-lg">{children}</p>
      {action}
    </div>
  );
}
