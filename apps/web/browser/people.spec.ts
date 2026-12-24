import type { Browser } from "@playwright/test";
import {
  codeFor,
  expect,
  january,
  looksRight,
  newEmail,
  newHome,
  openPhone,
  type Page,
  signedIn,
  test,
} from "./test.ts";

test.use({
  locale: "id-ID",
  timezoneId: "Asia/Jakarta",
  permissions: ["clipboard-read", "clipboard-write"],
});

const press = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).click();
const title = (page: Page) => page.getByRole("heading", { level: 1 });
const message = (page: Page, text: string) =>
  expect(page.locator("[data-message]").filter({ hasText: text })).toBeVisible();

/** A second person, on a phone of their own. */
async function anotherPhone(browser: Browser) {
  const { baseURL } = test.info().project.use;
  const context = await browser.newContext({
    baseURL: baseURL!,
    locale: "id-ID",
    timezoneId: "Asia/Jakarta",
    viewport: { width: 390, height: 844 },
  });
  return context.newPage();
}
async function sariWithHome(page: Page) {
  const { ask, email } = await signedIn(page);
  await ask("PATCH", "/me", { name: "Sari" });
  const { home, things } = await newHome(ask, january);
  const invite = async () => `/join#${(await ask("POST", `/homes/${home.id}/invitations`)).token}`;
  return { ask, email, home, things, invite };
}

