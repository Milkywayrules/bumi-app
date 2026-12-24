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
