import { randomUUID } from "node:crypto";
import { errorStatus, health, limits, type Problem } from "@app/contract";
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { binCommands } from "../commands/bin.ts";
import { historyCommands } from "../commands/history.ts";
import { accountCommands } from "../commands/account.ts";
import { homeCommands } from "../commands/at-home.ts";
import { connectionsCommands, oauthPaths, programOf } from "../commands/connections.ts";
import { claimsCommands } from "../commands/claims.ts";
import { closingCommands } from "../commands/closing.ts";
import { costsCommands } from "../commands/costs.ts";
import { datesCommands } from "../commands/dates.ts";
import { deletionsCommands } from "../commands/deletions.ts";
import { entriesCommands } from "../commands/entries.ts";
import { downloadsCommands } from "../commands/downloads.ts";
import { filesCommands, isUpload } from "../commands/files.ts";
import { homesCommands } from "../commands/homes.ts";
import { meCommands } from "../commands/me.ts";
import { messagesCommands, stopEmailsPath } from "../commands/messages.ts";
import { peopleCommands } from "../commands/people.ts";
import { schedulesCommands } from "../commands/schedules.ts";
import { shareCommands } from "../commands/share.ts";
import { personOf, signInCommands, type SignInNeeds } from "../commands/sign-in.ts";
import { thingsCommands } from "../commands/things.ts";
import { type Bot, webhookPath } from "../telegram/bot.ts";
import { telegramWebhook } from "../telegram/webhook.ts";
import { aiApps, mcpPath } from "../mcp/route.ts";
import { insideCalls } from "../mcp/inside.ts";
import type { FileStorage } from "../files/storage.ts";
import type { Pool } from "pg";
import { errorKind, log } from "../log.ts";
import type { FetchDescription } from "../sign-in/ai-app.ts";
import type { storedKey } from "../sign-in/library.ts";
import { commands, type Env } from "./command.ts";
import { Refusal } from "./refusal.ts";

export type Needs = SignInNeeds & {
  /** Where the page is. Only it may change something. */
  publicUrl: string;
  /** A test can say what time it is. */
  now?: () => Date;
  /** The login app_ai, for programs. */
  ai: Pool;
  storedKey: ReturnType<typeof storedKey>;
  version: string;
  files: FileStorage;
  /** How to get the description of an AI app that asks to be let in. */
  getDescription: FetchDescription;
  /** Null when this environment has none, and then nobody is offered Telegram. */
  bot: Bot | null;
  /** Whether the database answers and has the tables that this version needs. */
  isReady: () => Promise<boolean>;
};

const answers = (description: string) => ({
  description,
  content: { "application/json": { schema: health } },
});
const healthRoute = createRoute({
  method: "get",
  path: "/api/health",
  operationId: "getHealth",
  responses: { 200: answers("Works"), 503: answers("The database is away, or its tables are too old") },
});

export function createApp(needs: Needs): OpenAPIHono<Env> {
  const { version, isReady, publicUrl, library, web, ai, seal, files } = needs;
  const app = new OpenAPIHono<Env>();
  const inside = insideCalls();

  app.use(async (c, next) => {
    const started = performance.now();
    // Made here, because a caller could put anything into a header.
    c.set("requestId", randomUUID());
    c.set("inside", inside.callerOf(c.req.raw));
    await next();
    c.header("X-Request-Id", c.get("requestId"));
    c.header("Strict-Transport-Security", "max-age=31536000");
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    c.header("Cache-Control", "no-store");
    c.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    log("request", {
      requestId: c.get("requestId"),
      method: c.req.method,
      route: knownRoute(c), // never the address itself, because it can hold ids or typed text
      status: c.res.status,
      ms: Math.round(performance.now() - started),
    });
  });
  const small = bodyLimit({
    maxSize: limits.bodyBytes,
    onError: (c) => refuse(c, new Refusal("too_large")),
  });
  // A file is larger, and its command counts for itself, after it knows who sends it.
  app.use((c, next) => (isUpload(c.req.path) ? next() : small(c, next)));
  app.use(async (c, next) => {
    const changes = c.req.method !== "GET" && c.req.method !== "HEAD";
    // A browser names the page that asks, and no other page can write our name there.
    // A mail program has no page. It sends a signed token and no cookie, so there is nothing to steal.
    // Telegram has neither, and says a secret that we gave it.
    // A program says a key, which no browser adds by itself, and then its cookie does not count.
    if ([stopEmailsPath, webhookPath, oauthPaths.token, mcpPath].includes(c.req.path)) return next();
    if (hasKey(c) || c.get("inside")) return next();
    if (changes && c.req.header("Origin") !== publicUrl) return refuse(c, new Refusal("wrong_origin"));
    await next();
  });

  app.openapi(healthRoute, async (c) => {
    const ready = await isReady();
    return c.json({ status: ready ? "ok" : "not_ready", version } as const, ready ? 200 : 503);
  });

  const [inBrowser, asProgram] = [personOf(library), programOf(needs)];
  const ours = commands(app, (c) => {
    const known = c.get("inside");
    if (known) return Promise.resolve(known);
    return hasKey(c) ? asProgram(c) : inBrowser(c);
  });
  const mustBeFresh = signInCommands(ours, needs);
  const now = needs.now ?? (() => new Date());
  meCommands(ours, web, now);
  accountCommands(ours, needs, mustBeFresh);
  messagesCommands(ours, needs, mustBeFresh);
  const homes = homeCommands(ours, { web, ai, seal }, now);
  const { atHome } = homes;
  homesCommands(ours, atHome, web);
  connectionsCommands(app, ours, homes, needs, mustBeFresh);
  peopleCommands(ours, homes, web, mustBeFresh);
  thingsCommands(atHome);
  schedulesCommands(atHome);
  datesCommands(atHome);
  entriesCommands(atHome);
  costsCommands(atHome);
  filesCommands(ours, homes, files);
  downloadsCommands(ours, homes, needs, mustBeFresh);
  historyCommands(atHome);
  if (needs.bot) telegramWebhook(app, needs.bot, homes, needs, now);
  binCommands(atHome);
  deletionsCommands(atHome, needs.publicUrl, mustBeFresh);
  shareCommands(homes);
  closingCommands(atHome, mustBeFresh);
  claimsCommands(atHome, mustBeFresh);
  aiApps(app, needs, (request, person) => app.fetch(inside.as(person, request)), now);

  app.notFound((c) => refuse(c, new Refusal("not_found")));
  app.onError((error, c) => {
    if (error instanceof Refusal) return refuse(c, error);
    log("request failed", { requestId: c.get("requestId"), ...errorKind(error) });
    return refuse(c, new Refusal("broken"));
  });
  return app;
}

const hasKey = (c: Context) => c.req.header("Authorization") !== undefined;

function knownRoute(c: Context): string {
  const path = c.req.matchedRoutes.findLast((route) => route.path !== "/*")?.path;
  return path ?? "none";
}

/** Every error leaves the server in this one form. */
function refuse(c: Context, { code, more }: Refusal): Response {
  const status = errorStatus[code];
  const body: Problem = { type: "about:blank", status, code, ...more, requestId: c.get("requestId") };
  const wait = more.params?.["seconds"];
  if (typeof wait === "number") c.header("Retry-After", String(wait));
  return c.body(JSON.stringify(body), status, { "Content-Type": "application/problem+json" });
}
