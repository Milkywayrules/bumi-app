import type { Pool, PoolClient } from "pg";

/**
 * How much of the emails of a day each kind may use. All news and either codes or reminders together leave a
 * tenth. Codes need it, because a person who cannot sign in sees no reminder in the app either. Reminders need
 * it, because a stranger can ask for codes, ask to come into a home, or close homes of their own.
 */
const parts = { code: 0.6, reminder: 0.6, news: 0.1, closing: 0.1, claim: 0.1 };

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

/** Whether so many emails are left today that nobody has to look, for all together and for what can wait. */
export async function enoughEmailLeft(db: Pool, perDay: number): Promise<boolean> {
  const { rows } = await db.query<{ key: string; hits: number }>(
    "select key, hits from app.rate_limit where key like 'mail%' and since = date_trunc('day', now(), 'UTC')",
  );
  const most = (key: string) => {
    const part = parts[key.replace("mail ", "") as keyof typeof parts];
    return part ? Math.ceil(perDay * part) : perDay * 0.7;
  };
  return rows.every(({ key, hits }) => hits < most(key));
}
