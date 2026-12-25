import type { Pool, PoolClient } from "pg";

/**
 * How much of the emails of a day each kind may use. News and any one other never take all of it. Codes always keep a part, because a person who cannot
 * sign in sees no reminder in the app either. Reminders keep one too, because a stranger can ask for codes, or ask to come into a home.
 */
const parts = { code: 0.7, reminder: 0.6, news: 0.1 };

/** Takes one of the emails of today, unless this kind or the whole day has used its part. */
export async function takeEmail(
  db: Pool | PoolClient,
  kind: keyof typeof parts,
  perDay: number,
): Promise<boolean> {
  return (
    (await countUp(db, `mail ${kind}`, Math.ceil(perDay * parts[kind]))) &&
    (await countUp(db, "mail", perDay))
  );
}

async function countUp(db: Pool | PoolClient, key: string, most: number): Promise<boolean> {
  const { rowCount } = await db.query(
    `insert into app.rate_limit as r (key, since)
       select $1, date_trunc('day', now(), 'UTC') where $2::int > 0
     on conflict (key, since) do update set hits = r.hits + 1 where r.hits < $2::int`,
    [key, most],
  );
  return rowCount === 1;
}

/** Whether so many emails are left today that nobody has to look. */
export async function enoughEmailLeft(db: Pool, perDay: number): Promise<boolean> {
  const { rows } = await db.query<{ hits: number }>(
    "select hits from app.rate_limit where key = 'mail' and since = date_trunc('day', now(), 'UTC')",
  );
  return (rows[0]?.hits ?? 0) < perDay * 0.7;
}
