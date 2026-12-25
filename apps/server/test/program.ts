import { createHash, randomBytes } from "node:crypto";
import type { createApp } from "../src/http/app.ts";
import { type Browser, publicUrl } from "./client.ts";

export const returnTo = "http://127.0.0.1:53682/return";
export type Keys = { access_token: string; refresh_token: string };

const allow = (browser: Browser, request: string, homeId: string, canWrite = true) =>
  browser.send("POST", "/api/v1/connections", { request, homeId, canWrite });

/** What a program does, from asking to be let in to calling the API. */
export function programsOf(app: ReturnType<typeof createApp>) {
  const token = async (form: Record<string, string>) => {
    const answer = await app.request("/api/auth/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: "cli", ...form }).toString(),
    });
    return { status: answer.status, body: (await answer.json()) as Keys & { error: string } };
  };

  const renew = (key: string) => token({ grant_type: "refresh_token", refresh_token: key });

  /** A program that asks, as our command line tool does. */
  function newProgram() {
    const verifier = randomBytes(32).toString("base64url");
    const asked = {
      response_type: "code",
      client_id: "cli",
      redirect_uri: returnTo,
      scope: "read write offline_access",
      state: "a state",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      resource: `${publicUrl}/api`,
    };
    const ask = async (browser: Browser, changed: Record<string, string> = {}) => {
      const search = new URLSearchParams({ ...asked, ...changed });
      const answer = await browser.send("GET", `/api/auth/oauth2/authorize?${search}`);
      const url = new URL(answer.headers.get("Location")!, publicUrl);
      return { status: answer.status, url, request: url.search.slice(1) };
    };
    const redeem = (code: string, changed: Record<string, string> = {}) =>
      token({
        grant_type: "authorization_code",
        code,
        code_verifier: verifier,
        redirect_uri: returnTo,
        ...changed,
      });
    return { ask, redeem };
  }
  /** Calls the API with a key and no cookie. */
  const callWith = (key: string) => async (method: string, path: string, body?: unknown) => {
    const answer = await app.request(`/api/v1${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await answer.text();
    return { status: answer.status, body: text ? JSON.parse(text) : null };
  };

  async function connect(browser: Browser, homeId: string, canWrite = true) {
    const program = newProgram();
    const { request } = await program.ask(browser);
    const { status, body } = await allow(browser, request, homeId, canWrite);
    if (status !== 200) throw new Error(JSON.stringify(body));
    const { body: keys } = await program.redeem(new URL(body.url).searchParams.get("code")!);
    const call = callWith(keys.access_token);
    const { body: me } = await call("GET", "/connection");
    return { ...program, keys, call, id: me.id as string, me };
  }

  return { token, renew, newProgram, allow, callWith, connect };
}
