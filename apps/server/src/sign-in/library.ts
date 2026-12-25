import { AsyncLocalStorage } from "node:async_hooks";
import { oauthProvider } from "@better-auth/oauth-provider";
import type { Pool } from "pg";
import { betterAuth } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { setSessionCookie } from "better-auth/cookies";
import { drizzle } from "drizzle-orm/node-postgres";
import { z } from "zod";
import {
  accounts,
  oauthAccessTokens,
  oauthClientAssertions,
  oauthClientResources,
  oauthClients,
  oauthConsents,
  oauthRefreshTokens,
  oauthResources,
  sessions,
  users,
  verifications,
} from "../db/tables.ts";
import { log } from "../log.ts";
import { sealWith } from "./seal.ts";

const days = 24 * 60 * 60;

/** What a program may ask for. Which home it gets, and whether it may change things there, the person decides. */
export const scopes = ["read", "write", "offline_access"] as const;

/** What a key opens. A key for one of our addresses is worth nothing at another. */
export const apiOf = (publicUrl: string) => `${publicUrl}/api`;
export const mcpOf = (publicUrl: string) => `${publicUrl}/mcp`;
/** How the library names itself in every answer. */
export const issuerOf = (publicUrl: string) => `${publicUrl}/api/auth`;

/** The connection that the person is making right now, so that the library writes it into the key. */
const chosen = new AsyncLocalStorage<string>();
export const withConnection = <T>(connectionId: string, work: () => Promise<T>) =>
  chosen.run(connectionId, work);

/** How a key is written in the database. */
export const storedKey = (secret: string) => (key: string, kind: string) =>
  sealWith(secret)("key of a program", kind, key);

/**
 * The library keeps the sessions and the keys of programs. Only two of its own addresses are open, those
 * that OAuth needs. Our commands call the rest, so its many other ways to sign in do not exist here.
 */
export function openLibrary(pool: Pool, { publicUrl, secret }: { publicUrl: string; secret: string }) {
  const secure = publicUrl.startsWith("https:");
  return betterAuth({
    baseURL: publicUrl,
    secret,
    database: drizzleAdapter(drizzle(pool), {
      provider: "pg",
      schema: {
        user: users,
        session: sessions,
        account: accounts,
        verification: verifications,
        oauthClient: oauthClients,
        oauthResource: oauthResources,
        oauthClientResource: oauthClientResources,
        oauthRefreshToken: oauthRefreshTokens,
        oauthAccessToken: oauthAccessTokens,
        oauthConsent: oauthConsents,
        oauthClientAssertion: oauthClientAssertions,
      },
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
    // What breaks inside goes to our own log. The library would print it whole, with the seals of keys.
    onAPIError: { throw: true, errorURL: `${publicUrl}/connect` },
    plugins: [
      { id: "ours", endpoints: { openSession } },
      oauthProvider({
        // One page does all of it: sign in, choose a home, say yes.
        loginPage: "/connect",
        consentPage: "/connect",
        postLogin: {
          page: "/connect",
          shouldRedirect: () => chosen.getStore() === undefined,
          consentReferenceId: () => chosen.getStore(),
        },
        scopes: [...scopes],
        grantTypes: ["authorization_code", "refresh_token"],
        resources: [
          { identifier: apiOf(publicUrl), name: "api" },
          { identifier: mcpOf(publicUrl), name: "mcp" },
        ],
        // `connections.ts` checks that a program asks for its own address.
        enforcePerClientResources: false,
        // We look at the connection in every call anyway. A signed key would only need more keys to guard.
        disableJwtPlugin: true,
        accessTokenExpiresIn: 10 * 60,
        refreshTokenExpiresIn: 30 * days,
        // Two commands at the same moment, or a line that broke. After that, a second use ends the connection.
        // `connections.ts` says no after 30.
        refreshTokenReuseInterval: 40,
        storeTokens: { hash: async (key, kind) => storedKey(secret)(key, kind) },
        schema: { oauthClient: { fields: { requirePKCE: "requirePkce" } } },
      }),
    ],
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
