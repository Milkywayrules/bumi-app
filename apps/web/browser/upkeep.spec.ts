import {
  codeFor,
  expect,
  january,
  looksRight,
  newEmail,
  newHome,
  now,
  openPhone,
  type Page,
  signedIn,
  test,
} from "./test.ts";

test.use({ locale: "id-ID", timezoneId: "Asia/Jakarta" });

const title = (page: Page) => page.getByRole("heading", { level: 1 });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const later = (page: Page, minutes: number) =>
  page.clock.setFixedTime(new Date(now.getTime() + minutes * 60_000));
const comeBack = (page: Page) => page.evaluate(() => dispatchEvent(new Event("visibilitychange")));
/** Keeps back what the page asks for, until the function that it returns is called. */
async function hold(page: Page, address: string) {
  const { promise: held, resolve: release } = Promise.withResolvers<void>();
  // Without `times`, because the browser lets go of a held request when its last route is used up.
  await page.route(address, async (route) => {
    if (route.request().method() === "GET") await held;
    await route.continue();
  });
  return release;
}
const isBill = (one: { url: () => string; method: () => string }) =>
  one.method() === "GET" && /things\/[^/]+$/.test(one.url());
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

  // Once it is paid, the form offers no new day for it.
  await button(page, "Tandai lunas").click();
  const paid = page.getByRole("dialog", { name: "Arisan RT sudah dibayar?" });
  await paid.getByRole("button", { name: "Tandai lunas" }).click();
  await expect(page.getByText("Tidak ada tanggal berikutnya.")).toBeVisible();
  await button(page, "Ubah").click();
  const form = page.getByRole("dialog", { name: "Ubah Arisan RT" });
  await expect(form.getByLabel("Nama")).toBeVisible();
  await expect(form.getByLabel("Jatuh tempo berikutnya")).toBeHidden();
});

test("a yearly bill offers a reminder a month ahead, and asks in its own words", async ({ page }) => {
  await signedIn(page);
  await page.goto("/add");
  await page.getByRole("link", { name: "PBB" }).click();
  await expect(title(page)).toHaveText("Kapan PBB jatuh tempo?");
  await page.getByLabel("Jatuh tempo berikutnya").fill("2027-09-30");
  await looksRight(page);
  await button(page, "Simpan pengingat").click();
  await expect(page.getByText("PBB sudah dicatat. Pengingat berikutnya Selasa, 31 Agustus.")).toBeVisible();

  await page.goto("/add/helper-pay");
  await expect(title(page)).toHaveText("Kapan gajian berikutnya?");
  await expect(page.getByRole("switch", { name: "30 hari sebelumnya" })).toBeHidden();
  await page.goto("/add/rent");
  await expect(page.getByRole("radio", { name: "Tiap tahun" })).toBeChecked();
  await expect(page.getByRole("switch", { name: "30 hari sebelumnya" })).toBeVisible();
  await page.getByRole("radio", { name: "Tiap bulan" }).click();
  await expect(page.getByRole("switch", { name: "30 hari sebelumnya" })).toBeHidden();
  await expect(page.getByRole("switch", { name: "Di hari jatuh tempo" })).toBeChecked();
});

