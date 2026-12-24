import { readFileSync } from "node:fs";
import { Client } from "pg";
import { expect, test } from "vitest";
import { newDatabase } from "./database.ts";

test("the walls in the database hold", async () => {
  const { adminUrl } = await newDatabase();
  const db = new Client({ connectionString: adminUrl });
  const passed: string[] = [];
  db.on("notice", (notice) => {
    if (notice.message?.startsWith("ok  ")) passed.push(notice.message);
  });
  await db.connect();
  try {
    await db.query(readFileSync(new URL("./walls.sql", import.meta.url), "utf8"));
  } finally {
    await db.end();
  }
  // Fewer means that a part of the file did not run.
  expect(passed.length).toBeGreaterThanOrEqual(139);
});
