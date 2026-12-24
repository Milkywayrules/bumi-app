import { AwsV4Signer } from "aws4fetch";

export class StorageError extends Error {
  override name = "StorageError";
  readonly code: string;
  constructor(why: string) {
    super("The storage did not give what we need");
    this.code = why;
  }
}

export type BucketSettings = { endpoint: string; name: string; keyId: string; secret: string };
type Asked = {
  body?: Blob | ReadableStream<Uint8Array>;
  headers?: Record<string, string>;
  patience?: number;
};

/** One private bucket that speaks S3. The path is a key, or a question about the bucket. */
export function openBucket({ endpoint, name, keyId, secret }: BucketSettings) {
  return async function ask(
    method: "GET" | "HEAD" | "PUT" | "DELETE",
    path: `/${string}` | `?${string}`,
    { body, headers, patience = 60_000 }: Asked = {},
  ): Promise<Response> {
    const signed = await new AwsV4Signer({
      method,
      url: `${endpoint}/${name}${path}`,
      service: "s3",
      headers: { ...headers, "X-Amz-Content-Sha256": "UNSIGNED-PAYLOAD" },
      accessKeyId: keyId,
      secretAccessKey: secret,
    }).sign();
    const answer = await fetch(signed.url, {
      method,
      headers: signed.headers,
      // A stream leaves while it is made, so nothing waits for an answer before its end.
      ...(body && { body, duplex: "half" as const }),
      redirect: "error",
      signal: AbortSignal.timeout(patience),
    });
    if (!answer.ok) {
      await answer.body?.cancel();
      throw new StorageError(String(answer.status));
    }
    return answer;
  };
}
