import { expect, test } from "@playwright/test";

test.beforeEach(({ page }) => page.goto("/iframe.html?id=message--with-undo&viewMode=story"));

test("undo takes the action back and closes the message", async ({ page }) => {
  await expect(page.getByText("Lunas", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Batalkan" }).click();
  await expect(page.getByText("Belum dibayar")).toBeVisible();
  await expect(page.getByRole("button", { name: "Batalkan" })).toHaveCount(0);
});

test("a new message replaces the last one, and its undo", async ({ page }) => {
  await expect(page.getByRole("button", { name: "Batalkan" })).toBeVisible();
  await page.getByRole("button", { name: "Simpan pengingat" }).click();
  await expect(page.getByText("Pengingat tersimpan").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Batalkan" })).toHaveCount(0);
});

test("a double tap takes the action back once", async ({ page }) => {
  await page.getByRole("button", { name: "Batalkan" }).dblclick();
  await expect(page.getByText("Dibatalkan 1 kali")).toBeVisible();
});

test("after the message is closed with the keyboard, the focus returns to the button before it", async ({
  page,
}) => {
  const button = page.getByRole("button", { name: "Sudah dibayar" });
  await button.focus();
  await page.keyboard.press("Enter");
  const close = page.getByRole("button", { name: "Tutup" });
  await expect(close).toHaveCount(1);
  await close.press("Enter");
  await expect(button).toBeFocused();
});
