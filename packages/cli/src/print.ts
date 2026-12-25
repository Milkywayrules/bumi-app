/** Results. Nothing else goes there, so that another program can read them. */
export const out = (text: string) => void process.stdout.write(`${text}\n`);
/** Everything that only a person needs. */
export const say = (text: string) => void process.stderr.write(`${text}\n`);

/** Letters that nobody sees. They can move the cursor, or hold a sentence that only an AI reads. */
const unseen = /(?!\ufe0f)[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029\u2800]/gu; // \ufe0f only makes an emoji colourful
/** For a line in a terminal. Somebody at home typed it, so it can hold anything. */
export const clean = (text: string) => text.replaceAll(/\s+/g, " ").replaceAll(unseen, "");

/** The answer as it came. What nobody can see is written as its number, and JSON reads it back the same. */
export const outJson = (answer: unknown) =>
  out(
    JSON.stringify(answer, null, 2).replaceAll(unseen, (letter) =>
      letter === "\n"
        ? letter // only between the lines, because inside a text JSON has already written it differently
        : letter
            .split("")
            .map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`)
            .join(""),
    ),
  );

/** Columns below each other. The last one is not filled up, so that no line ends with spaces. */
export function outTable(rows: string[][], before = ""): void {
  const lines = rows.map((row) => row.map(clean));
  const widths = (lines[0] ?? []).map((_, i) => Math.max(...lines.map((row) => [...row[i]!].length)));
  for (const row of lines)
    out(
      before +
        row
          .map((cell, i) => cell + " ".repeat(widths[i]! - [...cell].length))
          .join("  ")
          .trimEnd(),
    );
}

/** The end of an id. Ids that were made at the same moment begin alike. */
export const codeOf = ({ id }: { id: string }) => id.slice(-6);
