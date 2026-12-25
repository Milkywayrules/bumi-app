/** Results. Nothing else goes there, so that another program can read them. */
export const out = (text: string) => void process.stdout.write(`${text}\n`);
/** Everything that only a person needs. */
export const say = (text: string) => void process.stderr.write(`${text}\n`);

/** Somebody at home typed it, and in a terminal such letters could hide lines or move the cursor. */
export const clean = (text: string) => text.replaceAll(/\s+/g, " ").replaceAll(/[\p{Cc}\p{Cf}]/gu, "");

/** The answer as it came. JSON writes most of the letters that a terminal obeys in a safe way, and this the rest. */
export const outJson = (answer: unknown) =>
  out(
    JSON.stringify(answer, null, 2).replaceAll(
      /[\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
      (letter) => `\\u${letter.charCodeAt(0).toString(16).padStart(4, "0")}`,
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
