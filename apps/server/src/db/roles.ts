import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import type { ClientBase } from "pg";

/** What each login is for is explained in docs/plan/security.md, Two walls. */
const attributes = {
  app_web: "login nobypassrls",
  app_ai: "login nobypassrls",
  app_auth: "login nobypassrls",
  app_worker: "login nobypassrls",
  app_backup: "login bypassrls", // it reads everything, and notes what it copied of the journal
} as const;

type Login = keyof typeof attributes;
export type LoginUrls = Record<Login, string>;

/**
 * Makes the logins, gives each the password from its URL, and closes what PostgreSQL
 * leaves open for everybody in this database. Can run at every start.
 */
export async function prepareRoles(db: ClientBase, urls: LoginUrls): Promise<void> {
  await db.query("begin");
  try {
    // Logins belong to the whole server, so another database could be changing them right now.
    await db.query("lock table pg_catalog.pg_authid in share row exclusive mode");
    // Owns the few functions that look past a wall. Nobody signs in with it.
    await prepareRole(db, "app_definer", "nologin bypassrls", null);
    for (const [name, does] of Object.entries(attributes)) {
      await prepareRole(db, name, does, decodeURIComponent(new URL(urls[name as Login]).password));
    }
    // Without this, any login could make temporary tables, or large objects that stop the backup.
    await db.query(`
      do $$ begin
        execute format('revoke all on database %I from public', current_database());
        execute format('grant connect on database %I to app_web, app_ai, app_auth, app_worker, app_backup', current_database());
      end $$;
      revoke execute on function lo_create(oid), lo_creat(integer), lo_from_bytea(oid, bytea) from public;
    `);
    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function prepareRole(db: ClientBase, name: string, does: string, password: string | null) {
  const { rowCount } = await db.query("select from pg_roles where rolname = $1", [name]);
  const verb = rowCount ? "alter" : "create";
  // PostgreSQL takes no parameters here, so its own format() does the quoting.
  const { rows } = await db.query<{ statement: string }>(
    "select format('%s role %I nosuperuser nocreatedb nocreaterole noreplication %s password %L', $1::text, $2::text, $3::text, $4::text) as statement",
    [verb, name, does, password === null ? null : scramVerifier(password)],
  );
  await db.query(rows[0]!.statement);
}

/** What PostgreSQL stores itself, so that the password never appears in its logs. */
export function scramVerifier(password: string, salt = randomBytes(16), rounds = 4096): string {
  const salted = pbkdf2Sync(password.normalize("NFKC"), salt, rounds, 32, "sha256");
  const sign = (text: string) => createHmac("sha256", salted).update(text).digest();
  const stored = createHash("sha256").update(sign("Client Key")).digest("base64");
  return `SCRAM-SHA-256$${rounds}:${salt.toString("base64")}$${stored}:${sign("Server Key").toString("base64")}`;
}
