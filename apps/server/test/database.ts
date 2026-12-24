import { randomBytes } from "node:crypto";
import { inject } from "vitest";
import { at, loginUrls, query } from "./postgres.ts";

/** A database of its own for one test file, with all tables or empty. */
export async function newDatabase(from: "ready" | "empty" = "ready") {
  const name = `test_${randomBytes(6).toString("hex")}`;
  const adminUrl = inject("adminUrl");
  await query(
    adminUrl,
    `create database ${name} template ${from === "ready" ? "template_app" : "template0"}`,
  );
  const url = at(adminUrl, name);
  return { adminUrl: url, urls: loginUrls(url, inject("passwords")) };
}
