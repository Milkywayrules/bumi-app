import { createECDH } from "node:crypto";
import { brand } from "@app/contract";
import {
  type Ask,
  expect,
  january,
  looksRight,
  newHome,
  type Page,
  runWorker,
  signedIn,
  test,
} from "./test.ts";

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
    Object.defineProperty(Notification, "permission", { configurable: true, get: () => permission });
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
    ServiceWorkerRegistration.prototype.getNotifications = async () => [
      { close: () => localStorage.setItem("test-closed", "1") } as unknown as Notification,
    ];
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
  await expect(page.getByText(/^Menyala\. Kalau .* tidak dibuka di sini selama 30 hari/)).toBeVisible();
  await looksRight(page);
  await page.getByRole("button", { name: "Coba kirim" }).click();
  await expect(page.getByText(/^Sudah kami kirim\./)).toBeVisible();
  await runWorker();

  const channels = () => pushOf(ask);
  const [before] = await channels();
  // The browser gets another address, and tells us at the next visit.
  await changeAddress(page);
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
  // They answered, so the page with the reminders does not ask either.
  await page.goto("/reminders");
  await expect(page.getByRole("link", { name: /Listrik/ })).toBeVisible();
  await expect(offer).toHaveCount(0);
});

const pushOf = async (ask: Ask) =>
  (await ask("GET", "/channels")).items.filter(({ kind }: { kind: string }) => kind === "push");
const addressHere = (page: Page) => page.evaluate(() => localStorage.getItem("test-address"));
const changeAddress = (page: Page) =>
  page.evaluate(() =>
    localStorage.setItem("test-address", `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`),
  );
const turnOn = async (page: Page) => {
  await page.goto("/settings");
  await page.getByRole("button", { name: "Nyalakan" }).click();
  await expect(page.getByText("Pengingat di perangkat ini sudah menyala.")).toBeVisible();
};

test("turning it off wins over the page that turns it on again by itself", async ({ page }) => {
  await withPush(page);
  const { ask } = await signedIn(page);
  await turnOn(page);
  // The address changed, so the next visit wants to save the new one. The network is slow just then.
  await changeAddress(page);
  const asked = Promise.withResolvers<void>();
  const goOn = Promise.withResolvers<void>();
  await page.route("**/api/v1/channels", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    asked.resolve();
    await goOn.promise;
    return route.continue();
  });
  await page.reload();
  await asked.promise;
  await page.getByRole("button", { name: "Matikan" }).click();
  await expect(page.getByText("Pengingat di perangkat ini sudah dimatikan.")).toBeVisible();
  goOn.resolve();
  await page.waitForResponse((answer) => answer.url().endsWith("/disconnect"));
  expect(await pushOf(ask)).toEqual([]);
  await expect.poll(() => addressHere(page)).toBeNull();
});

test("after a session that ended, only the same person gets the reminders back", async ({ page }) => {
  await withPush(page);
  const { ask, email } = await signedIn(page);
  await turnOn(page);
  const signOutFromAfar = async () => {
    const mine = (await ask("GET", "/devices")).items.find((one: { isThis: boolean }) => one.isThis);
    await ask("POST", `/devices/${mine.id}/off`);
  };
  await signOutFromAfar();
  const same = await signedIn(page, { email });
  await page.goto("/settings");
  await expect(page.getByRole("button", { name: "Matikan" })).toBeVisible();
  expect(await pushOf(same.ask)).toHaveLength(1);
  await signOutFromAfar();

  // Somebody else signs in on this phone, and the last reminders go away.
  const other = await signedIn(page);
  await page.goto("/settings");
  await expect(page.getByRole("button", { name: "Nyalakan" })).toBeVisible();
  await expect.poll(() => addressHere(page)).toBeNull();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("test-closed"))).toBe("1");
  expect(await pushOf(other.ask)).toEqual([]);
  await signedIn(page, { email });
  await page.goto("/settings");
  await expect(page.getByRole("button", { name: "Nyalakan" })).toBeVisible();
});

test("reminders that go to a browser of somebody else come back or end", async ({ page }) => {
  await withPush(page);
  const { ask } = await signedIn(page);
  const steal = async () => {
    const key = createECDH("prime256v1").generateKeys("base64url");
    const address = `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`;
    return (await ask("POST", "/channels", { address, key, secret: "A".repeat(22) })).id as string;
  };
  await steal();
  await page.goto("/settings");
  await expect.poll(async () => (await pushOf(ask)).length).toBe(0);
  await expect(page.getByRole("button", { name: "Nyalakan" })).toBeVisible();

  await turnOn(page);
  const theirs = await steal();
  await page.reload();
  await expect.poll(async () => (await pushOf(ask))[0]?.id).not.toBe(theirs);
  expect(await pushOf(ask)).toHaveLength(1);
});

