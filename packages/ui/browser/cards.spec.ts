import { expect, test } from "@playwright/test";

for (const story of ["bill-row--late", "date-card--one-date", "soft-card--one-thing"]) {
  test(`${story}: the picture opens the card too`, async ({ page }) => {
    await page.goto(`/iframe.html?id=${story}&viewMode=story`);
    const box = await page.locator("#storybook-root img").boundingBox();
    if (!box) throw new Error("the card has no picture");
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page).toHaveURL(/#bill$/);
  });
}
