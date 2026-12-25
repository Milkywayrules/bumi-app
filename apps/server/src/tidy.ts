import type { Pool } from "pg";

/** Clears away what is over. Nothing reads these rows any more, so an hour more or less does not matter. */
export async function tidy(pool: Pool): Promise<void> {
  await pool.query("delete from auth.code where expires_at < now()");
  await pool.query("delete from auth.session where expires_at < now()");
  // Messages in a browser end with the session there.
  await pool.query(`
    delete from app.channel c where c.kind = 'push'
      and not exists (select from auth.session s where s.id = (c.address ->> 'session')::uuid)
  `);
  await pool.query("delete from auth.verification where expires_at < now()");
  // A connection that nobody fetched a key for, or whose last key ran out, is over. A code lasts 10 minutes.
  await pool.query(`
    update app.ai_connection c set revoked_at = now()
    where revoked_at is null and created_at < now() - interval '15 minutes'
      and not exists (select from auth.oauth_refresh_token t where t.reference_id = c.id and t.expires_at > now())
      and not exists (select from auth.oauth_access_token t where t.reference_id = c.id and t.expires_at > now())
  `);
  // The newest keys stand here for a moment, for a program that has to ask again.
  await pool.query(`
    update auth.oauth_refresh_token set rotation_replay_response = null where rotation_replay_expires_at < now()
  `);
  // Keys of programs, with those of a connection that is off or went away with its home.
  await pool.query(`
    with alive as (select id from app.ai_connection where revoked_at is null),
      some_keys as (delete from auth.oauth_access_token
        where expires_at < now() or reference_id not in (select id from alive)),
      answers as (delete from auth.oauth_consent where reference_id not in (select id from alive))
    delete from auth.oauth_refresh_token where expires_at < now() or reference_id not in (select id from alive)
  `);
  // The descriptions of AI apps that nobody let in, or that nobody uses any more.
  await pool.query(`
    delete from auth.oauth_client c where c.client_id like 'https://%' and c.updated_at < now() - interval '1 day'
      and not exists (select from app.ai_connection a where a.oauth_client = c.client_id and a.revoked_at is null)
  `);
  // Nobody can decide them any more. They hold words of a program, so they do not stay.
  await pool.query("delete from app.deletion_request where expires_at < now() - interval '7 days'");
  // The oldest backup is 35 days old, so nobody has to repeat these any more.
  await pool.query("delete from app.journal where copied_at < now() - interval '60 days'");
  await pool.query("delete from app.telegram_link where expires_at < now()");
  // Telegram tries again for a day at most.
  await pool.query("delete from app.telegram_update where received_at < now() - interval '2 days'");
  // The longest limit counts one day.
  await pool.query("delete from app.rate_limit where since < now() - interval '2 days'");
  // It can hint at what somebody believes, so it does not stay longer than the event. Two days later it is
  // over in every time zone.
  await pool.query(`
    update app.person_setting set logo_extra = null, logo_extra_until = null
    where logo_extra_until < current_date - 1
  `);
  // Not a message about a date that is still open, or we would remind of the same day again.
  await pool.query(`
    delete from app.delivery d
    where uuid_extract_timestamp(d.id) < now() - case d.status when 'cancelled' then interval '30 days' else interval '1 year' end
      and not exists (select from app.delivery_item i join app.occurrence o on o.id = i.occurrence_id
        where i.delivery_id = d.id and o.status = 'open')
  `);
}
