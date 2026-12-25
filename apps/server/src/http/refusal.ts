import type { ErrorCode, Problem } from "@app/contract";

/** A command that says no. The person gets the code, and the page has the sentence for it. */
export class Refusal extends Error {
  override name = "Refusal";
  code: ErrorCode;
  more: Pick<Problem, "params" | "fields">;
  constructor(code: ErrorCode, more: Pick<Problem, "params" | "fields"> = {}) {
    super(code);
    this.code = code;
    this.more = more;
  }
}

/** Some rules live in the database, where nobody can go around them. This gives them a code. */
export async function byTheRules<T>(work: PromiseLike<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    const { code, constraint } = ((error as Error).cause ?? error) as { code?: string; constraint?: string };
    if (constraint === "household_needs_owner") throw new Refusal("last_owner");
    if (constraint === "bin_not_empty") throw new Refusal("bin_not_empty");
    if (constraint === "successor_lives_here")
      throw new Refusal("invalid", { fields: [{ path: "successorId", code: "not_an_option" }] });
    if (code === "42501") throw new Refusal("not_allowed");
    throw error;
  }
}
