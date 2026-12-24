import type { Pool } from "pg";

/**
 * Whether every message that should have left is gone. A few minutes late is normal. The age counts and
 * not `send_at`, which moves with every new try. An address that is refused is no reason for an alarm.
 */
export async function messagesLeft(pool: Pool): Promise<boolean> {
  const { rows } = await pool.query<{ late: boolean }>(`
    select exists (
      select from app.delivery
      where channel_id is not null and (
        status in ('waiting', 'retry', 'sending', 'unknown')
          and uuid_extract_timestamp(id) < now() - interval '15 minutes'
        or status = 'failed' and coalesce(error_code, '') not in ('400', '422')
          and uuid_extract_timestamp(id) > now() - interval '1 day'
      )
    ) as late
  `);
  return !rows[0]!.late;
}
