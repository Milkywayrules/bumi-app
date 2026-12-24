import { setTimeout } from "node:timers/promises";
import { errorKind, log } from "./log.ts";

/**
 * Does the work again and again, with a pause after each time, never twice at once.
 * A mistake is logged and does not stop it. The answer stops it after the current work,
 * and `stopped` lets long work end earlier.
 */
export function repeat(
  name: string,
  pauseMs: number,
  work: (stopped: AbortSignal) => Promise<void>,
): () => Promise<void> {
  const stopped = new AbortController();
  const running = (async () => {
    while (!stopped.signal.aborted) {
      try {
        await work(stopped.signal);
      } catch (error) {
        log("failed", { step: name, ...errorKind(error) });
      }
      if (!stopped.signal.aborted) await pause(pauseMs, stopped.signal);
    }
  })();
  return async () => {
    stopped.abort();
    await running;
  };
}

async function pause(ms: number, signal: AbortSignal) {
  try {
    await setTimeout(ms, undefined, { signal });
  } catch {
    // Stopped while waiting, which is the best moment for it.
  }
}
