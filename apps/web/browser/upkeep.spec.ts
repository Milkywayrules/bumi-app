import { expect, january, looksRight, newHome, type Page, signedIn, test } from "./test.ts";

test.use({ locale: "id-ID", timezoneId: "Asia/Jakarta" });

const title = (page: Page) => page.getByRole("heading", { level: 1 });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const photo = { name: "struk.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\n%%EOF") };

test("a bill that has no template, and a form that asks again before it believes a strange date", async ({
  page,
}) => {
  await signedIn(page);
  await page.goto("/");
  await page.getByRole("link", { name: "Tagihan lain" }).click();
  await button(page, "Simpan pengingat").click();
  await expect(page.getByText("Bagian ini perlu diisi.")).toHaveCount(2);
  await looksRight(page);
  await page.getByLabel("Nama tagihan").fill("Arisan RT");
  await page.getByLabel("Jatuh tempo berikutnya").fill("2039-01-20");
  await button(page, "Simpan pengingat").click();
  await expect(page.getByText("lebih dari 11 tahun lagi")).toBeVisible();
  await page.getByLabel("Jatuh tempo berikutnya").fill("2027-02-25");
  await page.getByRole("radio", { name: "Sekali saja" }).click();
  await page.getByRole("switch", { name: "7 hari sebelumnya" }).click();
  await button(page, "Simpan pengingat").click();

  await expect(
    page.getByText("Arisan RT sudah dicatat. Pengingat berikutnya Rabu, 24 Februari."),
  ).toBeVisible();
  await expect(title(page)).toHaveText("Tidak ada yang mendesak");
  await page.getByRole("link", { name: "Lihat detail" }).click();
  await expect(page.getByText("Sekali saja")).toBeVisible();
});

test("a bill changes, goes away and comes back", async ({ page }) => {
  const { ask } = await signedIn(page);
  const { things } = await newHome(ask, january);
  await page.goto(`/things/${things[1]!.id}`);
  await button(page, "Ubah").click();
  await page.getByLabel("Nama").fill("Listrik toko");
  await page.getByLabel("Biasanya berapa?").fill("1.250.000");
  await page.getByLabel("Jatuh tempo berikutnya").fill("2027-01-18");
  await looksRight(page);
  await button(page, "Simpan").click();
  await expect(page.getByText("Perubahan tersimpan.")).toBeVisible();
  await expect(title(page)).toHaveText("Listrik toko");
  await expect(page.getByText("Senin, 18 Januari")).toBeVisible();
  await expect(page.getByText("Rp 1.250.000", { exact: true })).toBeVisible();

  await button(page, "Hapus").click();
  await expect(page.getByRole("dialog", { name: "Hapus Listrik toko?" })).toBeVisible();
  await looksRight(page);
  await page.getByRole("dialog").getByRole("button", { name: "Hapus" }).click();
  await expect(title(page)).toHaveText("Semua");
  await expect(page.getByRole("link", { name: "Listrik toko" })).toHaveCount(0);
  await button(page, "Batalkan").click();
  await expect(page.getByRole("link", { name: "Listrik toko" })).toBeVisible();
});

