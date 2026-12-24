import { z } from "zod";
import { StartError } from "./process.ts";

// `abort`, because the check of the login below cannot read an address that is not one.
const databaseUrl = z.url({ protocol: /^postgres(ql)?$/, abort: true });
// Each door has its own login. With the administrator here, every wall would be gone without a word.
const databaseUrlOf = (login: string) =>
  databaseUrl.refine((text) => {
    const { username, password, searchParams } = new URL(text);
    return (
      username === login && password !== "" && !searchParams.has("user") && !searchParams.has("password")
    );
  });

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
    PORT: z.coerce.number().int().min(0).max(65535).default(3000),
    DATABASE_WEB_URL: databaseUrlOf("app_web"),
  }),
  worker: everyPart.extend({
    DATABASE_ADMIN_URL: databaseUrl,
    DATABASE_WORKER_URL: databaseUrlOf("app_worker"),
    // The worker gives each login its password, so it knows all of them.
    DATABASE_WEB_URL: databaseUrlOf("app_web"),
    DATABASE_AI_URL: databaseUrlOf("app_ai"),
    DATABASE_AUTH_URL: databaseUrlOf("app_auth"),
    DATABASE_BACKUP_URL: databaseUrlOf("app_backup"),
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
    if (!result.data.HEALTHCHECKS_URL.startsWith("https:")) wrong.add("HEALTHCHECKS_URL");
    if (!result.data.HEALTHCHECKS_PING_KEY) wrong.add("HEALTHCHECKS_PING_KEY");
  }
  if (!result.data || wrong.size > 0) {
    throw new StartError(`These settings are missing or wrong: ${[...wrong].toSorted().join(", ")}`);
  }
  return result.data as Settings<P>;
}
