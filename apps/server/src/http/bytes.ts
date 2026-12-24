import type { Context } from "hono";
import { z } from "zod";
import { Refusal } from "./refusal.ts";

/** The answer of a command that sends a file. */
export const bytesOut = z.instanceof(Response);

/**
 * Reads a file of at most this size. The sender has to say the size first, so that we take exactly that
 * much memory. A phone with a bad line gets two minutes, and then its place goes to somebody else.
 */
export async function readBytes(c: Context, most: number, patience = 120_000): Promise<Buffer> {
  const size = Number(c.req.header("Content-Length") ?? Number.NaN);
  if (!Number.isSafeInteger(size) || size > most) throw new Refusal("too_large");
  const reader = c.req.raw.body?.getReader();
  if (!reader || size <= 0) throw new Refusal("invalid");
  const file = Buffer.alloc(size);
  let at = 0;
  const stop = () => void reader.cancel().catch(() => undefined);
  const timer = setTimeout(stop, patience);
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (at + value.length > size) throw new Refusal("too_large");
      file.set(value, at);
      at += value.length;
    }
  } catch (error) {
    // The line broke. Nobody hears this answer, but it is not our mistake either.
    throw error instanceof Refusal ? error : new Refusal("invalid");
  } finally {
    clearTimeout(timer);
    stop();
  }
  if (at !== size) throw new Refusal("invalid");
  return file;
}
