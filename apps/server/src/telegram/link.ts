import { createHash, randomBytes } from "node:crypto";
import { telegramText } from "@app/contract";
import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "../db/as-person.ts";
import { channels, consents, telegramLinks } from "../db/tables.ts";
import { Refusal } from "../http/refusal.ts";

/** We keep only this, so nobody can read a link that works from the database. */
export const hashOf = (token: string) => createHash("sha256").update(token).digest();

const agreed = (personId: string) =>
  and(eq(consents.personId, personId), eq(consents.topic, "telegram"), isNull(consents.withdrawnAt));

/** Notes that the person agreed, and makes a link that works for ten minutes and one time. */
export async function newLink(db: Db, personId: string): Promise<string> {
  const given = await db
    .select({ id: consents.id })
    .from(consents)
    .where(and(agreed(personId), eq(consents.textVersion, telegramText)));
  if (given.length === 0)
    await db.insert(consents).values({ personId, topic: "telegram", textVersion: telegramText });
  // Telegram allows 64 letters, and these are 43.
  const token = randomBytes(32).toString("base64url");
  await db.insert(telegramLinks).values({ tokenHash: hashOf(token), personId });
  return token;
}

/** Ending the messages also takes the agreement back. */
export async function disconnect(db: Db, personId: string, channelId: string): Promise<void> {
  const { rowCount } = await db
    .delete(channels)
    .where(and(eq(channels.id, channelId), eq(channels.personId, personId), eq(channels.kind, "telegram")));
  if (rowCount === 0) throw new Refusal("not_found");
  await db.update(consents).set({ withdrawnAt: new Date() }).where(agreed(personId));
}
