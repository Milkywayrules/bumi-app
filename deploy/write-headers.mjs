// Writes the headers of the web app the way Caddy reads them, so that they stand in one file only.
import { headers } from "../apps/web/headers.ts";

for (const [name, value] of Object.entries(headers)) console.log(`header ${name} ${JSON.stringify(value)}`);
