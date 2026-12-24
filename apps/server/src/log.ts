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
  const code = "code" in error && typeof error.code === "string" ? error.code : null;
  const from = /\n\s+at .*?([\w.-]+\/[\w.-]+:\d+):\d+\)?/.exec(error.stack ?? "")?.[1] ?? null;
  return { error: error.name, code, from };
}
