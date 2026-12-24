import { expect, january, looksRight, newHome, type Page, signedIn, test } from "./test.ts";

test.use({ locale: "id-ID", timezoneId: "Asia/Jakarta" });

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const said = (page: Page) => page.locator("[data-message]");
const message = (page: Page, text: string) => expect(said(page).filter({ hasText: text })).toBeVisible();
/** The button inside the message, because the page behind it can have the same one. */
const undo = (page: Page) => said(page).getByRole("button", { name: "Batalkan" }).last().click();

async function start(page: Page) {
  const { ask } = await signedIn(page);
  await ask("PATCH", "/me", { name: "Sari" });
  const { home, things } = await newHome(ask, january);
  return { ask, home, things };
}

test("what somebody just did goes back with one press", async ({ page }) => {
  const { things } = await start(page);
  await page.goto(`/things/${things[1]!.id}`);
  await expect(page.getByText("Rabu, 20 Januari", { exact: true })).toBeVisible();

  await button(page, "Tandai lunas").click();
  await page
    .getByRole("dialog", { name: "Listrik sudah dibayar?" })
    .getByRole("button", { name: "Tandai lunas" })
    .click();
  await message(page, "Listrik ditandai lunas.");
  await expect(page.getByText("Sabtu, 20 Februari", { exact: true })).toBeVisible();
  await undo(page);
  await message(page, "Sudah dibatalkan.");
  await expect(page.getByText("Rabu, 20 Januari", { exact: true })).toBeVisible();

  await button(page, "Geser atau tunda").click();
  const shift = page.getByRole("dialog", { name: "Atur tanggal ini" });
  await shift.getByRole("radio", { name: "Lewati kali ini" }).click();
  await shift.getByRole("button", { name: "Lewati kali ini" }).click();
  await message(page, "Listrik dilewati kali ini.");
  await undo(page);
  await expect(page.getByText("Rabu, 20 Januari", { exact: true })).toBeVisible();

  // The form saves this in two steps, and both go back.
  await button(page, "Ubah").click();
  await page.getByLabel("Nama").fill("Listrik kos");
  await page.getByLabel("Biasanya berapa?").fill("1.000");
  await page.getByLabel("Jatuh tempo berikutnya").fill("2027-01-25");
  await button(page, "Simpan").click();
  await message(page, "Perubahan tersimpan.");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Listrik kos");
  await expect(page.getByText("Senin, 25 Januari", { exact: true })).toBeVisible();
  await undo(page);
  await message(page, "Sudah dibatalkan.");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Listrik");
  await expect(page.getByText("Rabu, 20 Januari", { exact: true })).toBeVisible();
});

test("after an undo, the right amount can be noted on the same page", async ({ page }) => {
  const { ask, home, things } = await start(page);
  await page.goto(`/things/${things[1]!.id}`);
  const dialog = page.getByRole("dialog", { name: "Listrik sudah dibayar?" });
  for (const amount of ["111.000", "222.000"]) {
    await button(page, "Tandai lunas").click();
    await dialog.getByRole("textbox").first().fill(amount);
    await dialog.getByRole("button", { name: "Tandai lunas" }).click();
    await message(page, "Listrik ditandai lunas.");
    await expect(page.getByText("Sabtu, 20 Februari", { exact: true })).toBeVisible();
    if (amount === "222.000") break;
    await undo(page);
    await message(page, "Sudah dibatalkan.");
    await expect(page.getByText("Rabu, 20 Januari", { exact: true })).toBeVisible();
    for (const close of await said(page).getByRole("button", { name: "Tutup" }).all())
      await close.click({ timeout: 1000 }).catch(() => {});
    await expect(said(page)).toHaveCount(0);
  }
  const { items } = await ask("GET", `/homes/${home.id}/history`);
  expect(items[0]).toMatchObject({ kind: "paid", amountIdr: 222_000 });
});

