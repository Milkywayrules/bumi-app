import type { Home, Me } from "@app/contract";
import { api, ApiError } from "./api.ts";

/** Who is signed in, and the home that the pages show. */
export type Session = {
  me: Me;
  /** Null before the first bill. The private space is not shown yet, so it does not count. */
  home: Home | null;
};

let known: Promise<Session | null> | undefined;

async function load(): Promise<Session | null> {
  try {
    const [me, homes] = await Promise.all([api.me(), api.homes()]);
    return { me, home: homes.items.find(({ personal }) => !personal) ?? null };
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

/** Two answers in a row can both say "no home yet", so it looks once more before it makes one. */
export async function homeOfPerson(name: string): Promise<Home> {
  const { items } = await api.homes();
  const there = items.find(({ personal }) => !personal);
  if (there) return there;
  return api.addHome({ name, timeZone: homeZone() });
}

/** Where the phone is. Outside Indonesia most homes are still in the west of it. */
function homeZone(): Home["timeZone"] {
  const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (["Asia/Makassar", "Asia/Ujung_Pandang"].includes(zone)) return "Asia/Makassar";
  return zone === "Asia/Jayapura" ? "Asia/Jayapura" : "Asia/Jakarta";
}
