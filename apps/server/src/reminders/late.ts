import type { Pool } from "pg";

/**
 * Whether the emails with reminders and news leave as they should. A few minutes late is normal. The age counts and
 * not `send_at`, which moves with every new try. What waits for the emails of another
 * day was never tried, and the alarm about emails that run out tells of it. One address that is refused is no reason for an alarm,
 * but when no email leaves at all, the mistake is ours.
 */
export async function messagesLeft(pool: Pool): Promise<boolean> {
  const { rows } = await pool.query<{ late: boolean }>(`
    with recent as (
      select status, error_code, status = 'waiting' and send_at > now() as is_put_off, uuid_extract_timestamp(id) as made from app.delivery
      where channel_id is not null and kind in ('day', 'notice') and send_at > now() - interval '3 days'
    )
    select exists (
        select from recent
        where status in ('waiting', 'retry', 'sending', 'unknown') and made < now() - interval '15 minutes'
          and not is_put_off
          or status = 'failed' and coalesce(error_code, '') not in ('400', '422') and made > now() - interval '1 day'
      )
      or exists (select from recent where status = 'failed' and made > now() - interval '1 day')
        and not exists (select from recent where status = 'sent' and made > now() - interval '1 day')
      as late
  `);
  return !rows[0]!.late;
}
