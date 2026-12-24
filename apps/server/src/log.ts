type Value = string | number | boolean | null;

/**
 * One JSON line for each thing that happened. Never pass text that a person typed,
 * an address, a name or an amount. docs/plan/security.md, Logs.
 */
export function log(what: string, values: Record<string, Value> = {}): void {
  process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), what, ...values })}\n`);
}

/** What an error may say in the log: its kind and code. Its message can hold what a person typed. */
export function errorKind(error: unknown): { error: string; code: string | null; from: string | null } {
  if (!(error instanceof Error)) return { error: typeof error, code: null, from: null };
  // Drizzle wraps what the database said, and only the inside knows what was wrong.
  const known = [error, error.cause].find(hasCode);
  return { error: (known ?? error).name, code: known?.code ?? null, from: placeOf(known ?? error) };
}

const hasCode = (error: unknown): error is Error & { code: string } =>
  error instanceof Error && "code" in error && typeof error.code === "string";

/** The file and line where it happened. The stack begins with the message, so that part is cut off first. */
function placeOf({ message, stack = "" }: Error): string | null {
  const end = message ? stack.lastIndexOf(message) + message.length : 0;
  if (end < message.length) return null;
  const frame = stack
    .slice(end)
    .split("\n", 3)
    .find((line) => /^\s{1,8}at /.test(line));
  return /([\w.-]{1,80}\/[\w.-]{1,80}:\d{1,6}):\d{1,6}\)?$/.exec(frame?.slice(-200) ?? "")?.[1] ?? null;
}
