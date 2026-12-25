// Writes openapi.gen.json, from which the clients are made. A test fails when it is out of date.
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { Pool } from "pg";
import { inMemory } from "../files/storage.ts";
import { openLibrary } from "../sign-in/library.ts";
import { createApp } from "./app.ts";

export const openapiFile = new URL("../../openapi.gen.json", import.meta.url);

export function openapiText(): string {
  // Nobody calls it, so nothing here ever connects.
  const pool = new Pool();
  const publicUrl = "https://example.com";
  const app = createApp({
    version: "",
    isReady: async () => true,
    publicUrl,
    web: pool,
    ai: pool,
    storedKey: () => "",
    getDescription: async () => Response.error(),
    auth: pool,
    library: openLibrary(pool, { publicUrl, secret: "x".repeat(32) }),
    seal: () => "",
    sendMail: async () => {},
    mailPerDay: 0,
    files: inMemory(),
    bot: null,
    inBackground: () => {},
    mayJoin: () => false,
    secure: true,
    ipHeader: "",
  });
  const file = app.getOpenAPI31Document({ openapi: "3.1.0", info: { title: "API", version: "1" } });
  return `${JSON.stringify(file, null, 2)}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(openapiFile, openapiText());
}
