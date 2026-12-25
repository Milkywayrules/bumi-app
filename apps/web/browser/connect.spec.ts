import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import {
  anotherPhone,
  codeFor,
  expect,
  january,
  looksRight,
  mailsTo,
  newEmail,
  newHome,
  openPhone,
  type Page,
  signedIn,
  test,
} from "./test.ts";

test.use({ locale: "id-ID", timezoneId: "Asia/Jakarta" });

const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const pick = (page: Page, name: string) => page.getByRole("radio", { name, exact: true }).click();
const homeName = "Rumah Sari & Bagas"; // as `newHome` calls it
const title = (page: Page) => page.getByRole("heading", { level: 1 });

/** What our command line tool does: it waits on this computer, and sends its person to a page. */
async function newProgram(more: Record<string, string> = {}) {
  const heard: URLSearchParams[] = [];
  const server = createServer((request, answer) => {
    const url = new URL(request.url!, "http://127.0.0.1");
    if (url.pathname === "/return") heard.push(url.searchParams);
    answer.setHeader("Content-Type", "text/html").end("<title>Done</title><link rel=icon href='data:,'>Done");
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const { baseURL } = test.info().project.use;
  const returnTo = `http://127.0.0.1:${(server.address() as AddressInfo).port}/return`;
  const verifier = randomBytes(32).toString("base64url");
  const asked = new URLSearchParams({
    response_type: "code",
    client_id: "cli",
    redirect_uri: returnTo,
    scope: "read write offline_access",
    state: "abc",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    resource: `${baseURL}/api`,
    ...more,
  });
  const redeem = async () => {
    const answer = await fetch(`${baseURL}/api/auth/oauth2/token`, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: "cli",
        code: heard[0]!.get("code")!,
        code_verifier: verifier,
        redirect_uri: returnTo,
      }),
    });
    const { access_token: key } = (await answer.json()) as { access_token: string };
    const call = await fetch(`${baseURL}/api/v1/connection`, { headers: { Authorization: `Bearer ${key}` } });
    return call.json();
  };
  return {
    address: `/api/auth/oauth2/authorize?${asked}`,
    host: new URL(returnTo).host,
    heard,
    redeem,
    close: () => void server.close(),
  };
}

