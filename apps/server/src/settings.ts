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

// From @BotFather. Without it nobody is offered Telegram.
const telegram = {
  TELEGRAM_BOT_TOKEN: z
    .string()
    .regex(/^\d{5,20}:[\w-]{30,60}$/)
    .optional(),
  // A test has a stand-in.
  TELEGRAM_API_URL: z.url({ protocol: /^https?$/ }).default("https://api.telegram.org"),
};

const bucketUrl = z.url({ protocol: /^https?$/ }).transform((url) => url.replace(/\/+$/, ""));
const bucketName = z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/);
// The proofs. A local computer without a storage keeps them in memory.
const files = {
  S3_ENDPOINT: bucketUrl.optional(),
  S3_BUCKET: bucketName.optional(),
  S3_ACCESS_KEY_ID: z.string().min(1).optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
};
// What only a local computer can do without.
const neededForMailAndFiles = ["MAIL_FROM", "RESEND_API_KEY", ...Object.keys(files)] as const;

const parts = {
  server: everyPart.extend({
    PORT: z.coerce.number().int().min(0).max(65535).default(3000),
    DATABASE_WEB_URL: databaseUrlOf("app_web"),
    DATABASE_AI_URL: databaseUrlOf("app_ai"),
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
    ...telegram,
    ...files,
  }),
  worker: everyPart.extend({
    ...mail,
    ...telegram,
    ...files,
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
    BACKUP_S3_ENDPOINT: bucketUrl,
    BACKUP_S3_BUCKET: bucketName,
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
  // Half a storage is a mistake everywhere.
  if (Object.keys(files).some((name) => filled[name]))
    for (const name of Object.keys(files)) if (!filled[name]) wrong.add(name);
  if (result.data && result.data.APP_ENV !== "local") {
    if (!result.data.PUBLIC_URL.startsWith("https:")) wrong.add("PUBLIC_URL");
    if (!result.data.HEALTHCHECKS_URL.startsWith("https:")) wrong.add("HEALTHCHECKS_URL");
    if (!result.data.HEALTHCHECKS_PING_KEY) wrong.add("HEALTHCHECKS_PING_KEY");
    if (part !== "ops") {
      if (!(result.data as Settings<"worker">).TELEGRAM_API_URL.startsWith("https:"))
        wrong.add("TELEGRAM_API_URL");
      for (const name of neededForMailAndFiles) if (!(name in result.data)) wrong.add(name);
    }
    if (part === "server" && !(result.data as Settings<"server">).SIGN_UP_EMAILS) wrong.add("SIGN_UP_EMAILS");
    for (const name of ["S3_ENDPOINT", "BACKUP_S3_ENDPOINT"]) {
      const url = (result.data as Record<string, unknown>)[name];
      if (typeof url === "string" && !url.startsWith("https:")) wrong.add(name);
    }
  }
  if (!result.data || wrong.size > 0) {
    throw new StartError(`These settings are missing or wrong: ${[...wrong].toSorted().join(", ")}`);
  }
  return result.data as Settings<P>;
}
