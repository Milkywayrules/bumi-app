import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { Client } from "pg";
import type { TestProject } from "vitest/node";
import { migrate } from "../src/db/migrate.ts";
import type { LoginUrls } from "../src/db/roles.ts";

declare module "vitest" {
  interface ProvidedContext {
    adminUrl: string;
    passwords: string;
  }
}

/** The same database as in deploy/compose.test.yaml. */
const image = "postgres:18-alpine@sha256:8b91ad9fee480dd9c050dd82285299bd6922db2a7cf19afb00fdb936ec561ce5";

const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8" }).trim();

/** For Vitest: one PostgreSQL for this run, and one ready database that tests copy. */
export default async function setup(project: TestProject): Promise<() => void> {
  const { adminUrl, password, stop } = await startPostgres();
  project.provide("adminUrl", adminUrl);
  project.provide("passwords", password);
  return stop;
}

/** Starts an empty PostgreSQL in Docker, with one ready database called `template_app`. */
export async function startPostgres() {
  const password = randomBytes(12).toString("hex");
  const id = docker(
    "run",
    "--detach",
    "--rm",
    "--env",
    `POSTGRES_PASSWORD=${password}`,
    "--publish",
    "127.0.0.1::5432",
    "--tmpfs",
    "/var/lib/postgresql",
    image,
    "-c",
    "fsync=off",
    "-c",
    "max_connections=200",
  );
  const stop = () => void docker("rm", "--force", id);
  try {
    const port = docker("port", id, "5432").split(":").at(-1);
    const adminUrl = `postgres://postgres:${password}@127.0.0.1:${port}/postgres`;
    await untilItAnswers(adminUrl);
    await query(adminUrl, "create database template_app");
    await migrate(at(adminUrl, "template_app"), loginUrls(at(adminUrl, "template_app"), password));
    return { adminUrl, password, stop };
  } catch (error) {
    stop();
    throw error;
  }
}

export function at(url: string, database: string): string {
  const copy = new URL(url);
  copy.pathname = `/${database}`;
  return copy.href;
}

export function loginUrls(adminUrl: string, password: string): LoginUrls {
  const url = (user: string) => Object.assign(new URL(adminUrl), { username: user, password }).href;
  return {
    app_web: url("app_web"),
    app_ai: url("app_ai"),
    app_auth: url("app_auth"),
    app_worker: url("app_worker"),
    app_backup: url("app_backup"),
  };
}

/** Runs it as the administrator. Gives back the rows, of the last statement if there are several. */
export async function query(
  url: string,
  text: string,
  values?: unknown[],
): Promise<Record<string, unknown>[]> {
  const db = new Client({ connectionString: url });
  await db.connect();
  const result = await db.query(text, values).finally(() => db.end());
  return (Array.isArray(result) ? result.at(-1) : result).rows;
}

async function untilItAnswers(url: string) {
  for (let tries = 0; ; tries++) {
    try {
      return void (await query(url, "select 1"));
    } catch (error) {
      if (tries > 100) throw error;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
}
