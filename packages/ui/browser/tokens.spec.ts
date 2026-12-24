import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// axe cannot read text on a gradient, so the colors themselves are measured here.
const css = readFileSync(new URL("../src/tokens.css", import.meta.url), "utf8");
const items = [...css.matchAll(/\[data-item="([^"]+)"\]/g)].map(([, name]) => name!);

const surfaces = ["--paper", "--raised", "--sunken"];
const pairs: [front: string, back: string, least: number][] = [
  ...["--ink", "--ink-quiet", "--late", "--soon", "--done"].flatMap((front) =>
    surfaces.map((back): [string, string, number] => [front, back, 4.5]),
  ),
  ...["--line", "--focus"].flatMap((front) =>
    surfaces.map((back): [string, string, number] => [front, back, 3]),
  ),
  ["--on-action", "--action", 4.5],
  ["--on-action", "--action-hover", 4.5],
  ["--on-scene-action", "--scene-action", 4.5],
  ["--on-tint", "--panel", 4.5],
  ["--rest-on-panel", "--panel", 3],
];
const onItem: typeof pairs = [
  ["--on-tint", "--tint-top", 4.5],
  ["--on-tint", "--tint", 4.5],
  ["--on-tint", "--tint-deep", 4.5],
  ["--on-tint", "--tint-glow", 3], // only the large title of a scene can reach the light
  ["--ink", "--tint-soft", 4.5],
  ["--tint-glow", "--panel", 3],
];

test("every pair of colors has enough contrast", async ({ page }) => {
  expect(items.length).toBeGreaterThan(0);
  await page.goto("/iframe.html?id=button--main&viewMode=story");
  await expect(page.locator("#storybook-root > *").first()).toBeVisible();
  const weak = await page.evaluate(
    ([names, common, own]) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const pen = canvas.getContext("2d", { willReadFrequently: true })!;
      const light = (color: string) => {
        pen.clearRect(0, 0, 1, 1);
        pen.fillStyle = color;
        pen.fillRect(0, 0, 1, 1);
        const [red, green, blue, solid] = [...pen.getImageData(0, 0, 1, 1).data].map((part) => part / 255);
        if (solid !== 1) throw new Error(`${color} is not a solid color`);
        const [r, g, b] = [red!, green!, blue!].map((part) =>
          part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4,
        );
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      const probe = document.body.appendChild(document.createElement("i"));
      const read = (token: string) => {
        probe.style.color = "";
        probe.style.color = `var(${token})`;
        if (!getComputedStyle(probe).getPropertyValue(token)) throw new Error(`${token} does not exist`);
        return light(getComputedStyle(probe).color);
      };
      const check = (list: typeof common, where: string) =>
        list.flatMap(([front, back, least]) => {
          const [dark, bright] = [read(front), read(back)].toSorted((a, b) => a - b);
          const ratio = (bright! + 0.05) / (dark! + 0.05);
          return ratio < least ? [`${where}${front} on ${back}: ${ratio.toFixed(2)}, needs ${least}`] : [];
        });
      const found = check(common, "");
      for (const name of names) {
        probe.dataset["item"] = name;
        found.push(...check(own, `${name}: `));
      }
      return found;
    },
    [items, pairs, onItem] as const,
  );
  expect(weak).toEqual([]);
});
