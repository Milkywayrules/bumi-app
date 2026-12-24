import {
  codeFor,
  expect,
  looksRight,
  mailsTo,
  newEmail,
  openPhone,
  type Page,
  runWorker,
  test,
} from "./test.ts";

test.use({ locale: "id-ID", timezoneId: "Asia/Jakarta" });

/** A photo as a phone takes it: larger than we need, and with the place where it was taken. */
async function receipt(page: Page) {
  const drawn = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 2100, height: 2800 });
    canvas.getContext("2d")!.fillText("Rp 486.200", 50, 50);
    return canvas.toDataURL("image/jpeg").split(",")[1]!;
  });
  const picture = Buffer.from(drawn, "base64");
  const place = Buffer.from("Exif\0\0GPS -6.2 106.8");
  const piece = Buffer.from([0xff, 0xe1, 0, place.length + 2]);
  const buffer = Buffer.concat([picture.subarray(0, 2), piece, place, picture.subarray(2)]);
  return { name: "IMG_2041.jpeg", mimeType: "image/jpeg", buffer };
}

test("an electricity bill is added, reminded and paid with its photo", async ({ page }, { project }) => {
  await openPhone(page);
  const email = newEmail();
  await page.goto("/");
  await page.getByRole("link", { name: "Masuk" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Kirim kode" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cek emailmu");
  await expect(page.getByLabel("Kode 6 angka")).toBeFocused();
  await looksRight(page);
  await page.getByLabel("Kode 6 angka").fill(await codeFor(email));
  await page.keyboard.press("Enter");

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Apa yang mau kamu ingat dulu?");
  await looksRight(page);
  await page.getByRole("link", { name: "Listrik" }).click();
  await expect(page.getByLabel("Jatuh tempo berikutnya")).toHaveValue("2027-01-20");
  await page.getByLabel("Biasanya berapa?").fill("450000");
  await looksRight(page);
  await page.getByRole("button", { name: "Simpan pengingat" }).click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Listrik 7 hari lagi");
  await expect(page.getByText("Pengingat berikutnya Selasa, 19 Januari.")).toBeVisible();
  await expect(page.getByText("Tagihan bulanan, Rp 450.000")).toBeVisible();
  await looksRight(page);

  await runWorker();
  await expect
    .poll(async () => (await mailsTo(email)).at(-1)?.text)
    .toContain("- Listrik: Tagihan bulanan, jatuh tempo Rabu, 20 Januari");
  await page.reload();
  await page.getByRole("link", { name: "Pengingat, 1 baru" }).click();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText("Rabu, 13 Januari");
  await looksRight(page);
  await page.getByRole("link", { name: "Beranda" }).click();
  await expect(page.getByRole("link", { name: "Pengingat", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Sudah dibayar" }).click();
  await expect(page.getByRole("dialog", { name: "Listrik sudah dibayar?" })).toBeVisible();
  await page.getByLabel("Dibayar berapa?").fill("Rp 486.200");
  await page.getByLabel("Foto bukti bayar").setInputFiles(await receipt(page));
  await looksRight(page);
  await page.screenshot({ path: `test-results/pay-${project.name}.png` });
  await page.getByRole("button", { name: "Tandai lunas" }).click();
  await expect(page.getByText("Listrik ditandai lunas. Berikutnya Sabtu, 20 Februari.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tidak ada yang mendesak");

  await page.getByRole("link", { name: "Lihat detail" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Listrik");
  await expect(page.getByText("Rp 486.200")).toBeVisible();
  const answer = page.waitForResponse("**/content");
  await page.getByRole("button", { name: "Lihat bukti 13 Jan 2027" }).click();
  const photo = page.getByRole("img", { name: "Bukti bayar 13 Jan 2027" });
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1500);
  expect(await photo.evaluate((img: HTMLImageElement) => img.naturalHeight)).toBe(2000);
  const bytes = await (await answer).body();
  expect(bytes.includes("Exif"), "the place stays on the phone").toBe(false);
  await looksRight(page);
});
