// Rules of docs/plan that no linter knows: which part may import which, that the product name
// stands in one file only, that no SQL is put together from text, and that every test runs.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const allowed = {
  "packages/contract": [],
  "packages/messages": ["packages/contract"],
  "packages/ui": ["packages/contract", "packages/messages"],
  "packages/cli": ["packages/contract", "packages/messages"],
  "apps/server": ["packages/contract", "packages/messages"],
  "apps/web": ["packages/contract", "packages/messages", "packages/ui"],
};
// The folders of vitest.config.ts. The other parts are tested in a browser, as `*.spec.ts`.
const withTests = ["packages/contract", "packages/messages", "packages/cli", "apps/server"];
const nameFile = "packages/contract/src/brand.ts";
const partOf = (path) => /^(apps|packages)\/[^/]+/.exec(path)?.[0];

// As written, in capitals, or in lower case unless it is the end of a longer word.
const holds = (text, name) =>
  text.includes(name) ||
  text.includes(name.toUpperCase()) ||
  new RegExp(`(?<![a-z])${name.toLowerCase()}`).test(text);

// The only SQL that comes from somewhere else: our own files, and what format() of PostgreSQL made.
const knownSql = {
  "apps/server/src/db/migrate.ts": ["sql"],
  "apps/server/src/db/roles.ts": ["rows[0]!.statement"],
};

/** The lines where `.query(` or `.execute(` gets anything but one plain text, or `sql.raw` is used. */
function builtSql(path, text) {
  const starts = [];
  for (const call of text.matchAll(/\.(?:query|execute)\b/g)) {
    let at = call.index + call[0].length;
    at += /^(?:\s|!|\?\.)*/.exec(text.slice(at, at + 50))[0].length;
    if (text[at] === "<") {
      let depth = 0;
      do {
        const arrow = text[at] === ">" && text[at - 1] === "=";
        if (!arrow) depth += { "<": 1, ">": -1 }[text[at]] ?? 0;
      } while (++at < text.length && depth > 0);
    }
    // Without a call right here, the function could be handed on and called where nobody looks.
    const rest = text[at] === "(" ? text.slice(at + 1) : "";
    const plain = /^\s*(?:"[^"\n]*"|'[^'\n]*'|sql`[^`]*`|`(?:[^`$]|\$(?!\{))*`)?\s*[,)]/.test(rest);
    const known = knownSql[path]?.some((name) => rest.startsWith(`${name})`));
    if (!plain && !known) starts.push(call.index);
  }
  const hidden =
    /\bsql\s*\??\.\s*raw\b|\[\s*["'`](?:query|execute|raw)["'`]\s*\]|\{[^{}]{0,200}\b(?:query|execute)\b[^{}]{0,200}\}\s*=[^=]/g;
  for (const { index } of text.matchAll(hidden)) starts.push(index);
  return starts.map((start) => text.slice(0, start).split("\n").length);
}

/** @param {{ path: string, text: string }[]} files  @param {string} name */
export function problems(files, name) {
  const byPackage = new Map();
  for (const { path, text } of files) {
    if (/^(apps|packages)\/[^/]+\/package\.json$/.test(path))
      byPackage.set(JSON.parse(text).name, partOf(path));
  }
  const found = [];
  for (const { path, text } of files) {
    const part = partOf(path);
    if (!part) continue;
    if (!(part in allowed)) {
      found.push(`${path}: ${part} is a new part. Say in scripts/check-layout.mjs what it may import`);
      continue;
    }
    if (/\.test\.[^/]+$/.test(path) && !withTests.includes(part)) {
      found.push(`${path} never runs. Test it in a browser as *.spec.ts, or add ${part} to vitest.config.ts`);
    }
    if (path !== nameFile) {
      if (holds(path, name)) found.push(`${path} has the product name in its own name`);
      text.split("\n").forEach((line, index) => {
        if (holds(line, name)) {
          found.push(`${path}:${index + 1} has the product name. Take it from ${nameFile}`);
        }
      });
    }
    if (path.endsWith("/package.json")) {
      const { dependencies, devDependencies, peerDependencies } = JSON.parse(text);
      for (const other of Object.keys({ ...dependencies, ...devDependencies, ...peerDependencies })) {
        const target = byPackage.get(other);
        if (target && !allowed[part].includes(target)) {
          found.push(`${path} depends on ${target}, which ${part} must not know`);
        }
      }
    }
    if (!/\.(m|c)?[jt]sx?$|\.css$/.test(path)) continue;
    if (path.startsWith("apps/server/src/")) {
      for (const line of builtSql(path, text)) {
        found.push(`${path}:${line} runs SQL that is not one plain text. Write it there and use parameters`);
      }
    }
    // Also `import type`, `export … from`, `import("…")`, `import.meta.glob("…")`, and @import in CSS.
    for (const [, , quoted, bare] of text.matchAll(
      /(?:\bfrom|\bimport|\brequire|\bglob|@import|@source)\s*(?:<[^<>]{0,200}>\s*)?(?:(?:url\(|\()\s*)?(?:\[\s*)?(?:\/\*.{0,200}?\*\/\s*)?(?:(["'`])(.+?)\1|([^"'`()\s;]{1,300})\))/g,
    )) {
      const from = quoted ?? bare;
      const target = from.startsWith(".")
        ? partOf(normalize(join(dirname(path), from)).replaceAll("\\", "/"))
        : byPackage.get(from.split("/").slice(0, 2).join("/"));
      if (target && target !== part && !allowed[part].includes(target)) {
        found.push(`${path} imports from ${target}, which ${part} must not know`);
      }
    }
  }
  return found;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.chdir(join(dirname(fileURLToPath(import.meta.url)), ".."));
  const list = ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "apps", "packages"];
  const files = execFileSync("git", list, { encoding: "utf8" })
    .split("\0")
    .filter(Boolean)
    .flatMap((path) => {
      // Of a picture or a font only the name counts.
      if (!/\.([mc]?[jt]sx?|json|css|html|sql|ya?ml|webmanifest|svg|sh|md|txt)$/.test(path))
        return [{ path, text: "" }];
      try {
        return [{ path, text: readFileSync(path, "utf8") }];
      } catch (error) {
        if (error.code === "ENOENT") return []; // deleted, but not committed yet
        throw error;
      }
    });
  const name = /name: "([^"]+)"/.exec(readFileSync(nameFile, "utf8"))?.[1];
  if (!name || files.length === 0) throw new Error("check-layout: found no name or no files to look at");
  const found = problems(files, name);
  for (const line of found) console.error(`FAIL: ${line}`);
  if (found.length > 0) process.exit(1);
  console.log(`check-layout: ${files.length} files are fine`);
}
