import type { Pool, PoolClient } from "pg";

/**
 * How much of the emails of a day the reminders may use. The rest is for sign-in codes, because
 * a person who cannot sign in sees no reminder in the app either.
 */
export const partForReminders = 0.7;

/** Takes one of the emails of today, unless `most` are gone. The plan of the email company has a limit. */
export async function takeEmail(db: Pool | PoolClient, most: number): Promise<boolean> {
  const { rowCount } = await db.query(
    `insert into app.rate_limit as r (key, since) select 'mail', date_trunc('day', now(), 'UTC') where $1::int > 0
     on conflict (key, since) do update set hits = r.hits + 1 where r.hits < $1::int`,
    [most],
  );
  return rowCount === 1;
}

/** Whether so few emails left today that nobody has to look. */
export async function enoughEmailLeft(db: Pool, perDay: number): Promise<boolean> {
  const { rows } = await db.query<{ hits: number }>(
    "select hits from app.rate_limit where key = 'mail' and since = date_trunc('day', now(), 'UTC')",
  );
  return (rows[0]?.hits ?? 0) < perDay * partForReminders;
}
