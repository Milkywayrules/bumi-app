import { expect, january, looksRight, newHome, type Page, signedIn, test } from "./test.ts";

test.use({ locale: "id-ID", timezoneId: "Asia/Jakarta" });

const title = (page: Page) => page.getByRole("heading", { level: 1 });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const turnOn = (page: Page, name: string) => page.getByRole("switch", { name, exact: true }).click();
const rule = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
/** One date on the page of a vehicle. */
const dateOf = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });

test("a motorbike with its tax and oil, from the form to the next oil", async ({ page }) => {
  await signedIn(page);
  await page.goto("/add");
  await looksRight(page);
  await page.getByRole("link", { name: "Motor" }).click();
  await expect(title(page)).toHaveText("Apa yang perlu diingat soal motornya?");
  await looksRight(page);

  await turnOn(page, "Ganti oli");
  await button(page, "Simpan pengingat").click();
  await expect(page.getByText("Bagian ini perlu diisi.")).toHaveCount(2);
  await looksRight(page);

  await page.getByLabel("Nama").fill("Beat merah");
  await page.getByLabel("Pajak berlaku sampai").fill("2027-05-14");
  await page.getByRole("radio", { name: "Jawa Barat" }).click();
  await expect(page.getByText("sudah bisa dibayar sekarang.")).toBeVisible();
  const oil = rule(page, "Ganti oli");
  await oil.getByLabel("Terakhir ganti oli").fill("2027-01-01");
  await expect(oil.getByLabel("Atau tiap berapa kilometer")).toBeHidden();
  await oil.getByLabel("Di kilometer berapa?").fill("10000");
  await expect(oil.getByLabel("Atau tiap berapa kilometer")).toHaveValue("2.000");
  await page.getByLabel("Kilometer sekarang").fill("10900");
  await page.getByLabel("Plat nomor").fill("D 1234 ABC");
  await looksRight(page);
  await button(page, "Simpan pengingat").click();

  await expect(title(page)).toHaveText("Beat merah");
  await expect(page.getByText("D 1234 ABC")).toBeVisible();
  await expect(page.getByText("10.900 km, dicatat 13 Jan 2027")).toBeVisible();
  // 900 km in 12 days, so 2,000 km are there long before the three months.
  await expect(dateOf(page, "Ganti oli")).toContainText("Perkiraan dari kilometer");
  await expect(dateOf(page, "Ganti oli")).toContainText("Rabu, 27 Januari atau di 12.000 km");
  await expect(dateOf(page, "Pajak tahunan")).toContainText("Jumat, 14 Mei");
  await expect(page.getByText("Tiap 3 bulan atau 2.000 km")).toBeVisible();
  await looksRight(page);

  await button(page, "Catat bensin atau kilometer").click();
  await looksRight(page);
  await page.getByRole("textbox", { name: "Kilometer", exact: true }).fill("11200");
  await page.getByLabel("Berapa biayanya?").fill("35000");
  await page.getByLabel("Berapa liter?").fill("3,5");
  await button(page, "Simpan").click();
  await expect(page.getByText("Dicatat untuk Beat merah.")).toBeVisible();
  await expect(page.getByText("3,5 liter, 11.200 km")).toBeVisible();
  await expect(dateOf(page, "Ganti oli")).toContainText("Kamis, 21 Januari");

  await dateOf(page, "Ganti oli").getByRole("button", { name: "Tandai selesai" }).click();
  const dialog = page.getByRole("dialog", { name: "Ganti oli Beat merah sudah selesai?" });
  await dialog.getByRole("button", { name: "Tandai selesai" }).click();
  await expect(dialog.getByText("Bagian ini perlu diisi.")).toBeVisible();
  await looksRight(page);
  await dialog.getByLabel("Kilometer waktu itu").fill("11210");
  await dialog.getByLabel("Berapa biayanya?").fill("55000");
  await dialog.getByRole("button", { name: "Tandai selesai" }).click();
  await expect(page.getByText(/^Ganti oli Beat merah selesai\. Berikutnya/)).toBeVisible();
  await expect(dateOf(page, "Ganti oli")).toContainText("atau di 13.210 km");

  // Elsewhere each date says what it is for.
  await page.goto("/");
  await expect(title(page)).toHaveText(/^(Ganti oli Beat merah|Tidak ada yang mendesak)/);
  await looksRight(page);
  await page.goto("/calendar?month=2027-05");
  await expect(page.getByRole("link", { name: "Pajak tahunan Beat merah" })).toBeVisible();
  await page.goto("/things");
  await expect(page.getByRole("link", { name: "Beat merah" })).toHaveCount(1);
  await looksRight(page);
});

