import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Pool } from "pg";

export type Db = NodePgDatabase;

/** Runs one command in one transaction, in which the database knows who asks and shows only their rows. */
export async function asPerson<T>(pool: Pool, personId: string, work: (db: Db) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let broken: Error | undefined;
  try {
    await client.query("begin");
    await client.query("select set_config('app.person_id', $1, true)", [personId]);
    const result = await work(drizzle(client));
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch((problem: Error) => (broken = problem));
    throw error;
  } finally {
    // A connection that could not roll back may still know the person, so it is closed.
    client.release(broken);
  }
}
