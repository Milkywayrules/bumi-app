import { Pool } from "pg";
import { errorKind, log } from "../log.ts";

/** One pool for each login, so that a mistake in the code still meets a closed door. */
export function openPool(url: string, name: string): Pool {
  const pool = new Pool({
    connectionString: url,
    application_name: name,
    max: 5,
    connectionTimeoutMillis: 3_000,
    statement_timeout: 10_000,
    query_timeout: 12_000,
    idle_in_transaction_session_timeout: 10_000,
  });
  // Without a listener, a database that restarts would end the whole process.
  pool.on("error", (error) => log("database connection lost", { pool: name, ...errorKind(error) }));
  return pool;
}
