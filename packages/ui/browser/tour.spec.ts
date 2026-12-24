import { expect, test } from "@playwright/test";

test.beforeEach(({ page }) => page.goto("/iframe.html?id=tour--on-the-first-page&viewMode=story"));

test("the arrow keys walk through the steps, without the one that is not on the page", async ({ page }) => {
  const step = page.getByRole("dialog");
  await expect(step).toHaveAccessibleName("Yang paling mendesak dulu");
  await expect(step).toContainText("1 dari 4");
  await expect(page.getByRole("button", { name: "Lanjut" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(step).toHaveAccessibleName("Lalu yang berikutnya");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(step).toHaveAccessibleName("Catat apa saja dari sini");
  await expect(page.getByRole("button", { name: "Lewati" })).toHaveCount(0);
  await page.keyboard.press("ArrowLeft");
  await expect(step).toHaveAccessibleName("Lihat di kalender");
});

test("back on the first step leaves the focus on the way forward", async ({ page }) => {
  await page.getByRole("button", { name: "Lanjut" }).click();
  await page.getByRole("button", { name: "Kembali" }).click();
  await expect(page.getByRole("button", { name: "Lanjut" })).toBeFocused();
});

for (const [name, press] of [
  ["Escape", "Escape"],
  ["the last button", null],
] as const) {
  test(`${name} ends the tour at the heading of the page`, async ({ page }) => {
    await expect(page.getByRole("button", { name: "Lanjut" })).toBeFocused();
    if (press) await page.keyboard.press(press);
    else for (let step = 0; step < 4; step++) await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  });
}

test("the page behind cannot be used during the tour", async ({ page }) => {
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("link", { name: "Kalender" })).toHaveCount(0); // hidden from a screen reader
  await page.mouse.click(5, 5);
  await expect(page.getByRole("dialog")).toBeVisible();
  for (let presses = 0; presses < 5; presses++) await page.keyboard.press("Tab");
  await expect(page.getByRole("dialog").locator(":focus")).toHaveCount(1);
});