test("a new paper can come later, and its day is asked for", async ({ page }) => {
  await signedIn(page);
  await page.goto("/add");
  await page.getByRole("link", { name: "SIM" }).click();
  await expect(title(page)).toHaveText("SIM-nya berlaku sampai kapan?");
  await page.getByLabel("Berlaku sampai").fill("2027-01-18");
  await looksRight(page);
  await button(page, "Simpan pengingat").click();
  await expect(title(page)).toHaveText("SIM 5 hari lagi");
  await page.getByRole("link", { name: "Lihat detail" }).click();
  await expect(page.getByText("Tiap 5 tahun")).toBeVisible();

  await button(page, "Tandai lunas").click();
  await looksRight(page);
  await page.getByRole("dialog").getByRole("button", { name: "Tandai lunas" }).click();
  await expect(page.getByText("SIM ditandai lunas. Isi tanggal barunya kalau sudah jadi.")).toBeVisible();
  await looksRight(page);
  await button(page, "Isi tanggal baru").click();
  await page.getByLabel("Berlaku lagi sampai").fill("2032-01-15");
  await button(page, "Simpan").click();
  await expect(page.getByText("SIM berlaku sampai Kamis, 15 Januari 2032.")).toBeVisible();
  await expect(button(page, "Isi tanggal baru")).toHaveCount(0);
});

test("a car changes its name, plate and the day of one rule", async ({ page }) => {
  await signedIn(page);
  await page.goto("/add/vehicle/car");
  await page.getByLabel("Pajak berlaku sampai").fill("2027-05-14");
  await page.getByRole("radio", { name: "Kalimantan Barat" }).click();
  await expect(page.getByText("paling lambat Kamis, 13 Mei")).toBeVisible();
  await turnOn(page, "STNK dan plat lima tahunan");
  await page.getByLabel("STNK berlaku sampai").fill("2027-05-14");
  await button(page, "Simpan pengingat").click();
  await expect(dateOf(page, "Pajak tahunan")).toContainText("Kamis, 13 Mei");

  await button(page, "Ubah Mobil").click();
  await page.getByLabel("Nama").fill("Avanza");
  await page.getByLabel("Plat nomor").fill("KB 1 A");
  await looksRight(page);
  await button(page, "Simpan").click();
  await expect(title(page)).toHaveText("Avanza");
  await expect(page.getByText("KB 1 A")).toBeVisible();

  await button(page, "Ubah Pajak tahunan").click();
  await expect(page.getByLabel("Nama")).toHaveCount(0);
  await page.getByLabel("Biasanya berapa?").fill("2100000");
  await button(page, "Simpan").click();
  await expect(dateOf(page, "Pajak tahunan")).toContainText("Rp 2.100.000");
});

test("an answer that gets lost makes no second vehicle, and a private one stays private", async ({
  page,
  mistakes,
}) => {
  const { ask } = await signedIn(page);
  const { home } = await newHome(ask, january);
  await page.goto("/add/vehicle/motorcycle");
  await page.getByLabel("Pajak berlaku sampai").fill("2027-05-14");
  await page.getByLabel("Kilometer sekarang").fill("10900");
  await turnOn(page, "Hanya saya");
  await page.route(
    "**/entries",
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  await button(page, "Simpan pengingat").click();
  await expect(page.getByText("Tidak tersambung ke internet.")).toBeVisible();
  await button(page, "Simpan pengingat").click();
  await expect(title(page)).toHaveText("Motor");
  await expect(page.getByText("Hanya kamu yang lihat")).toBeVisible();
  await expect(page.getByText("Kirim lewat WhatsApp")).toHaveCount(0);
  await expect(page.getByText("10.900 km", { exact: true })).toHaveCount(1);
  const { items } = await ask("GET", `/homes/${home.id}/things`);
  expect(items.map(({ name }: { name: string }) => name)).not.toContain("Motor");
  await page.goto("/things");
  await expect(page.getByRole("link", { name: "Motor" })).toHaveCount(1);
  expect(mistakes.splice(0)).toHaveLength(1);
});
