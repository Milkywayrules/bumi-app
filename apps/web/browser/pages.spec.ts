import type { Locale } from "@app/contract";
import { expect, january, looksRight, newHome, signedIn, test } from "./test.ts";

test.use({ locale: "id-ID", timezoneId: "Asia/Jakarta" });

const titles = {
  id: {
    "/": "Air telat 3 hari",
    "/reminders": "Pengingat",
    "/things": "Semua",
    "/things/$": "Listrik",
    "/calendar": "Kalender",
    "/calendar?day=2027-01-20": "Kalender",
    "/add": "Mau mencatat apa?",
    "/add/internet": "Kapan tagihan Internet jatuh tempo?",
    "/add/bpjs-kesehatan": "Kapan iuran BPJS berikutnya?",
    "/add/other?on=2027-01-28": "Tagihan apa, dan kapan?",
    "/add/vehicle/car": "Apa yang perlu diingat soal mobilnya?",
    "/add/home/air-conditioner": "AC: mau diingatkan soal apa?",
    "/add/home/gas-cylinder": "Kapan terakhir beli gas?",
    "/add/driving-licence": "SIM-nya berlaku sampai kapan?",
    "/settings": "Rumah dan pengaturan",
    "/settings/people": "Penghuni rumah",
    "/settings/new-home": "Rumah baru dari Rumah Sari & Bagas",
    "/settings/history": "Riwayat",
    "/settings/bin": "Tempat sampah",
    "/settings/logo": "Logomu",
    "/connect": "Permintaan ini sudah tidak berlaku",
    "/pajak-kendaraan": "Kapan pajak motor atau mobilmu jatuh tempo?",
  },
  en: {
    "/": "Air is 3 days late",
    "/reminders": "Reminders",
    "/things": "Everything",
    "/things/$": "Listrik",
    "/calendar": "Calendar",
    "/calendar?day=2027-01-20": "Calendar",
    "/add": "What do you want to add?",
    "/add/internet": "When is Internet due?",
    "/add/bpjs-kesehatan": "When is the next BPJS payment?",
    "/add/other?on=2027-01-28": "Which bill, and when?",
    "/add/vehicle/car": "What should we remember for the car?",
    "/add/home/air-conditioner": "Air conditioner: what should we remember?",
    "/add/home/gas-cylinder": "When did you last buy gas?",
    "/add/driving-licence": "How long is the licence valid?",
    "/settings": "House and settings",
    "/settings/people": "People at home",
    "/settings/new-home": "A new home from Rumah Sari & Bagas",
    "/settings/history": "History",
    "/settings/bin": "Bin",
    "/settings/logo": "Your logo",
    "/connect": "This request is no longer valid",
    "/pajak-kendaraan": "When is your vehicle tax due?",
  },
} satisfies Record<Locale, Record<string, string>>;

for (const [locale, pages] of Object.entries(titles) as [Locale, Record<string, string>][])
  for (const colorScheme of ["light", "dark"] as const)
    test(`every page fits and can be read by everybody, in ${locale} and ${colorScheme}`, async ({
      page,
    }) => {
      const { ask } = await signedIn(page, { locale });
      const { things } = await newHome(ask, january);
      await page.emulateMedia({ colorScheme });
      for (const [path, title] of Object.entries(pages)) {
        await page.goto(path.replace("$", things[1]!.id));
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        await test.step(path, () => looksRight(page));
      }
    });

test("under a short title a small phone shows the next date, and large text still fits", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  await page.goto("/");
  const number = page
    .getByRole("list", { name: "Tanggal berikutnya" })
    .getByText("20", { exact: true })
    .first();
  const top = (await number.boundingBox())!.y;
  const menu = (await page.getByRole("navigation").boundingBox())!.y;
  expect(menu - top, "enough of the number to read it").toBeGreaterThan(60);

  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  const header = page.getByRole("banner");
  await expect(header.getByRole("link", { name: "Pengingat" })).toBeVisible();
  expect((await header.boundingBox())!.height, "the name does not stand letter by letter").toBeLessThan(260);
  await looksRight(page);
});

test("the page for strangers holds with large text on a small phone", async ({ page }) => {
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 740 });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tagihan rumah, tercatat rapi");
    await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
    await looksRight(page);
    const room = await page.getByText("mengingatkan sebelum jatuh tempo").evaluate((sentence) => {
      const words = document.createRange();
      words.selectNodeContents(sentence);
      const scene = sentence.closest("section")!.getBoundingClientRect();
      const { left, right } = words.getBoundingClientRect();
      return Math.min(left - scene.left, scene.right - right);
    });
    expect(room, `no word is cut off at ${width} px`).toBeGreaterThan(0);
  }
});
