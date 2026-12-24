import { spawn } from "node:child_process";
import { once } from "node:events";
import { Client } from "pg";
import { StartError } from "../process.ts";
import { seal } from "./seal.ts";

/** The number of rows in each table, to compare a restored copy with the original. */
export type Counts = { table: string; rows: string }[];
export type Copied = { counts: Counts; owner: string };

/** Copies the whole database into a sealed file, and counts the rows of exactly that moment. */
export async function copyDatabase(url: string, file: string, key: Buffer, name: string): Promise<Copied> {
  const db = new Client({ connectionString: url, application_name: "backup" });
  // Without a listener, a lost connection would end the whole process.
  db.on("error", () => {});
  await db.connect();
  try {
    await db.query("begin isolation level repeatable read read only");
    // On a new server the worker may still be making the tables. An empty copy would pass every test.
    const { rowCount } = await db.query("select from migration.done");
    if (!rowCount) throw new StartError("The database has no tables yet");
    const { rows } = await db.query<{ snapshot: string; owner: string }>(`
      select pg_export_snapshot() as snapshot,
        (select pg_get_userbyid(nspowner) from pg_namespace where nspname = 'migration') as owner
    `);
    const { snapshot, owner } = rows[0]!;
    const counts = await countRows(db);
    const dump = spawn("pg_dump", ["--format=custom", `--snapshot=${snapshot}`], {
      env: { PATH: process.env["PATH"], ...connection(url) },
      stdio: ["ignore", "pipe", "ignore"],
    });
    const ended = once(dump, "close");
    await Promise.all([seal(dump.stdout, file, key, name), ended]);
    // It can break off in the middle, and then the file looks like a whole one.
    if (dump.exitCode !== 0) throw new ToolError("pg_dump", dump.exitCode);
    return { counts, owner };
  } finally {
    await db.end();
  }
}

export async function countRows(db: Client): Promise<Counts> {
  const { rows } = await db.query<Counts[number]>(`
    select format('%I.%I', n.nspname, c.relname) as table,
      (xpath('/row/rows/text()', query_to_xml(
        format('select count(*) as rows from %I.%I', n.nspname, c.relname), false, true, ''
      )))[1]::text as rows
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r' and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
    order by 1
  `);
  return rows;
}

/** A tool of PostgreSQL that failed. Its own words can hold the content of a row, so they stay out. */
export class ToolError extends Error {
  override name = "ToolError";
  readonly code: string;
  constructor(tool: string, exitCode: number | null) {
    super("A tool of PostgreSQL failed");
    this.code = `${tool} ${exitCode}`;
  }
}

/** Not as an argument, because everybody on the server can read those. */
function connection(url: string): NodeJS.ProcessEnv {
  const { hostname, port, username, password, pathname, searchParams } = new URL(url);
  return {
    PGHOST: hostname,
    PGPORT: port || "5432",
    PGUSER: decodeURIComponent(username),
    PGPASSWORD: decodeURIComponent(password),
    PGDATABASE: decodeURIComponent(pathname.slice(1)),
    PGSSLMODE: searchParams.get("sslmode") ?? "prefer",
    PGCONNECT_TIMEOUT: "10",
  };
}
