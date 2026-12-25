import { z } from "zod";

/** Every code that the API can answer with, and its HTTP status. The words live in the messages. */
export const errorStatus = {
  invalid: 400,
  wrong_code: 400,
  sign_in_needed: 401,
  fresh_code_needed: 401,
  not_allowed: 403,
  only_reads: 403,
  wrong_origin: 403,
  not_found: 404,
  stale: 409,
  changed_since: 409,
  already_closed: 409,
  bin_not_empty: 409,
  last_owner: 409,
  home_is_closing: 409,
  full: 409,
  gone: 410,
  too_large: 413,
  wrong_type: 415,
  too_many: 429,
  broken: 500,
  not_ready: 503,
} as const;

export type ErrorCode = keyof typeof errorStatus;
export const errorCodes = Object.keys(errorStatus) as [ErrorCode, ...ErrorCode[]];

/** What can be wrong with one field. */
export const fieldCodes = [
  "required",
  "unknown_field",
  "wrong_format",
  "too_short",
  "too_long",
  "too_small",
  "too_big",
  "not_an_option",
  "date_in_past",
  "date_in_future",
  "date_too_far",
  "odometer_required",
] as const;
export type FieldCode = (typeof fieldCodes)[number];

/** An error after RFC 9457. It holds codes and values, never a sentence. */
export const problem = z.strictObject({
  type: z.literal("about:blank"),
  status: z.int(),
  code: z.enum(errorCodes),
  params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
  fields: z.array(z.strictObject({ path: z.string(), code: z.enum(fieldCodes) })).optional(),
  requestId: z.string(),
});
export type Problem = z.infer<typeof problem>;

export type FieldProblem = NonNullable<Problem["fields"]>[number];

/**
 * Reads something from outside. What the schema refuses comes back as codes,
 * and never repeats what the person typed. The name of an unknown field was typed
 * too, so `path` then names only the object around it. A request must not use
 * `z.record` or `.catchall`, because typed keys would appear in `path`.
 */
export function read<Schema extends z.ZodType>(
  schema: Schema,
  input: unknown,
): { ok: true; value: z.output<Schema> } | { ok: false; fields: FieldProblem[] } {
  // Without `reportInput` a missing field and a wrong one look the same.
  const result = schema.safeParse(input, { reportInput: true });
  if (result.success) return { ok: true, value: result.data };
  const fields = result.error.issues.map((issue) => ({
    path: issue.path.map(String).join("."),
    code: fieldCode(issue),
  }));
  return { ok: false, fields };
}

function fieldCode(issue: z.core.$ZodIssue): FieldCode {
  switch (issue.code) {
    case "invalid_type":
      return issue.input === undefined ? "required" : "wrong_format";
    case "too_small":
      if (issue.origin === "string") return issue.minimum === 1 ? "required" : "too_short";
      return "too_small";
    case "too_big":
      return issue.origin === "string" ? "too_long" : "too_big";
    case "invalid_value":
      return issue.input === undefined ? "required" : "not_an_option";
    case "invalid_union": {
      // The field that decides between the options, such as `kind`, is missing or unknown.
      const field = issue.path.at(-1);
      if (issue.discriminator === undefined || field !== issue.discriminator) return "wrong_format";
      const typed = issue.input as Record<string, unknown> | null | undefined;
      return typed?.[issue.discriminator] === undefined ? "required" : "not_an_option";
    }
    case "unrecognized_keys":
      return "unknown_field";
    default:
      return "wrong_format";
  }
}
