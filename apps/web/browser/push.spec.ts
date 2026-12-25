import { brand } from "@app/contract";
import { expect, january, looksRight, newHome, type Page, runWorker, signedIn, test } from "./test.ts";

test.use({ locale: "id-ID", timezoneId: "Asia/Jakarta" });

/** A browser in a test reaches no company and allows no notifications, so this stands in for both. */
async function withPush(page: Page) {
  await page.addInitScript(() => {
    let permission = "default";
    try {
      permission = localStorage.getItem("test-permission") ?? permission;
    } catch {
      // The empty page before the first one has no storage.
    }
    Object.defineProperty(Notification, "permission", { get: () => permission });
    Notification.requestPermission = async () => {
      permission = "granted";
      localStorage.setItem("test-permission", permission);
      return "granted";
    };
    const place = "test-address";
    const make = async (endpoint: string) => {
      const curve = { name: "ECDH", namedCurve: "P-256" };
      const { publicKey } = await crypto.subtle.generateKey(curve, true, ["deriveBits"]);
      const whole = new Uint8Array(await crypto.subtle.exportKey("raw", publicKey));
      const how = { alphabet: "base64url", omitPadding: true } as const;
      const keys = {
        p256dh: whole.toBase64(how),
        auth: crypto.getRandomValues(new Uint8Array(16)).toBase64(how),
      };
      return {
        endpoint,
        toJSON: () => ({ endpoint, keys }),
        unsubscribe: async () => {
          localStorage.removeItem(place);
          return true;
        },
      } as unknown as PushSubscription;
    };
    const old = async () => {
      const address = localStorage.getItem(place);
      return address ? make(address) : null;
    };
    PushManager.prototype.getSubscription = old;
    PushManager.prototype.subscribe = async () => {
      const address =
        localStorage.getItem(place) ?? `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`;
      localStorage.setItem(place, address);
      return make(address);
    };
  });
}

test("somebody turns on reminders in this browser, tries one, and turns them off", async ({ page }) => {
  await withPush(page);
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  await page.goto("/reminders");
  const offer = page.getByRole("heading", { name: "Mau diingatkan di layar juga?" });
  await expect(page.getByText(/^Belum ada\./)).toBeVisible();
  await expect(offer).toHaveCount(0);

  await runWorker();
  await page.reload();
  await expect(offer).toBeVisible();
  await looksRight(page);
  await page.getByRole("button", { name: "Nyalakan" }).click();
  await expect(page.getByText("Pengingat di perangkat ini sudah menyala.")).toBeVisible();
  await expect(offer).toHaveCount(0);

  await page.goto("/settings");
  await expect(page.getByText("Menyala. Pengingat muncul di layar perangkat ini.")).toBeVisible();
  await looksRight(page);
  await page.getByRole("button", { name: "Coba kirim" }).click();
  await expect(page.getByText(/^Sudah kami kirim\./)).toBeVisible();
  await runWorker();

  const channels = async () =>
    (await ask("GET", "/channels")).items.filter(({ kind }: { kind: string }) => kind === "push");
  const [before] = await channels();
  // The browser gets another address, and tells us at the next visit.
  await page.evaluate(() =>
    localStorage.setItem("test-address", `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`),
  );
  await page.reload();
  await expect.poll(async () => (await channels())[0]?.id).not.toBe(before.id);
  expect(await channels()).toHaveLength(1);

  await page.reload();
  await page.getByRole("button", { name: "Matikan" }).click();
  await expect(page.getByText("Pengingat di perangkat ini sudah dimatikan.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Nyalakan" })).toBeVisible();
  expect(await channels()).toEqual([]);
  await page.reload();
  await expect(page.getByRole("button", { name: "Nyalakan" })).toBeVisible();
  expect(await channels()).toEqual([]);
});

test("somebody who said no is not asked again, and signing out leaves nothing", async ({ page }) => {
  await withPush(page);
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  await runWorker();
  await page.goto("/reminders");
  await page.getByRole("button", { name: "Tidak usah" }).click();
  await page.reload();
  await expect(page.getByRole("link", { name: /Listrik/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Nyalakan" })).toHaveCount(0);

  await page.goto("/settings");
  await page.getByRole("button", { name: "Nyalakan" }).click();
  await expect(page.getByText("Pengingat di perangkat ini sudah menyala.")).toBeVisible();
  await page.getByRole("button", { name: "Keluar", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => [localStorage.getItem("push"), localStorage.getItem("test-address")]))
    .toEqual([null, null]);
});

test("a browser that blocks us says what to do", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Notification, "permission", { get: () => "denied" }));
  await signedIn(page);
  await page.goto("/settings");
  await expect(page.getByText(/^Browser ini memblokir pemberitahuan/)).toBeVisible();
  await looksRight(page);
});

test("an iPhone first needs the app on its Home Screen", async ({ page }) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "PushManager");
    Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1)" });
  });
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  await runWorker();
  await page.goto("/reminders");
  await expect(page.getByText(/ketuk Bagikan, lalu Tambah ke Layar Utama/)).toBeVisible();
  await looksRight(page);
  await page.getByRole("button", { name: "Mengerti" }).click();
  await page.goto("/settings");
  await expect(page.getByText(/ketuk Bagikan, lalu Tambah ke Layar Utama/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Nyalakan" })).toHaveCount(0);

  const manifest = await (await page.request.get("/manifest.json")).json();
  expect(manifest).toMatchObject({ name: brand.name, display: "standalone", start_url: "/" });
  const apple = await page.locator("link[rel=apple-touch-icon]").getAttribute("href");
  for (const src of [apple!, ...manifest.icons.map((one: { src: string }) => one.src)])
    expect((await page.request.get(src)).headers()["content-type"], src).toBe("image/png");
});

type Shown = { title: string; body?: string; data?: string; icon?: string };
declare const self: {
  shown: Shown[];
  registration: { showNotification: (title: string, how: Omit<Shown, "title">) => Promise<void> };
};

test("the script in the background shows a message", async ({ page, context }) => {
  await withPush(page);
  await signedIn(page);
  await page.goto("/settings");
  await page.getByRole("button", { name: "Nyalakan" }).click();
  await expect(page.getByText("Pengingat di perangkat ini sudah menyala.")).toBeVisible();

  const worker = context.serviceWorkers()[0]!;
  await worker.evaluate(() => {
    self.shown = [];
    self.registration.showNotification = async (title, how) => void self.shown.push({ title, ...how });
  });
  const inside = await context.newCDPSession(page);
  const found = new Promise<string>((resolve) =>
    inside.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
      if (registrations[0]) resolve(registrations[0].registrationId);
    }),
  );
  await inside.send("ServiceWorker.enable");
  const { origin } = new URL(page.url());
  const notification = { title: "Listrik jatuh tempo besok", body: "", navigate: `${origin}/reminders` };
  await inside.send("ServiceWorker.deliverPushMessage", {
    origin,
    registrationId: await found,
    data: JSON.stringify({ web_push: 8030, notification }),
  });
  const { title, navigate: data } = notification;
  await expect.poll(() => worker.evaluate(() => self.shown)).toMatchObject([{ title, body: "", data }]);
});
