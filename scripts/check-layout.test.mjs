import assert from "node:assert/strict";
import { test } from "node:test";
import { problems } from "./check-layout.mjs";

const parts = ["packages/contract", "packages/ui", "apps/server", "apps/web"].map((path) => ({
  path: `${path}/package.json`,
  text: JSON.stringify({ name: `@app/${path.split("/")[1]}` }),
}));
const look = (path, text) => problems([...parts, { path, text }], "Rumahku").length;

test("a part imports only what it may know", () => {
  assert.equal(look("apps/web/src/a.ts", 'import { id } from "@app/contract";'), 0);
  assert.equal(look("apps/web/src/a.ts", 'import { b } from "../lib/server/b.ts";'), 0);
  assert.equal(look("apps/web/src/a.ts", 'import type { Db } from "@app/server/db";'), 1);
  assert.equal(look("apps/web/src/a.ts", 'import { db } from "../../server/src/db.ts";'), 1);
  assert.equal(look("apps/web/src/a.ts", 'const db = await import("../../server/src/db.ts");'), 1);
  assert.equal(look("apps/web/src/a.ts", "const db = await import(`../../server/src/db.ts`);"), 1);
  assert.equal(look("apps/web/src/a.ts", 'import.meta.glob("../../server/src/*.ts");'), 1);
  assert.equal(look("apps/web/src/a.ts", 'import.meta.glob<Db>(["../../server/src/*.ts"]);'), 1);
  assert.equal(look("apps/web/src/a.ts", 'import(/* @vite-ignore */ "@app/server");'), 1);
  assert.equal(look("apps/web/src/a.css", '@import url("../../server/src/a.css");'), 1);
  assert.equal(look("apps/web/src/a.css", "@import url(../../server/src/a.css);"), 1);
  assert.equal(
    look("apps/web/package.json", '{"name":"@app/web","dependencies":{"@app/server":"workspace:*"}}'),
    1,
  );
  assert.equal(look("apps/web/src/a.ts", 'import x from "../../server/src/(a)/b c.ts";'), 1);
  assert.equal(look("packages/contract/src/a.ts", 'export * from "@app/ui";'), 1);
  assert.equal(look("packages/ui/src/a.css", '@import "../../../apps/web/src/app.css";'), 1);
});

test("the product name stands in one file", () => {
  assert.equal(look("packages/contract/src/brand.ts", 'name: "Rumahku"'), 0);
  assert.equal(look("apps/web/index.html", "<title>Rumahku</title>"), 1);
  assert.equal(look("apps/web/src/a.ts", "const a = useRumahku();"), 1);
  assert.equal(look("apps/web/src/a.ts", "RUMAHKU_URL"), 1);
  assert.equal(look("apps/web/src/Rumahku.tsx", ""), 1);
  assert.equal(look("apps/web/src/a.ts", "perumahkuan"), 0);
  assert.equal(look("apps/server/src/a.ts", 'const cookie = "rumahku_session";'), 1);
});

test("a line full of spaces does not stop the check", () => {
  const started = performance.now();
  for (const start of ["from", "import<", "from/*", ".query("]) {
    look("apps/web/src/a.ts", `${start}${" ".repeat(40_000)}!`);
    look("apps/web/src/a.ts", start.repeat(40_000));
  }
  assert.ok(performance.now() - started < 3_000);
});

test("no SQL is put together from text", () => {
  const server = (text) => look("apps/server/src/a.ts", text);
  assert.equal(server("db.query(`select 1 from a where id = $1`, [id]);"), 0);
  assert.equal(server("db.query(`select 1 from a where id = ${id}`);"), 1);
  assert.equal(server("db.query<{ a: number }>(`select ${id}`);"), 1);
  assert.equal(server('db.query("select " + id);'), 1);
  assert.equal(server("sql.raw(id)"), 1);
  assert.equal(server("db.query(`select\n  1 `\n + id);"), 1);
  assert.equal(server("const s = `select ${id}`; db.query(s);"), 1);
  assert.equal(server("db.query({ text: `select ${id}` });"), 1);
  assert.equal(server('db.query(start + "select");'), 1);
  assert.equal(server("db.query(/* x */ `${id}`);"), 1);
  for (const odd of ["db.query?.", "db.query!", 'db["query"]', "db.query /* x */", "db.query.call"]) {
    assert.equal(server(`${odd}(\`\${id}\`);`), 1, odd);
  }
  assert.equal(server("const { query } = db;"), 1);
  assert.equal(server("sql?.raw(id)"), 1);
  assert.equal(server("db.query<{ a: () => Map<string, number> }>(`${id}`);"), 1);
  assert.equal(server("db.query<{ a: Map<string, number> }>(`costs $1 and $$`, [id]);"), 0);
  assert.equal(server("db.execute(sql`select 1 where id = ${id}`);"), 0);
  assert.equal(look("apps/server/test/a.ts", "db.query(`create database ${name}`);"), 0);
});

test("a new part has to say what it may import", () => {
  assert.equal(look("packages/new/src/a.ts", ""), 1);
});

test("a test that nobody runs is refused", () => {
  assert.equal(look("apps/web/src/a.test.ts", ""), 1);
  assert.equal(look("apps/web/browser/a.spec.ts", ""), 0);
  assert.equal(look("apps/server/test/a.test.ts", ""), 0);
});
