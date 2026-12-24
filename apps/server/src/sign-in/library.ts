import type { Pool } from "pg";
import { betterAuth } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { setSessionCookie } from "better-auth/cookies";
import { drizzle } from "drizzle-orm/node-postgres";
import { z } from "zod";
import { accounts, sessions, users, verifications } from "../db/tables.ts";
import { log } from "../log.ts";

const days = 24 * 60 * 60;

/**
 * The library keeps the sessions, and later the connections of AI apps. None of its own
 * addresses are open: our commands call it, so its many other ways to sign in do not exist here.
 */
export function openLibrary(pool: Pool, { publicUrl, secret }: { publicUrl: string; secret: string }) {
  const secure = publicUrl.startsWith("https:");
  return betterAuth({
    baseURL: publicUrl,
    secret,
    database: drizzleAdapter(drizzle(pool), {
      provider: "pg",
      schema: { user: users, session: sessions, account: accounts, verification: verifications },
    }),
    session: { expiresIn: 30 * days, updateAge: days },
    advanced: {
      // With this prefix the browser takes the cookie only from us, over HTTPS, and for no other address.
      // A computer of the crew has no HTTPS.
      useSecureCookies: false,
      cookies: {
        session_token: { name: secure ? "__Host-session" : "session", attributes: { secure } },
      },
      database: { generateId: false }, // PostgreSQL makes them
      ipAddress: { disableIpTracking: true },
    },
    rateLimit: { enabled: false }, // ours stand in limit.ts
    telemetry: { enabled: false },
    // Its messages can hold an address.
    logger: { level: "error", log: () => log("sign-in library reports a mistake") },
    plugins: [{ id: "ours", endpoints: { openSession } }],
  });
}
export type Library = ReturnType<typeof openLibrary>;

/** Signs in somebody who proved that the address is theirs. No address leads here from outside. */
const openSession = createAuthEndpoint.serverOnly(
  { method: "POST", body: z.object({ email: z.string(), browser: z.string() }) },
  async (ctx) => {
    const { internalAdapter } = ctx.context;
    const { email, browser } = ctx.body;
    const find = async () => (await internalAdapter.findUserByEmail(email))?.user;
    const create = () =>
      internalAdapter.createUser({ email, name: "", emailVerified: true }, { method: "email-otp" });
    const user =
      (await find()) ??
      (await create().catch(async (error: unknown) => {
        // The same person was faster in another browser.
        const other = await find();
        if (!other) throw error;
        return other;
      }));
    const session = await internalAdapter.createSession(user.id, false, {
      userAgent: browser,
      ipAddress: "",
    });
    await setSessionCookie(ctx, { session, user });
    return { personId: user.id };
  },
);
