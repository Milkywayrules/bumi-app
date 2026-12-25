import { readFileSync } from "node:fs";
import { brand } from "@app/contract";
import { expect, january, looksRight, newHome, signedIn, test } from "./test.ts";

test.use({ locale: "id-ID", timezoneId: "Asia/Jakarta" });

const product = brand.name.toLowerCase();

test("a bill becomes a picture with its name and date, and without the amount", async ({ page }) => {
  // A phone opens its list of apps here. The first time it refuses, and then somebody closes the list.
  await page.addInitScript(() => {
    const shared: { files: [string, string, boolean][]; others: string[] }[] = [];
    Object.assign(window, { shared });
    navigator.canShare = (what) => Boolean(what?.files?.length);
    navigator.share = async ({ files = [], ...others } = {}) => {
      shared.push({
        files: files.map(({ name, type, size }) => [name, type, size > 10_000]),
        others: Object.keys(others),
      });
      if (shared.length === 1) throw new DOMException("no", "NotAllowedError");
      if (shared.length === 2) throw new DOMException("closed", "AbortError");
    };
  });
  const { ask } = await signedIn(page);
  const { things } = await newHome(ask, january);
  await page.goto(`/things/${things[0]!.id}`);
  await page.getByRole("button", { name: "Kirim lewat WhatsApp" }).click();
  const dialog = page.getByRole("dialog", { name: "Kirim ke WhatsApp" });
  const name = january[0]!.name;
  await expect(dialog.getByRole("img")).toHaveAccessibleName(new RegExp(`^${name}, \\w+, \\d+ Januari$`));
  await expect(dialog).not.toContainText("Rp");
  const choose = dialog.getByRole("button", { name: "Pilih penerima" });
  await expect(choose).toBeEnabled();
  await looksRight(page);

  await choose.click();
  const refused = page.locator("[data-message]").filter({ hasText: "Gambarnya belum terkirim" });
  await expect(refused).toHaveCount(1);
  await choose.click();
  await expect.poll(() => page.evaluate("shared.length")).toBe(2);
  await expect(refused).toHaveCount(1);
  const file = `${product}-${january[0]!.day}.jpg`;
  expect(await page.evaluate("shared[0]")).toEqual({ files: [[file, "image/jpeg", true]], others: [] });
});

test("without a list of apps the picture is saved", async ({ page }) => {
  await page.addInitScript(() => Object.assign(navigator, { canShare: undefined }));
  const { ask } = await signedIn(page);
  const { things } = await newHome(ask, [
    { name: "Iuran kebersihan dan keamanan kompleks rumah Ibu", template: "ipl", day: "2028-09-30" },
  ]);
  await page.goto(`/things/${things[0]!.id}`);
  await page.getByRole("button", { name: "Kirim lewat WhatsApp" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Pilih penerima" })).toHaveCount(0);
  const saved = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Simpan gambar" }).click();
  const picture = await saved;
  expect(picture.suggestedFilename()).toBe(`${product}-2028-09-30.jpg`);
  expect(
    readFileSync(await picture.path())
      .subarray(0, 3)
      .toString("hex"),
  ).toBe("ffd8ff");
  await looksRight(page);
});
