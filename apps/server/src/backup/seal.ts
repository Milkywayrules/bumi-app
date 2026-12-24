import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open, rm } from "node:fs/promises";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

// A sealed file: 12 random bytes, the encrypted copy, and 16 bytes that prove nobody changed it.
const method = "aes-256-gcm";
const startBytes = 12;
const proofBytes = 16;

/** Encrypts while it writes, so the readable copy never touches the disk. The name is sealed in too. */
export async function seal(from: Readable, file: string, key: Buffer, name: string): Promise<void> {
  const start = randomBytes(startBytes);
  const cipher = createCipheriv(method, key, start).setAAD(Buffer.from(name));
  await pipeline(
    from,
    cipher,
    async function* (encrypted: AsyncIterable<Buffer>) {
      yield start;
      yield* encrypted;
      yield cipher.getAuthTag();
    },
    createWriteStream(file, { mode: 0o600 }),
  );
}

/** Opens a sealed file. With another key, another name or a changed byte it throws and leaves nothing. */
export async function unseal(file: string, to: string, key: Buffer, name: string): Promise<void> {
  const handle = await open(file);
  const { size } = await handle.stat();
  const start = Buffer.alloc(startBytes);
  const proof = Buffer.alloc(proofBytes);
  try {
    if (size <= startBytes + proofBytes) throw new Error("not a backup");
    await handle.read(start, 0, startBytes, 0);
    await handle.read(proof, 0, proofBytes, size - proofBytes);
  } finally {
    await handle.close();
  }
  const decipher = createDecipheriv(method, key, start, { authTagLength: proofBytes });
  decipher.setAAD(Buffer.from(name)).setAuthTag(proof);
  try {
    await pipeline(
      createReadStream(file, { start: startBytes, end: size - proofBytes - 1 }),
      decipher,
      createWriteStream(to, { mode: 0o600 }),
    );
  } catch (error) {
    await rm(to, { force: true });
    throw error;
  }
}
