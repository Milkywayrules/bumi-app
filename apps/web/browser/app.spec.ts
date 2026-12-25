import { gzipSync } from "node:zlib";
import { expect, looksRight, type Page, test } from "./test.ts";

for (const [locale, title, missing] of [
  ["id", "Tagihan rumah, tercatat rapi", "Halaman ini tidak ada"],
  ["en", "Keep track of your bills at home", "This page does not exist"],
] as const) {
  test.describe(`in ${locale}`, () => {
    test.use({ locale: `${locale}-ID` });

    test("the start page opens", async ({ page }, { project }) => {
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
      await expect(page).toHaveTitle(new RegExp(`^${title} · `));
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await looksRight(page);
      await page.screenshot({ path: `test-results/start-${locale}-${project.name}.png` });
    });

    test("an unknown page says so, and the way back moves the focus to the heading", async ({ page }) => {
      await page.goto("/nothing/here");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(missing);
      await looksRight(page);
      await page.getByRole("main").getByRole("link").press("Enter");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
      await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    });
  });
}

test.describe("the link that ends the emails", () => {
  test.use({ locale: "id-ID" });

  test("asks first, and says when it worked", async ({ page }) => {
    const asked: string[] = [];
    await page.route("**/api/v1/mail/unsubscribe*", (route) => {
      asked.push(`${route.request().method()} ${new URL(route.request().url()).search}`);
      return route.fulfill({ status: 204 });
    });
    await page.goto("/stop-email#a.b.c-_");
    const button = page.getByRole("button", { name: "Matikan" });
    await expect(button).toBeVisible();
    await looksRight(page);
    expect(asked).toEqual([]);
    await button.click();
    await expect(page.getByRole("status")).toContainText("Sudah dimatikan");
    await expect(button).toHaveCount(0);
    expect(asked).toEqual(["POST ?token=a.b.c-_"]);
    await looksRight(page);
  });

  test("says when it did not work, and lets the person try again", async ({ page, mistakes }) => {
    await page.route("**/api/v1/mail/unsubscribe*", (route) => route.fulfill({ status: 500 }), { times: 1 });
    await page.route("**/api/v1/mail/unsubscribe*", (route) => route.fulfill({ status: 410 }), { times: 1 });
    await page.goto("/stop-email#x");
    const button = page.getByRole("button", { name: "Matikan" });
    await button.click();
    await expect(page.getByRole("status")).toContainText("Link ini tidak lengkap");
    await page.goto("/");
    await page.goto("/stop-email#x");
    await button.click();
    await expect(page.getByRole("status")).toContainText("Belum berhasil");
    await expect(button).toBeEnabled();
    expect(mistakes.splice(0)).toHaveLength(2);

    await page.goto("/");
    await page.goto("/stop-email");
    await expect(page.getByRole("status")).toContainText("Link ini tidak lengkap");
  });
});

const ring = (page: Page) =>
  page.evaluate(() => {
    const control = document.activeElement!.closest("label") ?? document.activeElement!;
    const { outlineStyle, outlineWidth } = getComputedStyle(control);
    return `${outlineStyle} ${outlineWidth}`;
  });

test.describe("with the keyboard only", () => {
  test.use({ locale: "id-ID" });

  test("skip to the content, change the language, and the choice stays", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Langsung ke isi" })).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("main")).toBeFocused();

    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("banner").getByRole("link")).toBeFocused();
    expect(await ring(page)).toBe("solid 3px");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("radio", { name: "Indonesia" })).toBeFocused();
    expect(await ring(page)).toBe("solid 3px");

    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Keep track of your bills at home");
    await expect(page.getByRole("radio", { name: "English" })).toBeFocused();
    await looksRight(page);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });
});

test.describe("when the connection drops", () => {
  test.use({ locale: "en-US" });

  test("the page opens in Indonesian, and English works with the next click", async ({ page, mistakes }) => {
    await page.route("**/en-*.js", (route) => route.abort(), { times: 1 });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tagihan rumah, tercatat rapi");
    expect(await page.evaluate(() => localStorage.length), "nobody chose anything yet").toBe(0);
    await page.getByText("English").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Keep track of your bills at home");
    expect(mistakes.splice(0)).toEqual([expect.stringContaining("Failed to load resource")]);
  });
});

test("the first page stays within its budget of script", async ({ page }) => {
  const scripts: Promise<Buffer>[] = [];
  page.on("response", (answer) => {
    if (answer.request().resourceType() === "script") scripts.push(answer.body());
  });
  await page.goto("/", { waitUntil: "networkidle" });
  const bytes = (await Promise.all(scripts)).reduce((sum, script) => sum + gzipSync(script).length, 0);
  test.info().annotations.push({ type: "script", description: `${Math.round(bytes / 1000)} kB` });
  expect(bytes).toBeGreaterThan(10_000);
  expect(bytes, "compressed bytes, see docs/plan/README.md").toBeLessThan(170_000);
});

test.describe("with a browser in another language", () => {
  test.use({ locale: "nl-NL" });

  test("the page opens in Indonesian", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", "id");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tagihan rumah, tercatat rapi");
  });
});

test.describe("when even the first language does not arrive", () => {
  test.use({ locale: "id-ID" });

  test.setTimeout(45_000);
  for (const [failures, how] of [
    [1, "asks for it again"],
    [2, "starts again after the second time"],
  ] as const)
    test(`the page ${how}`, async ({ page, mistakes }) => {
      let tries = 0;
      await page.route("**/id-*.js", (route) => (++tries <= failures ? route.abort() : route.continue()));
      await page.goto("/");
      const title = page.getByRole("heading", { level: 1 });
      await expect(title).toHaveText("Tagihan rumah, tercatat rapi", { timeout: 20_000 });
      expect(tries).toBe(failures + 1);
      const missed = expect.stringContaining("Failed to load resource");
      expect(mistakes.splice(0)).toEqual(Array(failures).fill(missed));
    });
});

test.describe("while the other language loads", () => {
  test.use({ locale: "id-ID" });

  test("a second thought brings the first language back", async ({ page }) => {
    const connection = Promise.withResolvers<void>();
    await page.route("**/en-*.js", async (route) => {
      await connection.promise;
      await route.continue();
    });
    await page.goto("/");
    await page.getByText("English").click();
    await expect(page.getByRole("radio", { name: "English" })).toBeChecked();
    await page.getByText("Indonesia", { exact: true }).click();
    const loaded = page.waitForResponse("**/en-*.js");
    connection.resolve();
    await (await loaded).finished();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tagihan rumah, tercatat rapi");
    await expect(page.getByRole("radio", { name: "Indonesia" })).toBeChecked();
    expect(await page.evaluate(() => localStorage.getItem("language"))).toBe("id");
  });
});

// Written out again, so that a change in headers.ts does not pass by itself.
test("the browser lets in only what comes from us", async ({ request }) => {
  const headers = (await request.get("/")).headers();
  expect(headers["content-security-policy"]?.split("; ").toSorted()).toEqual([
    "base-uri 'none'",
    "connect-src 'self'",
    "default-src 'none'",
    "font-src 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "img-src 'self'",
    "manifest-src 'self'",
    "require-trusted-types-for 'script'",
    "script-src 'self'",
    "style-src 'self'",
    "worker-src 'self'",
  ]);
  expect(headers["strict-transport-security"]).toBe("max-age=31536000");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("no-referrer");
});
