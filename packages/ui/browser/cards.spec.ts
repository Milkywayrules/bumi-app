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

test("on a small phone the amount stands beside the name", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/iframe.html?id=bill-row--later&viewMode=story");
  const name = await page.getByRole("link", { name: "Internet" }).boundingBox();
  const amount = await page.getByText("385.000").boundingBox();
  if (!name || !amount) throw new Error("the row is not there");
  expect(amount.x).toBeGreaterThan(name.x + name.width);
  expect(amount.y).toBeLessThan(name.y + name.height);
});
