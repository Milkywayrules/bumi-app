import { randomUUID } from "node:crypto";
import { type ErrorCode, errorStatus, health, limits, type Problem } from "@app/contract";
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { errorKind, log } from "../log.ts";

export type Needs = {
  version: string;
  /** Whether the database answers and has the tables that this version needs. */
  isReady: () => Promise<boolean>;
};
type Env = { Variables: { requestId: string } };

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

export function createApp({ version, isReady }: Needs): OpenAPIHono<Env> {
  const app = new OpenAPIHono<Env>();

  app.use(async (c, next) => {
    const started = performance.now();
    // Made here, because a caller could put anything into a header.
    c.set("requestId", randomUUID());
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
  app.use(bodyLimit({ maxSize: limits.bodyBytes, onError: (c) => refuse(c, "too_large") }));

  app.openapi(healthRoute, async (c) => {
    const ready = await isReady();
    return c.json({ status: ready ? "ok" : "not_ready", version } as const, ready ? 200 : 503);
  });

  app.notFound((c) => refuse(c, "not_found"));
  app.onError((error, c) => {
    log("request failed", { requestId: c.get("requestId"), ...errorKind(error) });
    return refuse(c, "broken");
  });
  return app;
}

function knownRoute(c: Context): string {
  const path = c.req.matchedRoutes.findLast((route) => route.path !== "/*")?.path;
  return path ?? "none";
}

/** Every error leaves the server in this one form. */
function refuse(c: Context, code: ErrorCode, more: Pick<Problem, "params" | "fields"> = {}): Response {
  const status = errorStatus[code];
  const body: Problem = { type: "about:blank", status, code, ...more, requestId: c.get("requestId") };
  return c.body(JSON.stringify(body), status, { "Content-Type": "application/problem+json" });
}
