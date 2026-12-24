import { createHmac } from "node:crypto";

/** Turns a value into one that nobody can turn back or guess without our secret. */
export type Seal = (purpose: string, ...values: string[]) => string;

export const sealWith =
  (secret: string): Seal =>
  (...parts) =>
    createHmac("sha256", secret).update(JSON.stringify(parts)).digest("hex");
