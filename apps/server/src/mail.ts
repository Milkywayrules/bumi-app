import { log } from "./log.ts";
import type { Settings } from "./settings.ts";

export type Mail = {
  to: string;
  subject: string;
  text: string;
  /** The provider sends two emails with the same key only once. */
  key: string;
  /** Where a mail program sends a person who wants no more of these. */
  stopUrl?: string;
};
export type SendMail = (mail: Mail) => Promise<void>;

export class MailError extends Error {
  override name = "MailError";
  code: string;
  constructor(status: number) {
    super("The email company refused an email");
    this.code = String(status);
  }
}

/** Sends through Resend. A computer of the crew without a key shows the email instead. */
export function openMail(
  settings: Pick<Settings<"server" | "worker">, "APP_ENV" | "MAIL_FROM" | "RESEND_API_KEY">,
): SendMail {
  const { APP_ENV, MAIL_FROM, RESEND_API_KEY } = settings;
  if (!RESEND_API_KEY) {
    if (APP_ENV !== "local") throw new Error("Only a local computer works without email");
    return async ({ to, subject, text }) => {
      // Not through log(), because no deployment may ever print this.
      process.stdout.write(`\nEmail to ${to}\n${subject}\n\n${text}\n\n`);
    };
  }
  return async ({ to, subject, text, key, stopUrl }) => {
    const answer = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
        "Idempotency-Key": key,
      },
      body: JSON.stringify({
        from: MAIL_FROM,
        to: [to],
        subject,
        text,
        ...(stopUrl && {
          // RFC 8058: the mail program shows its own button.
          headers: {
            "List-Unsubscribe": `<${stopUrl}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          },
        }),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    await answer.body?.cancel();
    if (!answer.ok) throw new MailError(answer.status);
    log("email sent");
  };
}