test("the history tells what happened and takes back what still can be", async ({ page }) => {
  const { ask, home, things } = await start(page);
  const { late } = await ask("GET", `/homes/${home.id}/overview`);
  await ask("POST", `/homes/${home.id}/occurrences/${late[0].id}/done`, {
    clientId: crypto.randomUUID(),
    version: 1,
    settledOn: "2027-01-13",
    payment: { amountIdr: 128_500, paidBy: null },
  });
  await page.goto("/settings");
  await page.getByRole("link", { name: "Riwayat" }).click();
  const row = page.getByRole("listitem").filter({ hasText: "Kamu menandai Air lunas" });
  await expect(row).toContainText("Rp 128.500");
  await looksRight(page);
  await row.getByRole("button", { name: "Batalkan" }).click();
  await message(page, "Sudah dibatalkan.");
  await expect(page.getByRole("main").getByRole("listitem").first()).toContainText("Kamu membuka lagi Air");
  await expect(row.getByRole("button")).toBeHidden();
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Air telat 3 hari");
  expect(things).toHaveLength(january.length);
});

test("the bin gives back what was deleted, or forgets it", async ({ page }) => {
  const { things } = await start(page);
  await page.goto(`/things/${things[1]!.id}`);
  await button(page, "Hapus Listrik").click();
  await page.getByRole("dialog").getByRole("button", { name: "Hapus", exact: true }).click();
  await message(page, "Listrik dihapus.");
  await page.goto("/settings");
  await page.getByRole("link", { name: "Tempat sampah" }).click();
  const row = page.getByRole("listitem").filter({ hasText: "Listrik" });
  await looksRight(page);
  await row.getByRole("button", { name: "Kembalikan" }).click();
  await message(page, "Listrik dikembalikan.");
  await expect(page.getByText("Kosong. Yang dihapus akan ada di sini selama 30 hari.")).toBeVisible();

  await page.goto(`/things/${things[1]!.id}`);
  await button(page, "Hapus Listrik").click();
  await page.getByRole("dialog").getByRole("button", { name: "Hapus", exact: true }).click();
  await message(page, "Listrik dihapus.");
  await page.goto("/settings/bin");
  await row.getByRole("button", { name: "Hapus selamanya" }).click();
  const dialog = page.getByRole("dialog", { name: "Hapus Listrik selamanya?" });
  await looksRight(page);
  await dialog.getByRole("button", { name: "Hapus selamanya" }).click();
  await message(page, "Listrik dihapus selamanya.");
  await expect(row).toBeHidden();
  await page.goto("/settings/history");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Riwayat");
  await expect(page.getByText(/Listrik/)).toBeHidden();
});

test("a receipt is thrown away and comes back", async ({ page }) => {
  const { things } = await start(page);
  await page.goto(`/things/${things[1]!.id}`);
  await button(page, "Tandai lunas").click();
  const dialog = page.getByRole("dialog", { name: "Listrik sudah dibayar?" });
  await dialog.locator("input[type=file]").setInputFiles({
    name: "struk.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n%%EOF\n"),
  });
  await dialog.getByRole("button", { name: "Tandai lunas" }).click();
  await message(page, "Listrik ditandai lunas.");
  // On a phone it lies over the list.
  await said(page).getByRole("button", { name: "Tutup" }).click();
  const proof = button(page, "Lihat PDF 13 Jan 2027");
  await proof.click();
  const shown = page.getByRole("dialog", { name: "Bukti bayar 13 Jan 2027" });
  await expect(shown.getByRole("link", { name: "Unduh PDF" })).toBeVisible();
  await looksRight(page);
  await shown.getByRole("button", { name: "Hapus bukti ini" }).click();
  await message(page, "Bukti dihapus.");
  await expect(proof).toBeHidden();
  await undo(page);
  await message(page, "Bukti dikembalikan.");
  await expect(proof).toBeVisible();
});
