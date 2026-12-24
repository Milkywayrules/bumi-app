import { errorKind, log } from "./log.ts";

/** Why a part cannot start, in our own words, so that it is safe in the log. */
export class StartError extends Error {
  override name = "StartError";
}

/** Starts one part. It says why it cannot start and ends, and the server that runs it tries again. */
export async function start(part: string, run: () => Promise<() => Promise<void>>): Promise<void> {
  try {
    const stop = await run();
    process.once("SIGTERM", () => void end(stop));
    process.once("SIGINT", () => void end(stop));
  } catch (error) {
    // Any other message can hold what a person typed, for example when a migration meets a strange row.
    const cause = error instanceof Error && error.cause ? error.cause : error;
    log(`${part} cannot start`, {
      ...errorKind(cause),
      why: error instanceof StartError ? error.message : null,
    });
    process.exit(1);
  }
}

async function end(stop: () => Promise<void>) {
  setTimeout(() => process.exit(1), 20_000).unref();
  await stop();
  process.exit(0);
}
