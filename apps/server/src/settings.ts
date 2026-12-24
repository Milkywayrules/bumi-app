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
  // The times in docs/plan/hosting.md fit the default. A test cannot wait that long.
  SIGN_EVERY_SECONDS: z.coerce.number().int().min(1).max(300).default(300),
});

const mail = {
  MAIL_FROM: z.string().min(3).optional(),
  MAIL_PER_DAY: z.coerce.number().int().min(1).default(100),
  RESEND_API_KEY: z.string().min(1).optional(),
};

const parts = {
  server: everyPart.extend({
    PORT: z.coerce.number().int().min(0).max(65535).default(3000),
    DATABASE_WEB_URL: databaseUrlOf("app_web"),
    DATABASE_AUTH_URL: databaseUrlOf("app_auth"),
    // Signs cookies and hides what we count. A new one signs everybody out.
    AUTH_SECRET: z.string().min(32),
    // Which header holds the address of the caller. Only our own proxy may set it.
    TRUSTED_IP_HEADER: z.string().default("x-real-ip"),
    // Who may make an account: addresses with commas between them, or * for everybody.
    SIGN_UP_EMAILS: z
      .string()
      .transform((list) => list.split(",").map((address) => address.trim().toLowerCase()))
      .refine((list) => list[0] === "*" || list.every((address) => z.email().safeParse(address).success))
      .optional(),
    ...mail,
  }),
  worker: everyPart.extend({
    ...mail,
    DATABASE_ADMIN_URL: databaseUrl,
    DATABASE_WORKER_URL: databaseUrlOf("app_worker"),
    // The worker gives each login its password, so it knows all of them.
    DATABASE_WEB_URL: databaseUrlOf("app_web"),
    DATABASE_AI_URL: databaseUrlOf("app_ai"),
    DATABASE_AUTH_URL: databaseUrlOf("app_auth"),
    DATABASE_BACKUP_URL: databaseUrlOf("app_backup"),
  }),
  ops: everyPart.extend({
    DATABASE_BACKUP_URL: databaseUrlOf("app_backup"),
    BACKUP_KEY: z.string().regex(/^[0-9a-f]{64}$/i),
    BACKUP_S3_ENDPOINT: z.url({ protocol: /^https?$/ }).transform((url) => url.replace(/\/+$/, "")),
    BACKUP_S3_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/),
    BACKUP_S3_ACCESS_KEY_ID: z.string().min(1),
    BACKUP_S3_SECRET_ACCESS_KEY: z.string().min(1),
  }),
};

const everyName = new Set(Object.values(parts).flatMap((part) => Object.keys(part.shape)));

type Part = keyof typeof parts;
export type Settings<P extends Part> = z.output<(typeof parts)[P]>;

/** Reads the settings of one part. A mistake names the settings and never shows a value. */
export function readSettings<P extends Part>(part: P, env: NodeJS.ProcessEnv): Settings<P> {
  // An empty setting is a forgotten one, also when only spaces were pasted.
  const filled = Object.fromEntries(Object.entries(env).filter(([, value]) => value?.trim()));
  // Some hosts give every part the settings of all. Then one hole in the server would open every door.
  const foreign = Object.keys(filled).filter(
    (name) => /^SERVICE_(PASSWORD|HEX)/.test(name) || (everyName.has(name) && !(name in parts[part].shape)),
  );
  if (foreign.length > 0) {
    throw new StartError(`These settings belong to other parts: ${foreign.toSorted().join(", ")}`);
  }
  const result = parts[part].safeParse(filled);
  const wrong = new Set(result.error?.issues.map((issue) => String(issue.path[0])));
  if (result.data && result.data.APP_ENV !== "local") {
    if (!result.data.PUBLIC_URL.startsWith("https:")) wrong.add("PUBLIC_URL");
    if (!result.data.HEALTHCHECKS_URL.startsWith("https:")) wrong.add("HEALTHCHECKS_URL");
    if (!result.data.HEALTHCHECKS_PING_KEY) wrong.add("HEALTHCHECKS_PING_KEY");
    if (part !== "ops") {
      const { MAIL_FROM, RESEND_API_KEY } = result.data as Settings<"worker">;
      if (!MAIL_FROM) wrong.add("MAIL_FROM");
      if (!RESEND_API_KEY) wrong.add("RESEND_API_KEY");
    }
    if (part === "server" && !(result.data as Settings<"server">).SIGN_UP_EMAILS) wrong.add("SIGN_UP_EMAILS");
    const storage = (result.data as Partial<Settings<"ops">>).BACKUP_S3_ENDPOINT;
    if (storage && !storage.startsWith("https:")) wrong.add("BACKUP_S3_ENDPOINT");
  }
  if (!result.data || wrong.size > 0) {
    throw new StartError(`These settings are missing or wrong: ${[...wrong].toSorted().join(", ")}`);
  }
  return result.data as Settings<P>;
}
