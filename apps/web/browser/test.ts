import type { Locale } from "@app/contract";
import type { Browser } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test as base } from "@playwright/test";

export { expect, type Page };

// Every test fails on a mistake in the page and on anything that the security policy forbids.
export const test = base.extend<{ noMistakes: void; mistakes: string[] }>({
  // oxlint-disable-next-line no-empty-pattern -- Playwright reads the names from this pattern
  mistakes: async ({}, use) => use([]),
  noMistakes: [
    async ({ page, mistakes }, use) => {
      // What the browser notes about a refused request holds neither what was sent nor the reason. Everybody can
      // read it in CI, so these tests only ever run against made-up people.
      const refused: Promise<string>[] = [];
      page.on("response", (answer) => {
        if (answer.status() < 400 || !answer.url().includes("/api/v1/")) return;
        const request = answer.request();
        const asked = `${request.method()} ${answer.url()} sent ${request.postData() ?? "nothing"}`;
        const said = answer.text().catch(() => "nothing that can still be read");
        refused.push(said.then((text) => `${asked} and got ${text}`));
      });
      page.on("pageerror", (error) => mistakes.push(error.message));
      page.on("console", (message) => {
        if (message.type() !== "error") return;
        // For a stranger the browser notes that the server does not know them. That is no mistake.
        const isStranger =
          /401/.test(message.text()) && /\/api\/v1\/(me|homes)$/.test(message.location().url);
        if (!isStranger) mistakes.push(message.text());
      });
      await page.addInitScript(() =>
        addEventListener("securitypolicyviolation", (event) =>
          console.error(`policy: ${event.violatedDirective} ${event.blockedURI}`),
        ),
      );
      await use();
      const story = mistakes.length > 0 ? await Promise.all(refused) : [];
      expect(mistakes, ["mistakes in the page", ...story].join("\n")).toEqual([]);
    },
    { auto: true },
  ],
});

export const looksRight = async (page: Page) => {
  // The menu can stand there before the page itself has loaded.
  await expect(page.locator("h1").first()).toBeAttached();
  // Something that is still fading in has pale colors for a moment.
  await page.evaluate(async () => {
    let isMoving = true;
    while (isMoving) {
      // It starts only with the next picture.
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
      isMoving = document
        .getAnimations()
        .some((one) => one.playState === "running" && one.effect?.getComputedTiming().endTime !== Infinity);
    }
  });
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();
  expect(violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    "fits the width",
  ).toBe(true);
};

const api = "http://127.0.0.1:3100";
// The same moment as in apps/server/test/serve.ts.
export const now = new Date("2027-01-13T03:00:00Z");

/** A phone with the clock of the server, and a network of its own, because codes are limited for each. */
export async function openPhone(page: Page) {
  await page.clock.setFixedTime(now);
  const network = Array.from({ length: 3 }, () => Math.floor(Math.random() * 250)).join(".");
  await page.context().setExtraHTTPHeaders({ "X-Real-IP": `10.${network}` });
}

/** A second person, on a phone of their own. */
export async function anotherPhone(browser: Browser) {
  const { baseURL } = test.info().project.use;
  const context = await browser.newContext({
    baseURL: baseURL!,
    locale: "id-ID",
    timezoneId: "Asia/Jakarta",
    viewport: { width: 390, height: 844 },
  });
  return context.newPage();
}

let people = 0;
export const newEmail = () => `sari-${process.pid}-${Date.now()}-${people++}@example.com`;

export async function mailsTo(email: string): Promise<{ subject: string; text: string }[]> {
  return (await fetch(`${api}/test/mails?to=${encodeURIComponent(email)}`)).json();
}

/** Only these have the code in front. A reminder can come in between, with a link that holds six digits too. */
const codesTo = async (email: string) =>
  (await mailsTo(email)).flatMap(({ subject }) => /^\d{6}/.exec(subject) ?? []);

/** The newest code. `nth` is for a person who had one before, so that the old one does not count. */
export async function codeFor(email: string, nth = 1): Promise<string> {
  let codes: string[] = [];
  await expect.poll(async () => (codes = await codesTo(email)).length).toBeGreaterThanOrEqual(nth);
  return codes.at(-1)!;
}

/** What the worker does every half minute. */
export async function runWorker() {
  expect((await fetch(`${api}/test/worker`, { method: "POST" })).status).toBe(204);
}

type Said = { body: { text: string; reply_markup: { inline_keyboard: { callback_data: string }[][] } } };
/** Somebody types or presses something in the stand-in for Telegram, and reads what the bot says. */
export async function inTelegram(chat: number, what: { text?: string; press?: string } = {}) {
  const answer = await fetch(`${api}/test/telegram`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat, ...what }),
  });
  return ((await answer.json()) as Said[]).at(-1)?.body;
}

/** Nobody of this home opens the app for so many days. */
export async function awayFor(days: number, home: string) {
  const answer = await fetch(`${api}/test/away?home=${home}&days=${days}`, { method: "POST" });
  expect(answer.status).toBe(204);
}

/** Signs in without the page, because only one test is about that. */
export async function signedIn(
  page: Page,
  { locale = "id", email = newEmail() }: { locale?: Locale; email?: string } = {},
) {
  await openPhone(page);
  const { baseURL } = test.info().project.use;
  const ask = async (method: string, path: string, data?: unknown) => {
    const answer = await page.request.fetch(`/api/v1${path}`, {
      method,
      headers: { Origin: baseURL! },
      ...(data === undefined ? {} : { data }),
    });
    if (!answer.ok()) throw new Error(`${method} ${path}: ${await answer.text()}`);
    return answer.status() === 204 ? null : answer.json();
  };
  // The email goes out after the answer, so the code of an earlier phone can still be the newest one.
  const before = (await codesTo(email)).length;
  await ask("POST", "/sign-in/code", { email, locale });
  await ask("POST", "/sign-in", { code: await codeFor(email, before + 1) });
  await ask("PATCH", "/me", { locale });
  return { email, ask };
}
export type Ask = Awaited<ReturnType<typeof signedIn>>["ask"];

type Bill = { name: string; template?: string; kind?: string; day: string; amount?: number; unit?: string };

/** A home with bills, as a family has it in January. */
export async function newHome(ask: Ask, bills: Bill[]) {
  const home = await ask("POST", "/homes", { name: "Rumah Sari & Bagas", timeZone: "Asia/Jakarta" });
  const things: { id: string }[] = [];
  for (const { name, template = null, kind = "utility", day, amount = null, unit = "month" } of bills)
    things.push(
      await ask("POST", `/homes/${home.id}/things`, {
        clientId: crypto.randomUUID(),
        kind,
        template,
        name,
        schedules: [
          {
            clientId: crypto.randomUUID(),
            template,
            title: unit === "year" ? "Tagihan tahunan" : "Tagihan bulanan",
            rule: { mode: "fixed", anchorDate: day, everyN: 1, everyUnit: unit },
            expectedIdr: amount,
          },
        ],
      }),
    );
  return { home: home as { id: string }, things };
}

export const january: Bill[] = [
  { name: "Air", template: "water", day: "2027-01-10", amount: 128_500 },
  { name: "Listrik", template: "electricity", day: "2027-01-20", amount: 486_000 },
  { name: "Internet", template: "internet", day: "2027-02-05", amount: 385_000 },
  { name: "IPL", template: "ipl", kind: "home", day: "2027-01-28", amount: 350_000 },
  { name: "Sampah", day: "2027-01-25" },
  { name: "Pajak rumah", template: "property-tax", kind: "home", day: "2027-09-30", unit: "year" },
];
