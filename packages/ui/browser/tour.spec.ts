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

for (const [width, height] of [
  [375, 553],
  [844, 390],
  [320, 568],
] as const) {
  test(`every step fits a window of ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" }); // while it slides, it may fit by accident
    const step = page.getByRole("dialog");
    for (let number = 1; number <= 4; number++) {
      await expect(step).toContainText(`${number} dari 4`);
      await expect(step).toBeInViewport({ ratio: 1 });
      await page.keyboard.press("ArrowRight");
    }
  });
}

test("the light follows the button when the phone is turned", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Lanjut" })).toBeFocused();
  for (let step = 0; step < 3; step++) await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("dialog")).toContainText("4 dari 4");
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(async () => {
    const [button, light] = await Promise.all([
      page.locator('[data-tour="add"]:visible').boundingBox(),
      page.getByTestId("light").boundingBox(),
    ]);
    expect(light!.x).toBeCloseTo(button!.x - 6, 0);
    expect(light!.y).toBeCloseTo(button!.y - 6, 0);
  }).toPass({ timeout: 3000 });
});

test("a step whose element disappears is left out", async ({ page }) => {
  await expect(page.getByRole("dialog")).toContainText("1 dari 4");
  await page.evaluate(() => document.querySelector('[data-tour="first"]')!.setAttribute("hidden", ""));
  await expect(page.getByRole("dialog")).toHaveAccessibleName("Lalu yang berikutnya");
  await expect(page.getByRole("dialog")).toContainText("1 dari 3");
});

test("a press beside the step leaves the arrow keys working", async ({ page }) => {
  await expect(page.getByRole("button", { name: "Lanjut" })).toBeFocused();
  await page.mouse.click(5, 5);
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("dialog")).toContainText("2 dari 4");
});
