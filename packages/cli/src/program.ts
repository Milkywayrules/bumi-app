import { readFileSync } from "node:fs";
import { brand } from "@app/contract";
import { Command, CommanderError } from "commander";

/** What the shell gets back. docs/plan/contract.md, Command line tool. */
export const exitCodes = {
  fine: 0,
  failed: 1,
  wrongUse: 2,
  signInAgain: 3,
  notFound: 4,
  changed: 5,
} as const;

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  version: string;
};

/** Runs one command and returns its exit code. Results go to stdout, everything else to stderr. */
export async function program(words: string[]): Promise<number> {
  const command = new Command(brand.command)
    .description("Your household from the command line. There are no commands yet.")
    .version(version)
    .allowExcessArguments(false)
    .exitOverride()
    .action(() => command.help({ error: true }));
  try {
    await command.parseAsync(words, { from: "user" });
    return exitCodes.fine;
  } catch (error) {
    // Commander has already said what was wrong. It also ends this way after --help and --version.
    if (error instanceof CommanderError) return error.exitCode === 0 ? exitCodes.fine : exitCodes.wrongUse;
    throw error;
  }
}
