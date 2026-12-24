import { errorKind, log } from "./log.ts";
import type { Settings } from "./settings.ts";

/** The signs of life from docs/plan/hosting.md. When one stays away, the alarm service writes to the owner. */
type Sign = "site" | "reminders" | "mail" | "backup";

/** Tells the alarm service that something works. Only the name of the sign leaves the server. */
export async function signOfLife(settings: Settings<"server" | "worker" | "ops">, sign: Sign): Promise<void> {
  if (!settings.HEALTHCHECKS_PING_KEY) return;
  try {
    const key = encodeURIComponent(settings.HEALTHCHECKS_PING_KEY);
    const answer = await fetch(`${settings.HEALTHCHECKS_URL}/${key}/${sign}?create=1`, {
      method: "POST",
      redirect: "error", // the key stands in the address
      signal: AbortSignal.timeout(10_000),
    });
    await answer.body?.cancel();
    if (!answer.ok) log("alarm service refused", { sign, status: answer.status });
  } catch (error) {
    // The service notices by itself that the sign is missing.
    log("alarm service not reached", { sign, ...errorKind(error) });
  }
}
