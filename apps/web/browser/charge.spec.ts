import type { Browser } from "@playwright/test";
import {
  expect,
  january,
  looksRight,
  newHome,
  type Page,
  runWorker,
  signedIn,
  mailsTo,
  test,
} from "./test.ts";

test.use({ locale: "id-ID", timezoneId: "Asia/Jakarta" });

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const title = (page: Page) => page.getByRole("heading", { level: 1 });
const message = (page: Page, text: string) =>
  expect(page.locator("[data-message]").filter({ hasText: text })).toBeVisible();
const choose = (page: Page, group: string, name: string) =>
  page.getByRole("radiogroup", { name: group }).getByRole("radio", { name, exact: true }).click();

const newestMail = async ({ email }: { email: string }) => (await mailsTo(email)).at(-1)!.text;

/** Sari and Bagas live together, each with their own phone. */
async function together(page: Page, browser: Browser) {
  const sari = await signedIn(page);
  await sari.ask("PATCH", "/me", { name: "Sari" });
  const { home, things } = await newHome(sari.ask, january);
  const context = await browser.newContext({
    baseURL: test.info().project.use.baseURL!,
    locale: "id-ID",
    timezoneId: "Asia/Jakarta",
    viewport: { width: 390, height: 844 },
  });
  const phone = await context.newPage();
  const bagas = await signedIn(phone);
  await bagas.ask("PATCH", "/me", { name: "Bagas" });
  const { token } = await sari.ask("POST", `/homes/${home.id}/invitations`);
  await bagas.ask("POST", "/invitations/accept", { token });
  const { id } = await bagas.ask("GET", "/me");
  await sari.ask("POST", `/homes/${home.id}/members/${id}/approve`);
  return { sari, bagas, phone, home, things };
}

test("one person hands a bill to the other, and only they are reminded", async ({ page, browser }) => {
  const { sari, bagas, phone, things } = await together(page, browser);
  await page.goto(`/things/${things[1]!.id}`);
  await button(page, "Ubah").click();
  await choose(page, "Siapa yang urus?", "Bagas");
  await choose(page, "Cadangan", "Kamu");
  await looksRight(page);
  await button(page, "Simpan").click();
  await message(page, "Perubahan tersimpan.");
  await expect(page.getByText("Bagas yang urus").first()).toBeVisible();
  await expect(page.getByText("Kamu jadi cadangan")).toBeVisible();
  await looksRight(page);

  // Everybody hears of the late water bill, and only Bagas of the electricity.
  await runWorker();
  await expect.poll(() => newestMail(bagas)).toContain("Listrik");
  expect(await newestMail(sari)).toContain("Air");
  expect(await newestMail(sari)).not.toContain("Listrik");

  await phone.goto(`/things/${things[1]!.id}`);
  await expect(phone.getByText("Kamu yang urus").first()).toBeVisible();
  await phone.context().close();
});

test("whoever says that they do it stands on the first page of everybody", async ({ page, browser }) => {
  const { phone } = await together(page, browser);
  await phone.goto("/");
  await expect(title(phone)).toHaveText("Air telat 3 hari");
  await button(phone, "Saya urus").click();
  await message(phone, "Oke, kamu yang urus.");
  await expect(phone.getByText(/Kamu yang urus$/)).toBeVisible();
  await page.goto("/");
  await expect(page.getByText(/Bagas yang urus$/)).toBeVisible();
  await looksRight(page);
  await button(phone, "Batal urus").click();
  await expect(phone.getByText(/Kamu yang urus$/)).toBeHidden();
  await phone.context().close();
});

