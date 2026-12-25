import { anotherPhone, awayFor, expect, january, looksRight, newHome, signedIn, test } from "./test.ts";

test.use({ locale: "id-ID", timezoneId: "Asia/Jakarta" });

test("somebody takes over a home whose owner is gone, and the owner takes it back", async ({
  page,
  browser,
}) => {
  const { ask } = await signedIn(page);
  const { home } = await newHome(ask, january);
  const phone = await anotherPhone(browser);
  const { ask: askAsBagas } = await signedIn(phone);
  await askAsBagas("PATCH", "/me", { name: "Bagas" });
  const { token } = await ask("POST", `/homes/${home.id}/invitations`);
  await askAsBagas("POST", "/invitations/accept", { token });
  const { id } = await askAsBagas("GET", "/me");
  await ask("POST", `/homes/${home.id}/members/${id}/approve`);

  await page.goto("/settings/people");
  await page.getByRole("radio", { name: "Bagas" }).click();
  await expect(page.getByRole("radio", { name: "Bagas" })).toBeChecked();
  await page.reload();
  await expect(page.getByRole("radio", { name: "Bagas" })).toBeChecked();
  await looksRight(page);
  await page.goto("about:blank");

  await awayFor(91, home.id);
  await phone.goto("/settings/people");
  await looksRight(phone);
  const dialog = phone.getByRole("dialog");
  const askForIt = async () => {
    await phone.getByRole("button", { name: "Minta jadi pemilik" }).click();
    await expect(dialog.getByText(/dalam 14 hari/)).toBeVisible();
    await looksRight(phone);
    await dialog.getByRole("button", { name: "Minta jadi pemilik" }).click();
    await expect(phone.getByText(/^Kamu minta jadi pemilik rumah ini\./)).toBeVisible();
  };
  await askForIt();
  await looksRight(phone);
  await phone.getByRole("button", { name: "Batalkan permintaan" }).click();
  await expect(dialog.getByText(/90 hari/)).toBeVisible();
  await looksRight(phone);
  // A message from before can still be there, with a button of the same name.
  const sure = phone.getByRole("dialog", { name: "Batalkan permintaanmu?" });
  await sure.getByRole("button", { name: "Tutup" }).click();
  await awayFor(14, home.id);
  await phone.reload();
  await expect(phone.getByText(/^Kamu mengambil alih rumah ini\./)).toBeVisible();
  await expect(phone.getByRole("button", { name: "Tutup rumah ini" })).toHaveCount(0);
  await looksRight(phone);

  await page.goto("/reminders");
  await expect(page.getByText(/^Bagas mengambil alih Rumah Sari & Bagas\./)).toBeVisible();
  await looksRight(page);
  await page.goto("/settings/history");
  await looksRight(page);
  await page.goto("/settings/people");
  await looksRight(page);
  await page.getByRole("button", { name: "Ambil kembali" }).click();
  await looksRight(page);
  await page.getByRole("dialog").getByRole("button", { name: "Ambil kembali" }).click();
  await expect(page.getByText("Rumah Sari & Bagas kembali padamu.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Tutup rumah ini" })).toBeVisible();
  await phone.context().close();
});
