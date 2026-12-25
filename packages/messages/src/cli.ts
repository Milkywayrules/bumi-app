import type { Locale } from "@app/contract";
import { cliEn } from "./cli-en.ts";
import { cliId } from "./cli-id.ts";
import { en } from "./en.ts";
import { id } from "./id.ts";
import type { Sentences } from "./index.ts";

const all = { ...id, ...cliId };
export type CliMessages = Sentences<typeof all>;

/** Everything that the pages say, and what only the command line tool says. */
export const cliMessages: Record<Locale, CliMessages> = { id: all, en: { ...en, ...cliEn } };