test("a company whose rule we know fills in the day", async ({ page }) => {
  const { ask } = await signedIn(page);
  await page.goto("/add/internet");
  await expect(page.getByLabel("Jatuh tempo berikutnya")).toHaveValue("");
  await page.getByRole("radio", { name: "IndiHome, tanggal 20" }).click();
  await expect(page.getByLabel("Jatuh tempo berikutnya")).toHaveValue("2027-01-20");
  // The day of one company does not stay for another one, and the day from the calendar gives way to it.
  await page.getByRole("radio", { name: "Lainnya" }).click();
  await expect(page.getByLabel("Jatuh tempo berikutnya")).toHaveValue("");
  await page.goto("/add/internet?on=2027-01-28");
  await expect(page.getByLabel("Jatuh tempo berikutnya")).toHaveValue("2027-01-28");
  await page.getByRole("radio", { name: "IndiHome, tanggal 20" }).click();
  await expect(page.getByLabel("Jatuh tempo berikutnya")).toHaveValue("2027-01-20");
  await expect(page.getByText(/internetnya sudah diblokir/)).toBeVisible();
  await looksRight(page);
  await button(page, "Simpan pengingat").click();
  await expect(title(page)).toHaveText("Internet 7 hari lagi");
  const { items: homes } = await ask("GET", "/homes");
  const { items } = await ask("GET", `/homes/${homes[0].id}/things`);
  expect(items).toMatchObject([{ template: "internet-indihome-20", kind: "utility" }]);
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

  await button(page, "Hapus Listrik toko").click();
  await expect(page.getByRole("dialog", { name: "Hapus Listrik toko?" })).toBeVisible();
  await looksRight(page);
  await page.getByRole("dialog").getByRole("button", { name: "Hapus" }).click();
  await expect(title(page)).toHaveText("Semua");
  await expect(page.getByRole("link", { name: "Listrik toko" })).toHaveCount(0);
  await expect(button(page, "Batalkan")).toHaveCount(1); // the one before is still fading
  await button(page, "Batalkan").click();
  await expect(page.getByRole("link", { name: "Listrik toko" })).toBeVisible();
});

test("deleting can be taken back also after the connection was gone", async ({ page, context, mistakes }) => {
  const { ask } = await signedIn(page);
  const { things } = await newHome(ask, january);
  await page.goto(`/things/${things[1]!.id}`);
  await button(page, "Hapus Listrik").click();
  await page.getByRole("dialog").getByRole("button", { name: "Hapus" }).click();
  await expect(page.getByText("Listrik dihapus.")).toBeVisible();
  await context.setOffline(true);
  await button(page, "Batalkan").click();
  await expect(page.getByText("Tidak tersambung ke internet.")).toBeVisible();
  await context.setOffline(false);
  await expect(button(page, "Batalkan")).toHaveCount(1); // the one before is still fading
  await button(page, "Batalkan").click();
  await expect(page.getByText("Listrik dikembalikan.")).toBeVisible();
  expect(mistakes.splice(0)).toHaveLength(1);
});

test("a change in two steps goes on where it failed", async ({ page, mistakes }) => {
  const { ask } = await signedIn(page);
  const { things } = await newHome(ask, january);
  await page.goto(`/things/${things[1]!.id}`);
  await button(page, "Ubah").click();
  await page.getByLabel("Nama").fill("Listrik toko");
  // One zero of 4.500.000 was just deleted.
  await page.getByLabel("Biasanya berapa?").fill("4.500.00");
  await page.route("**/schedules/*", (route) => route.abort(), { times: 1 });
  await button(page, "Simpan").click();
  await expect(page.getByText("Tidak tersambung ke internet.")).toBeVisible();
  // The connection is back, and the page would like to look for news.
  await later(page, 5);
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await comeBack(page);
  await page.waitForTimeout(500);
  await expect(page.getByLabel("Biasanya berapa?")).toHaveValue("450.000");
  await button(page, "Simpan").click();
  await expect(page.getByText("Perubahan tersimpan.")).toBeVisible();
  await expect(title(page)).toHaveText("Listrik toko");
  await expect(page.getByText("Rp 450.000", { exact: true })).toBeVisible();
  expect(mistakes.splice(0)).toHaveLength(1);
});

