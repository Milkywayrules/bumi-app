import { createWriteStream, openAsBlob } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { AwsV4Signer } from "aws4fetch";
import type { Settings } from "../settings.ts";

/** Every hour one, and once a week one that was restored in a test. */
export type Kind = "hourly" | "weekly";

export class StorageError extends Error {
  override name = "StorageError";
  readonly code: string;
  constructor(why: string) {
    super("The storage did not give what we need");
    this.code = why;
  }
}

/**
 * The bucket for backups. It speaks S3. The provider must lock and delete by folder without
 * asking for a checksum with each upload, as the bucket rules of Cloudflare R2 do.
 */
export function openStorage(settings: Settings<"ops">) {
  const bucket = `${settings.BACKUP_S3_ENDPOINT}/${settings.BACKUP_S3_BUCKET}`;

  async function ask(method: "GET" | "PUT", url: string, body?: Blob): Promise<Response> {
    const signed = await new AwsV4Signer({
      method,
      url,
      service: "s3",
      headers: { "X-Amz-Content-Sha256": "UNSIGNED-PAYLOAD" }, // the seal of the file proves its content
      accessKeyId: settings.BACKUP_S3_ACCESS_KEY_ID,
      secretAccessKey: settings.BACKUP_S3_SECRET_ACCESS_KEY,
    }).sign();
    const answer = await fetch(signed.url, {
      method,
      headers: signed.headers,
      ...(body && { body }),
      redirect: "error",
      signal: AbortSignal.timeout(15 * 60_000),
    });
    if (!answer.ok) {
      await answer.body?.cancel();
      throw new StorageError(String(answer.status));
    }
    return answer;
  }

  return {
    async put(key: string, file: string): Promise<void> {
      const answer = await ask("PUT", `${bucket}/${key}`, await openAsBlob(file));
      await answer.body?.cancel();
    },
    async get(key: string, file: string, biggest: number): Promise<void> {
      const answer = await ask("GET", `${bucket}/${key}`);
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
      const text = await (await ask("GET", `${bucket}?${query}`)).text();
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
