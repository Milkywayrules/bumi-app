import { expect, test } from "@playwright/test";

test.beforeEach(({ page }) => page.goto("/iframe.html?id=month-calendar--december&viewMode=story"));

test("the arrow keys move by day and by week, into the next month too", async ({ page }) => {
  await page.getByRole("button", { name: /20 Desember/ }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("button", { name: /27 Desember/ })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("button", { name: /28 Desember/ })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("heading")).toHaveText("Januari 2027");
  await expect(page.getByRole("button", { name: /4 Januari/ }).first()).toBeFocused();
});

test("only one day is in the order of Tab", async ({ page }) => {
  await expect(page.locator("[data-day][tabindex='0']")).toHaveCount(1);
});

test("a day says its date and everything that falls on it", async ({ page }) => {
  const day = page.locator("[data-day='2026-12-28']");
  await expect(day).toHaveAccessibleName(
    "Senin, 28 Desember. IPL, 4 hari lagi. Pajak motor Bagas, 4 hari lagi",
  );
});
