import { createHash, randomBytes } from "node:crypto";
import { telegramText } from "@app/contract";
import { sql } from "drizzle-orm";
import type { Db } from "../db/as-person.ts";
import { telegramLinks } from "../db/tables.ts";
import { Refusal } from "../http/refusal.ts";

/** We keep only this, so nobody can read a link that works from the database. */
export const hashOf = (token: string) => createHash("sha256").update(token).digest();

/** Makes a link that works for ten minutes and one time. Using it notes that the person agreed. */
export async function newLink(db: Db, personId: string): Promise<string> {
  // Telegram allows 64 letters, and these are 43.
  const token = randomBytes(32).toString("base64url");
  await db.insert(telegramLinks).values({ tokenHash: hashOf(token), personId, textVersion: telegramText });
  return token;
}

/** Ends the links that nobody has used yet. */
export async function endLinks(db: Db): Promise<void> {
  await db.execute(sql`select app.disconnect_telegram(null)`);
}

/** Ending the messages also takes the agreement back. */
export async function disconnect(db: Db, channelId: string): Promise<void> {
  const { rows } = await db.execute<{ ended: boolean }>(
    sql`select app.disconnect_telegram(${channelId}) as ended`,
  );
  if (!rows[0]!.ended) throw new Refusal("not_found");
}
