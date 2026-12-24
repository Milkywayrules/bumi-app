import type { HttpBindings } from "@hono/node-server";
import type { Context } from "hono";
import { z } from "zod";
import { errorKind, log } from "../log.ts";
import { Refusal } from "./refusal.ts";

/** The answer of a command that sends a file. */
export const bytesOut = z.instanceof(Response);

/**
 * Reads a file of at most this size. The sender has to say the size first, so that we take exactly that
 * much memory. A bad line gets one minute, which is also when the proxy in front of us gives up.
 */
export async function readBytes(c: Context, most: number, patience = 60_000): Promise<Buffer> {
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

/**
 * Hands on a file while it comes. Leaves the line when the last byte went out, when the reader went away,
 * or after two minutes, so that somebody who stops reading keeps nothing open.
 */
export async function passOn(
  c: Context,
  leave: () => void,
  open: () => Promise<ReadableStream<Uint8Array>>,
  patience = 120_000,
): Promise<ReadableStream<Uint8Array>> {
  let reader: ReadableStreamDefaultReader<Uint8Array>;
  try {
    reader = (await open()).getReader();
  } catch (error) {
    leave();
    throw error;
  }
  const end = () => {
    clearTimeout(timer);
    leave();
  };
  let over = false;
  const breakOff = () => {
    over = true;
    end();
    reader.cancel().catch(() => undefined);
    // The length was promised, so the reader can only learn it from a connection that ends.
    (c.env as Partial<HttpBindings> | undefined)?.outgoing?.destroy();
  };
  const timer = setTimeout(breakOff, patience);
  return new ReadableStream<Uint8Array>(
    {
      async pull(to) {
        try {
          const { done, value } = await reader.read();
          // The reader went away meanwhile. That is no fault of the storage.
          if (over) return;
          if (!done) return to.enqueue(value);
          end();
          to.close();
        } catch (error) {
          if (over) return;
          // Here and not in the library, which would print the address of the storage.
          log("a file broke off", errorKind(error));
          breakOff();
          to.close();
        }
      },
      cancel: breakOff,
    },
    { highWaterMark: 0 },
  );
}