test("an address that is not ours ends when our own cannot be saved", async ({ page, mistakes }) => {
  await withPush(page);
  const { ask } = await signedIn(page);
  await turnOn(page);
  await page.evaluate(() => localStorage.setItem("test-address", "https://push.example/unknown"));
  await page.reload();
  await expect(page.getByRole("button", { name: "Nyalakan" })).toBeVisible();
  await expect.poll(async () => (await pushOf(ask)).length).toBe(0);
  // The same company is refused after a press too, in words that help.
  await page.getByRole("button", { name: "Nyalakan" }).click();
  await expect(page.getByText(/^Browser ini belum bisa menerima pengingat/)).toBeVisible();
  const missed = expect.stringContaining("Failed to load resource");
  expect(mistakes.splice(0)).toEqual([missed, missed]);
});

test("a press wins over the page that turns it on at the same moment", async ({ page }) => {
  await withPush(page);
  const { ask } = await signedIn(page);
  await turnOn(page);
  await changeAddress(page);
  const [{ id }] = await pushOf(ask);
  await ask("POST", `/channels/${id}/disconnect`);
  const steps = [0, 1].map(() => ({
    seen: Promise.withResolvers<void>(),
    goOn: Promise.withResolvers<void>(),
  }));
  let nr = 0;
  await page.route("**/api/v1/channels", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const step = steps[nr++]!;
    const response = await route.fetch();
    step.seen.resolve();
    await step.goOn.promise;
    return route.fulfill({ response });
  });
  await page.goto("/settings");
  await steps[0]!.seen.promise;
  await page.getByRole("button", { name: "Nyalakan" }).click();
  await steps[1]!.seen.promise;
  const answered = page.waitForResponse((answer) => answer.request().method() === "POST");
  steps[0]!.goOn.resolve();
  await answered;
  steps[1]!.goOn.resolve();
  await expect(page.getByText("Pengingat di perangkat ini sudah menyala.")).toBeVisible();
  expect(await pushOf(ask)).toHaveLength(1);
});

test("taking back the permission ends the messages", async ({ page }) => {
  await withPush(page);
  const { ask } = await signedIn(page);
  await turnOn(page);
  await page.evaluate(() => localStorage.setItem("test-permission", "default"));
  await page.reload();
  await expect(page.getByRole("button", { name: "Nyalakan" })).toBeVisible();
  expect(await pushOf(ask)).toEqual([]);
});

test("saying no to the browser says what to do", async ({ page }) => {
  await withPush(page);
  await page.addInitScript(() => {
    let permission = "default";
    Object.defineProperty(Notification, "permission", { get: () => permission });
    Notification.requestPermission = async () => (permission = "denied") as "denied";
  });
  const { ask } = await signedIn(page);
  await newHome(ask, january);
  await runWorker();
  await page.goto("/reminders");
  await page.getByRole("button", { name: "Nyalakan" }).click();
  await expect(page.getByText(/^Browser ini memblokir pemberitahuan/)).toBeVisible();
});

test("a browser that the company forgot gets a new address", async ({ page }) => {
  await withPush(page);
  const { ask } = await signedIn(page);
  await turnOn(page);
  const before = await addressHere(page);
  await page.route("**/api/v1/channels", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const answer = await route.fetch();
    const { items, ...rest } = await answer.json();
    for (const one of items) if (one.isThis) one.status = "broken";
    await route.fulfill({ response: answer, json: { ...rest, items } });
  });
  await page.reload();
  await expect.poll(() => addressHere(page)).not.toBe(before);
  await page.unrouteAll({ behavior: "wait" });
  await expect.poll(async () => (await pushOf(ask)).length).toBe(1);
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

type Shown = { title: string; body?: string; data?: string; icon?: string; tag?: string };
declare const self: EventTarget & {
  isOpen?: boolean;
  work?: Promise<unknown>;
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
  const notification = {
    title: "Listrik jatuh tempo besok",
    body: "",
    navigate: `${origin}/reminders`,
    tag: "one",
  };
  await inside.send("ServiceWorker.deliverPushMessage", {
    origin,
    registrationId: await found,
    data: JSON.stringify({ web_push: 8030, notification }),
  });
  const { title, navigate: data, tag } = notification;
  await expect.poll(() => worker.evaluate(() => self.shown)).toMatchObject([{ title, body: "", data, tag }]);

  // A press goes to the page that is open already, or opens one.
  const press = () =>
    worker.evaluate(async (address) => {
      const did: string[] = [];
      const pages = [
        { url: `${new URL(address).origin}/settings`, focus: () => did.push("wrong page") },
        ...(self.isOpen ? [{ url: address, focus: () => did.push("focus") }] : []),
      ];
      Object.defineProperty(self, "clients", {
        configurable: true,
        value: { matchAll: async () => pages, openWindow: (url: string) => did.push(`open ${url}`) },
      });
      const event = Object.assign(new Event("notificationclick"), {
        notification: { data: address, close: () => did.push("close") },
        waitUntil: (work: Promise<unknown>) => (self.work = work),
      });
      self.dispatchEvent(event);
      await self.work;
      return did;
    }, data);
  expect(await press()).toEqual(["close", `open ${data}`]);
  await worker.evaluate(() => void (self.isOpen = true));
  expect(await press()).toEqual(["close", "focus"]);
});
