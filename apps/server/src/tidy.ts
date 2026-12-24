import type { Pool } from "pg";

/** Clears away what is over. Nothing reads these rows any more, so an hour more or less does not matter. */
export async function tidy(pool: Pool): Promise<void> {
  await pool.query("delete from auth.code where expires_at < now()");
  await pool.query("delete from auth.session where expires_at < now()");
  // The longest limit counts one day.
  await pool.query("delete from app.rate_limit where since < now() - interval '2 days'");
}
