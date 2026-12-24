import { existsSync } from "node:fs";
import { iconPacks, templates, thingKinds } from "@app/contract";
import { expect, test } from "@playwright/test";
import { itemNames, itemOf } from "../src/item-picture.tsx";

test("both packs have a picture for every name", () => {
  const files = itemNames.flatMap((name) => [
    ...iconPacks.map((pack) => `${pack}/${name}.webp`),
    `3d/${name}-small.webp`,
  ]);
  const missing = files.filter((file) => !existsSync(new URL(`../src/items/${file}`, import.meta.url)));
  expect(missing).toEqual([]);
});

test("every thing finds a picture, also one from a newer version", () => {
  for (const { id, kind } of templates) expect(itemNames, id).toContain(itemOf({ template: id, kind }));
  for (const kind of thingKinds) expect(itemNames, kind).toContain(itemOf({ template: null, kind }));
  expect(itemOf({ template: "water-somewhere-new", kind: "utility" })).toBe("water");
  expect(itemOf({ template: "waterfall", kind: "home" })).toBe("gatehouse");
});
