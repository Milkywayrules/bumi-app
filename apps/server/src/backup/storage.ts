import { createWriteStream, openAsBlob } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { openBucket, StorageError } from "../bucket.ts";
import type { Settings } from "../settings.ts";

/** Every hour one, and once a week one that was restored in a test. */
export type Kind = "hourly" | "weekly";

/**
 * The bucket for backups. It speaks S3. The provider must lock and delete by folder without
 * asking for a checksum with each upload, as the bucket rules of Cloudflare R2 do.
 */
export function openStorage(settings: Settings<"ops">) {
  // The seal of a copy proves its content, so the request does not sign it.
  const bucket = openBucket({
    endpoint: settings.BACKUP_S3_ENDPOINT,
    name: settings.BACKUP_S3_BUCKET,
    keyId: settings.BACKUP_S3_ACCESS_KEY_ID,
    secret: settings.BACKUP_S3_SECRET_ACCESS_KEY,
  });
  const patience = 15 * 60_000;

  return {
    async put(key: string, file: string): Promise<void> {
      const answer = await bucket("PUT", `/${key}`, { body: await openAsBlob(file), patience });
      await answer.body?.cancel();
    },
    async get(key: string, file: string, biggest: number): Promise<void> {
      const answer = await bucket("GET", `/${key}`, { patience });
      let size = 0;
      await pipeline(
        Readable.from(answer.body ?? []),
        async function* (parts: AsyncIterable<Uint8Array>) {
          for await (const part of parts) {
            size += part.length;
            if (size > biggest) throw new StorageError("too big");
            yield part;
          }
        },
        createWriteStream(file, { mode: 0o600 }),
      );
    },
    /** Everything in a folder from this name on, however much it is. We never gave a name of another form. */
    async namesAfter(from: string): Promise<string[]> {
      const query = new URLSearchParams({
        "list-type": "2",
        prefix: `${from.split("/")[0]}/`,
        "start-after": from,
      });
      const names: string[] = [];
      for (;;) {
        const text = await (await bucket("GET", `?${query}`)).text();
        for (const [, name] of text.matchAll(/<Key>([a-z]+\/[\w-]+)<\/Key>/g)) names.push(name!);
        const next = /<NextContinuationToken>([^<]+)</.exec(text)?.[1];
        if (!next || next === query.get("continuation-token")) return names;
        query.set("continuation-token", next);
      }
    },
    /**
     * The time of the newest copy between two moments. A name in the future is a trick or a wrong
     * clock, and would look new for years.
     */
    async newest(kind: Kind, since: Date, now = new Date()): Promise<Date | undefined> {
      const query = new URLSearchParams({
        "list-type": "2",
        prefix: `${kind}/`,
        "start-after": keyOf(kind, since),
      });
      const text = await (await bucket("GET", `?${query}`)).text();
      const times = Array.from(text.matchAll(/<Key>([^<]+)<\/Key>/g), ([, key]) => timeOf(key!));
      return times
        .filter((time) => time !== undefined)
        .filter((time) => time.getTime() <= now.getTime())
        .toSorted((a, b) => b.getTime() - a.getTime())[0];
    },
  };
}
export type Storage = ReturnType<typeof openStorage>;

/** The name of a copy is its time, such as `2027-01-20T080000Z`, so the names sort by age. */
const nameOf = (time: Date): string => time.toISOString().replace(/:|\.\d+/g, "");
export const keyOf = (kind: Kind, time: Date): string => `${kind}/${nameOf(time)}`;

export function timeOf(key: string): Date | undefined {
  const found = /^(?:hourly|weekly)\/(\d{4}-\d\d-\d\dT\d\d)(\d\d)(\d\d)Z$/.exec(key);
  const time = new Date(found ? `${found[1]}:${found[2]}:${found[3]}Z` : Number.NaN);
  // Hour 24 is the next day for JavaScript, and that file does not exist.
  if (Number.isNaN(time.getTime()) || !key.endsWith(`/${nameOf(time)}`)) return undefined;
  return time;
}
