import { expect, january, looksRight, newHome, type Page, signedIn, test } from "./test.ts";

test.use({ locale: "id-ID", timezoneId: "Asia/Jakarta" });

const title = (page: Page) => page.getByRole("heading", { level: 1 });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const dateOf = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });

test("an air conditioner with its cleaning and warranty, from the form to the end of the warranty", async ({
  page,
}) => {
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  await page.goto("/add");
  await looksRight(page);
  await page.getByRole("link", { name: "AC", exact: true }).click();
  await expect(title(page)).toHaveText("AC: mau diingatkan soal apa?");
  await looksRight(page);
  await page.getByRole("switch", { name: "Garansi", exact: true }).click();
  await button(page, "Simpan pengingat").click();
  await expect(page.getByText("Bagian ini perlu diisi.")).toHaveCount(2);

  await page.getByLabel("Nama").fill("AC kamar");
  await page.getByRole("textbox", { name: "Terakhir kali" }).fill("2026-10-20");
  await expect(page.getByLabel("Tiap berapa bulan")).toHaveValue("3");
  await page.getByLabel("Garansi sampai").fill("2027-01-16");
  await page.getByLabel("Biasanya berapa sekali servis?").fill("75000");
  await page.getByLabel("Merek dan tipe").fill("Daikin 1/2 PK");
  await page.getByLabel("Ada di ruangan mana?").fill("Kamar depan");
  await page.getByLabel("Dibeli tanggal").fill("2026-01-16");
  await looksRight(page);
  await button(page, "Simpan pengingat").click();

  await expect(title(page)).toHaveText("AC kamar");
  await expect(page.getByText("Daikin 1/2 PK, Kamar depan, dibeli 16 Jan 2026")).toBeVisible();
  await expect(dateOf(page, "Cuci")).toContainText("7 hari lagi");
  await expect(dateOf(page, "Cuci")).toContainText("Rp 75.000");
  await expect(dateOf(page, "Garansi")).toContainText("berakhir 3 hari lagi");
  await expect(dateOf(page, "Garansi")).not.toContainText("Rp");
  await looksRight(page);

  await dateOf(page, "Cuci").getByRole("button", { name: "Tandai selesai" }).click();
  const cleaned = page.getByRole("dialog", { name: "Cuci AC kamar sudah selesai?" });
  await cleaned.getByRole("button", { name: "Tandai selesai" }).click();
  await expect(page.getByText("Cuci AC kamar selesai. Berikutnya Selasa, 13 April.")).toBeVisible();

  // Two days after its last day, it is over and not late.
  await page.getByRole("button", { name: "Ubah Garansi" }).click();
  const edit = page.getByRole("dialog", { name: "Ubah Garansi" });
  await edit.getByLabel("Garansi sampai").fill("2027-01-11");
  await edit.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(dateOf(page, "Garansi")).toContainText("sudah berakhir");
  await page.goto("/things");
  const row = page.getByRole("listitem").filter({ hasText: "AC kamar" });
  await expect(row).toContainText("Garansi, sudah berakhir");
  await looksRight(page);
  await row.getByRole("button", { name: "Tandai selesai" }).click();
  const over = page.getByRole("dialog", { name: "Garansi AC kamar tidak perlu diingatkan lagi?" });
  await expect(over).toBeVisible();
  await expect(over.getByRole("textbox")).toHaveCount(0);
  await looksRight(page);
  await over.getByRole("button", { name: "Tandai selesai" }).click();
  await expect(page.getByText("Garansi AC kamar tidak diingatkan lagi.")).toBeVisible();
  await expect(row).not.toContainText("Garansi");

  // An extended one starts from the reminder that is there, also years ahead.
  await row.getByRole("link", { name: "AC kamar" }).click();
  await page.getByRole("button", { name: "Ubah Garansi" }).click();
  await expect(edit.getByLabel("Garansi sampai")).toHaveValue("2027-01-11");
  await edit.getByLabel("Garansi sampai").fill("2029-01-11");
  await edit.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(dateOf(page, "Garansi")).toContainText("berakhir 11 Januari 2029");
});

test("a token that runs out counts from the purchases, and its start can be corrected", async ({ page }) => {
  await signedIn(page);
  await page.goto("/");
  await page.getByRole("link", { name: "Token listrik" }).click();
  await expect(title(page)).toHaveText("Kapan terakhir beli token?");
  await button(page, "Simpan pengingat").click();
  await expect(page.getByText("Bagian ini perlu diisi.")).toHaveCount(1);
  await page.getByLabel("Terakhir beli").fill("2027-01-20");
  await button(page, "Simpan pengingat").click();
  await expect(page.getByText("Tanggalnya belum tiba.")).toBeVisible();
  await page.getByLabel("Terakhir beli").fill("2026-12-26");
  await page.getByLabel("Biasanya habis dalam berapa hari?").fill("20");
  await page.getByLabel("Biasanya beli berapa rupiah?").fill("200000");
  await looksRight(page);
  await button(page, "Simpan pengingat").click();

  await expect(title(page)).toHaveText("Token listrik");
  await expect(page.getByText("kira-kira habis 2 hari lagi")).toBeVisible();
  await expect(page.getByText("Kira-kira tiap 20 hari")).toBeVisible();
  await looksRight(page);

  await button(page, "Ubah").click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Terakhir beli").fill("2026-12-24");
  await form.getByLabel("Biasanya habis dalam berapa hari?").fill("21");
  await looksRight(page);
  await form.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(page.getByText("kira-kira habis besok")).toBeVisible();

  await page.goto("/");
  await expect(title(page)).toHaveText("Token listrik kira-kira habis besok");
  await looksRight(page);
  await button(page, "Sudah beli lagi").click();
  await expect(form).toContainText("Token listrik sudah dibeli lagi?");
  await expect(form.getByRole("switch")).toHaveCount(0);
  await looksRight(page);
  await form.getByRole("button", { name: "Sudah beli lagi" }).click();
  // 20 days lie between the two purchases.
  await expect(page.getByText("Token listrik dicatat. Kira-kira habis Selasa, 2 Februari.")).toBeVisible();
});

