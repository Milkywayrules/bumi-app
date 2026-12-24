import { expect, test } from "@playwright/test";

const open = (id: string) => `/iframe.html?id=${id}&viewMode=story`;

test("a refused field is marked, and says why", async ({ page }) => {
  await page.goto(open("field--refused"));
  const field = page.getByLabel("Nama tagihan");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveAccessibleDescription(/Isi dulu namanya/);
});

test("the whole row of a switch can be pressed", async ({ page }) => {
  await page.goto(open("switch-row--on"));
  await page.getByText("Ingatkan lewat email").click();
  await expect(page.getByRole("switch")).not.toBeChecked();
});

test("the arrow keys choose an option", async ({ page }) => {
  await page.goto(open("choice--how-often"));
  await page.getByRole("radio", { name: "Tiap bulan" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Tiap tahun" })).toBeChecked();
});

test("the dialog starts at its first field. Escape closes it, and the focus returns to its button", async ({
  page,
}) => {
  await page.goto(open("dialog--closed"));
  const button = page.getByRole("button", { name: "Catat" });
  await button.click();
  await expect(page.getByRole("dialog", { name: "Catat tagihan baru" })).toBeVisible();
  await expect(page.getByLabel("Nama tagihan")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(button).toBeFocused();
});

test("the way out of a long dialog stays in view", async ({ page }) => {
  await page.goto(open("dialog--long-text"));
  await page.getByLabel(/nomor 9/).scrollIntoViewIfNeeded();
  await expect(page.getByRole("button", { name: "Tutup" })).toBeInViewport({ ratio: 1 });
});
