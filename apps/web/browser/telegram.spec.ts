import { expect, inTelegram, january, looksRight, newHome, runWorker, signedIn, test } from "./test.ts";

test.use({ locale: "id-ID", timezoneId: "Asia/Jakarta" });

test("somebody connects Telegram, reads the reminders there, and ends it again", async ({ page }) => {
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  const chat = Math.floor(Math.random() * 1e9);
  await page.goto("/settings");
  await page.getByRole("button", { name: "Sambungkan", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/tanpa nominal/)).toBeVisible();
  await looksRight(page);
  await dialog.getByRole("button", { name: "Setuju, lanjutkan" }).click();
  const link = dialog.getByRole("link", { name: "Buka Telegram" });
  const address = new URL((await link.getAttribute("href"))!);
  expect(address.host + address.pathname).toBe("t.me/stand_in_bot");
  await expect(dialog.getByText("Menunggu jawaban dari Telegram…")).toBeVisible();
  await looksRight(page);

  const question = await inTelegram(chat, { text: `/start ${address.searchParams.get("start")}` });
  expect(question?.text).toMatch(/^Sambungkan Telegram ini/);
  await inTelegram(chat, { press: question!.reply_markup.inline_keyboard[0]![0]!.callback_data });
  await expect(page.getByText("Telegram sudah tersambung.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Buka di Telegram" })).toHaveCount(0);
  await expect(page.getByText("Tersambung ke Sari HP")).toBeVisible();
  await looksRight(page);

  await runWorker();
  expect((await inTelegram(chat))?.text).toMatch(/perlu kamu urus\n\n1\. Listrik: Tagihan bulanan/);
  await page.getByRole("button", { name: "Putuskan" }).click();
  await expect(page.getByText("Telegram sudah diputuskan.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sambungkan", exact: true })).toBeVisible();
  expect((await inTelegram(chat, { text: "halo" }))?.text).toMatch(/belum tersambung/);
});
