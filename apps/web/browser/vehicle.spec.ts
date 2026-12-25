import { expect, january, looksRight, newHome, now, type Page, signedIn, test } from "./test.ts";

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
  // A typing mistake here would hide the licence for years.
  await page.getByLabel("Berlaku lagi sampai").fill("2072-01-15");
  await button(page, "Simpan").click();
  await expect(page.getByText("lebih dari 11 tahun lagi")).toBeVisible();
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
    "**/things",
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

test("after a first try that may be saved, the place cannot change", async ({ page, mistakes }) => {
  const { ask } = await signedIn(page);
  const { home } = await newHome(ask, january);
  await page.goto("/add/vehicle/car");
  await page.getByLabel("Pajak berlaku sampai").fill("2027-05-14");
  await page.route(
    "**/things",
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  await button(page, "Simpan pengingat").click();
  await expect(page.getByText("Tidak tersambung ke internet.")).toBeVisible();
  // It stands in the home of everybody by now, so "only me" would be a promise that is broken already.
  await expect(page.getByRole("switch", { name: "Hanya saya" })).toBeDisabled();
  await expect(page.getByText("tempatnya tidak bisa diganti lagi")).toBeVisible();
  await looksRight(page);
  await button(page, "Simpan pengingat").click();
  await expect(title(page)).toHaveText("Mobil");
  const { items } = await ask("GET", `/homes/${home.id}/things`);
  expect(items.filter(({ name }: { name: string }) => name === "Mobil")).toHaveLength(1);
  expect(mistakes.splice(0)).toHaveLength(1);
});

test("kilometres that nobody has, and kilometres that fail after the vehicle is there", async ({
  page,
  mistakes,
}) => {
  await signedIn(page);
  await page.goto("/add/vehicle/car");
  await page.getByLabel("Pajak berlaku sampai").fill("2027-05-14");
  await page.getByLabel("Kilometer sekarang").fill("109000000");
  await button(page, "Simpan pengingat").click();
  await expect(page.getByText("Angkanya terlalu besar.")).toBeVisible();
  const km = page.getByLabel("Kilometer sekarang");
  // An odometer can show a tenth, and a zero that is deleted is no tenth.
  for (const [typed, shown] of [
    ["10.900,6", "10.900"],
    ["10900.6", "10.900"],
    ["109.00", "10.900"],
  ] as const) {
    await km.fill(typed);
    await km.blur();
    await expect(km).toHaveValue(shown);
  }
  await page.route("**/entries", (route) => route.abort(), { times: 1 });
  await button(page, "Simpan pengingat").click();
  await expect(page.getByText("Mobil sudah dicatat, tapi kilometernya belum.")).toBeVisible();
  await expect(page.getByText("Belum ada yang dicatat.")).toBeVisible();
  expect(mistakes.splice(0)).toHaveLength(1);
});

for (const how of ["taken out", "closing"])
  test(`a home that is gone while somebody types is not swapped for another one (${how})`, async ({
    page,
  }) => {
    const { ask } = await signedIn(page);
    const { home } = await newHome(ask, january);
    const other = await ask("POST", "/homes", { name: "Kos", timeZone: "Asia/Jakarta" });
    await page.goto("/add/vehicle/car");
    await page.getByLabel("Pajak berlaku sampai").fill("2027-05-14");
    await page.route("**/homes", async (route) => {
      const answer = await route.fetch();
      const body = await answer.json();
      const items = body.items
        .filter(({ id }: { id: string }) => how === "closing" || id === other.id)
        .map((one: { id: string }) => (one.id === home.id ? { ...one, erasedOn: "2027-02-12" } : one));
      await route.fulfill({ response: answer, json: { ...body, items } });
    });
    await page.clock.setFixedTime(new Date(now.getTime() + 5 * 60_000));
    await page.evaluate(() => dispatchEvent(new Event("visibilitychange")));
    await expect(page.getByText("Kamu sudah tidak bisa mencatat di Rumah Sari & Bagas.")).toBeVisible();
    await expect(button(page, "Simpan pengingat")).toBeDisabled();
    await looksRight(page);
    await button(page, "Catat di Kos").click();
    await button(page, "Simpan pengingat").click();
    await expect.poll(async () => (await ask("GET", `/homes/${other.id}/things`)).items.length).toBe(1);
    expect((await ask("GET", `/homes/${home.id}/things`)).items).toHaveLength(january.length);
    // The page can still ask for its homes when the test ends, and then that answer is gone.
    await page.unrouteAll({ behavior: "wait" });
  });

test("an estimate moves to the official day, and late oil goes on reminding", async ({ page }) => {
  const { ask } = await signedIn(page);
  await page.goto("/add/vehicle/motorcycle");
  await turnOn(page, "Pajak tahunan");
  await turnOn(page, "Ganti oli");
  await page.getByLabel("Terakhir ganti oli").fill("2027-01-01");
  await page.getByLabel("Di kilometer berapa?").fill("10.000");
  await page.getByLabel("Kilometer sekarang").fill("10.900");
  await button(page, "Simpan pengingat").click();
  await expect(dateOf(page, "Ganti oli")).toContainText("Rabu, 27 Januari");
  const { items: homes } = await ask("GET", "/homes");
  const { items } = await ask("GET", `/homes/${homes[0].id}/things`);
  const { schedules } = await ask("GET", `/homes/${homes[0].id}/things/${items[0].id}`);
  expect(schedules).toMatchObject([{ remindDays: [-7, 0], thenWeekly: true }]);

  await button(page, "Geser atau tunda").click();
  await expect(page.getByText("Yang berikutnya dihitung dari hari dikerjakannya.")).toBeVisible();
  await page.getByLabel("Pindah ke").fill("2027-04-01");
  await page.getByRole("dialog").getByRole("button", { name: "Geser tanggal" }).click();
  await expect(dateOf(page, "Ganti oli")).toContainText("Kamis, 1 April");
});

test("a vehicle gets another reminder, changes how often, and loses one again", async ({ page }) => {
  await signedIn(page);
  await page.goto("/add/vehicle/motorcycle");
  await page.getByLabel("Pajak berlaku sampai").fill("2027-05-14");
  await page.getByLabel("Kilometer sekarang").fill("10900");
  await button(page, "Simpan pengingat").click();

  await button(page, "Tambah pengingat").click();
  const dialog = page.getByRole("dialog");
  // What it has already is not offered again.
  await expect(dialog.getByRole("radio", { name: "Pajak tahunan" })).toHaveCount(0);
  await dialog.getByRole("radio", { name: "Ganti oli" }).click();
  await button(page, "Simpan").click();
  await expect(dialog.getByText("Bagian ini perlu diisi.")).toBeVisible();
  await dialog.getByLabel("Terakhir ganti oli").fill("2027-01-01");
  await dialog.getByLabel("Di kilometer berapa?").fill("10000");
  await looksRight(page);
  await button(page, "Simpan").click();
  await expect(page.getByText("Ganti oli sudah dicatat.")).toBeVisible();
  await expect(dateOf(page, "Ganti oli")).toContainText("Rabu, 27 Januari atau di 12.000 km");
  await looksRight(page);

  await button(page, "Ubah Ganti oli").click();
  await expect(dialog.getByLabel("Dihitung mulai")).toHaveValue("2027-01-01");
  await dialog.getByLabel("Dihitung mulai").fill("2027-02-01");
  await button(page, "Simpan").click();
  await expect(dialog.getByText("Tanggalnya belum tiba.")).toBeVisible();
  await dialog.getByLabel("Dihitung mulai").fill("2027-01-03");
  await dialog.getByLabel("Atau tiap berapa kilometer").fill("4000");
  await looksRight(page);
  await button(page, "Simpan").click();
  await expect(page.getByRole("dialog", { name: "Ubah Ganti oli" })).toHaveCount(0);
  await expect(dateOf(page, "Ganti oli")).toContainText("atau di 14.000 km");

  await button(page, "Ubah Ganti oli").click();
  await button(page, "Hapus pengingat ini").click();
  await expect(page.getByText("Pengingat Ganti oli dihapus.")).toBeVisible();
  await expect(dateOf(page, "Ganti oli")).toHaveCount(0);
  // The message before it can still be there, with its own button.
  const news = dialog.filter({ hasText: "Pengingat Ganti oli dihapus." });
  await news.getByRole("button", { name: "Batalkan" }).click();
  await expect(page.getByText("Pengingat Ganti oli dikembalikan.")).toBeVisible();
  await expect(dateOf(page, "Ganti oli")).toContainText("atau di 14.000 km");
});

test("oil that is due keeps its day, and the change counts from the next one", async ({ page }) => {
  await signedIn(page);
  await page.goto("/add/vehicle/motorcycle");
  await turnOn(page, "Pajak tahunan");
  await turnOn(page, "Ganti oli");
  await page.getByLabel("Terakhir ganti oli").fill("2026-10-01");
  await button(page, "Simpan pengingat").click();
  await expect(title(page)).toHaveText("Motor");
  await button(page, "Ubah Ganti oli").click();
  await expect(page.getByText("Yang ini sudah waktunya, jadi tanggalnya tetap.")).toBeVisible();
  await expect(page.getByLabel("Dihitung mulai")).toHaveCount(0);
  await page.getByLabel("Tiap berapa bulan").fill("6");
  await looksRight(page);
  await button(page, "Simpan").click();
  await expect(dateOf(page, "Ganti oli")).toContainText("1 Januari");
  await button(page, "Tandai selesai").click();
  await page.getByRole("dialog").getByRole("button", { name: "Tandai selesai" }).click();
  await expect(dateOf(page, "Ganti oli")).toContainText("13 Juli");
  // The history of a vehicle says what each line was for.
  const history = page.locator("section").filter({ has: page.getByRole("heading", { name: "Riwayat" }) });
  await expect(history.getByRole("listitem")).toContainText("Ganti oli");
});

test("a tax day on a closed day, from when it can be paid, and a late payment", async ({ page }) => {
  await signedIn(page);
  const add = async (until: string, province: string) => {
    await page.goto("/add/vehicle/car");
    await page.getByLabel("Pajak berlaku sampai").fill(until);
    await page.getByRole("radio", { name: province }).click();
    await button(page, "Simpan pengingat").click();
    await expect(title(page)).toHaveText("Mobil");
  };
  const tax = dateOf(page, "Pajak tahunan");
  await add("2027-06-13", "Jawa Barat"); // a Sunday
  await expect(tax).toContainText("sudah bisa dibayar sekarang");
  await expect(tax).toContainText("masih bisa dibayar sampai Senin, 14 Juni");
  await looksRight(page);

  await add("2027-05-16", "Jawa Barat"); // the days after it are collective leave
  await expect(tax).toContainText("belum pasti hari apa. Biar aman, bayar paling lambat Jumat, 14 Mei");

  await add("2027-08-22", "Provinsi lain");
  await expect(tax).toContainText("Biar aman, bayar paling lambat Jumat, 20 Agustus");
  await button(page, "Ubah Mobil").click();
  await page.getByRole("radio", { name: "Kalimantan Barat" }).click();
  await expect(page.getByText("cek lagi tanggal pajaknya")).toBeVisible();
  await looksRight(page);
  await button(page, "Simpan").click();
  await expect(tax).toContainText("bisa dibayar mulai Minggu, 23 Mei");

  await add("2027-01-05", "Jawa Barat");
  await button(page, "Tandai lunas").click();
  await page.getByRole("dialog").getByRole("button", { name: "Tandai lunas" }).click();
  await expect(page.getByText("Karena kali ini telat, cocokkan tanggal itu")).toBeVisible();
});

test("the last missing reminder, and tax that asks where it is paid", async ({ page, mistakes }) => {
  await signedIn(page);
  await page.goto("/add/vehicle/car");
  await turnOn(page, "Pajak tahunan");
  await turnOn(page, "STNK dan plat lima tahunan");
  await page.getByLabel("STNK berlaku sampai").fill("2037-05-14");
  for (const name of ["Ganti oli", "Servis rutin"]) await turnOn(page, name);
  await page.getByLabel("Terakhir ganti oli").fill("2027-01-01");
  await page.getByLabel("Terakhir servis").fill("2027-01-01");
  await button(page, "Simpan pengingat").click();
  await expect(title(page)).toHaveText("Mobil");

  await button(page, "Tambah pengingat").click();
  await page.getByLabel("Pajak berlaku sampai").fill("2027-05-14");
  await page.getByRole("radio", { name: "Kalimantan Barat" }).click();
  await button(page, "Simpan").click();
  await expect(dateOf(page, "Pajak tahunan")).toContainText("Kamis, 13 Mei");
  await expect(dateOf(page, "Pajak tahunan")).toContainText("bisa dibayar mulai Minggu, 14 Februari");

  // The first try is saved, but its answer gets lost, and then somebody corrects the day.
  await button(page, "Tambah pengingat").click();
  await expect(page.getByRole("dialog").getByRole("radio")).toHaveCount(1);
  await page.locator("input[type=date]").fill("2027-06-01");
  await page.route(
    "**/schedules",
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  await button(page, "Simpan").click();
  await expect(page.getByText("Tidak tersambung ke internet.")).toBeVisible();
  await page.locator("input[type=date]").fill("2027-03-01");
  await button(page, "Simpan").click();
  await expect(page.getByText("Asuransi sudah dicatat.")).toBeVisible();
  await expect(dateOf(page, "Asuransi")).toContainText("Senin, 1 Maret");
  await expect(button(page, "Tambah pengingat")).toHaveCount(0);
  expect(mistakes.splice(0)).toHaveLength(1);
});

test("a moved date does not change the advice about tax, nor the day on a paper", async ({ page }) => {
  await signedIn(page);
  await page.goto("/add/vehicle/car");
  await page.getByLabel("Pajak berlaku sampai").fill("2027-06-11");
  await page.getByRole("radio", { name: "Jawa Barat" }).click();
  await turnOn(page, "STNK dan plat lima tahunan");
  await page.getByLabel("STNK berlaku sampai").fill("2037-02-14");
  await button(page, "Simpan pengingat").click();
  const move = async (name: string, day: string) => {
    await dateOf(page, name).getByRole("button", { name: "Geser atau tunda" }).click();
    await page.getByLabel("Pindah ke").fill(day);
    await button(page, "Geser tanggal").click();
  };
  const tax = dateOf(page, "Pajak tahunan");
  await move("Pajak tahunan", "2027-06-13"); // a Sunday, after the last day
  await expect(tax).toContainText("Minggu, 13 Juni");
  await expect(tax).toContainText("Pajaknya sudah bisa dibayar sekarang.");
  await expect(tax).not.toContainText("Samsat");

  const plate = "STNK dan plat lima tahunan";
  await move(plate, "2027-02-14");
  await expect(dateOf(page, plate)).toContainText("Minggu, 14 Februari");
  await button(page, `Ubah ${plate}`).click();
  await expect(page.getByLabel("Berlaku sampai")).toHaveValue("2037-02-14");
  await page.getByLabel("Berlaku sampai").fill("2027-02-15");
  await button(page, "Simpan").click();
  await expect(dateOf(page, plate)).toContainText("Senin, 15 Februari");
  await dateOf(page, plate).getByRole("button", { name: "Tandai lunas" }).click();
  await page.getByLabel("Berlaku lagi sampai").fill("2032-02-15");
  await page.getByRole("dialog").getByRole("button", { name: "Tandai lunas" }).click();
  await expect(dateOf(page, plate)).toContainText("15 Februari 2032");
});

test("on the closed day itself, the tax names no day that is over", async ({ page }) => {
  await signedIn(page);
  await page.goto("/add/vehicle/car");
  await page.getByLabel("Pajak berlaku sampai").fill("2027-01-17"); // a Sunday
  await button(page, "Simpan pengingat").click();
  const tax = dateOf(page, "Pajak tahunan");
  await expect(tax).toContainText("bayar paling lambat Jumat, 15 Januari");
  await page.clock.setFixedTime(new Date(now.getTime() + 3 * 24 * 60 * 60_000));
  await page.reload();
  await expect(tax).toContainText("Tanyakan ke Samsat sampai kapan masih bisa dibayar.");
});
