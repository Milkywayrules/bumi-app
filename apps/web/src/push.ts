import type { ChannelList } from "@app/contract";
import { api } from "./api.ts";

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
    return null; // Then they stay on for as long as the browser keeps the address.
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

async function subscribe(key: string): Promise<PushSubscription> {
  await register();
  const { pushManager } = await navigator.serviceWorker.ready;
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

async function connect(person: string, key: string) {
  const { endpoint, keys } = (await subscribe(key)).toJSON();
  await api.connectPush({ address: endpoint!, key: keys!["p256dh"]!, secret: keys!["auth"]! });
  keep({ person, address: endpoint! });
}

/** Call it from a press, because a browser asks its question only then. */
export async function turnOnPush(person: string, key: string): Promise<"on" | "refused" | "failed"> {
  if ((await Notification.requestPermission()) !== "granted") return "refused";
  try {
    await connect(person, key);
    return "on";
  } catch (error) {
    // A browser can refuse for reasons of its own, such as a private window or no connection to its company.
    if (error instanceof DOMException) return "failed";
    throw error;
  }
}

/** Nobody after this person gets their reminders here. */
export async function forgetPush() {
  keep(null);
  const here = await navigator.serviceWorker?.getRegistration();
  await (await here?.pushManager?.getSubscription())?.unsubscribe();
}

/** A browser changes its address now and then, and a session ends. This turns the reminders on again. */
export async function keepPush(person: string) {
  const before = kept();
  if (before?.person !== person || pushNeeds() !== "nothing" || Notification.permission !== "granted") return;
  const { items, pushKey }: ChannelList = await api.channels();
  const here = await navigator.serviceWorker.getRegistration();
  const now = await here?.pushManager.getSubscription();
  const isOn = items.some(({ isThis, status }) => isThis && status === "on");
  if (pushKey && !(isOn && now?.endpoint === before.address)) await connect(person, pushKey);
}
