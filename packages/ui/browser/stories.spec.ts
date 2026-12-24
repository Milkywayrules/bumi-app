import { readFileSync } from "node:fs";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

type Index = { entries: Record<string, { id: string; type: string; title: string; name: string }> };
const file = new URL("../storybook-static/index.json", import.meta.url);
const { entries } = JSON.parse(readFileSync(file, "utf8")) as Index;
const stories = Object.values(entries).filter(({ type }) => type === "story");

test("there are stories", () => expect(stories.length).toBeGreaterThan(0));

for (const { id, title, name } of stories) {
  test(`${title}: ${name}`, async ({ page }) => {
    // The addon would run axe at the same moment, and axe refuses to run twice.
    await page.goto(`/iframe.html?id=${id}&viewMode=story&globals=a11y.manual:!true`);
    await expect(page.locator("#storybook-root > *").first()).toBeVisible();
    // A story is a part of a page, so the rules about whole pages don't fit.
    const { violations } = await new AxeBuilder({ page })
      .include("#storybook-root")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(violations.map(({ id: rule, nodes }) => [rule, nodes.map(({ html }) => html)])).toEqual([]);
  });
}
