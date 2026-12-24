import { z } from "zod";

/** `GET /api/health`, open to everybody, so it says nothing about the server itself. */
export const health = z.strictObject({ status: z.enum(["ok", "not_ready"]), version: z.string() });
export type Health = z.infer<typeof health>;
