import { expect, january, looksRight, newHome, type Page, signedIn, test } from "./test.ts";

test.use({ locale: "id-ID", timezoneId: "Asia/Jakarta" });

// A message is a dialog too, and one can still be open.
const step = (page: Page) => page.getByRole("dialog").filter({ hasText: /\d (dari|of) \d/ });
const heading = (page: Page) => page.locator("h1").first();

test("somebody is asked once, and takes the tour with the keyboard alone", async ({ page }) => {
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Mau diajak keliling sebentar?" })).toBeVisible();
  await looksRight(page);
  await page.getByRole("button", { name: "Ayo" }).focus();
  await page.keyboard.press("Enter");

  await expect(step(page)).toContainText("1 dari 4");
  await expect(step(page)).toHaveAccessibleName("Yang paling mendesak dulu");
  await expect(step(page).getByRole("button", { name: "Kembali" })).toHaveCount(0);
  const next = step(page).getByRole("button", { name: "Lanjut" });
  await expect(next).toBeFocused();
  await looksRight(page);
  await page.keyboard.press("Enter");
  await expect(step(page)).toHaveAccessibleName("Lalu yang berikutnya");
  await looksRight(page);
  await page.keyboard.press("ArrowRight");
  await expect(step(page)).toHaveAccessibleName("Lihat sebulan penuh");
  await page.keyboard.press("ArrowLeft");
  await expect(step(page)).toContainText("2 dari 4");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(step(page)).toHaveAccessibleName("Catat apa saja dari sini");
  await looksRight(page);
  // The Tab key stays inside the step.
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Tab");
    await expect(step(page).locator(":focus")).toHaveCount(1);
  }
  await step(page).getByRole("button", { name: "Selesai" }).focus();
  await page.keyboard.press("Enter");
  await expect(step(page)).toHaveCount(0);
  await expect(heading(page)).toBeFocused();
  await expect
    .poll(async () => (await ask("GET", "/me")).tour)
    .toEqual({ version: 1, status: "done", step: 3 });
  await page.reload();
  await expect(heading(page)).toBeVisible();
  await expect(page.getByText("Mau diajak keliling sebentar?")).toHaveCount(0);

  await page.goto("/settings");
  await page.getByRole("link", { name: "Ajak keliling" }).click();
  await expect(step(page)).toContainText("1 dari 4");
  await page.keyboard.press("Escape");
  await expect(step(page)).toHaveCount(0);
  await expect(heading(page)).toBeFocused();
  await expect(page).toHaveURL(/\/$/);
  await expect
    .poll(async () => (await ask("GET", "/me")).tour)
    .toEqual({ version: 1, status: "skipped", step: 0 });
});

test("not now is an answer too", async ({ page }) => {
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  await page.goto("/");
  await page.getByRole("button", { name: "Nanti saja" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Mau diajak keliling sebentar?")).toHaveCount(0);
  await expect(heading(page)).toBeFocused();
  await expect.poll(async () => (await ask("GET", "/me")).tour?.status).toBe("later");
  await page.reload();
  await expect(heading(page)).toBeVisible();
  await expect(page.getByText("Mau diajak keliling sebentar?")).toHaveCount(0);
});

test("somebody without an account looks at an example, and nothing is sent", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (one) => {
    if (one.method() !== "GET") sent.push(one.url());
  });
  await page.goto("/");
  await page.getByRole("link", { name: "Lihat contohnya dulu" }).click();
  await expect(page.getByText(/^Ini rumah contoh dan isinya karangan/)).toBeVisible();
  await expect(heading(page)).toHaveText("Listrik 2 hari lagi");
  await looksRight(page);
  await page.getByRole("button", { name: "Tandai lunas" }).click();
  await expect(page.getByText(/^Ini cuma contoh\./)).toBeVisible();
  await page.getByRole("button", { name: "Internet" }).click();

  await page.getByRole("button", { name: "Ajak keliling" }).click();
  // The menu with the calendar is there only for whoever signed in.
  await expect(step(page)).toContainText("1 dari 3");
  await step(page).getByRole("button", { name: "Lanjut" }).click();
  await step(page).getByRole("button", { name: "Lanjut" }).click();
  await expect(step(page)).toHaveAccessibleName("Sekarang giliran rumahmu");
  await looksRight(page);
  await step(page).getByRole("button", { name: "Selesai" }).click();
  await page.getByRole("link", { name: "Catat tagihan pertamamu" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  expect(sent).toEqual([]);
});

test("somebody new finds the example, and the tour there counts", async ({ page }) => {
  const { ask } = await signedIn(page);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Lihat contohnya dulu" })).toBeVisible();
  // Without a bill of their own the tour goes to the example.
  await page.goto("/settings");
  await page.getByRole("link", { name: "Ajak keliling" }).click();
  await expect(page).toHaveURL(/\/contoh/);
  await expect(step(page)).toContainText("1 dari 4");
  await looksRight(page);
  await step(page).getByRole("button", { name: "Lewati" }).click();
  await expect.poll(async () => (await ask("GET", "/me")).tour?.status).toBe("skipped");
  await page.getByRole("link", { name: "Catat tagihan pertamamu" }).click();
  await expect(page).toHaveURL(/\/add$/);
  await newHome(ask, january);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Tanggal berikutnya" })).toBeVisible();
  await expect(page.getByText("Mau diajak keliling sebentar?")).toHaveCount(0);
});

test("with less motion the light jumps", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/contoh?tour=true");
  await expect(step(page)).toBeVisible();
  const durations = await page.evaluate(() =>
    [...document.querySelectorAll("[data-testid=light], [role=dialog], :has(> [role=dialog])")].map(
      (one) => getComputedStyle(one).transitionDuration,
    ),
  );
  expect(durations.length).toBeGreaterThan(1);
  for (const duration of durations) expect(Number.parseFloat(duration)).toBeLessThan(0.01);
});

for (const [answer, address] of [
  ["Nanti saja", "/"],
  ["Escape", "/?tour=true"],
] as const)
  test(`without a connection the page stays after ${answer}`, async ({ page, context, mistakes }) => {
    const { ask } = await signedIn(page);
    await newHome(ask, january);
    await page.goto(address);
    await expect(heading(page)).toHaveText("Air telat 3 hari");
    if (answer === "Escape") await expect(step(page)).toBeVisible();
    else await expect(page.getByRole("button", { name: answer })).toBeVisible();
    await context.setOffline(true);
    if (answer === "Escape") await page.keyboard.press(answer);
    else await page.getByRole("button", { name: answer }).click();
    await expect(page.getByText("Mau diajak keliling sebentar?")).toHaveCount(0);
    await expect(step(page)).toHaveCount(0);
    // The browser notes the answer that did not arrive, and then the questions after it.
    await expect.poll(() => mistakes.length).toBeGreaterThan(1);
    await expect(heading(page)).toHaveText("Air telat 3 hari");
    await expect(heading(page)).toBeFocused();
    await context.setOffline(false);
    mistakes.splice(0);
  });

test("the example opens while the server is away", async ({ page, mistakes }) => {
  await page.route("**/api/v1/**", (route) => route.fulfill({ status: 502, body: "" }));
  await page.goto("/contoh");
  await expect(heading(page)).toHaveText("Listrik 2 hari lagi");
  mistakes.splice(0);
});

test("the example reads well in English", async ({ page }) => {
  await signedIn(page, { locale: "en" });
  await page.goto("/contoh?tour=true");
  await expect(step(page)).toContainText("1 of 4");
  await expect(heading(page)).toHaveText("Electricity is due in 2 days");
  await looksRight(page);
});
