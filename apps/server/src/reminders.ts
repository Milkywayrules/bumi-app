import type pg from "pg";

/** Whether every message that should have left is gone. A few minutes late is normal. */
export async function messagesLeft(pool: pg.Pool): Promise<boolean> {
  const { rows } = await pool.query<{ late: boolean }>(`
    select exists (
      select from app.delivery
      where status in ('waiting', 'retry', 'sending', 'unknown') and channel_id is not null
        and send_at < now() - interval '15 minutes'
    ) as late
  `);
  return !rows[0]!.late;
}
