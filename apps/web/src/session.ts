import type { Home, HomesOfPerson, Me } from "@app/contract";
import { api, ApiError } from "./api.ts";
import { homeZone, phoneZone } from "./say.ts";

/** Who is signed in, and the home that the pages show. */
export type Session = {
  me: Me;
  /** The shared home that they chose. Null before the first shared bill. */
  home: Home | null;
  /** "Hanya saya". Null until they first need it. */
  personal: Home | null;
  /** What the lists show together: the chosen home and the private space. */
  places: Home[];
  /** All shared homes that they can switch between. */
  homes: Home[];
  /** Where an owner still has to let them in. */
  waiting: HomesOfPerson["waiting"];
};

const place = "home";
let chosen: string | null = null; // for a browser that forbids storage
/** The home that somebody chose on this phone. For the next person it is just an id that they do not have. */
function chosenHome(): string | null {
  try {
    return localStorage.getItem(place);
  } catch {
    return chosen; // Then the choice lasts until the page closes.
  }
}
/** The pages show another home from now on. The router then asks again. */
export function chooseHome(id: string) {
  chosen = id;
  try {
    localStorage.setItem(place, id);
  } catch {
    // See above.
  }
  forgetSession();
}

let known: Promise<Session | null> | undefined;

/** The hour of the reminder is an hour where the person is, so the account follows the phone. */
async function atPhone(me: Me): Promise<Me> {
  const timeZone = phoneZone();
  if (!timeZone || me.timeZone === timeZone) return me;
  // Without it the reminder still comes, only at the hour of the place before.
  return api.changeMe({ timeZone }).catch(() => me);
}

async function load(): Promise<Session | null> {
  try {
    const [me, { items, waiting }] = await Promise.all([api.me(), api.homes()]);
    const homes = items.filter(({ personal }) => !personal);
    const wanted = chosenHome();
    const home = homes.find(({ id }) => id === wanted) ?? homes[0] ?? null;
    const personal = items.find((one) => one.personal) ?? null;
    const places = [home, personal].filter((one) => one !== null);
    return { me: await atPhone(me), home, personal, places, homes, waiting };
  } catch (error) {
    if (error instanceof ApiError && error.code === "sign_in_needed") return null;
    throw error;
  }
}

/** Asked once and then remembered, because every page needs it. */
export function session(): Promise<Session | null> {
  known ??= load().catch((error: unknown) => {
    known = undefined; // the next page tries again
    throw error;
  });
  return known;
}

/** After a change of the person or the home. The router then asks again. */
export const forgetSession = () => void (known = undefined);

/**
 * Two answers in a row can both say "no home yet", so it looks once more before it makes one. A home of others
 * that opened its door meanwhile is not the place for what this person is typing.
 */
export async function homeOfPerson(name: string): Promise<Home> {
  const { items } = await api.homes();
  const mine = items.find(({ personal, role, erasedOn }) => !personal && role === "owner" && !erasedOn);
  return mine ?? api.addHome({ name, timeZone: homeZone() });
}

/** Fetches it again. When that fails, or something newer is known by then, everything stays as it is. */
export async function refreshSession(): Promise<boolean> {
  const before = known;
  const fresh = await load().catch(() => undefined);
  if (fresh === undefined || known !== before) return false;
  known = Promise.resolve(fresh);
  return true;
}

const tabs = new BroadcastChannel("account");
/** Somebody signed in or out here, so another tab must not go on as the person before. */
export function accountChanged() {
  forgetSession();
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- only a window has one
  tabs.postMessage(null);
}
export const onAccountChange = (work: () => void) => tabs.addEventListener("message", work);
