import { createHmac } from "node:crypto";
import { errorKind, log } from "../log.ts";
import type { Settings } from "../settings.ts";

export type Button = { text: string; callback_data: string };
/** A message as Telegram takes it: plain text, with rows of buttons below. */
export type ChatMessage = { text: string; buttons: Button[][] };

export type Bot = {
  /** What Telegram sends with everything, so that we know it is not somebody else. */
  secret: string;
  /** The name after t.me/. */
  name: () => Promise<string>;
  call: (method: string, body: object) => Promise<unknown>;
};

export class TelegramError extends Error {
  override name = "TelegramError";
  code: string;
  /** How long Telegram wants us to wait. */
  seconds: number | null;
  /** Whether the message can be there all the same. Telegram has no key that would stop a second one. */
  mayHaveArrived: boolean;
  constructor(code: string, mayHaveArrived: boolean, seconds: number | null = null) {
    super("Telegram did not take a message");
    this.code = code;
    this.mayHaveArrived = mayHaveArrived;
    this.seconds = seconds;
  }
}

/** Without a token there is no bot, and nobody is offered one. */
export function openBot({
  TELEGRAM_BOT_TOKEN: token,
  TELEGRAM_API_URL: address,
}: Pick<Settings<"server" | "worker">, "TELEGRAM_BOT_TOKEN" | "TELEGRAM_API_URL">): Bot | null {
  if (!token) return null;
  const call = async (method: string, body: object) => {
    let answer: Response;
    let said: Said;
    try {
      answer = await fetch(`${address}/bot${token}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        redirect: "error", // the token stands in the address
        signal: AbortSignal.timeout(10_000),
      });
      said = (await answer.json()) as Said;
    } catch (error) {
      const code = codeOf(error);
      // The error of `fetch` is not passed on, because it could name the address.
      throw new TelegramError(code, !neverLeft.has(code));
    }
    if (said.ok) return said.result;
    const seconds = said.parameters?.retry_after ?? null;
    throw new TelegramError(String(answer.status), answer.status >= 500, seconds);
  };
  let name: string | undefined;
  return {
    // Made from the token, so that nobody has to store another secret.
    secret: createHmac("sha256", token).update("webhook").digest("hex"),
    name: async () => (name ??= ((await call("getMe", {})) as { username: string }).username),
    call,
  };
}

type Said = { ok: boolean; result?: unknown; parameters?: { retry_after?: number } };

const neverLeft = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH"]);
neverLeft.add("UND_ERR_CONNECT_TIMEOUT");

const codeOf = (error: unknown) =>
  (error instanceof Error && (error.cause as { code?: string } | undefined)?.code) || "no_answer";

/** Tells Telegram where we are. It can be said again and again. */
export async function listen(bot: Bot, publicUrl: string): Promise<void> {
  await bot.call("setWebhook", {
    url: `${publicUrl}${webhookPath}`,
    secret_token: bot.secret,
    allowed_updates: ["message", "callback_query"],
    max_connections: 10,
  });
}

export const webhookPath = "/telegram";

const inTelegram = ({ text, buttons }: ChatMessage) => ({
  text,
  // The address in it is only for a person who wants to open it.
  link_preview_options: { is_disabled: true },
  reply_markup: { inline_keyboard: buttons },
});

/** The answer is the id of the message, so that a button can find it again. */
export async function sendTo(bot: Bot, chat: string, message: ChatMessage): Promise<string> {
  const sent = await bot.call("sendMessage", { chat_id: chat, ...inTelegram(message) });
  return String((sent as { message_id: number }).message_id);
}

/** Writes over an older message. When it fails, the old words stay, and nothing else is lost. */
export async function rewrite(bot: Bot, chat: string, messageId: number, message: ChatMessage) {
  try {
    await bot.call("editMessageText", { chat_id: chat, message_id: messageId, ...inTelegram(message) });
  } catch (error) {
    // Two presses on the same button leave nothing to change, and Telegram calls that a mistake.
    if (!(error instanceof TelegramError && error.code === "400"))
      log("message not changed", errorKind(error));
  }
}
