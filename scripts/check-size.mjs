// Measures the compressed script that the first page loads. The budget is in docs/plan/README.md.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const budget = 170_000;
const dist = new URL("../apps/web/dist/", import.meta.url).pathname;
const html = readFileSync(join(dist, "index.html"), "utf8");
const files = [...html.matchAll(/(?:src|href)="\/([^"]+\.js)"/g)].map(([, file]) => file);
const size = files.reduce((sum, file) => sum + gzipSync(readFileSync(join(dist, file))).length, 0);
if (files.length === 0) throw new Error("check-size: found no script in index.html");
console.log(`check-size: ${Math.round(size / 1000)} of ${budget / 1000} kB in ${files.length} files`);
if (size > budget) {
  console.error("FAIL: the first page loads too much script");
  process.exit(1);
}
