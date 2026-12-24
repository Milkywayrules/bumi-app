// Writes openapi.gen.json, from which the clients are made. A test fails when it is out of date.
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createApp } from "./app.ts";

export const openapiFile = new URL("../../openapi.gen.json", import.meta.url);

export function openapiText(): string {
  const app = createApp({ version: "", isReady: async () => true });
  const file = app.getOpenAPI31Document({ openapi: "3.1.0", info: { title: "API", version: "1" } });
  return `${JSON.stringify(file, null, 2)}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(openapiFile, openapiText());
}
