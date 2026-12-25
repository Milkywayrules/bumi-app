import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { brand } from "@app/contract";

/** What this computer needs to come back. The keys open one home, and nothing else of the account. */
export type Kept = { server: string; connectionId: string; key: string; renewKey: string };

const folder = join(
  process.env["XDG_CONFIG_HOME"] ||
    (process.platform === "win32" && process.env["APPDATA"]) ||
    join(homedir(), ".config"),
  brand.command,
);
const file = join(folder, "connection.json");

export function kept(): Kept | null {
  try {
    const found = JSON.parse(readFileSync(file, "utf8")) as Kept;
    return [found.server, found.connectionId, found.key, found.renewKey].every(
      (one) => typeof one === "string",
    )
      ? found
      : null;
  } catch {
    return null; // not there, or broken, and then only signing in again helps
  }
}

/** Only this user can read the file. Another command that reads it now sees the old one or the new one, never half. */
export function keep(what: Kept): void {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const next = `${file}.${process.pid}`;
  writeFileSync(next, `${JSON.stringify(what, null, 2)}\n`, { mode: 0o600 });
  renameSync(next, file);
}

export const forget = () => rmSync(file, { force: true });
