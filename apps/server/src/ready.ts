import type { Pool } from "pg";
import { migrations } from "./db/migrate.ts";
import { errorKind, log } from "./log.ts";

/** Asks the database once a second at most, because everybody may call the health address. */
export function readyCheck(pool: Pool): () => Promise<boolean> {
  const needed = migrations().map(({ name }) => name);
  let last: { at: number; answer: Promise<boolean> } | undefined;
  return () => {
    if (!last || performance.now() - last.at > 1_000)
      last = { at: performance.now(), answer: ask(pool, needed) };
    return last.answer;
  };
}

async function ask(pool: Pool, needed: string[]): Promise<boolean> {
  try {
    // Every name, because migrations from two branches can arrive in another order.
    const { rowCount } = await pool.query("select from migration.done where name = any($1)", [needed]);
    return rowCount === needed.length;
  } catch (error) {
    log("database not ready", errorKind(error));
    return false;
  }
}
