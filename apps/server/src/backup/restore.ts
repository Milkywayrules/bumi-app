import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Client } from "pg";
import { type LoginUrls, prepareRoles } from "../db/roles.ts";
import { type Copied, countRows, ToolError } from "./copy.ts";

/**
 * Restores a copy into a database that lives only for this test, and compares the rows.
 * It opens no port: only this process can reach it, through a file in its own folder.
 */
export async function restoreWorks(dump: string, { counts, owner }: Copied): Promise<boolean> {
  const folder = await mkdtemp(join(tmpdir(), "restore-"));
  const data = join(folder, "data");
  try {
    await run("initdb", ["--pgdata", data, "--username", owner, "--auth", "trust", "--no-sync"]);
    const options = `-c listen_addresses='' -c unix_socket_directories='${folder}' -c fsync=off -c max_connections=10`;
    const log = join(folder, "log");
    await run("pg_ctl", ["start", "--wait", "--pgdata", data, "--log", log, "--options", options]);
    const db = new Client({ host: folder, user: owner, database: "postgres" });
    db.on("error", () => {});
    try {
      await db.connect();
      await prepareRoles(db, throwawayLogins());
      const target = ["--host", folder, "--username", owner, "--dbname", "postgres"];
      await run("pg_restore", ["--exit-on-error", ...target, dump]);
      return isDeepStrictEqual(await countRows(db), counts);
    } finally {
      await db.end().catch(() => {});
      await run("pg_ctl", ["stop", "--pgdata", data, "--mode", "immediate"]);
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

async function run(tool: string, args: string[]) {
  const child = spawn(tool, args, {
    env: { PATH: process.env["PATH"] },
    stdio: "ignore",
    timeout: 30 * 60_000,
  });
  const [exitCode] = (await once(child, "close")) as [number | null];
  if (exitCode !== 0) throw new ToolError(tool, exitCode);
}

function throwawayLogins(): LoginUrls {
  const url = `postgres://nobody:${randomBytes(16).toString("hex")}@localhost`;
  return { app_web: url, app_ai: url, app_auth: url, app_worker: url, app_backup: url };
}