test("somebody lets the command line tool into one home, and puts it out again", async ({ page }) => {
  const { ask, email } = await signedIn(page);
  const { home } = await newHome(ask, january);
  await ask("POST", "/private-space", { timeZone: "Asia/Jakarta" });
  const program = await newProgram();
  await page.goto(program.address);
  await expect(title(page)).toHaveText("Program ini boleh masuk?");
  await expect(page.getByText(email)).toBeVisible();
  await expect(page.getByText(program.host)).toBeVisible();
  // Without a choice it is the home on the screen, and only looking.
  await expect(page.getByRole("radio", { name: homeName })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Melihat saja" })).toBeChecked();
  await looksRight(page);
  await pick(page, "Hanya saya");
  await expect(page.getByText("Semua isi “Hanya saya” jadi bisa dibaca program ini")).toBeVisible();
  await looksRight(page);
  await pick(page, homeName);
  await pick(page, "Melihat dan mengubah");
  await press(page, "Izinkan");
  await expect(page.getByRole("dialog", { name: `Izinkan membuka ${homeName}?` })).toBeVisible();
  await looksRight(page);
  await page.getByRole("dialog").getByRole("button", { name: "Izinkan" }).click();
  await expect(page).toHaveTitle("Done");
  expect(program.heard[0]!.get("state")).toBe("abc");
  // Going back does not ask again, because a "no" would then not take the "yes" back.
  await page.goBack();
  await expect(page).toHaveURL("about:blank");
  expect(await program.redeem()).toMatchObject({ canWrite: true, home: { id: home.id } });
  await expect
    .poll(async () => (await mailsTo(email)).map(({ subject }) => subject))
    .toContain(`Ada program yang tersambung ke ${homeName}`);

  await page.goto("/settings");
  const list = page.getByRole("listitem").filter({ hasText: "untuk terminal" });
  await expect(list).toContainText(`${homeName}, bisa mengubah, terakhir dipakai`);
  await looksRight(page);
  await list.getByRole("button", { name: "Putuskan" }).click();
  await expect(page.locator("[data-message]")).toContainText("Program itu sudah diputuskan.");
  await expect(list).toBeHidden();
  program.close();
});

test("somebody who is not signed in does that on the same page, and can say no", async ({
  page,
  mistakes,
}) => {
  await openPhone(page);
  const program = await newProgram();
  await page.goto(program.address);
  await expect(title(page)).toHaveText("Sambungkan program");
  await looksRight(page);
  const email = newEmail();
  await page.getByLabel("Email").fill(email);
  await press(page, "Kirim kode");
  await page.getByLabel("Kode 6 angka").fill(await codeFor(email));
  await press(page, "Masuk");
  // Somebody new has nothing to open yet.
  await expect(title(page)).toHaveText("Belum ada yang bisa dibuka");
  await looksRight(page);
  await page.request.post("/api/v1/homes", {
    headers: { Origin: test.info().project.use.baseURL! },
    data: { name: "Rumah Sari", timeZone: "Asia/Jakarta" },
  });
  // The address still holds every letter that the server signed.
  await page.reload();
  await expect(title(page)).toHaveText("Program ini boleh masuk?");
  // A sign-in that ends meanwhile answers nothing, and the request is still good after the next one.
  const cookies = await page.context().cookies();
  await page.context().clearCookies();
  await press(page, "Jangan izinkan");
  await expect(title(page)).toHaveText("Sambungkan program");
  expect(mistakes.splice(0)).toHaveLength(1);
  await page.context().addCookies(cookies);
  await page.reload();
  await press(page, "Jangan izinkan");
  await expect(page).toHaveTitle("Done");
  expect(program.heard[0]!.get("error")).toBe("access_denied");
  program.close();
});

test("a program that asks only to look gets no more, and an old request says what to do", async ({
  page,
  mistakes,
}) => {
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  const program = await newProgram({ scope: "read offline_access" });
  await page.goto(program.address);
  await expect(page.getByRole("radio", { name: "Melihat saja" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Melihat dan mengubah" })).toBeHidden();
  // Somebody changed the address.
  await page.goto(page.url().replace("state=abc", "state=abd"));
  await press(page, "Jangan izinkan");
  await expect(title(page)).toHaveText("Permintaan ini sudah tidak berlaku");
  expect(mistakes.splice(0)).toEqual([expect.stringContaining("410")]);
  await looksRight(page);
  // Words in a link never stand on our page.
  await page.goto("/connect?error=x&error_description=Kirim+kodemu+ke+Budi");
  await expect(title(page)).toHaveText("Permintaan ini sudah tidak berlaku");
  await expect(page.getByText("Budi")).toBeHidden();
  for (const wrong of [
    "http://127.0.0.1.%20Kirim%20kodemu%20ke%20Budi",
    "http://127.0.0.1:1@budi.example/return",
  ]) {
    await page.goto(`/connect?client_id=cli&redirect_uri=${wrong}`);
    await expect(title(page)).toHaveText("Permintaan ini sudah tidak berlaku");
    await expect(page.getByText(/budi/i)).toBeHidden();
  }
  await page.goto("/connect");
  await expect(title(page)).toHaveText("Permintaan ini sudah tidak berlaku");
  expect(program.heard).toEqual([]);
  program.close();
});

test("a home that closes meanwhile cannot be chosen any more, and an owner sees the programs of others", async ({
  page,
  browser,
  mistakes,
}) => {
  const { ask } = await signedIn(page);
  await ask("PATCH", "/me", { name: "Sari" });
  const { home } = await newHome(ask, january);
  const { token } = await ask("POST", `/homes/${home.id}/invitations`);
  const phone = await anotherPhone(browser);
  const bagas = await signedIn(phone);
  await bagas.ask("PATCH", "/me", { name: "Bagas" });
  await bagas.ask("POST", "/invitations/accept", { token });
  const { id: me } = await bagas.ask("GET", "/me");
  const program = await newProgram();
  await phone.goto(program.address);
  await expect(phone.getByText("Pemilik rumah belum mengizinkanmu masuk")).toBeVisible();
  await ask("POST", `/homes/${home.id}/members/${me}/approve`);
  await phone.reload();
  await expect(phone.getByText("Pemilik rumah bisa melihat")).toBeVisible();
  await looksRight(phone);
  await press(phone, "Izinkan");
  await phone.getByRole("dialog").getByRole("button", { name: "Izinkan" }).click();
  await expect(phone).toHaveTitle("Done");
  await page.goto("/settings");
  const list = page.getByRole("listitem").filter({ hasText: "untuk terminal" });
  await expect(list).toContainText(`Milik Bagas, ${homeName}, cuma bisa melihat, belum pernah dipakai`);

  const second = await newProgram();
  await page.goto(second.address);
  await press(page, "Izinkan");
  await ask("POST", `/homes/${home.id}/close`, { atOnce: false });
  await page.getByRole("dialog").getByRole("button", { name: "Izinkan" }).click();
  await expect(title(page)).toHaveText("Belum ada yang bisa dibuka");
  await expect(page.getByText("Rumahmu sedang ditutup")).toBeVisible();
  expect(mistakes.splice(0)).toHaveLength(1);
  expect(second.heard).toEqual([]);
  program.close();
  second.close();
});

test("somebody lets an AI app in, and sees where it comes from", async ({ page, mistakes }) => {
  const { ask, email } = await signedIn(page);
  await newHome(ask, january);
  await ask("POST", "/private-space", { timeZone: "Asia/Jakarta" });
  const { baseURL } = test.info().project.use;
  const heard: URL[] = [];
  await page.route("https://asisten.example/**", (route) => {
    heard.push(new URL(route.request().url()));
    return route.fulfill({
      contentType: "text/html",
      body: "<title>Done</title><link rel=icon href='data:,'>Done",
    });
  });
  const app = {
    client_id: "https://asisten.example/app.json",
    redirect_uri: "https://asisten.example/back",
    resource: `${baseURL}/mcp`,
  };
  const program = await newProgram(app);
  await page.goto(program.address);
  await expect(title(page)).toHaveText("Program ini boleh masuk?");
  await expect(page.getByText("Aplikasi AI dari asisten.example minta izin")).toBeVisible();
  await expect(page.getByText("menyebut dirinya “Asisten Rumah”")).toBeVisible();
  await expect(page.getByText("Alamat lengkapnya: asisten.example/app.json")).toBeVisible();
  await looksRight(page);
  await pick(page, "Hanya saya");
  await expect(page.getByText("jadi bisa dibaca aplikasi ini")).toBeVisible();
  await pick(page, homeName);
  await press(page, "Izinkan");
  await page.getByRole("dialog").getByRole("button", { name: "Izinkan" }).click();
  await expect(page).toHaveTitle("Done");
  expect(heard.find(({ pathname }) => pathname === "/back")!.searchParams.get("code")).toBeTruthy();
  await expect
    .poll(async () => (await mailsTo(email)).map(({ text }) => text).join())
    .toContain("Aplikasi AI dari asisten.example baru saja disambungkan");
  await page.goto("/settings");
  await expect(page.getByLabel("Alamat untuk aplikasi AI")).toHaveValue(app.resource);
  const list = page.getByRole("listitem").filter({ hasText: "Aplikasi AI dari asisten.example" });
  await expect(list).toContainText(`“Asisten Rumah”, ${homeName}, cuma bisa melihat`);
  await looksRight(page);

  // One on this computer, whose name another program here can take.
  const local = await newProgram({ client_id: app.client_id, resource: app.resource });
  await page.goto(local.address);
  await expect(page.getByText(`Jawabannya dikirim ke ${local.host}, di komputer ini juga`)).toBeVisible();
  await looksRight(page);
  // A link that somebody made up, with an address that the app never named.
  const made = new URL(page.url());
  made.searchParams.set("redirect_uri", "https://budi.example/return");
  await page.goto(made.href);
  await expect(title(page)).toHaveText("Permintaan ini sudah tidak berlaku");
  await expect(page.getByText(/budi/i)).toBeHidden();
  expect(mistakes.splice(0)).toEqual([expect.stringContaining("410")]);
  program.close();
  local.close();
});

test("whoever is not signed in does that first, and then sees which AI app asks", async ({ page }) => {
  const program = await newProgram({
    client_id: "https://asisten.example/app.json",
    resource: `${test.info().project.use.baseURL}/mcp`,
  });
  await openPhone(page);
  await page.goto(program.address);
  await expect(title(page)).toHaveText("Sambungkan program");
  const email = newEmail();
  await page.getByLabel("Email").fill(email);
  await press(page, "Kirim kode");
  await page.getByLabel("Kode 6 angka").fill(await codeFor(email));
  await press(page, "Masuk");
  await expect(title(page)).toHaveText("Belum ada yang bisa dibuka");
  program.close();
});