test("a link brings somebody new into the home, after the owner says yes", async ({ page, browser }) => {
  await sariWithHome(page);
  await page.goto("/settings");
  await page.getByRole("link", { name: "Penghuni dan undangan" }).click();
  await press(page, "Ajak orang serumah");
  const link = await page.getByRole("textbox", { name: "Link undangan" }).inputValue();
  expect(link).toMatch(/\/join#[\w-]{43}$/);
  await expect(page.getByRole("img", { name: "Kode QR berisi link undangan" })).toBeVisible();
  await looksRight(page);
  await press(page, "Salin link");
  await message(page, "Link sudah disalin.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  await page
    .getByRole("dialog", { name: "Ajak orang serumah" })
    .getByRole("button", { name: "Tutup" })
    .click();
  await expect(page.getByText("Undangan belum dipakai")).toBeVisible();

  const phone = await anotherPhone(browser);
  await openPhone(phone);
  await phone.goto(link);
  await expect(title(phone)).toHaveText("Kamu diajak gabung");
  await looksRight(phone);
  const email = newEmail();
  await phone.getByLabel("Email").fill(email);
  await press(phone, "Kirim kode");
  await phone.getByLabel("Kode 6 angka").fill(await codeFor(email));
  await press(phone, "Masuk");
  await expect(title(phone)).toHaveText("Gabung ke Rumah Sari & Bagas?");
  await looksRight(phone);
  await press(phone, "Minta masuk");
  await expect(phone.getByText("Bagian ini perlu diisi.")).toBeVisible();
  await phone.getByLabel("Namamu").fill("Bagas");
  await press(phone, "Minta masuk");
  await expect(title(phone)).toHaveText("Tinggal tunggu izin");
  await looksRight(phone);

  await page.goto("/");
  await page.getByRole("link", { name: "Pengingat, 1 baru" }).click();
  await expect(page.getByText("Bagas mau ikut masuk ke Rumah Sari & Bagas.")).toBeVisible();
  await looksRight(page);
  await page.getByRole("link", { name: "Lihat penghuni" }).click();
  await expect(page.getByRole("heading", { name: "Mau ikut masuk" })).toBeVisible();
  await looksRight(page);
  await press(page, "Izinkan");
  await message(page, "Bagas sudah tergabung.");
  await expect(page.getByRole("heading", { name: "Mau ikut masuk" })).toBeHidden();

  await phone.goto("/");
  await expect(title(phone)).toHaveText("Air telat 3 hari");
  await phone.goto("/settings/people");
  await expect(phone.getByText("Kamu, Anggota")).toBeVisible();
  await expect(phone.getByRole("button", { name: "Ajak orang serumah" })).toBeHidden();
  await phone.context().close();
});

test("an invitation that is used or wrong says so, and an own one opens the home", async ({
  page,
  mistakes,
}) => {
  const { invite } = await sariWithHome(page);
  await page.goto(await invite());
  await expect(title(page)).toHaveText("Kamu sudah tergabung di Rumah Sari & Bagas");
  await page.getByRole("link", { name: "Buka rumahnya" }).click();
  await expect(title(page)).toHaveText("Air telat 3 hari");
  await page.goto("/join#wrong");
  await expect(title(page)).toHaveText("Undangan ini tidak berlaku lagi");
  await page.goto(`/join#${"a".repeat(43)}`);
  await expect(title(page)).toHaveText("Undangan ini tidak berlaku lagi");
  await looksRight(page);
  // The browser writes down each answer that says no.
  expect(mistakes.every((one) => /status of 4(10|22|00)/.test(one))).toBe(true);
  mistakes.length = 0;
});

test("somebody with two homes chooses which one they see", async ({ page, browser }) => {
  const { invite, home, ask } = await sariWithHome(page);
  const phone = await anotherPhone(browser);
  const { ask: askAsBagas } = await signedIn(phone);
  await askAsBagas("PATCH", "/me", { name: "Bagas" });
  await askAsBagas("POST", "/homes", { name: "Kos Bagas", timeZone: "Asia/Jakarta" });
  await askAsBagas("POST", "/invitations/accept", { token: (await invite()).split("#")[1] });
  const { id } = await askAsBagas("GET", "/me");
  await phone.goto("/settings");
  await expect(phone.getByText(/Permintaanmu ke Rumah Sari & Bagas sudah masuk/)).toBeVisible();
  await looksRight(phone);
  await ask("POST", `/homes/${home.id}/members/${id}/approve`);
  await phone.goto("/reminders");
  await expect(phone.getByText("Kamu sudah tergabung di Rumah Sari & Bagas.")).toBeVisible();
  await phone.getByRole("link", { name: "Buka rumahnya" }).click();
  await expect(title(phone)).toHaveText("Air telat 3 hari");
  await phone.goto("/settings");
  await expect(phone.getByRole("radio", { name: "Rumah Sari & Bagas" })).toBeChecked();
  await looksRight(phone);
  await phone.getByRole("radio", { name: "Kos Bagas" }).click();
  await message(phone, "Sekarang yang dibuka Kos Bagas.");
  await phone.reload();
  await expect(phone.getByRole("radio", { name: "Kos Bagas" })).toBeChecked();
  await phone.context().close();
});

test("an owner passes on the home with a code, and then leaves it", async ({ page, browser, mistakes }) => {
  const { ask, email, home, invite } = await sariWithHome(page);
  const phone = await anotherPhone(browser);
  const { ask: askAsBagas } = await signedIn(phone);
  await askAsBagas("PATCH", "/me", { name: "Bagas" });
  await askAsBagas("POST", "/invitations/accept", { token: (await invite()).split("#")[1] });
  const { id } = await askAsBagas("GET", "/me");
  await ask("POST", `/homes/${home.id}/members/${id}/approve`);

  await page.goto("/settings/people");
  await press(page, "Keluar dari rumah ini");
  await page.getByRole("dialog").getByRole("button", { name: "Keluar dari rumah ini" }).click();
  await expect(page.getByRole("alert")).toHaveText("Rumah ini butuh pemilik. Pilih penggantimu dulu.");
  await press(page, "Tutup");

  // As if Sari signed in long ago.
  const fresh = /\/members\/[^/]+$/;
  let isOld = true;
  await page.route(fresh, (route) => {
    if (!isOld) return route.fallback();
    isOld = false;
    return route.fulfill({ status: 403, json: { code: "fresh_code_needed" } });
  });
  await press(page, "Jadikan pemilik");
  await looksRight(page);
  await page.getByRole("dialog").getByRole("button", { name: "Jadikan pemilik" }).click();
  await page.getByLabel("Kode 6 angka").fill(await codeFor(email, 2));
  await looksRight(page);
  await page.getByRole("dialog").getByRole("button", { name: "Jadikan pemilik" }).click();
  await message(page, "Bagas sekarang juga pemilik.");
  await expect(page.getByRole("dialog").filter({ hasText: "Jadikan" })).toBeHidden();

  await press(page, "Keluar dari rumah ini");
  await page.getByRole("dialog").getByRole("button", { name: "Keluar dari rumah ini" }).click();
  await message(page, "Kamu sudah keluar dari Rumah Sari & Bagas.");
  await expect(title(page)).toHaveText("Rumah dan pengaturan");
  await expect(page.getByText(/Rumahmu muncul di sini/)).toBeVisible();
  expect(mistakes).toHaveLength(2);
  mistakes.length = 0;
  await phone.context().close();
});

test("a second invitation in the same tab is the one that counts", async ({ page, browser }) => {
  const { ask, invite } = await sariWithHome(page);
  const other = await ask("POST", "/homes", { name: "Rumah Dua", timeZone: "Asia/Jakarta" });
  const phone = await anotherPhone(browser);
  const { ask: askAsBagas } = await signedIn(phone);
  await phone.goto(await invite());
  await expect(title(phone)).toHaveText("Gabung ke Rumah Sari & Bagas?");
  await phone.goto(`/join#${(await ask("POST", `/homes/${other.id}/invitations`)).token}`);
  await expect(title(phone)).toHaveText("Gabung ke Rumah Dua?");
  await phone.getByLabel("Namamu").fill("Bagas");
  await press(phone, "Minta masuk");
  await expect(title(phone)).toHaveText("Tinggal tunggu izin");
  expect((await askAsBagas("GET", "/homes")).waiting).toMatchObject([{ name: "Rumah Dua" }]);
  await phone.context().close();
});

for (const hasHome of [true, false])
  test(`a bill stays private when a home opens its door meanwhile, ${hasHome ? "with" : "without"} an own home`, async ({
    page,
    browser,
  }) => {
    const { ask, home, invite } = await sariWithHome(page);
    const phone = await anotherPhone(browser);
    const { ask: askAsBagas } = await signedIn(phone);
    await askAsBagas("PATCH", "/me", { name: "Bagas" });
    if (hasHome) await askAsBagas("POST", "/homes", { name: "Kos Bagas", timeZone: "Asia/Jakarta" });
    await askAsBagas("POST", "/invitations/accept", { token: (await invite()).split("#")[1] });
    await phone.goto("/add/other");
    await phone.getByLabel("Nama tagihan").fill("Rahasia Bagas");
    await phone.getByLabel("Jatuh tempo berikutnya").fill("2027-01-25");
    const { id } = await askAsBagas("GET", "/me");
    await ask("POST", `/homes/${home.id}/members/${id}/approve`);
    // They come back to the tab after a minute, and the page looks again.
    await phone.clock.setFixedTime(new Date("2027-01-13T03:05:00Z"));
    const looked = phone.waitForResponse(/\/homes$/);
    await phone.evaluate(() => dispatchEvent(new Event("online")));
    await looked;
    await press(phone, "Simpan pengingat");
    await message(phone, "Rahasia Bagas sudah dicatat.");
    const { items } = await ask("GET", `/homes/${home.id}/things`);
    expect(items.map(({ name }: { name: string }) => name)).not.toContain("Rahasia Bagas");
    await expect(phone.getByText(/^Berikutnya Rahasia Bagas/)).toBeVisible();
    await phone.context().close();
  });

test("somebody who is removed while they look starts again with what they have", async ({
  page,
  browser,
  mistakes,
}) => {
  const { ask, home, invite } = await sariWithHome(page);
  const phone = await anotherPhone(browser);
  const { ask: askAsBagas } = await signedIn(phone);
  await askAsBagas("PATCH", "/me", { name: "Bagas" });
  await askAsBagas("POST", "/invitations/accept", { token: (await invite()).split("#")[1] });
  const { id } = await askAsBagas("GET", "/me");
  await ask("POST", `/homes/${home.id}/members/${id}/approve`);
  await phone.goto("/settings");
  await expect(phone.getByRole("switch", { name: "Pengingat dari rumah ini" })).toBeVisible();
  await ask("POST", `/homes/${home.id}/members/${id}/leave`);
  await phone.getByRole("link", { name: "Semua" }).click();
  await expect(title(phone)).toHaveText("Mau diingatkan soal apa dulu?");
  await phone.getByRole("link", { name: "Pengingat, 2 baru" }).click();
  await expect(phone.getByText("Kamu sudah dikeluarkan dari salah satu rumah.")).toBeVisible();
  await phone.context().close();
  expect(mistakes).toEqual([]);
});

test("somebody who is removed while they type a bill still saves it, at their own home", async ({
  page,
  browser,
}) => {
  const { ask, home, invite } = await sariWithHome(page);
  const phone = await anotherPhone(browser);
  const { ask: askAsBagas } = await signedIn(phone);
  await askAsBagas("PATCH", "/me", { name: "Bagas" });
  await askAsBagas("POST", "/invitations/accept", { token: (await invite()).split("#")[1] });
  const { id } = await askAsBagas("GET", "/me");
  await ask("POST", `/homes/${home.id}/members/${id}/approve`);
  await phone.goto("/add/other");
  await phone.getByLabel("Nama tagihan").fill("Arisan");
  await phone.getByLabel("Jatuh tempo berikutnya").fill("2027-01-25");
  await ask("POST", `/homes/${home.id}/members/${id}/leave`);
  await press(phone, "Simpan pengingat");
  await message(phone, "Ini tidak ada, atau kamu tidak punya akses.");
  await press(phone, "Tutup");
  await press(phone, "Simpan pengingat");
  await message(phone, "Arisan sudah dicatat.");
  await expect(phone.getByText(/^Berikutnya Arisan/)).toBeVisible();
  await phone.context().close();
});