for (const slow of ["**/homes", "**/things/*"])
  test(`a form that was opened during a slow look for news keeps what was typed (${slow})`, async ({
    page,
    mistakes,
  }) => {
    const { ask } = await signedIn(page);
    const { things } = await newHome(ask, january);
    await page.goto(`/things/${things[1]!.id}`);
    await expect(title(page)).toHaveText("Listrik");
    const release = await hold(page, slow);
    await later(page, 5);
    const asked = page.waitForRequest(slow);
    await comeBack(page);
    const request = await asked;

    await button(page, "Ubah").click();
    await page.getByLabel("Nama").fill("Listrik toko");
    await page.getByLabel("Biasanya berapa?").fill("450.000");
    await page.route("**/schedules/*", (route) => route.abort(), { times: 1 });
    await button(page, "Simpan").click();
    const problem = page.getByText("Tidak tersambung ke internet.");
    await expect(problem).toBeVisible();
    release();
    await request.response();
    await page.waitForTimeout(500);
    // Checked once, because the harm would be done by now.
    expect(await page.getByLabel("Biasanya berapa?").inputValue()).toBe("450.000");
    expect(await problem.isVisible()).toBe(true);
    await button(page, "Simpan").click();
    await expect(page.getByText("Perubahan tersimpan.")).toBeVisible();
    await expect(title(page)).toHaveText("Listrik toko");
    await expect(page.getByText("Rp 450.000", { exact: true })).toBeVisible();
    expect(mistakes.splice(0)).toHaveLength(1);
  });

test("a day that is corrected right after it was saved counts, also on a slow connection", async ({
  page,
}) => {
  const { ask } = await signedIn(page);
  const { things } = await newHome(ask, january);
  await page.goto(`/things/${things[1]!.id}`);
  const day = page.getByLabel("Jatuh tempo berikutnya");
  for (const [wanted, shown] of [
    ["2027-01-18", "Senin, 18 Januari"],
    ["2027-01-20", "Rabu, 20 Januari"],
  ] as const) {
    await button(page, "Ubah").click();
    await day.fill(wanted);
    const release = await hold(page, "**/things/*");
    const asked = page.waitForRequest((request) => /things\/[^/]+$/.test(request.url()));
    await button(page, "Simpan").click();
    await asked;
    // It closes only when the page shows the change, so nobody starts again from the old day.
    await expect(button(page, "Simpan")).toBeDisabled();
    release();
    await expect(day).toBeHidden();
    await expect(page.getByText(shown)).toBeVisible();
  }
});

test("news that arrives while the page fetches a change does not close the form early", async ({ page }) => {
  const { ask } = await signedIn(page);
  const { things } = await newHome(ask, january);
  await page.goto(`/things/${things[1]!.id}`);
  await expect(title(page)).toHaveText("Listrik");
  const releaseNews = await hold(page, "**/homes");
  await later(page, 5);
  const news = page.waitForRequest("**/homes");
  await comeBack(page);
  const request = await news;
  await button(page, "Ubah").click();
  await page.getByLabel("Jatuh tempo berikutnya").fill("2027-01-18");
  const release = await hold(page, "**/things/*");
  const first = page.waitForRequest(isBill);
  await button(page, "Simpan").click();
  await first;
  const second = page.waitForRequest(isBill);
  releaseNews();
  await request.response();
  await second;
  await page.waitForTimeout(500);
  // Checked once, because the form would be gone by now.
  expect(await button(page, "Simpan").isDisabled({ timeout: 1000 })).toBe(true);
  release();
  await expect(page.getByRole("dialog", { name: "Ubah Listrik" })).toBeHidden();
  await expect(page.getByText("Senin, 18 Januari")).toBeVisible();
});

test("a payment stays on the screen until the page shows it", async ({ page }) => {
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  await page.goto("/");
  await button(page, "Tandai lunas").click();
  const release = await hold(page, "**/overview");
  const asked = page.waitForRequest("**/overview");
  const pay = page.getByRole("dialog", { name: "Air sudah dibayar?" });
  await pay.getByRole("button", { name: "Tandai lunas" }).click();
  await asked;
  await page.waitForTimeout(500);
  expect(await pay.isVisible()).toBe(true);
  release();
  await expect(pay).toBeHidden();
  await expect(page.getByText("Air ditandai lunas.")).toBeVisible();
});

