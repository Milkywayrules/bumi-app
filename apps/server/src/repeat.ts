import { setTimeout } from "node:timers/promises";
import { errorKind, log } from "./log.ts";

/**
 * Does the work again and again, with a pause after each time, never twice at once.
 * A mistake is logged and does not stop it, and the next try comes after five minutes at the latest. The answer stops it after the current work,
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
      let pauseNow = pauseMs;
      try {
        await work(stopped.signal);
      } catch (error) {
        pauseNow = Math.min(pauseMs, 5 * 60 * 1000);
        log("failed", { step: name, ...errorKind(error) });
      }
      if (!stopped.signal.aborted) await pause(pauseNow, stopped.signal);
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
