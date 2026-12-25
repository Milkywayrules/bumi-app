/** What the shell gets back. docs/plan/contract.md, Command line tool. */
export const exitCodes = {
  fine: 0,
  failed: 1,
  wrongUse: 2,
  signInAgain: 3,
  notFound: 4,
  changed: 5,
} as const;

/** Ends the command, with a sentence for the person and a code for the shell. */
export class Stop extends Error {
  override name = "Stop";
  code: (typeof exitCodes)[keyof typeof exitCodes];
  constructor(why: keyof typeof exitCodes, message: string) {
    super(message);
    this.code = exitCodes[why];
  }
}