test("a fridge gets its warranty later, and its details can change", async ({ page }) => {
  await signedIn(page);
  await page.goto("/add/home/fridge");
  await page.getByRole("textbox", { name: "Terakhir kali" }).fill("2027-01-01");
  await button(page, "Simpan pengingat").click();
  await expect(title(page)).toHaveText("Kulkas");
  await button(page, "Tambah pengingat").click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Garansi sampai").fill("2027-06-20");
  await looksRight(page);
  await form.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(page.getByText("Garansi sudah dicatat.")).toBeVisible();
  await expect(dateOf(page, "Garansi")).toContainText("berakhir 20 Juni");
  await expect(button(page, "Tambah pengingat")).toBeHidden();

  await page.getByRole("button", { name: "Ubah Garansi" }).click();
  await expect(form.getByLabel("Biasanya berapa?")).toBeHidden();
  await form.getByLabel("Garansi sampai").fill("2027-07-20");
  await form.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(dateOf(page, "Garansi")).toContainText("berakhir 20 Juli");

  await page.getByRole("button", { name: "Ubah Bersihkan" }).click();
  await expect(form.getByLabel("Di kilometer berapa?")).toBeHidden();
  await form.getByLabel("Tiap berapa bulan").fill("2");
  await form.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(dateOf(page, "Bersihkan")).toContainText("Senin, 1 Maret");

  await page.getByRole("button", { name: "Ubah Kulkas" }).click();
  await form.getByLabel("Ada di ruangan mana?").fill("Dapur");
  await looksRight(page);
  await form.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(page.getByText("Dapur", { exact: true })).toBeVisible();
});

test("sharing a private appliance says which details go along", async ({ page }) => {
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  await page.goto("/add/home/water-heater");
  await page.getByRole("textbox", { name: "Terakhir kali" }).fill("2027-01-01");
  await page.getByLabel("Ada di ruangan mana?").fill("Kamar mandi");
  await page.getByRole("switch", { name: "Hanya saya" }).click();
  await button(page, "Simpan pengingat").click();
  await expect(title(page)).toHaveText("Water heater");
  await button(page, "Bagikan ke rumah").click();
  await page.getByRole("radio", { name: "Semuanya" }).click();
  await expect(page.getByRole("dialog", { name: "Bagikan Water heater?" })).toContainText(
    "Yang ikut pindah: ruangan, pembayaran",
  );
});

test("a wrong start of a token and a wrong year of a warranty can be put right after their day", async ({
  page,
}) => {
  const { ask } = await signedIn(page);
  await newHome(ask, [{ name: "Listrik", template: "electricity", day: "2027-01-13" }]);
  await page.goto("/add/home/gas-cylinder");
  await page.getByLabel("Terakhir beli").fill("2026-11-10");
  await button(page, "Simpan pengingat").click();
  await expect(page.getByText("mungkin sudah habis")).toBeVisible();

  // A bill of today goes before what ran out.
  await page.goto("/");
  await expect(title(page)).toHaveText("Listrik jatuh tempo hari ini");

  await page.goBack();
  await button(page, "Ubah").click();
  const form = page.getByRole("dialog", { name: "Ubah Gas tabung" });
  await form.getByLabel("Terakhir beli").fill("2027-01-10");
  await form.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(page.getByText("kira-kira habis 27 hari lagi")).toBeVisible();

  await page.goto("/add/home/fridge");
  await page.getByRole("switch", { name: "Bersihkan" }).click();
  await page.getByRole("switch", { name: "Garansi" }).click();
  await page.getByLabel("Garansi sampai").fill("2026-12-20");
  await button(page, "Simpan pengingat").click();
  await expect(dateOf(page, "Garansi")).toContainText("sudah berakhir");
  await page.getByRole("button", { name: "Ubah Garansi" }).click();
  const warranty = page.getByRole("dialog", { name: "Ubah Garansi" });
  await warranty.getByLabel("Garansi sampai").fill("2027-02-20");
  await warranty.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(dateOf(page, "Garansi")).toContainText("berakhir 20 Februari");

  // Also after its reminder was moved.
  await dateOf(page, "Garansi").getByRole("button", { name: "Geser atau tunda" }).click();
  const shift = page.getByRole("dialog", { name: "Atur tanggal ini" });
  await shift.getByLabel("Pindah ke").fill("2027-02-25");
  await shift.getByRole("button", { name: "Geser tanggal" }).click();
  await expect(dateOf(page, "Garansi")).toContainText("berakhir 25 Februari");
  await page.getByRole("button", { name: "Ubah Garansi" }).click();
  await warranty.getByLabel("Garansi sampai").fill("2027-02-20");
  await warranty.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(dateOf(page, "Garansi")).toContainText("berakhir 20 Februari");
  await dateOf(page, "Garansi").getByRole("button", { name: "Geser atau tunda" }).click();
  await shift.getByLabel("Pindah ke").fill("2027-02-25");
  await shift.getByRole("button", { name: "Geser tanggal" }).click();
  await expect(dateOf(page, "Garansi")).toContainText("berakhir 25 Februari");
  await page.getByRole("button", { name: "Ubah Garansi" }).click();
  await warranty.getByLabel("Garansi sampai").fill("2028-12-20");
  await warranty.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(dateOf(page, "Garansi")).toContainText("berakhir 20 Desember 2028");
});
