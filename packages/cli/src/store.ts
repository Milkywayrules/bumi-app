import { randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { brand } from "@app/contract";

/** What this computer needs to come back. The keys open one home, and nothing else of the account. */
export type Kept = { server: string; connectionId: string; key: string; renewKey: string };

const folder = join(
  process.env["XDG_CONFIG_HOME"] ||
    (process.platform === "win32" && process.env["LOCALAPPDATA"]) ||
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
  chmodSync(folder, 0o700); // it can have been there already
  const next = `${file}.${randomUUID()}`;
  try {
    // Never into something that somebody else put there.
    writeFileSync(next, `${JSON.stringify(what, null, 2)}\n`, { mode: 0o600, flag: "wx" });
    renameSync(next, file);
  } finally {
    rmSync(next, { force: true });
  }
}

/** Also what a command left behind that was stopped while it wrote. */
export function forget(): void {
  rmSync(file, { force: true });
  try {
    for (const name of readdirSync(folder))
      if (name.startsWith("connection.json.")) rmSync(join(folder, name), { force: true });
  } catch {
    // Without a folder there is nothing to forget.
  }
}
