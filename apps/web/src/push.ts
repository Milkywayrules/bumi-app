import type { ChannelList } from "@app/contract";
import { api, ApiError } from "./api.ts";

/** What this browser needs before it can show reminders. Null when it never will. */
export type PushNeeds = "nothing" | "home_screen" | "permission" | null;

export function pushNeeds(): PushNeeds {
  if ("PushManager" in window && "serviceWorker" in navigator && "Notification" in window)
    return Notification.permission === "denied" ? "permission" : "nothing";
  // An iPhone lets only an app on its Home Screen do this. An iPad calls itself a Mac, but a Mac has no touch.
  const isTouchApple =
    /iPhone|iPad/.test(navigator.userAgent) ||
    (navigator.userAgent.includes("Mac OS X") && navigator.maxTouchPoints > 1);
  return isTouchApple ? "home_screen" : null;
}

// Whose reminders this browser shows, and at which address. It outlives the session, so that they
// come back when the same person signs in again.
const place = "push";
type Kept = { person: string; address: string };
function kept(): Kept | null {
  try {
    const [person, address] = (localStorage.getItem(place) ?? "").split(" ");
    return person && address ? { person, address } : null;
  } catch {
    return null; // Such a browser cannot show reminders either.
  }
}
function keep(what: Kept | null) {
  try {
    if (what) localStorage.setItem(place, `${what.person} ${what.address}`);
    else localStorage.removeItem(place);
  } catch {
    // See above.
  }
}

/** The page may run no script from a text, so the one address that we use is named here. */
type Policy = { createScriptURL: (text: string) => string };
type TrustedTypes = { createPolicy: (name: string, rules: Policy) => Policy };
let policy: Policy | undefined;
function register() {
  const { trustedTypes } = window as { trustedTypes?: TrustedTypes };
  const rules: Policy = { createScriptURL: () => "/sw.js" };
  policy ??= trustedTypes?.createPolicy("service-worker", rules) ?? rules;
  return navigator.serviceWorker.register(policy.createScriptURL(""));
}

async function subscribe(key: string, isBroken: boolean): Promise<PushSubscription> {
  await register();
  const { pushManager } = await navigator.serviceWorker.ready;
  // The company knows this address no more, and the browser would give it to us again.
  if (isBroken) await (await pushManager.getSubscription())?.unsubscribe();
  const how = { userVisibleOnly: true, applicationServerKey: key };
  try {
    return await pushManager.subscribe(how);
  } catch (error) {
    const old = await pushManager.getSubscription();
    if (!old) throw error;
    // It belongs to a key that we no longer have.
    await old.unsubscribe();
    return pushManager.subscribe(how);
  }
}

/** While somebody presses the button. */
let turningOn = false;

type Connecting = { key: string; isBroken: boolean; isWanted?: () => boolean };
/** `isWanted` is asked again before each step that lasts, because a press can come in between. */
async function connect(
  person: string,
  { key, isBroken, isWanted = () => true }: Connecting,
): Promise<boolean> {
  const here = await subscribe(key, isBroken);
  const { endpoint, keys } = here.toJSON();
  if (isWanted()) {
    const { id } = await api.connectPush({
      address: endpoint!,
      key: keys!["p256dh"]!,
      secret: keys!["auth"]!,
    });
    if (isWanted()) {
      keep({ person, address: endpoint! });
      return true;
    }
    // It was turned off meanwhile, or on again with an address of its own. While a press is turning it on, it can
    // be about this same address, so nothing is taken away then.
    if (!turningOn && kept()?.address !== endpoint) await api.disconnect(id);
  }
  if (!turningOn && !kept()) await here.unsubscribe();
  return false;
}

/** Call it from a press, because a browser asks its question only then. */
export async function turnOnPush(
  person: string,
  how: Pick<Connecting, "key" | "isBroken">,
): Promise<"on" | "refused" | "failed"> {
  if ((await Notification.requestPermission()) !== "granted") return "refused";
  turningOn = true;
  try {
    await connect(person, how);
    rememberAsked();
    return "on";
  } catch (error) {
    // A browser can refuse for reasons of its own, such as a private window or no connection to its company. And
    // our server refuses the address of a company that it does not know.
    if (!(error instanceof ApiError) || error.code === "invalid") return "failed";
    throw error;
  } finally {
    turningOn = false;
  }
}

/** Turns the reminders of this browser off, for as long as nobody turns them on again. */
export async function turnOffPush(channelId: string) {
  const before = kept();
  // First, so that `keepPush` in another tab does not turn it on again meanwhile.
  keep(null);
  rememberAsked();
  try {
    await api.disconnect(channelId);
  } catch (error) {
    keep(before);
    throw error;
  }
  await forgetPush().catch(() => undefined);
}

/** Nobody after this person gets their reminders here, and none stays on the screen. */
export async function forgetPush() {
  keep(null);
  const here = await navigator.serviceWorker?.getRegistration();
  for (const shown of (await here?.getNotifications?.()) ?? []) shown.close();
  await (await here?.pushManager?.getSubscription())?.unsubscribe();
}

const askedPlace = "push-asked";
/** Whether somebody already said yes or no in this browser. */
export function wasAsked(): boolean {
  try {
    return localStorage.getItem(askedPlace) !== null;
  } catch {
    return true; // It could not remember a no, so it does not ask.
  }
}
export function rememberAsked() {
  try {
    localStorage.setItem(askedPlace, "1");
  } catch {
    // See above.
  }
}

const hashOf = async (address: string) => {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(address)));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace("=", "");
};

/**
 * Makes the server and this browser agree again, and says whether something changed. A browser gets another
 * address now and then, and a session ends. Then the reminders are turned on again for the same person. When
 * this browser does not show them, but the server sends them somewhere for it, that ends.
 */
export async function keepPush(person: string): Promise<boolean> {
  const before = kept();
  // Somebody else is here now, so nothing of the last person shows up any more.
  if (before && before.person !== person) await forgetPush();
  const start = kept()?.address;
  // A press can come in between, and it wins.
  const isWanted = () => !turningOn && kept()?.address === start;
  const { items, pushKey }: ChannelList = await api.channels();
  const mine = items.find(({ isThis }) => isThis);
  const canShow = pushNeeds() === "nothing" && Notification.permission === "granted";
  if (!start || !canShow) {
    if (!mine || !isWanted()) return false;
    await api.disconnect(mine.id);
    return true;
  }
  const here = await navigator.serviceWorker.getRegistration();
  const now = (await here?.pushManager.getSubscription())?.endpoint;
  const isOurs = now !== undefined && mine?.addressHash === (await hashOf(now));
  const isRight = isOurs && mine?.status === "on" && now === start;
  if (!pushKey || isRight || !isWanted()) return false;
  try {
    return await connect(person, { key: pushKey, isBroken: mine?.status === "broken", isWanted });
  } catch (error) {
    // Better none than at an address that is not ours. The next visit tries again.
    if (!mine || isOurs || !isWanted()) throw error;
    await api.disconnect(mine.id);
    return true;
  }
}
