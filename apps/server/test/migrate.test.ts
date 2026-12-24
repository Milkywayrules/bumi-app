import { Client } from "pg";
import { expect, test } from "vitest";
import { migrate, migrations } from "../src/db/migrate.ts";
import { prepareRoles, scramVerifier } from "../src/db/roles.ts";
import { newDatabase } from "./database.ts";

const connect = async (url: string) => {
  const db = new Client({ connectionString: url });
  await db.connect();
  return db;
};

test("two workers that start together update the tables once, and a third start changes nothing", async () => {
  const { adminUrl, urls } = await newDatabase("empty");
  const added = await Promise.all([migrate(adminUrl, urls), migrate(adminUrl, urls)]);
  expect(added.flat()).toEqual(migrations().map(({ name }) => name));
  expect(await migrate(adminUrl, urls)).toEqual([]);
});

test("a migration that fails leaves nothing behind", async () => {
  const { adminUrl, urls } = await newDatabase();
  const broken = [...migrations(), { name: "9999_broken", sql: "create table app.half (); select 1 / 0;" }];
  await expect(migrate(adminUrl, urls, broken)).rejects.toThrow("division by zero");
  const db = await connect(adminUrl);
  const { rows } = await db.query(
    "select to_regclass('app.half') as half, (select count(*)::int from migration.done) as done",
  );
  await db.end();
  expect(rows).toEqual([{ half: null, done: migrations().length }]);
});

test("a migration that ran must not change", async () => {
  const { adminUrl, urls } = await newDatabase();
  const changed = migrations().map((file) => ({ ...file, sql: `${file.sql}\n-- edited` }));
  await expect(migrate(adminUrl, urls, changed)).rejects.toThrow("changed after it ran");
});

test("each login gets its own door, and only the backup can read past the walls", async () => {
  const { urls } = await newDatabase();
  for (const [name, url] of Object.entries(urls)) {
    const db = await connect(url);
    const { rows } = await db.query(
      "select rolname, rolsuper, rolcreaterole, rolcreatedb, rolbypassrls from pg_roles where rolname = current_user",
    );
    expect(rows).toEqual([
      {
        rolname: name,
        rolsuper: false,
        rolcreaterole: false,
        rolcreatedb: false,
        rolbypassrls: name === "app_backup",
      },
    ]);
    await expect(db.query("insert into migration.done (name, hash) values ('x', 'x')")).rejects.toMatchObject(
      { code: "42501" },
    );
    await db.end();
  }
});

test("a login needs its own name and a password", async () => {
  const { adminUrl, urls } = await newDatabase();
  const db = await connect(adminUrl);
  await expect(prepareRoles(db, { ...urls, app_ai: urls.app_web })).rejects.toThrow(
    "app_ai needs the user app_ai",
  );
  await db.end();
});

test("the stored password is what PostgreSQL would store itself", async () => {
  const { adminUrl } = await newDatabase();
  const db = await connect(adminUrl);
  await db.query("begin; create role app_try password 'kata sandi é'");
  const { rows } = await db.query<{ stored: string }>(
    "select rolpassword as stored from pg_authid where rolname = 'app_try'",
  );
  await db.query("rollback");
  await db.end();
  const [, rounds, salt] = /^SCRAM-SHA-256\$(\d+):([^$]+)\$/.exec(rows[0]!.stored)!;
  expect(scramVerifier("kata sandi é", Buffer.from(salt!, "base64"), Number(rounds))).toBe(rows[0]!.stored);
});
