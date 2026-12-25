import { expect, january, looksRight, newHome, type Page, signedIn, test } from "./test.ts";

test.use({ locale: "id-ID", timezoneId: "Asia/Jakarta" });

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const message = (page: Page, text: string) =>
  expect(page.locator("[data-message]").filter({ hasText: text })).toBeVisible();
const onlyMe = "Hanya kamu yang lihat";

/** A bill that only this person sees, as the server knows it. */
async function start(page: Page, bills = january) {
  const { ask } = await signedIn(page);
  const { home, things } = await newHome(ask, bills);
  const mine = await ask("POST", "/private-space", { timeZone: "Asia/Jakarta" });
  const bill = await ask("POST", `/homes/${mine.id}/things`, {
    clientId: crypto.randomUUID(),
    kind: "other",
    name: "Cicilan",
    schedules: [
      {
        clientId: crypto.randomUUID(),
        title: "Tagihan bulanan",
        rule: { mode: "fixed", anchorDate: "2027-01-08", everyN: 1, everyUnit: "month" },
        expectedIdr: 750_000,
      },
    ],
  });
  return { ask, home, things, mine, bill };
}

test("a bill of one's own is added and stands among the others", async ({ page }) => {
  const { ask } = await signedIn(page);
  await page.goto("/add/other");
  // Before the first bill nobody is asked.
  await expect(page.getByRole("switch", { name: "Hanya saya" })).toHaveCount(0);
  const { home } = await newHome(ask, january);
  await page.reload();
  await page.getByLabel("Nama tagihan").fill("Cicilan");
  await page.getByLabel("Jatuh tempo berikutnya").fill("2027-01-08");
  await page.getByRole("switch", { name: "Hanya saya" }).click();
  await looksRight(page);
  await button(page, "Simpan pengingat").click();
  await message(page, "Cicilan sudah dicatat.");
  // It is the oldest one that waits, so it comes first.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cicilan telat 5 hari");
  await expect(page.getByText(onlyMe)).toBeVisible();
  expect(JSON.stringify(await ask("GET", `/homes/${home.id}/things`))).not.toContain("Cicilan");

  await page.goto("/things");
  const row = page.getByRole("listitem").filter({ hasText: "Cicilan" });
  await expect(row.getByText(onlyMe)).toBeVisible();
  await expect(page.getByText(onlyMe)).toHaveCount(1);
  await looksRight(page);
  await row.getByRole("button", { name: "Tandai lunas" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Tandai lunas" }).click();
  await message(page, "Cicilan ditandai lunas.");
  await page.goto("/calendar?day=2027-01-08");
  await expect(page.getByRole("listitem").filter({ hasText: "Cicilan" }).getByText(onlyMe)).toBeVisible();

  await row.getByRole("link", { name: "Cicilan" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cicilan");
  await expect(page.getByText("Senin, 8 Februari", { exact: true })).toBeVisible();
  await expect(button(page, "Geser atau tunda")).toBeVisible();
  await expect(button(page, "Kirim lewat WhatsApp")).toHaveCount(0); // that card is for others
  await looksRight(page);
});

test("everything goes to the home, after the bin is empty", async ({ page, mistakes }) => {
  const { ask, home, mine, bill } = await start(page);
  const note = await ask("POST", `/homes/${mine.id}/entries`, {
    clientId: crypto.randomUUID(),
    thingId: bill.id,
    content: { kind: "note", happenedOn: "2027-01-01", note: "Rahasia" },
  });
  await ask("POST", `/homes/${mine.id}/entries/${note.id}/delete`, { version: 1 });
  await page.goto(`/things/${bill.id}?private=true`);
  await button(page, "Bagikan ke rumah").click();
  const dialog = page.getByRole("dialog", { name: "Bagikan Cicilan?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("radio", { name: "Semuanya" }).click();
  await looksRight(page);
  await dialog.getByRole("button", { name: "Bagikan ke Rumah Sari & Bagas" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Di tempat sampah masih ada bagian dari Cicilan.");
  expect(mistakes.splice(0)).toHaveLength(1);
  await dialog.getByRole("button", { name: "Hapus itu, lalu bagikan" }).click();
  await message(page, "Cicilan sekarang ada di Rumah Sari & Bagas.");
  await expect(page).toHaveURL(`/things/${bill.id}`);
  await expect(page.getByText(onlyMe)).toHaveCount(0);
  await expect(button(page, "Salin untuk saya sendiri")).toBeVisible();
  const { items } = await ask("GET", `/homes/${home.id}/history`);
  expect(items[0]).toMatchObject({ kind: "thing_shared", canUndo: false });
  await page.goto("/settings/history");
  await expect(page.getByText("Kamu membagikan Cicilan ke rumah ini")).toBeVisible();
});

test("a fresh start leaves the past with its person", async ({ page }) => {
  const { ask, bill, home } = await start(page);
  await page.goto(`/things/${bill.id}?private=true`);
  await button(page, "Bagikan ke rumah").click();
  const dialog = page.getByRole("dialog");
  // What cannot be taken back shares the least, unless somebody asks for more.
  await expect(dialog.getByRole("radio", { name: "Mulai baru" })).toBeChecked();
  await looksRight(page);
  await dialog.getByRole("button", { name: "Bagikan ke Rumah Sari & Bagas" }).click();
  await message(page, "Cicilan sekarang ada di");
  await expect(page).not.toHaveURL(new RegExp(bill.id));
  await expect(page.getByText("Belum ada. Pembayaran pertama muncul di sini.")).toBeVisible();
  expect(JSON.stringify(await ask("GET", `/homes/${home.id}/things`))).toContain("Cicilan");
  // The old one is put away, and its person can still open it.
  await page.goto("/things");
  await expect(page.getByRole("link", { name: "Cicilan" })).toHaveCount(2);
  await looksRight(page);
  const archive = page.locator("section").filter({ hasText: "Arsip" });
  await expect(archive.getByText(onlyMe)).toBeVisible();
  await archive.getByRole("link", { name: "Cicilan" }).click();
  await expect(page).toHaveURL(`/things/${bill.id}?private=true`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cicilan");
  await expect(button(page, "Bagikan ke rumah")).toHaveCount(0);
});

test("a copy of a shared bill is for one person", async ({ page }) => {
  const { ask } = await signedIn(page);
  const { things } = await newHome(ask, january);
  await page.goto(`/things/${things[1]!.id}`);
  await button(page, "Salin untuk saya sendiri").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await looksRight(page);
  await button(page, "Buat salinan").click();
  await message(page, "Salinan Listrik sudah dibuat.");
  await expect(page.getByText(onlyMe, { exact: true })).toBeVisible();
  await page.goto("/things");
  await expect(page.getByRole("link", { name: "Listrik", exact: true })).toHaveCount(2);

  await page.goto("/settings");
  await looksRight(page);
  const mine = page.locator("section").filter({ hasText: "Hanya saya" });
  await mine.getByRole("link", { name: "Riwayat" }).click();
  await expect(page.getByText("Kamu menambah Listrik")).toBeVisible();
  await expect(page.getByText("Hanya saya")).toBeVisible();
  await looksRight(page);
});

test("whoever has no shared home still sees what is theirs", async ({ page }) => {
  const { ask } = await signedIn(page);
  const mine = await ask("POST", "/private-space", { timeZone: "Asia/Jakarta" });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Belum ada yang dicatat");
  await ask("POST", `/homes/${mine.id}/things`, {
    clientId: crypto.randomUUID(),
    kind: "other",
    name: "Tabungan",
    schedules: [
      {
        clientId: crypto.randomUUID(),
        title: "Setoran",
        rule: { mode: "fixed", anchorDate: "2027-01-15", everyN: 1, everyUnit: "month" },
      },
    ],
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tabungan 2 hari lagi");
  await page.getByRole("link", { name: "Lihat detail" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tabungan");
  await expect(button(page, "Bagikan ke rumah")).toHaveCount(0);
  await looksRight(page);
});

test("a home that is gone while somebody chooses it does not break the page", async ({ page, mistakes }) => {
  const { ask, home, bill } = await start(page);
  await ask("POST", "/homes", { name: "Kos Depok", timeZone: "Asia/Jakarta" });
  await page.goto(`/things/${bill.id}?private=true`);
  await button(page, "Bagikan ke rumah").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "Kos Depok" }).click();
  // The server no longer knows that home, and neither does the list that the page asks for next.
  await page.route("**/share", (route) =>
    route.fulfill({ status: 404, contentType: "application/problem+json", body: '{"code":"not_found"}' }),
  );
  await page.route("**/api/v1/homes", async (route) => {
    const answer = await route.fetch();
    const all = await answer.json();
    await route.fulfill({
      response: answer,
      json: {
        ...all,
        items: all.items.filter(
          (one: { id: string; personal: boolean }) => one.personal || one.id === home.id,
        ),
      },
    });
  });
  await dialog.getByRole("button", { name: "Bagikan ke Kos Depok" }).click();
  await message(page, "Ini tidak ada");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cicilan");
  mistakes.splice(0);
});
