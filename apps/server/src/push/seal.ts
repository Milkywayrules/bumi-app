import {
  createCipheriv,
  createECDH,
  createHmac,
  hkdfSync,
  type KeyObject,
  randomBytes,
  sign,
} from "node:crypto";

/** What a browser gave us: its public key and a secret, both in base64url. */
export type BrowserKeys = { key: string; secret: string };

const curve = "prime256v1";
const recordSize = 4096;

/**
 * Locks a message so that only that browser can read it, and the company that carries it cannot. After RFC
 * 8291, with all of it in one record. `made` is only for the example in that text.
 */
export function sealFor(browser: BrowserKeys, text: string, made?: { key: Buffer; salt: Buffer }): Buffer {
  const theirs = Buffer.from(browser.key, "base64url");
  const pair = createECDH(curve);
  if (made) pair.setPrivateKey(made.key);
  else pair.generateKeys();
  const ours = pair.getPublicKey();
  const salt = made?.salt ?? randomBytes(16);
  const secret = Buffer.from(browser.secret, "base64url");
  const shared = derive(
    pair.computeSecret(theirs),
    secret,
    Buffer.concat([Buffer.from("WebPush: info\0"), theirs, ours]),
    32,
  );
  const key = derive(shared, salt, "Content-Encoding: aes128gcm\0", 16);
  const nonce = derive(shared, salt, "Content-Encoding: nonce\0", 12);
  const cipher = createCipheriv("aes-128-gcm", key, nonce);
  // The 2 says that this is the last record.
  const locked = [cipher.update(text, "utf8"), cipher.update(Buffer.from([2])), cipher.final()];
  const size = Buffer.alloc(4);
  size.writeUInt32BE(recordSize);
  return Buffer.concat([salt, size, Buffer.from([ours.length]), ours, ...locked, cipher.getAuthTag()]);
}

const derive = (from: Buffer, salt: Buffer, info: string | Buffer, length: number) =>
  Buffer.from(hkdfSync("sha256", from, salt, info, length));

/** Whether we could lock a message with these keys. A point beside the curve cannot. */
export function areKeys({ key, secret }: BrowserKeys): boolean {
  if (Buffer.from(secret, "base64url").length !== 16) return false;
  const pair = createECDH(curve);
  pair.generateKeys();
  try {
    pair.computeSecret(Buffer.from(key, "base64url"));
    return true;
  } catch {
    return false;
  }
}

const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** Says to the company of that browser who we are, for half a day. After RFC 8292. */
export function passFor(origin: string, publicUrl: string, key: KeyObject, now: Date): string {
  const what = `${part({ typ: "JWT", alg: "ES256" })}.${part({
    aud: origin,
    exp: Math.floor(now.getTime() / 1000) + 12 * 60 * 60,
    sub: publicUrl,
  })}`;
  const signed = sign("sha256", Buffer.from(what), { key, dsaEncoding: "ieee-p1363" });
  return `${what}.${signed.toString("base64url")}`;
}

/** A name for a message that says nothing about it. A newer one with the same name takes its place. */
export const topicOf = (text: string) =>
  createHmac("sha256", "topic").update(text).digest("base64url").slice(0, 32);
