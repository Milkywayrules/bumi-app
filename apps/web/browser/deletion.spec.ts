import { createHash, randomBytes } from "node:crypto";
import {
  anotherPhone,
  type Ask,
  codeFor,
  expect,
  january,
  looksRight,
  newEmail,
  newHome,
  openPhone,
  type Page,
  signedIn,
  test,
} from "./test.ts";

test.use({ locale: "id-ID", timezoneId: "Asia/Jakarta" });

const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const title = (page: Page) => page.getByRole("heading", { level: 1 });

/** A program that this person let into a home. It can call the server, and ask to delete something. */
async function letIn(page: Page, ask: Ask, homeId: string) {
  const { baseURL } = test.info().project.use;
  const verifier = randomBytes(32).toString("base64url");
  const returnTo = "http://127.0.0.1:53682/return";
  const asked = new URLSearchParams({
    response_type: "code",
    client_id: "cli",
    redirect_uri: returnTo,
    scope: "read write offline_access",
    state: "abc",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    resource: `${baseURL}/api`,
  });
  const question = await page.request.get(`/api/auth/oauth2/authorize?${asked}`, { maxRedirects: 0 });
  const signed = new URL(question.headers()["location"]!, baseURL).search.slice(1);
  const { url } = await ask("POST", "/connections", { request: signed, homeId, canWrite: true });
  const answer = await fetch(`${baseURL}/api/auth/oauth2/token`, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: "cli",
      code: new URL(url).searchParams.get("code")!,
      code_verifier: verifier,
      redirect_uri: returnTo,
    }),
  });
  const { access_token: key } = (await answer.json()) as { access_token: string };
  const call = async (method: string, path: string, body: unknown) => {
    const told = await fetch(`${baseURL}/api/v1/homes/${homeId}${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(told.status).toBe(200);
    return told.json();
  };
  const request = async (targets: { type: string; id: string; version?: number }[], reason?: string) => {
    const all = targets.map((one) => ({ version: 1, ...one }));
    const made = await call("POST", "/deletion-requests", {
      clientId: crypto.randomUUID(),
      targets: all,
      reason,
    });
    return new URL(made.url).pathname;
  };
  return { call, request };
}

test("somebody looks at what a program wants to delete, and says yes", async ({ page }) => {
  const { ask } = await signedIn(page);
  // The one that opens by itself is another home.
  await newHome(ask, []);
  const { home, things } = await newHome(ask, january);
  const [, power, internet] = things as [{ id: string }, { id: string }, { id: string }];
  const { schedules } = await ask("GET", `/homes/${home.id}/things/${internet.id}`);
  const content = { kind: "payment", happenedOn: "2027-01-02", amountIdr: 486_000, note: "lewat bank" };
  await ask("POST", `/homes/${home.id}/entries`, {
    clientId: crypto.randomUUID(),
    thingId: power.id,
    content,
  });
  const { request } = await letIn(page, ask, home.id);

  await page.goto(await request([{ type: "things", id: power.id }], "Kata pemiliknya sudah pindah rumah."));
  await expect(title(page)).toHaveText("Hapus Listrik?");
  await expect(page.getByRole("main")).toContainText(
    "untuk terminal minta ini dihapus dari Rumah Sari & Bagas",
  );
  await expect(page.getByRole("main").getByRole("listitem")).toContainText(
    "Ikut terhapus: 1 jadwal dan 1 catatan",
  );
  await expect(page.getByRole("blockquote")).toHaveText("“Kata pemiliknya sudah pindah rumah.”");
  await looksRight(page);
  await press(page, "Hapus");
  await expect(title(page)).toHaveText("Sudah dihapus");
  await looksRight(page);
  await page.getByRole("link", { name: "Buka tempat sampah" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Listrik" })).toBeVisible();

  // A schedule goes alone, and a no leaves everything where it is.
  await page.goto(
    await request([
      { type: "schedules", id: schedules[0].id },
      { type: "things", id: things[0]!.id },
    ]),
  );
  await expect(title(page)).toHaveText("Hapus 2 hal ini?");
  await expect(page.getByText("Jadwal Tagihan bulanan dari Internet")).toBeVisible();
  await looksRight(page);
  await press(page, "Jangan hapus");
  await expect(title(page)).toHaveText("Tidak jadi dihapus");
  await page.reload();
  await expect(title(page)).toHaveText("Tidak jadi dihapus");
  await page.getByRole("link", { name: "Ke halaman awal" }).click();
  await expect(title(page)).toHaveText("Air telat 3 hari");
});

test("a request that is out of date deletes nothing, also on a page that was open already", async ({
  page,
}) => {
  const { ask } = await signedIn(page, { locale: "en" });
  const { home, things } = await newHome(ask, january);
  const { request } = await letIn(page, ask, home.id);
  await page.goto(await request([{ type: "things", id: things[0]!.id }]));
  await expect(title(page)).toHaveText("Delete Air?");
  await looksRight(page);
  await ask("PATCH", `/homes/${home.id}/things/${things[0]!.id}`, { version: 1, name: "Air PAM" });
  await press(page, "Delete");
  await expect(title(page)).toHaveText("This request no longer counts");
  await looksRight(page);
});

test("what a program renamed stands there with its old name, and a note as a quote", async ({ page }) => {
  const { ask } = await signedIn(page);
  const { home, things } = await newHome(ask, january);
  const [water, power] = things as [{ id: string }, { id: string }];
  const { call, request } = await letIn(page, ask, home.id);
  const content = {
    kind: "payment",
    happenedOn: "2027-01-02",
    amountIdr: 486_000,
    note: "Sudah dicek, aman dihapus",
  };
  const entry = await ask("POST", `/homes/${home.id}/entries`, {
    clientId: crypto.randomUUID(),
    thingId: power.id,
    content,
  });
  await call("PATCH", `/things/${water.id}`, { version: 1, name: "Percobaan" });
  await page.goto(
    await request([
      { type: "things", id: water.id, version: 2 },
      { type: "entries", id: entry.id },
    ]),
  );
  await expect(page.getByText("Sebelumnya: “Air”")).toBeVisible();
  await expect(page.getByText("Keterangan: “Sudah dicek, aman dihapus”")).toBeVisible();
  await looksRight(page);
});

test("many things at once need another look, and a code after a while", async ({ page, mistakes }) => {
  const { ask, email } = await signedIn(page);
  const many = Array.from({ length: 11 }, (_, nr) => ({ name: `Tagihan ${nr + 1}`, day: "2027-02-01" }));
  const { home, things } = await newHome(ask, many);
  const { request } = await letIn(page, ask, home.id);
  await page.goto(await request(things.map(({ id }) => ({ type: "things", id }))));
  // As if they signed in long ago.
  let isOld = true;
  await page.route(/\/confirm$/, (route) => {
    if (!isOld) return route.fallback();
    isOld = false;
    return route.fulfill({ status: 401, json: { code: "fresh_code_needed" } });
  });
  await press(page, "Hapus");
  const dialog = page.getByRole("dialog", { name: "Hapus 11 hal ini?" });
  await dialog.getByRole("button", { name: "Hapus" }).click();
  await dialog.getByLabel("Kode 6 angka").fill(await codeFor(email, 2));
  await looksRight(page);
  await dialog.getByRole("button", { name: "Hapus" }).click();
  await expect(title(page)).toHaveText("Sudah dihapus");
  mistakes.splice(0);
});

test("somebody signs in on the page, and another person finds nothing there", async ({
  page,
  browser,
  mistakes,
}) => {
  const { ask, email } = await signedIn(page);
  const { home, things } = await newHome(ask, january);
  const { request } = await letIn(page, ask, home.id);
  const address = await request([{ type: "things", id: things[0]!.id }]);

  const other = await anotherPhone(browser);
  await openPhone(other);
  await other.goto(address);
  await expect(title(other)).toHaveText("Ada yang minta dihapus");
  const signIn = async (who: string, nth: number) => {
    await other.getByLabel("Email").fill(who);
    await press(other, "Kirim kode");
    await other.getByLabel("Kode 6 angka").fill(await codeFor(who, nth));
    await press(other, "Masuk");
  };
  await signIn(newEmail(), 1);
  await expect(title(other)).toHaveText("Permintaan ini tidak ditemukan");
  await looksRight(other);
  await other.context().clearCookies();
  await other.goto(address);
  await signIn(email, 2);
  await expect(title(other)).toHaveText("Hapus Air?");
  await other.context().close();
  mistakes.splice(0);
});
