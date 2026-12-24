import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import type { Pool } from "pg";
import { Refusal } from "../http/refusal.ts";
import type { Seal } from "./seal.ts";

const mostTries = 3;
const bytes = (seal: string) => Buffer.from(seal, "hex");

/** Makes a code for one browser. */
export async function newCode(pool: Pool, seal: Seal, email: string, browser: string): Promise<string> {
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  await pool.query(`insert into auth.code (browser, email, code) values ($1, $2, $3)`, [
    bytes(seal("browser", browser)),
    email,
    bytes(seal("code", browser, email, code)),
  ]);
  return code;
}

/** Ends the code that a browser got before. */
export const forgetCode = (pool: Pool, seal: Seal, browser: string) =>
  pool.query("delete from auth.code where browser = $1", [bytes(seal("browser", browser))]);

export const newBrowser = () => randomBytes(32).toString("base64url");

/** The address that the code proves. It works once. */
export async function useCode(pool: Pool, seal: Seal, browser: string, code: string): Promise<string> {
  const key = bytes(seal("browser", browser));
  // Counted before we look, so that a hundred tries at the same moment are still three.
  const { rows } = await pool.query<{ email: string; code: Buffer }>(
    `update auth.code set tries = tries + 1
     where browser = $1 and tries < $2 and expires_at > now() returning email, code`,
    [key, mostTries],
  );
  const found = rows[0];
  if (!found) throw new Refusal("gone");
  if (!timingSafeEqual(found.code, bytes(seal("code", browser, found.email, code))))
    throw new Refusal("wrong_code");
  const { rowCount } = await pool.query("delete from auth.code where browser = $1 and code = $2", [
    key,
    found.code,
  ]);
  if (rowCount !== 1) throw new Refusal("gone");
  return found.email;
}
