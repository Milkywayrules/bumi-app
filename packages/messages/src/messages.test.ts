import { locales } from "@app/contract";
import { createTranslator } from "use-intl";
import { expect, test } from "vitest";
import { cliMessages } from "./cli.ts";
import { loadMessages } from "./index.ts";
import { allMessages } from "./server.ts";

const sentences = (part: object, path = ""): [string, string][] =>
  Object.entries(part).flatMap(([key, value]: [string, unknown]) =>
    typeof value === "string"
      ? [[`${path}${key}`, value] as [string, string]]
      : sentences(value as object, `${path}${key}.`),
  );
// The words of a plural, such as {=0 {Reminders} other {# new}}, stand behind a choice and are no values.
const values = (sentence: string) =>
  [...sentence.matchAll(/(?<!(?:=\d+|zero|one|two|few|many|other) )\{(\w+)[,}]/g)]
    .map(([, name]) => name)
    .toSorted();

const all = {
  id: { ...allMessages.id, ...cliMessages.id },
  en: { ...allMessages.en, ...cliMessages.en },
};

test("both languages have the same sentences, with the same values in them", () => {
  const [id, en] = locales.map((locale) => sentences(all[locale]));
  expect(en!.map(([key]) => key)).toEqual(id!.map(([key]) => key));
  expect(en!.map(([, text]) => values(text))).toEqual(id!.map(([, text]) => values(text)));
});

test("a sentence never holds the name of the product, because it can change", async () => {
  const { brand } = await import("@app/contract");
  for (const locale of locales) {
    for (const [key, text] of sentences(all[locale])) expect(text, key).not.toContain(brand.name);
  }
});

test("a value reaches its sentence", async () => {
  const t = createTranslator({ locale: "en", messages: await loadMessages.en() });
  expect(t("start.intro", { name: "Rumahku" })).toMatch(/^Rumahku keeps track/);
});
