import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  type KeyObject,
  sign,
  verify,
} from "node:crypto";
import type { Pool } from "pg";

// The worker signs and the server checks, and neither has a secret of the other. So the worker keeps the
// private key in the database, where the server can only read the public one.
const name = "stop-emails";
const shape = /^([0-9a-f-]{36})\.([0-9a-f-]{36})\.([\w-]{86})$/;

/** Makes the key at the first start. */
async function privateKey(pool: Pool): Promise<string> {
  const made = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  await pool.query(
    "insert into app.server_key (name, public, private) values ($1, $2, $3) on conflict do nothing",
    [name, made.publicKey, made.privateKey],
  );
  const { rows } = await pool.query<{ private: string }>(
    "select private from app.server_key where name = $1",
    [name],
  );
  return rows[0]!.private;
}

/** Makes the tokens for the links that end the emails of one person. */
export async function openSigner(pool: Pool): Promise<(personId: string, channelId: string) => string> {
  const key = createPrivateKey(await privateKey(pool));
  return (personId, channelId) => {
    const what = `${personId}.${channelId}`;
    return `${what}.${sign(null, Buffer.from(what), key).toString("base64url")}`;
  };
}

export type ReadToken = (token: string) => Promise<{ personId: string; channelId: string } | null>;

/** Says whose emails a token ends, or null when it is not from us. */
export function openReader(web: Pool): ReadToken {
  // Kept once it is found, because anybody may call this as often as they like.
  let key: KeyObject | undefined;
  return async (token) => {
    const [, personId, channelId, signature] = shape.exec(token) ?? [];
    if (!personId || !channelId || !signature) return null;
    if (!key) {
      const { rows } = await web.query<{ public: string }>(
        "select public from app.server_key where name = $1",
        [name],
      );
      if (!rows[0]) return null;
      key = createPublicKey(rows[0].public);
    }
    const what = Buffer.from(`${personId}.${channelId}`);
    return verify(null, what, key, Buffer.from(signature, "base64url")) ? { personId, channelId } : null;
  };
}
