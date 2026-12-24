import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { Client } from "pg";
import { StartError } from "../process.ts";
import { type LoginUrls, prepareRoles } from "./roles.ts";

const folder = new URL("./migrations/", import.meta.url);

export type Migration = { name: string; sql: string };

export function migrations(): Migration[] {
  return readdirSync(folder)
    .filter((file) => file.endsWith(".sql"))
    .toSorted()
    .map((file) => ({ name: file.replace(/\.sql$/, ""), sql: readFileSync(new URL(file, folder), "utf8") }));
}

/**
 * Brings the database up to date. Two workers that start together wait for each other,
 * each file runs in its own transaction, and a file that ran before must not have changed.
 */
export async function migrate(adminUrl: string, urls: LoginUrls, files = migrations()): Promise<string[]> {
  const db = new Client({ connectionString: adminUrl, application_name: "migrate" });
  await db.connect();
  try {
    // Long enough for the other worker to finish, and then this one starts again.
    await db.query("set lock_timeout = '60s'");
    await db.query("select pg_advisory_lock(hashtext('app migrations'))");
    await prepareRoles(db, urls);
    await db.query(`
      create schema if not exists migration;
      create table if not exists migration.done (
        name text primary key,
        hash text not null,
        at   timestamptz not null default now()
      );
      grant usage on schema migration to app_web, app_worker, app_backup;
      grant select on migration.done to app_web, app_worker, app_backup;
    `);
    const { rows } = await db.query<{ name: string; hash: string }>("select name, hash from migration.done");
    const done = new Map(rows.map((row) => [row.name, row.hash]));
    const added: string[] = [];
    for (const { name, sql } of files) {
      const hash = createHash("sha256").update(sql).digest("hex");
      if (done.has(name)) {
        if (done.get(name) !== hash) throw new StartError(`The migration ${name} changed after it ran`);
        continue;
      }
      await db.query("begin");
      try {
        await db.query(sql);
        await db.query("insert into migration.done (name, hash) values ($1, $2)", [name, hash]);
        await db.query("commit");
      } catch (error) {
        await db.query("rollback");
        throw new StartError(`The migration ${name} failed`, { cause: error });
      }
      added.push(name);
    }
    return added;
  } finally {
    await db.end(); // also gives the lock back
  }
}
