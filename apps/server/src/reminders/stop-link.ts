import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import type { Pool } from "pg";

// The worker signs and the server checks, and neither has a secret of the other. So the worker keeps the
// private key in the database, where the server can only read the public one.
const name = "stop-emails";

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

/** Whose emails this token ends, or null when it is not from us. */
export async function readToken(
  web: Pool,
  token: string,
): Promise<{ personId: string; channelId: string } | null> {
  const [personId = "", channelId = "", signature = "", ...more] = token.split(".");
  const { rows } = await web.query<{ public: string }>("select public from app.server_key where name = $1", [
    name,
  ]);
  if (!rows[0] || more.length > 0) return null;
  const what = Buffer.from(`${personId}.${channelId}`);
  const ours = verify(null, what, createPublicKey(rows[0].public), Buffer.from(signature, "base64url"));
  return ours ? { personId, channelId } : null;
}
