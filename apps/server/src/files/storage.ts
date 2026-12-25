import { type BucketSettings, openBucket, StorageError } from "../bucket.ts";
import type { Settings } from "../settings.ts";

/** Where proofs live. Nobody but the server and the worker can open it. */
export type FileStorage = {
  put: (key: string, parts: Uint8Array[], mediaType: string) => Promise<void>;
  /** For what is too large for the memory. Its size has to be known before. */
  putStream: (
    key: string,
    stream: ReadableStream<Uint8Array>,
    bytes: number,
    mediaType: string,
  ) => Promise<void>;
  get: (key: string, patience?: number) => Promise<ReadableStream<Uint8Array>>;
  has: (key: string) => Promise<boolean>;
  /** Works too when nothing is there. */
  remove: (key: string) => Promise<void>;
};

export function openFiles(
  settings: Pick<
    Settings<"server" | "worker">,
    "APP_ENV" | "S3_ENDPOINT" | "S3_BUCKET" | "S3_ACCESS_KEY_ID" | "S3_SECRET_ACCESS_KEY"
  >,
): FileStorage {
  const {
    S3_ENDPOINT: endpoint,
    S3_BUCKET: name,
    S3_ACCESS_KEY_ID: keyId,
    S3_SECRET_ACCESS_KEY: secret,
  } = settings;
  if (endpoint && name && keyId && secret) return inBucket({ endpoint, name, keyId, secret });
  if (settings.APP_ENV !== "local") throw new Error("Only a local computer works without a storage");
  return inMemory();
}

const at = (key: string) => `/files/${key}` as const;
function inBucket(settings: BucketSettings): FileStorage {
  const ask = openBucket(settings);
  return {
    async put(key, parts, mediaType) {
      const body = new Blob(parts as Uint8Array<ArrayBuffer>[]);
      const answer = await ask("PUT", at(key), { body, headers: { "Content-Type": mediaType } });
      await answer.body?.cancel();
    },
    async putStream(key, body, bytes, mediaType) {
      const headers = { "Content-Type": mediaType, "Content-Length": String(bytes) };
      const answer = await ask("PUT", at(key), { body, headers, patience: 15 * 60_000 });
      await answer.body?.cancel();
    },
    async get(key, patience = 2 * 60_000) {
      const { body } = await ask("GET", at(key), { patience });
      if (!body) throw new StorageError("empty");
      return body;
    },
    async has(key) {
      try {
        await ask("HEAD", at(key));
        return true;
      } catch (error) {
        if (error instanceof StorageError && error.code === "404") return false;
        throw error;
      }
    },
    async remove(key) {
      const answer = await ask("DELETE", at(key));
      await answer.body?.cancel();
    },
  };
}

/** For a computer of the crew and for tests. Everything is gone when the program ends. */
export function inMemory(): FileStorage & { kept: Map<string, Blob> } {
  const kept = new Map<string, Blob>();
  return {
    kept,
    async put(key, parts) {
      kept.set(key, new Blob(parts as Uint8Array<ArrayBuffer>[]));
    },
    async putStream(key, stream) {
      kept.set(key, await new Response(stream).blob());
    },
    async get(key) {
      const file = kept.get(key);
      if (!file) throw new StorageError("404");
      return file.stream();
    },
    has: async (key) => kept.has(key),
    async remove(key) {
      kept.delete(key);
    },
  };
}