test("a bill is paid in two parts by two people", async ({ page, browser }) => {
  const { phone, things } = await together(page, browser);
  await page.goto(`/things/${things[0]!.id}`);
  await button(page, "Tandai lunas").click();
  const dialog = page.getByRole("dialog", { name: "Air sudah dibayar?" });
  await dialog.getByRole("switch", { name: "Baru sebagian" }).click();
  await dialog.getByLabel("Dibayar berapa?").fill("");
  await dialog.getByRole("button", { name: "Catat pembayaran" }).click();
  await expect(dialog.getByText("Bagian ini perlu diisi.")).toBeVisible();
  await dialog.getByLabel("Dibayar berapa?").fill("100.000");
  await looksRight(page);
  await dialog.getByRole("button", { name: "Catat pembayaran" }).click();
  await message(page, "untuk Air dicatat. Sisanya tetap kami ingatkan.");
  await expect(page.getByText(/^Sudah dibayar Rp.100.000$/)).toBeVisible();
  await expect(page.getByText(/^Rp.28.500$/)).toBeVisible();

  // The rest, right after it on the same page, is a second payment and not the first one again.
  await button(page, "Tandai lunas").click();
  await expect(dialog.getByLabel("Dibayar berapa?")).toHaveValue("28.500");
  await dialog.getByRole("radio", { name: "Bagas" }).click();
  await dialog.getByRole("button", { name: "Tandai lunas" }).click();
  await message(page, "Air ditandai lunas.");
  await expect(page.getByText("13 Jan 2027, Bagas")).toBeVisible();
  await expect(page.getByText("13 Jan 2027, Kamu")).toBeVisible();
  await phone.context().close();
});

test("a new day for a bill that is paid in part moves only that date", async ({ page }) => {
  const { ask } = await signedIn(page);
  const { home, things } = await newHome(ask, january);
  const id = things[1]!.id;
  const dates = async () =>
    (await ask("GET", `/homes/${home.id}/occurrences?from=2027-01-01&to=2027-03-31&thingId=${id}`)).items;
  const [first] = await dates();
  await ask("POST", `/homes/${home.id}/occurrences/${first.id}/done`, {
    clientId: crypto.randomUUID(),
    version: first.version,
    settledOn: "2027-01-13",
    payment: { amountIdr: 86_000, paidBy: null, partial: true },
  });
  await page.goto(`/things/${id}`);
  await expect(button(page, "Tandai lunas")).toBeVisible();
  // Alone at home, nobody is asked who does what.
  await expect(button(page, "Saya urus")).toBeHidden();
  await button(page, "Ubah").click();
  await expect(page.getByRole("radiogroup", { name: "Siapa yang urus?" })).toBeHidden();
  await page.getByLabel("Jatuh tempo berikutnya").fill("2027-01-25");
  await button(page, "Simpan").click();
  await message(page, "Perubahan tersimpan.");
  const days = (await dates()).map(({ day }: { day: string }) => day);
  expect(days).toEqual(["2027-01-25", "2027-02-20"]);
});

test("one date moves, waits or is left out, and the next ones stay", async ({ page }) => {
  const { ask } = await signedIn(page);
  const { things } = await newHome(ask, january);
  await page.goto(`/things/${things[1]!.id}`);
  const dialog = page.getByRole("dialog", { name: "Atur tanggal ini" });
  const open = async (way: string) => {
    await button(page, "Geser atau tunda").click();
    await dialog.getByRole("radio", { name: way }).click();
  };
  await open("Geser tanggal");
  await dialog.getByLabel("Pindah ke").fill("2027-01-22");
  await looksRight(page);
  await dialog.getByRole("button", { name: "Geser tanggal" }).click();
  await message(page, "Listrik dipindah ke Jumat, 22 Januari.");
  await expect(page.getByText("Jumat, 22 Januari", { exact: true })).toBeVisible();

  await open("Tunda pengingat");
  await dialog.getByLabel("Ingatkan lagi mulai").fill("2027-01-13");
  await dialog.getByRole("button", { name: "Tunda pengingat" }).click();
  await expect(dialog.getByText("Tanggal ini sudah lewat.")).toBeVisible();
  await dialog.getByLabel("Ingatkan lagi mulai").fill("2027-01-18");
  await dialog.getByRole("button", { name: "Tunda pengingat" }).click();
  await message(page, "Pengingat Listrik ditunda sampai Senin, 18 Januari.");
  await expect(page.getByText("Diingatkan lagi Senin, 18 Januari")).toBeVisible();

  await open("Lewati kali ini");
  await looksRight(page);
  await dialog.getByRole("button", { name: "Lewati kali ini" }).click();
  await message(page, "Listrik dilewati kali ini.");
  await expect(page.getByText("Sabtu, 20 Februari", { exact: true })).toBeVisible();
});
