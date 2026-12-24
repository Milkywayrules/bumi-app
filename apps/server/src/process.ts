import { errorKind, log } from "./log.ts";

/** Starts one part. It says why it cannot start and ends, and the server that runs it tries again. */
export async function start(part: string, run: () => Promise<() => Promise<void>>): Promise<void> {
  try {
    const stop = await run();
    process.once("SIGTERM", () => void end(stop));
    process.once("SIGINT", () => void end(stop));
  } catch (error) {
    // Nobody has typed anything yet, so here the message is safe and useful.
    log(`${part} cannot start`, { ...errorKind(error), why: error instanceof Error ? error.message : null });
    process.exit(1);
  }
}

async function end(stop: () => Promise<void>) {
  setTimeout(() => process.exit(1), 20_000).unref();
  await stop();
  process.exit(0);
}
