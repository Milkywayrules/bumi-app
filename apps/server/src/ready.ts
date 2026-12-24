import type pg from "pg";
import { newestMigration } from "./db/migrate.ts";
import { errorKind, log } from "./log.ts";

/** Asks the database once a second at most, because everybody may call the health address. */
export function readyCheck(pool: pg.Pool): () => Promise<boolean> {
  const needed = newestMigration();
  let last: { at: number; answer: Promise<boolean> } | undefined;
  return () => {
    if (!last || performance.now() - last.at > 1_000)
      last = { at: performance.now(), answer: ask(pool, needed) };
    return last.answer;
  };
}

async function ask(pool: pg.Pool, needed: string): Promise<boolean> {
  try {
    const { rowCount } = await pool.query("select from migration.done where name = $1", [needed]);
    return rowCount === 1;
  } catch (error) {
    log("database not ready", errorKind(error));
    return false;
  }
}
