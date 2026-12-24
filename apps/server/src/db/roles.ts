import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import type pg from "pg";

/** What each login is for is explained in docs/plan/security.md, Two walls. */
const attributes = {
  app_web: "login nobypassrls",
  app_ai: "login nobypassrls",
  app_auth: "login nobypassrls",
  app_worker: "login nobypassrls",
  app_backup: "login bypassrls", // read only
} as const;

type Login = keyof typeof attributes;
export type LoginUrls = Record<Login, string>;

/** Makes the logins and gives each the password from its URL. Can run at every start. */
export async function prepareRoles(db: pg.ClientBase, urls: LoginUrls): Promise<void> {
  // Owns the few functions that look past a wall. Nobody signs in with it.
  await prepareRole(db, "app_definer", "nologin bypassrls", null);
  for (const [name, does] of Object.entries(attributes)) {
    const { username, password } = new URL(urls[name as Login]);
    if (decodeURIComponent(username) !== name || !password) {
      throw new Error(`The database URL for ${name} needs the user ${name} and a password`);
    }
    await prepareRole(db, name, does, decodeURIComponent(password));
  }
}

async function prepareRole(db: pg.ClientBase, name: string, does: string, password: string | null) {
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
