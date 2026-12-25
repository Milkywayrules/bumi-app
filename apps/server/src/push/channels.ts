import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../db/as-person.ts";
import { channels } from "../db/tables.ts";
import type { PushAddress } from "./service.ts";

/** The browsers of one person that get messages. */
export const isPush = (personId: string) => and(eq(channels.personId, personId), eq(channels.kind, "push"));

/** The one where they are signed in with that session. */
export const isPushIn = (personId: string, sessionId: string) =>
  and(isPush(personId), sql`${channels.address} ->> 'session' = ${sessionId}`);

export const sessionOf = ({ kind, address }: typeof channels.$inferSelect) =>
  kind === "push" ? (address as PushAddress).session : null;

/**
 * Forgets the browser that signed out, or all of them. The worker would find out by itself, but until then
 * they count as browsers with messages.
 */
export async function endPush(db: Db, personId: string, sessionId?: string): Promise<void> {
  await db.delete(channels).where(sessionId ? isPushIn(personId, sessionId) : isPush(personId));
}
