import { locales } from "@app/contract";
import { createTranslator } from "use-intl";
import { expect, test } from "vitest";
import { loadMessages } from "./index.ts";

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

test("both languages have the same sentences, with the same values in them", async () => {
  const [id, en] = await Promise.all(locales.map(async (locale) => sentences(await loadMessages[locale]())));
  expect(en!.map(([key]) => key)).toEqual(id!.map(([key]) => key));
  expect(en!.map(([, text]) => values(text))).toEqual(id!.map(([, text]) => values(text)));
});

test("a sentence never holds the name of the product, because it can change", async () => {
  const { brand } = await import("@app/contract");
  for (const locale of locales) {
    for (const [key, text] of sentences(await loadMessages[locale]()))
      expect(text, key).not.toContain(brand.name);
  }
});

test("a value reaches its sentence", async () => {
  const t = createTranslator({ locale: "en", messages: await loadMessages.en() });
  expect(t("start.intro", { name: "Rumahku" })).toMatch(/^Rumahku keeps track/);
});
