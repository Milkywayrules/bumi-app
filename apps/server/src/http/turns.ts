import { Refusal } from "./refusal.ts";

type Line = { running: number; next: (() => void)[] };
const lines = new Map<string, Line>();
export type Room = { atOnce: number; waiting: number };

/**
 * Waits for a place in a line and gives back how to leave it. Whoever takes a place has to leave it, also
 * when something goes wrong. Leaving twice does no harm.
 */
export async function takeTurn(who: string, { atOnce, waiting }: Room): Promise<() => void> {
  const line = lines.get(who) ?? { running: 0, next: [] };
  lines.set(who, line);
  if (line.running < atOnce) line.running++;
  else if (line.next.length >= waiting) throw new Refusal("too_many");
  else await new Promise<void>((go) => line.next.push(go));
  let here = true;
  return () => {
    if (!here) return;
    here = false;
    // The next one takes this place, so the number that runs stays the same.
    const next = line.next.shift();
    if (next) next();
    else if (--line.running === 0) lines.delete(who);
  };
}

/** A place in several lines at once, for as long as it lasts, and not only until an answer begins. */
export async function takePlace(...rooms: [who: string, room: Room][]): Promise<() => void> {
  const left: (() => void)[] = [];
  const leave = () => left.forEach((one) => one());
  try {
    for (const room of rooms) left.push(await takeTurn(...room));
    return leave;
  } catch (error) {
    leave();
    throw error;
  }
}

/**
 * Runs two requests of one person at a time, and lets the others wait. The database has few connections,
 * so nobody may hold all of them with slow requests. Files stand in lines of their own.
 */
export async function inTurn<T>(
  who: string,
  work: () => Promise<T>,
  room: Room = { atOnce: 2, waiting: 30 },
): Promise<T> {
  const leave = await takeTurn(who, room);
  try {
    return await work();
  } finally {
    leave();
  }
}
