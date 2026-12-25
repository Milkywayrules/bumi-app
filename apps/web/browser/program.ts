import { createHash, randomBytes } from "node:crypto";
import { test } from "./test.ts";

/** How our command line tool asks to be let in, and gets its key for the answer. */
export function programAt(returnTo: string, more: Record<string, string> = {}) {
  const { baseURL } = test.info().project.use;
  const verifier = randomBytes(32).toString("base64url");
  const asked = new URLSearchParams({
    response_type: "code",
    client_id: "cli",
    redirect_uri: returnTo,
    scope: "read write offline_access",
    state: "abc",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    resource: `${baseURL}/api`,
    ...more,
  });
  const keyFor = async (code: string): Promise<string> => {
    const answer = await fetch(`${baseURL}/api/auth/oauth2/token`, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: "cli",
        code,
        code_verifier: verifier,
        redirect_uri: returnTo,
      }),
    });
    return (await answer.json()).access_token;
  };
  return { address: `/api/auth/oauth2/authorize?${asked}`, keyFor };
}
