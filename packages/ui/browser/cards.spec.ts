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

for (const [story, name, amount] of [
  ["bill-row--later", "Internet", "385.000"],
  ["bill-row--millions", "Sewa rumah", "12.500.000"],
] as const)
  test(`${story}: on a small phone the amount stands beside the name`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(`/iframe.html?id=${story}&viewMode=story`);
    const left = (await page.getByRole("link", { name }).boundingBox())!;
    const right = (await page.getByText(amount).boundingBox())!;
    expect(right.x).toBeGreaterThan(left.x + left.width);
    expect(right.y).toBeLessThan(left.y + left.height);
  });

test("a long name makes every card in the row of dates equally high", async ({ page }) => {
  await page.goto("/iframe.html?id=date-card--long-name-among-others&viewMode=story");
  const cards = page.getByRole("listitem").locator("> span:last-child");
  await expect(cards).toHaveCount(3);
  const heights = await cards.evaluateAll((all) => all.map((one) => one.getBoundingClientRect().height));
  expect(new Set(heights).size).toBe(1);
  expect(heights[0]).toBeGreaterThan(180);
});
