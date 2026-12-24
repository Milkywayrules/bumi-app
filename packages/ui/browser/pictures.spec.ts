import { existsSync, readFileSync } from "node:fs";
import { iconPacks, templates, thingKinds } from "@app/contract";
import { expect, test } from "@playwright/test";
import { itemNames, itemOf } from "../src/items.ts";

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
  const known = { "electricity-token": "electricity", "internet-indihome-20": "router", ipl: "gatehouse" };
  for (const [template, item] of Object.entries(known)) {
    expect(itemOf({ template, kind: "other" }), template).toBe(item);
  }
  expect(itemOf({ template: "vehicle-tax", kind: "vehicle" })).toBe("scooter");
  expect(itemOf({ template: "water-somewhere-new", kind: "utility" })).toBe("water");
  expect(itemOf({ template: "waterfall", kind: "home" })).toBe("gatehouse");
});

test("every name has its own color", () => {
  const css = readFileSync(new URL("../src/tokens.css", import.meta.url), "utf8");
  expect(itemNames.filter((name) => !css.includes(`[data-item="${name}"]`))).toEqual([]);
});
