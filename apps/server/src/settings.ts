import { z } from "zod";

const databaseUrl = z.url({ protocol: /^postgres(ql)?$/ });

const everyPart = z.object({
  // `local` is a computer of the crew or a test, never a deployment.
  APP_ENV: z.enum(["local", "staging", "production"]),
  APP_VERSION: z.string().min(1).default("dev"),
  PUBLIC_URL: z.url({ protocol: /^https?$/ }).transform((url) => new URL(url).origin),
  // One key for each environment. Without it nobody hears an alarm.
  HEALTHCHECKS_PING_KEY: z.string().min(1).optional(),
  HEALTHCHECKS_URL: z.url({ protocol: /^https?$/ }).default("https://hc-ping.com"),
});

const parts = {
  server: everyPart.extend({
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_WEB_URL: databaseUrl,
  }),
  worker: everyPart.extend({
    DATABASE_ADMIN_URL: databaseUrl,
    DATABASE_WORKER_URL: databaseUrl,
    // The worker gives each login its password, so it knows all of them.
    DATABASE_WEB_URL: databaseUrl,
    DATABASE_AI_URL: databaseUrl,
    DATABASE_AUTH_URL: databaseUrl,
    DATABASE_BACKUP_URL: databaseUrl,
  }),
};

type Part = keyof typeof parts;
export type Settings<P extends Part> = z.output<(typeof parts)[P]>;

/** Reads the settings of one part. A mistake names the settings and never shows a value. */
export function readSettings<P extends Part>(part: P, env: NodeJS.ProcessEnv): Settings<P> {
  // An empty setting is a forgotten one.
  const filled = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ""));
  const result = parts[part].safeParse(filled);
  const wrong = new Set(result.error?.issues.map((issue) => String(issue.path[0])));
  if (result.data && result.data.APP_ENV !== "local") {
    if (!result.data.PUBLIC_URL.startsWith("https:")) wrong.add("PUBLIC_URL");
    if (!result.data.HEALTHCHECKS_PING_KEY) wrong.add("HEALTHCHECKS_PING_KEY");
  }
  if (!result.data || wrong.size > 0) {
    throw new SettingsError(`These settings are missing or wrong: ${[...wrong].toSorted().join(", ")}`);
  }
  return result.data as Settings<P>;
}

export class SettingsError extends Error {}
