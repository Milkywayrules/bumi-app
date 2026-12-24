import type { Pool } from "pg";
import { Refusal } from "../http/refusal.ts";
import type { Seal } from "./seal.ts";

const minute = 60;
const hour = 60 * minute;
const day = 24 * hour;

/**
 * Counts one more, and says how many seconds are left when that is too many. The database counts,
 * so a restart forgets nothing. It gets a seal and not the address itself.
 */
export async function secondsToWait(pool: Pool, key: string, most: number, window: number): Promise<number> {
  const { rows } = await pool.query<{ hits: number; left: number }>(
    `insert into app.rate_limit as r (key, since)
       values ($1, to_timestamp(floor(extract(epoch from now()) / $2::int) * $2::int))
     on conflict (key, since) do update set hits = r.hits + 1
     returning hits, ceil(extract(epoch from since - now()) + $2::int)::int as left`,
    [key, window],
  );
  const { hits, left } = rows[0]!;
  return hits > most ? left : 0;
}

/**
 * Before a code leaves. The first line stops one stranger without stopping the person whose address
 * it is. The third holds also when somebody makes up networks. Many phones share one network, so the
 * second is wide.
 */
export async function limitCodes(pool: Pool, seal: Seal, email: string, network: string): Promise<void> {
  const limits: [string, number, number][] = [
    [seal("code for address and network", email, network), 5, 15 * minute],
    [seal("code for network", network), 60, hour],
    [seal("code for address", email), 30, day],
  ];
  for (const [key, most, window] of limits) {
    const seconds = await secondsToWait(pool, key, most, window);
    if (seconds > 0) throw new Refusal("too_many", { params: { seconds } });
  }
}

/** All emails of a day, because the plan of the email company has a limit. */
export async function mailLeft(pool: Pool, seal: Seal, perDay: number): Promise<boolean> {
  return (await secondsToWait(pool, seal("mail"), perDay, day)) === 0;
}

/** An IPv6 network has more addresses than anyone can count, so its first half counts as one. */
export function networkOf(address: string | undefined): string {
  if (!address) return "unknown";
  if (!address.includes(":") || address.startsWith("::ffff:")) return address.replace("::ffff:", "");
  const [front = ""] = address.split("::");
  return [...front.split(":"), "0", "0", "0", "0"].slice(0, 4).join(":");
}
