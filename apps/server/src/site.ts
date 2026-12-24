import { errorKind, log } from "./log.ts";

/** Whether the page and the API open at the public address, through the proxy and with its certificate. */
export async function siteOpens(publicUrl: string): Promise<boolean> {
  for (const path of ["/", "/api/health"]) {
    try {
      const answer = await fetch(publicUrl + path, { signal: AbortSignal.timeout(10_000) });
      await answer.body?.cancel();
      if (!answer.ok) {
        log("site does not open", { path, status: answer.status });
        return false;
      }
    } catch (error) {
      log("site does not open", { path, ...errorKind(error) });
      return false;
    }
  }
  return true;
}
