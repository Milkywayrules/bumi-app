import { Refusal } from "./refusal.ts";

type Line = { running: number; next: (() => void)[] };
const lines = new Map<string, Line>();

/**
 * Runs two requests of one person at a time, and lets the others wait. The database has few connections,
 * so nobody may hold all of them with slow requests. Slow uploads stand in a line of their own.
 */
export async function inTurn<T>(
  who: string,
  work: () => Promise<T>,
  { atOnce = 2, waiting = 30 } = {},
): Promise<T> {
  const line = lines.get(who) ?? { running: 0, next: [] };
  lines.set(who, line);
  if (line.running < atOnce) line.running++;
  else if (line.next.length >= waiting) throw new Refusal("too_many");
  else await new Promise<void>((go) => line.next.push(go));
  try {
    return await work();
  } finally {
    // The next one takes this place, so the number that runs stays the same.
    const next = line.next.shift();
    if (next) next();
    else if (--line.running === 0) lines.delete(who);
  }
}
