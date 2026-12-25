import { anotherPhone, codeFor, expect, january, looksRight, newHome, signedIn, test } from "./test.ts";

test.use({ locale: "id-ID", timezoneId: "Asia/Jakarta" });

test("somebody deletes their account, after somebody else can look after the home", async ({
  page,
  browser,
  mistakes,
}) => {
  const { ask, email } = await signedIn(page);
  const { home } = await newHome(ask, january);
  const phone = await anotherPhone(browser);
  const { ask: askAsBagas } = await signedIn(phone);
  const { token } = await ask("POST", `/homes/${home.id}/invitations`);
  await askAsBagas("POST", "/invitations/accept", { token });
  const { id } = await askAsBagas("GET", "/me");
  await ask("POST", `/homes/${home.id}/members/${id}/approve`);

  await page.goto("/settings");
  await expect(page.getByText(/^Cuma kamu pemilik Rumah Sari & Bagas/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Hapus akun" })).toHaveCount(0);
  await looksRight(page);
  await ask("PATCH", `/homes/${home.id}/members/${id}`, { role: "owner" });

  await page.reload();
  let isOld = true;
  await page.route(/\/me\/delete$/, (route) => {
    if (!isOld || route.request().method() === "GET") return route.fallback();
    isOld = false;
    return route.fulfill({ status: 403, json: { code: "fresh_code_needed" } });
  });
  await page.getByRole("button", { name: "Hapus akun" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/Kamu keluar dari Rumah Sari & Bagas\./)).toBeVisible();
  await looksRight(page);
  await dialog.getByRole("button", { name: "Hapus akun" }).click();
  await dialog.getByLabel("Kode 6 angka").fill(await codeFor(email, 2));
  await dialog.getByRole("button", { name: "Hapus akun" }).click();
  await expect(page.getByRole("heading", { name: "Akunmu sudah dihapus" })).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();
  await looksRight(page);
  mistakes.splice(0); // the code that was asked for, and that nobody is signed in any more
  await phone.goto("/settings/people");
  await expect(phone.getByText("Pemilik")).toHaveCount(1);
  await phone.context().close();
});
