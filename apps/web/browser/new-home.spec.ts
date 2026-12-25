import { anotherPhone, expect, january, looksRight, newHome, type Page, signedIn, test } from "./test.ts";

test.use({ locale: "id-ID", timezoneId: "Asia/Jakarta" });

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test("somebody who moves out takes a copy along, and both homes go on alone", async ({ page, browser }) => {
  const { ask: sari } = await signedIn(page);
  const { home, things } = await newHome(sari, january);
  const phone = await anotherPhone(browser);
  const { ask } = await signedIn(phone);
  const { token } = await sari("POST", `/homes/${home.id}/invitations`);
  await ask("POST", "/invitations/accept", { token });
  const { id } = await ask("GET", "/me");
  await sari("POST", `/homes/${home.id}/members/${id}/approve`);

  await phone.goto("/settings/people");
  await looksRight(phone);
  await phone.getByRole("link", { name: "Buat rumah baru dari sini" }).click();
  await expect(phone.getByRole("heading", { level: 1 })).toHaveText("Rumah baru dari Rumah Sari & Bagas");
  const rows = phone.getByRole("switch");
  await expect(rows).toHaveCount(things.length);
  // Nothing chosen and no name yet: both are said, and nothing is made.
  for (const row of await rows.all()) await row.click();
  await button(phone, "Buat rumah baru").click();
  await expect(phone.getByText("Nyalakan paling sedikit satu.")).toBeVisible();
  await looksRight(phone);
  await phone.getByRole("switch", { name: "Listrik" }).click();
  await phone.getByLabel("Nama rumah baru").fill("Kos Bagas");
  await looksRight(phone);
  await button(phone, "Buat rumah baru").click();

  await expect(phone.locator("[data-message]").filter({ hasText: "Kos Bagas sudah jadi" })).toBeVisible();
  await expect(phone).toHaveURL("/things");
  await expect(phone.getByRole("main").getByRole("link", { name: "Listrik" })).toBeVisible();
  await expect(phone.getByRole("main").getByText("Air", { exact: true })).toHaveCount(0);
  await looksRight(phone);
  const { items } = await ask("GET", "/homes");
  expect(items).toHaveLength(2);
  const made = items.find((one: { name: string }) => one.name === "Kos Bagas");
  const [copy] = (await ask("GET", `/homes/${made.id}/things`)).items;
  await ask("POST", `/homes/${made.id}/things/${copy.id}/delete`, { version: 1 });
  expect((await sari("GET", `/homes/${home.id}/things`)).items).toHaveLength(things.length);
});
