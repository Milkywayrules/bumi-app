import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const looksRight = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();
  expect(violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    "fits the width",
  ).toBe(true);
};

for (const [locale, title, missing] of [
  ["id", "Urusan rumah, dicatat bareng", "Halaman ini tidak ada"],
  ["en", "Keep track of your home, together", "This page does not exist"],
] as const) {
  test.describe(`in ${locale}`, () => {
    test.use({ locale: `${locale}-ID` });

    test("the start page opens", async ({ page }, { project }) => {
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
      await expect(page).toHaveTitle(new RegExp(`^${title} · `));
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await looksRight(page);
      await page.screenshot({ path: `test-results/start-${locale}-${project.name}.png` });
    });

    test("an unknown page says so, and the way back moves the focus to the heading", async ({ page }) => {
      await page.goto("/nothing/here");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(missing);
      await looksRight(page);
      await page.getByRole("main").getByRole("link").press("Enter");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
      await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    });
  });
}

test.describe("with the keyboard only", () => {
  test.use({ locale: "id-ID" });

  test("skip to the content, change the language, and the choice stays", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Langsung ke isi" })).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("main")).toBeFocused();

    await page.getByRole("radio", { name: "Indonesia" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Keep track of your home, together");
    await expect(page.getByRole("radio", { name: "English" })).toBeFocused();
    await looksRight(page);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });
});

test("another language of the browser gets Indonesian", async ({ browser }) => {
  const context = await browser.newContext({ locale: "nl-NL" });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "id");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Urusan rumah, dicatat bareng");
  await context.close();
});