test("a new day for a bill that somebody else just paid is not saved", async ({ page, mistakes }) => {
  const { ask } = await signedIn(page);
  const { home, things } = await newHome(ask, january);
  const dates = `/homes/${home.id}/occurrences`;
  const open = `${dates}?from=2027-01-01&to=2027-02-28&status=open&thingId=${things[1]!.id}`;
  await page.goto(`/things/${things[1]!.id}`);
  await button(page, "Ubah").click();
  await page.getByLabel("Jatuh tempo berikutnya").fill("2027-01-25");
  const { id, version } = (await ask("GET", open)).items[0];
  const payment = { amountIdr: 486_000, paidBy: null };
  const paid = { clientId: crypto.randomUUID(), version, settledOn: "2027-01-13", payment };
  await ask("POST", `${dates}/${id}/done`, paid);
  const release = await hold(page, "**/things/*");
  const asked = page.waitForRequest("**/things/*");
  await button(page, "Simpan").click();
  await asked;
  await expect(button(page, "Simpan")).toBeDisabled();
  release();
  await expect(page.getByText("Baru saja ada yang mengubah ini")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Ubah Listrik" })).toBeHidden();
  expect((await ask("GET", open)).items.map(({ day }: { day: string }) => day)).toEqual(["2027-02-20"]);
  expect(mistakes.splice(0)).toHaveLength(1);
});

test("the form of one bill does not stay open above another", async ({ page }) => {
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  await page.goto("/things");
  const steps = ["Air", "Listrik"];
  for (const name of steps) {
    await page.getByRole("link", { name }).first().click();
    await expect(title(page)).toHaveText(name);
    if (name === "Air") await page.getByRole("link", { name: "Semua" }).click();
  }
  await button(page, "Ubah").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.evaluate(() => history.go(-2));
  await expect(title(page)).toHaveText("Air");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a late bill that moves stays one bill", async ({ page }) => {
  const { ask } = await signedIn(page);
  const { home, things } = await newHome(ask, january);
  await page.goto(`/things/${things[0]!.id}`);
  await button(page, "Ubah").click();
  await expect(page.getByLabel("Jatuh tempo berikutnya")).toHaveValue("2027-01-10");
  await expect(page.getByText("Hanya tanggal ini yang pindah.")).toBeVisible();
  await page.getByLabel("Jatuh tempo berikutnya").fill("2027-01-16");
  await button(page, "Simpan").click();
  await expect(page.getByText("Sabtu, 16 Januari")).toBeVisible();
  const { items } = await ask(
    "GET",
    `/homes/${home.id}/occurrences?from=2026-12-01&to=2027-02-28&thingId=${things[0]!.id}`,
  );
  expect(items.map(({ day }: { day: string }) => day)).toEqual(["2027-01-16", "2027-02-10"]);
});

test("a yearly bill that is paid early still says when it comes back", async ({ page }) => {
  const { ask } = await signedIn(page);
  const { things } = await newHome(ask, [{ name: "Pajak rumah", day: "2027-03-30", unit: "year" }]);
  await page.goto(`/things/${things[0]!.id}`);
  await button(page, "Tandai lunas").click();
  await page.getByRole("dialog").getByRole("button", { name: "Tandai lunas" }).click();
  await expect(page.getByText("Berikutnya Kamis, 30 Maret 2028.")).toBeVisible();
  await expect(page.getByText("Kamis, 30 Maret 2028", { exact: true })).toBeVisible();
  await page.goto("/things");
  await expect(page.getByText("jatuh tempo 30 Maret 2028")).toBeVisible();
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
  await button(page, "Tandai lunas").first().click();
  await page.getByLabel("Foto bukti bayar").setInputFiles(photo);
  await button(page, "Tandai lunas").click();
  await expect(page.getByText("Air ditandai lunas, tapi fotonya belum tersimpan.")).toBeVisible();
  expect(mistakes.splice(0)).toHaveLength(1);
  await page.goto("/things");
  await page.getByRole("link", { name: "Air" }).click();
  await button(page, "Tambah foto").click();
  await button(page, "Simpan").click();
  await expect(page.getByText("Pilih dulu fotonya.")).toBeVisible();
  await page.getByLabel("Foto bukti bayar").setInputFiles(photo);
  await button(page, "Simpan").click();
  await expect(page.getByText("Foto tersimpan.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Lihat PDF/ })).toBeVisible();
});

test("without a connection nothing typed is lost", async ({ page, context, mistakes }) => {
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  await page.goto("/");
  await button(page, "Tandai lunas").first().click();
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

test("an answer that gets lost does not make anything twice", async ({ page, mistakes }) => {
  await signedIn(page);
  // The server does the work, and the phone never hears of it.
  const loseAnswer = (address: string) =>
    page.route(
      address,
      async (route) => {
        await route.fetch();
        await route.abort();
      },
      { times: 1 },
    );
  await page.goto("/add/water");
  await page.getByLabel("Jatuh tempo berikutnya").fill("2027-01-15");
  await loseAnswer("**/things");
  await button(page, "Simpan pengingat").click();
  await expect(page.getByText("Tidak tersambung ke internet.")).toBeVisible();
  await button(page, "Simpan pengingat").click();
  await expect(title(page)).toHaveText("Air 2 hari lagi");

  await button(page, "Tandai lunas").click();
  const dialog = page.getByRole("dialog", { name: "Air sudah dibayar?" });
  await dialog.getByLabel("Dibayar berapa?").fill("131000");
  await loseAnswer("**/done");
  await dialog.getByRole("button", { name: "Tandai lunas" }).click();
  await expect(dialog.getByText("Tidak tersambung ke internet.")).toBeVisible();
  await dialog.getByRole("button", { name: "Tandai lunas" }).click();
  await expect(page.getByText("Air ditandai lunas.")).toBeVisible();

  await page.goto("/things");
  await expect(page.getByRole("link", { name: "Air" })).toHaveCount(1);
  await page.getByRole("link", { name: "Air" }).click();
  await expect(page.getByText("Rp 131.000")).toHaveCount(1);
  expect(mistakes.splice(0)).toHaveLength(2);
});

test("what somebody typed stays when they come back without a connection", async ({
  page,
  context,
  mistakes,
}) => {
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  await page.goto("/");
  await button(page, "Tandai lunas").click();
  await page.getByLabel("Dibayar berapa?").fill("131.000");
  await later(page, 5);
  await context.setOffline(true);
  await comeBack(page);
  await expect(page.getByLabel("Dibayar berapa?")).toHaveValue("131.000");
  await context.setOffline(false);
  await expect(page.getByLabel("Dibayar berapa?")).toHaveValue("131.000");
  await page.getByRole("dialog").getByRole("button", { name: "Tandai lunas" }).click();
  await expect(page.getByText("Air ditandai lunas.")).toBeVisible();
  mistakes.splice(0);
});

test("without a connection the page stays, and the form asks for the day on which it is opened", async ({
  page,
  context,
  mistakes,
}) => {
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  await page.goto("/");
  await button(page, "Tandai lunas").click();
  await expect(page.getByLabel("Dibayar tanggal")).toHaveValue("2027-01-13");
  await button(page, "Tutup").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await later(page, 5);
  await context.setOffline(true);
  await comeBack(page);
  await expect.poll(() => mistakes.length).toBeGreaterThan(0);
  await expect(title(page)).toHaveText("Air telat 3 hari");
  await context.setOffline(false);

  await page.route("**/overview", async (route) => {
    const answer = await route.fetch();
    await route.fulfill({ response: answer, json: { ...(await answer.json()), today: "2027-01-14" } });
  });
  await comeBack(page);
  await expect(title(page)).toHaveText("Air telat 4 hari");
  await button(page, "Tandai lunas").click();
  await expect(page.getByLabel("Dibayar tanggal")).toHaveValue("2027-01-14");
  mistakes.splice(0);
});

test("the next person on this phone never sees the bills of the one before", async ({
  page,
  browser,
  mistakes,
}) => {
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  await page.goto("/");
  await page.getByRole("link", { name: "Semua" }).click();
  await expect(page.getByRole("link", { name: "Sampah" })).toBeVisible();
  await page.getByRole("link", { name: "Beranda" }).click();
  // The page before has a button with the same name.
  await expect(title(page)).toHaveText("Air telat 3 hari");
  await ask("POST", "/devices/all-off");
  // The page hears of it only when somebody does something.
  await button(page, "Tandai lunas").click();
  await page.getByRole("dialog").getByRole("button", { name: "Tandai lunas" }).click();
  await expect(title(page)).toHaveText("Tagihan rumah, tercatat rapi");

  const phone = await browser.newContext({ baseURL: test.info().project.use.baseURL! });
  const elsewhere = await phone.newPage();
  const { email, ask: theirs } = await signedIn(elsewhere);
  await newHome(theirs, [{ name: "Wifi kos", day: "2027-01-20" }]);
  await phone.close();
  await page.getByRole("link", { name: "Masuk" }).click();
  await page.getByLabel("Email").fill(email);
  await button(page, "Kirim kode").click();
  await page.getByLabel("Kode 6 angka").fill(await codeFor(email, 2));
  await page.keyboard.press("Enter");
  await expect(title(page)).toHaveText("Wifi kos 7 hari lagi");
  // Their own bills are slow, and until then nothing of the first person may stand there.
  await page.route("**/things?*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await page.getByRole("link", { name: "Semua" }).click();
  await page.waitForTimeout(700);
  // Counted once, because a patient check would wait until it is gone.
  expect(await page.getByText("Sampah").count()).toBe(0);
  await expect(page.getByRole("link", { name: "Wifi kos" })).toBeVisible();
  mistakes.splice(0);
});

test.describe("somebody new, far from Jakarta", () => {
  test.use({ locale: "en-US", timezoneId: "Asia/Jayapura" });
  test("keeps the language and the time of their phone", async ({ page }) => {
    await openPhone(page);
    const email = newEmail();
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(email);
    await button(page, "Send the code").click();
    await page.getByLabel("6-digit code").fill(await codeFor(email));
    await page.keyboard.press("Enter");
    await expect(title(page)).toHaveText("What should we remember first?");
    const me = await (await page.request.get("/api/v1/me")).json();
    expect(me).toMatchObject({ locale: "en", timeZone: "Asia/Jayapura" });
  });
});

test("somebody else at home paid first, so the page shows what is new", async ({ page, mistakes }) => {
  const { ask } = await signedIn(page);
  const { home } = await newHome(ask, january);
  await page.goto("/");
  await expect(title(page)).toHaveText("Air telat 3 hari");
  await button(page, "Tandai lunas").first().click();
  const [water] = (await ask("GET", `/homes/${home.id}/overview`)).late;
  await ask("POST", `/homes/${home.id}/occurrences/${water.id}/done`, {
    clientId: crypto.randomUUID(),
    version: water.version,
    settledOn: "2027-01-13",
    payment: { amountIdr: 128_500, paidBy: null },
  });
  await page.getByRole("dialog").getByRole("button", { name: "Tandai lunas" }).click();
  await expect(page.getByText("Ini sudah ditandai selesai sebelumnya.")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Air sudah dibayar?" })).toHaveCount(0);
  await expect(title(page)).toHaveText("Listrik 7 hari lagi");
  expect(mistakes.splice(0)).toHaveLength(1);
});

test("a bill can be paid with the keyboard only", async ({ page }) => {
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  await page.goto("/");
  const pay = button(page, "Tandai lunas").first();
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
