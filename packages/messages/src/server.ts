import type { Locale } from "@app/contract";
import { en } from "./en.ts";
import { id } from "./id.ts";
import type { Sentences } from "./index.ts";
import { serverEn } from "./server-en.ts";
import { serverId } from "./server-id.ts";

const all = { ...id, ...serverId };
export type ServerMessages = Sentences<typeof serverId>;

/** Everything that the pages say, and what only the server says. */
export const allMessages: Record<Locale, Sentences<typeof all>> = { id: all, en: { ...en, ...serverEn } };
