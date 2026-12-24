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

test("Tab returns to the day that the arrows reached", async ({ page }) => {
  await page.getByRole("button", { name: /20 Desember/ }).focus();
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("[data-day][tabindex='0']")).toHaveAttribute("data-day", "2026-12-13");
});

test("a holiday has a mark besides its color, also on a day with a bill", async ({ page }) => {
  await page.goto("/iframe.html?id=month-calendar--long-text&viewMode=story");
  for (const day of ["24", "25"]) {
    const number = page.locator(`[data-day='2026-12-${day}']`).getByText(day, { exact: true });
    await expect(number).toHaveCSS("text-decoration-line", "underline");
  }
});

test("Alt with an arrow is left to the browser", async ({ page }) => {
  const day = page.getByRole("button", { name: /20 Desember/ });
  await day.focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect(day).toBeFocused();
});

test.describe("a month that arrives late", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/iframe.html?id=month-calendar--arrives-late&viewMode=story");
    await page.getByRole("button", { name: /28 Desember/ }).focus();
    await page.keyboard.press("ArrowDown");
  });

  test("takes the focus along", async ({ page }) => {
    await expect(page.locator("[data-day='2027-01-04']")).toBeFocused();
  });

  test("leaves the focus where the person went meanwhile", async ({ page }) => {
    const field = page.getByLabel("Cari tagihan");
    await field.focus();
    await expect(page.locator("[data-day='2027-01-04']")).toBeVisible();
    await expect(field).toBeFocused();
  });
});
