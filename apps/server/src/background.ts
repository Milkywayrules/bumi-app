import { errorKind, log } from "./log.ts";

/** Lets work go on after the answer. A mistake is logged. */
export type InBackground = (name: string, work: Promise<unknown>) => void;

/** Work that nobody waits for, except the server before it stops. */
export function openBackground(): { inBackground: InBackground; finished: () => Promise<unknown> } {
  const open = new Set<Promise<unknown>>();
  return {
    inBackground(name, work) {
      const all: Promise<unknown> = work
        .catch((error: unknown) => log("failed", { step: name, ...errorKind(error) }))
        .finally(() => open.delete(all));
      open.add(all);
    },
    finished: () => Promise.all(open),
  };
}
