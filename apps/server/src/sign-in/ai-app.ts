import { validateClientIdUrl } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import type { Pool } from "pg";
import { z } from "zod";
import { errorKind, log } from "../log.ts";
import { scopes } from "./library.ts";

/** Gets the description of an AI app. The one of the library only goes to public addresses, and never follows. */
export type FetchDescription = (url: string, init: RequestInit) => Promise<Response>;

const maxBytes = 20 * 1024;
const text = z.string().max(500);
/** What an AI app says about itself at the address that is its name. We leave out everything that we do not use. */
const description = z.object({
  client_id: text,
  client_name: z.string().max(200).optional(),
  redirect_uris: z.array(text).min(1).max(20),
  token_endpoint_auth_method: z.string().optional(),
  token_endpoint_auth_methods_supported: z.array(z.string()).optional(),
});

/** An AI app on the web, or a program on the computer of the person that waits for the answer there. */
export const isOnComputer = ({ protocol, hostname }: URL) =>
  protocol === "http:" && ["127.0.0.1", "[::1]", "localhost"].includes(hostname);
const mayReturnTo = (address: string) => {
  if (!URL.canParse(address)) return false;
  const url = new URL(address);
  return (url.protocol === "https:" || isOnComputer(url)) && !url.username && !address.includes("#");
};

/** The name of an AI app is an address, which nobody else can use. */
export const isAiApp = (clientId: string) => clientId.startsWith("https://");
/** Where its description stands, such as claude.ai, or null for our own tool. Many people can share a host. */
export const hostOf = (clientId: string) => (isAiApp(clientId) ? new URL(clientId).host : null);

/**
 * Knows an AI app by the description at its address, and reads it again after an hour. There is no secret in
 * it, so everybody can ask with this name. The answer still goes only to an address from the description.
 */
export async function learnAiApp(
  auth: Pool,
  get: FetchDescription,
  clientId: string,
  mayFetch: () => Promise<void>,
): Promise<boolean> {
  if (clientId.length > 500 || validateClientIdUrl(clientId) !== null) return false;
  // The page shows this address, so it has to look like one, without spaces and in its only spelling.
  const url = new URL(clientId);
  if (url.href !== clientId || url.port) return false;
  const { rowCount } = await auth.query(
    "select from auth.oauth_client where client_id = $1 and updated_at > now() - interval '1 hour'",
    [clientId],
  );
  if (rowCount) return true;
  await mayFetch();
  const found = await read(get, clientId).catch((error: unknown) => {
    log("the description of an AI app did not come", errorKind(error));
    return null;
  });
  if (!found) return false;
  // `native` lets a program on a computer wait at any port, and asks for nothing else that we do not check.
  await auth.query(
    `insert into auth.oauth_client
       (client_id, name, redirect_uris, scopes, grant_types, response_types, token_endpoint_auth_method, application_type, require_pkce)
     values ($1, $2, $3, $4, '{authorization_code,refresh_token}', '{code}', 'none', 'native', true)
     on conflict (client_id) do update set name = excluded.name, redirect_uris = excluded.redirect_uris, updated_at = now()`,
    [clientId, found.name, found.returnTo, scopes],
  );
  return true;
}

async function read(get: FetchDescription, clientId: string) {
  const signal = AbortSignal.timeout(5000);
  const answer = await get(clientId, { headers: { Accept: "application/json" }, redirect: "manual", signal });
  const isJson = /^application\/([\w.-]+\+)?json\s*(;|$)/i.test(answer.headers.get("Content-Type") ?? "");
  if (answer.status !== 200 || !isJson || !answer.body) {
    await answer.body?.cancel();
    return null;
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of answer.body) {
    size += chunk.byteLength;
    if (size > maxBytes) return null;
    chunks.push(chunk);
  }
  const said = description.safeParse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  if (!said.success || said.data.client_id !== clientId) return null;
  const { client_name, redirect_uris, token_endpoint_auth_method, ...more } = said.data;
  // It proves itself with PKCE and with where it waits for the answer. A key of its own would add nothing here.
  const ways = more.token_endpoint_auth_methods_supported ?? [token_endpoint_auth_method ?? "none"];
  const returnTo = redirect_uris.filter(mayReturnTo);
  if (!ways.includes("none") || returnTo.length === 0) return null;
  return { name: cleanName(client_name ?? ""), returnTo };
}

/** Without anything that hides, turns the line around, starts a new one or ends our quotation marks. */
const cleanName = (name: string) =>
  name
    .toWellFormed()
    .replaceAll("’", "'")
    .replaceAll(/[\p{C}\p{Zl}\p{Zp}\p{Pi}\p{Pf}„‟"″‶〝〞〟＂❝❞ʺ]+/gu, " ")
    .replaceAll(/\s+/g, " ")
    .trim()
    .slice(0, 40)
    .toWellFormed();

export const fromPublicAddress: FetchDescription = async (url, init) =>
  fetchClientMetadataResource(url, init);
