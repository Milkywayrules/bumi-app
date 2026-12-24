import { expect, test } from "@playwright/test";
import { logoColors } from "../src/logo/colors.ts";

const light = (color: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const part = Number.parseInt(color.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

for (const [name, { top, bottom, roof }] of Object.entries(logoColors)) {
  test(`the flat roof can be seen on ${name}`, () => {
    for (const back of [top, bottom]) {
      expect((light(roof) + 0.05) / (light(back) + 0.05)).toBeGreaterThanOrEqual(3);
    }
  });
}