test("the calendar shows a day, and forgives a strange address", async ({ page }) => {
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  for (const address of ["?month=2027-13", "?day=2027-02-31", "?month=hello&day=1"]) {
    await page.goto(`/calendar${address}`);
    await expect(page.getByRole("heading", { name: "Januari 2027" })).toBeVisible();
  }
  await page.getByRole("button", { name: /^Senin, 25 Januari\./ }).click();
  await expect(page.getByRole("heading", { name: "Senin, 25 Januari" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sampah" })).toBeVisible();
  await expect(page.getByRole("link", { name: "IPL" })).toHaveCount(0);
  await page.getByRole("link", { name: "Tambah di tanggal ini" }).click();
  await page.getByRole("link", { name: "Internet" }).click();
  await expect(page.getByLabel("Jatuh tempo berikutnya")).toHaveValue("2027-01-25");

  await page.goto("/calendar?month=2027-05");
  await expect(page.getByText("mungkin belum lengkap")).toBeVisible();
});

test("the settings stay, and another device can be signed out", async ({ page, browser, mistakes }) => {
  const { ask, email } = await signedIn(page);
  await newHome(ask, january);
  const other = await browser.newContext({ baseURL: test.info().project.use.baseURL! });
  const theirs = await other.newPage();
  await signedIn(theirs, { email });

  await page.goto("/settings");
  await page.getByLabel("Nama rumah").fill("Rumah Bogor");
  await button(page, "Simpan").nth(0).click();
  await expect(page.locator("header")).toContainText("Rumah Bogor");
  await page.getByLabel("Namamu").fill("Sari");
  await button(page, "Simpan").nth(1).click();
  await expect(button(page, "Simpan").nth(1)).toBeDisabled();
  await page.getByLabel("Jam pengingat").fill("04:00");
  await button(page, "Simpan").nth(2).click();
  await expect(page.getByLabel("Jam pengingat")).toHaveAttribute("aria-invalid", "true");
  await page.getByLabel("Jam pengingat").fill("06:30");
  await button(page, "Simpan").nth(2).click();
  await expect(button(page, "Simpan").nth(2)).toBeDisabled();
  await page.getByRole("switch", { name: "Lewat email" }).click();
  await expect(page.getByRole("switch", { name: "Lewat email" })).not.toBeChecked();
  await page.getByRole("radio", { name: "WITA" }).click();
  await expect(page.getByRole("radio", { name: "WITA" })).toBeChecked();
  await page.getByRole("radio", { name: "Stiker" }).click();
  await expect(page.getByRole("radio", { name: "Stiker" })).toBeChecked();

  await button(page, "Keluarkan").click();
  await expect(page.getByText("Perangkat itu sudah dikeluarkan.")).toBeVisible();
  expect((await other.request.get("/api/v1/me")).status()).toBe(401);
  await other.close();

  await page.getByRole("radio", { name: "English" }).click();
  await expect(title(page)).toHaveText("House and settings");
  await page.reload();
  await expect(title(page)).toHaveText("House and settings");
  await expect(page.getByLabel("Name of the house")).toHaveValue("Rumah Bogor");
  await expect(page.getByLabel("Your name")).toHaveValue("Sari");
  await expect(page.getByLabel("Time of the reminder")).toHaveValue("06:30");
  await expect(page.getByRole("switch", { name: "By email" })).not.toBeChecked();
  await expect(page.getByRole("radio", { name: "Stickers" })).toBeChecked();

  await button(page, "Sign out").click();
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  await page.goto("/things");
  await expect(title(page)).toHaveText("Sign in");
  expect(mistakes.splice(0)).toHaveLength(1); // the time that is too early
});

test("each person has their own logo, with an extra around Galungan", async ({ page }) => {
  const { ask } = await signedIn(page);
  await page.goto("/settings/logo");
  await page.getByText("Kembang sepatu", { exact: true }).click();
  await page.getByText("Gadang", { exact: true }).click();
  await page.getByText("Kamboja", { exact: true }).click();
  await expect
    .poll(() => ask("GET", "/me"))
    .toMatchObject({ logo: { color: "hibiscus", roof: "gadang" }, logoExtra: "flower" });
  await page.reload();
  await expect(page.getByRole("radio", { name: "Kamboja" })).toBeChecked();
  await button(page, "Pakai logo resmi").click();
  await expect(page.getByRole("radio", { name: "Hutan" })).toBeChecked();
});

test("a payment is noted also when its photo fails, and the photo can follow", async ({ page, mistakes }) => {
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  await page.route("**/files", (route) => route.abort(), { times: 1 });
  await page.goto("/");
  await button(page, "Sudah dibayar").first().click();
  await page.getByLabel("Foto bukti bayar").setInputFiles(photo);
  await button(page, "Tandai lunas").click();
  await expect(page.getByText("Air ditandai lunas, tapi fotonya belum terkirim.")).toBeVisible();
  expect(mistakes.splice(0)).toHaveLength(1);
  await page.goto("/things");
  await page.getByRole("link", { name: "Air" }).click();
  await button(page, "Tambah foto").click();
  await button(page, "Kirim").click();
  await expect(page.getByText("Pilih dulu fotonya.")).toBeVisible();
  await page.getByLabel("Foto bukti bayar").setInputFiles(photo);
  await button(page, "Kirim").click();
  await expect(page.getByText("Foto tersimpan.")).toBeVisible();
  await expect(page.getByRole("link", { name: /^Unduh PDF/ })).toBeVisible();
});

test("without a connection nothing typed is lost", async ({ page, context, mistakes }) => {
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  await page.goto("/");
  await button(page, "Sudah dibayar").first().click();
  await page.getByLabel("Dibayar berapa?").fill("131000");
  await context.setOffline(true);
  await button(page, "Tandai lunas").click();
  await expect(page.getByText("Tidak tersambung ke internet.")).toBeVisible();
  await looksRight(page);
  await context.setOffline(false);
  await expect(page.getByLabel("Dibayar berapa?")).toHaveValue("131.000");
  await button(page, "Tandai lunas").click();
  await expect(page.getByText("Air ditandai lunas.")).toBeVisible();
  expect(mistakes.splice(0)).toHaveLength(1);
});

test("somebody else at home paid first, so the page shows what is new", async ({ page, mistakes }) => {
  const { ask } = await signedIn(page);
  const { home } = await newHome(ask, january);
  await page.goto("/");
  await expect(title(page)).toHaveText("Air telat 3 hari");
  await button(page, "Sudah dibayar").first().click();
  const [water] = (await ask("GET", `/homes/${home.id}/overview`)).late;
  await ask("POST", `/homes/${home.id}/occurrences/${water.id}/done`, {
    clientId: crypto.randomUUID(),
    version: water.version,
    settledOn: "2027-01-13",
    payment: { amountIdr: 128_500, paidBy: null },
  });
  await button(page, "Tandai lunas").click();
  await expect(page.getByText("Ini sudah ditandai selesai sebelumnya.")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Air sudah dibayar?" })).toHaveCount(0);
  await expect(title(page)).toHaveText("Listrik 7 hari lagi");
  expect(mistakes.splice(0)).toHaveLength(1);
});

test("a bill can be paid with the keyboard only", async ({ page }) => {
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  await page.goto("/");
  const pay = button(page, "Sudah dibayar").first();
  await expect(pay).toBeVisible();
  for (let presses = 0; presses < 20; presses++) {
    await page.keyboard.press("Tab");
    if (await pay.evaluate((one) => one === document.activeElement)) break;
  }
  await expect(pay).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(pay).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Dibayar berapa?")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Air ditandai lunas.")).toBeVisible();
});

test("an address that leads nowhere says so", async ({ page, mistakes }) => {
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  for (const path of ["/things/nothing", `/things/${crypto.randomUUID()}`, "/add/rocket"]) {
    await page.goto(path);
    await expect(title(page)).toHaveText("Halaman ini tidak ada");
  }
  expect(mistakes.splice(0).length).toBeGreaterThan(0);
});
