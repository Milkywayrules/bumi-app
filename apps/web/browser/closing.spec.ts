import { codeFor, expect, january, looksRight, newHome, signedIn, test } from "./test.ts";

test.use({ locale: "id-ID", timezoneId: "Asia/Jakarta" });

test("an owner closes the home, thinks again, and erases it in the end", async ({ page, mistakes }) => {
  const { ask, email } = await signedIn(page);
  const { home } = await newHome(ask, january);
  await page.goto("/settings/people");
  // As if they signed in long ago.
  let isOld = true;
  await page.route(/\/close$/, (route) => {
    if (!isOld) return route.fallback();
    isOld = false;
    return route.fulfill({ status: 403, json: { code: "fresh_code_needed" } });
  });
  await looksRight(page);
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "Tutup rumah ini" }).click();
  await looksRight(page);
  await dialog.getByRole("button", { name: "Tutup rumah ini" }).click();
  await dialog.getByLabel("Kode 6 angka").fill(await codeFor(email, 2));
  await dialog.getByRole("button", { name: "Tutup rumah ini" }).click();
  await expect(page.getByText("ditutup. Kamu masih bisa membukanya lagi dalam 30 hari.")).toBeVisible();
  mistakes.splice(0);
  await expect(page.getByText(/^Rumah ini ditutup\. Isinya masih bisa dibaca sampai/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Ajak orang serumah" })).toHaveCount(0);
  await looksRight(page);
  // It says so on every page.
  await page.goto("/");
  await expect(page.getByText(/^Rumah ini ditutup/)).toBeVisible();
  await looksRight(page);

  await page.goto("/settings/people");
  await page.getByRole("button", { name: "Buka lagi rumah ini" }).click();
  await expect(page.getByText(/^Rumah ini ditutup/)).toHaveCount(0);
  await ask("PATCH", `/homes/${home.id}`, { version: 1, name: "Rumah Sari" });

  await page.reload();
  await page.getByRole("button", { name: "Hapus sekarang" }).click();
  await looksRight(page);
  await dialog.getByRole("button", { name: "Hapus sekarang" }).click();
  await expect(page.getByText("Rumah Sari sudah dihapus.")).toBeVisible();
  await expect(page).toHaveURL("/settings");
  expect((await ask("GET", "/homes")).items).toEqual([]);
});
