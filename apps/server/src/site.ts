import { health } from "@app/contract";
import { errorKind, log } from "./log.ts";

/** Whether the page and the API open at the public address, through the proxy and with its certificate. */
export async function siteOpens(publicUrl: string): Promise<boolean> {
  try {
    const page = await fetch(publicUrl, { signal: AbortSignal.timeout(10_000) });
    await page.body?.cancel();
    // A wrong rule in the proxy could answer with the page, so the answer has to be ours.
    const api = await fetch(`${publicUrl}/api/health`, { signal: AbortSignal.timeout(10_000) });
    const answer = health.safeParse(await api.json().catch(() => null));
    const opens = page.ok && api.ok && answer.data?.status === "ok";
    if (!opens) log("site does not open", { page: page.status, api: api.status, ours: answer.success });
    return opens;
  } catch (error) {
    log("site does not open", errorKind(error));
    return false;
  }
}
