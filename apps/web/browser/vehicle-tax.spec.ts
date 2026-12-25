import { expect, looksRight, now, test } from "./test.ts";

test.use({ locale: "id-ID", timezoneId: "Asia/Jakarta" });

test("anybody can see when vehicle tax is due and what being late costs", async ({ page }) => {
  await page.clock.setFixedTime(now); // 13 January 2027
  await page.goto("/");
  await page.getByRole("link", { name: "Cek jatuh tempo dan denda pajak kendaraan" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Kapan pajak motor atau mobilmu jatuh tempo?",
  );
  await looksRight(page);

  const sent: string[] = [];
  page.on("request", (request) => sent.push(request.url()));
  const until = page.getByLabel("Pajak berlaku sampai");
  const answer = page.getByRole("status").filter({ hasText: /\S/ });
  await until.fill("2027-05-14");
  await expect(answer).toContainText("Paling lambat dibayar Jumat, 14 Mei.");
  await expect(answer).toContainText("Aturan di provinsimu belum ada di sini.");
  await page.getByRole("radio", { name: "Kalimantan Barat" }).click();
  await expect(answer).toContainText("Paling lambat dibayar Kamis, 13 Mei.");
  await expect(answer).toContainText("bisa dibayar mulai Minggu, 14 Februari");

  await page.getByRole("radio", { name: "Jawa Barat" }).click();
  await until.fill("2026-11-10");
  await expect(answer).toContainText("Kalau dibayar hari ini, dihitung 3 bulan.");
  await page.getByLabel("Berapa pajaknya setahun?").fill("250000");
  await expect(answer).toContainText(/kira-kira Rp\s7\.500/);
  await looksRight(page);

  await until.fill("2023-02-10");
  await expect(answer).toContainText("Batas itu sudah tercapai.");
  await expect(answer).toContainText(/kira-kira Rp\s60\.000/);
  await expect(answer).toContainText("Pajak untuk tahun-tahun berikutnya juga belum dihitung.");

  await expect(answer).toContainText("aturan lama bisa masih berlaku");

  await until.fill("2031-05-14");
  await expect(answer).toHaveText(/^Tanggalnya masih jauh sekali/);

  // A year that somebody is still typing is no date yet.
  await until.fill("0002-05-14");
  await expect(answer).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  expect(sent).toEqual([]);
  expect(
    await page.evaluate(() => JSON.stringify([history.state, localStorage, sessionStorage])),
  ).not.toMatch(/2031|250/);
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe("/pajak-kendaraan");
});

test("right after a closed day it charges nothing yet", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2027-06-14T03:00:00Z")); // a Monday
  await page.goto("/pajak-kendaraan");
  await page.getByLabel("Pajak berlaku sampai").fill("2027-06-13");
  await page.getByRole("radio", { name: "Jawa Barat" }).click();
  await expect(page.getByText("Tanyakan ke Samsat sampai kapan masih bisa dibayar.")).toBeVisible();
  await expect(page.getByText("Dendanya 1%")).toHaveCount(0);
});

test("a working day in a year whose holidays we don't know is simply late", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-11T03:00:00Z"));
  await page.goto("/pajak-kendaraan");
  await page.getByLabel("Pajak berlaku sampai").fill("2026-12-10");
  await expect(page.getByText("Kalau dibayar hari ini, dihitung 1 bulan.")).toBeVisible();
  // Christmas is known without the list, and the office opens again on Monday.
  await page.clock.setFixedTime(new Date("2026-12-28T03:00:00Z"));
  await page.getByLabel("Pajak berlaku sampai").fill("2026-12-25");
  await expect(page.getByText("Tanyakan ke Samsat")).toBeVisible();
});

for (const how of ["refuses", "hangs"])
  test(`the page works while the server ${how}`, async ({ page, mistakes }) => {
    await page.route("**/api/**", (route) => (how === "refuses" ? route.abort() : undefined));
    await page.goto("/Pajak-Kendaraan/");
    await expect(page.getByLabel("Pajak berlaku sampai")).toBeVisible();
    mistakes.splice(0);
  });
