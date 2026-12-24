import { execFileSync } from "node:child_process";
import { expect, january, looksRight, newHome, runWorker, signedIn, test } from "./test.ts";

test.use({ locale: "id-ID", timezoneId: "Asia/Jakarta" });

test("somebody takes a copy of the home along, and opens it without us", async ({ page, mistakes }) => {
  const { ask } = await signedIn(page);
  await ask("PATCH", "/me", { name: "Sari" });
  await newHome(ask, january);
  await page.goto("/settings");
  const part = page.locator("section").filter({ hasText: "Salinan catatan" });
  await part.getByRole("button", { name: "Siapkan salinan Rumah Sari & Bagas" }).click();
  await expect(part.getByText("Sedang disiapkan")).toBeVisible();
  await expect(part.getByRole("button")).toBeDisabled();
  await looksRight(page);
  // A connection that drops for a moment takes nothing away, and the page finds out by itself.
  await page.context().setOffline(true);
  await page.waitForTimeout(11_000);
  await expect(part.getByText("Sedang disiapkan")).toBeVisible();
  await page.context().setOffline(false);
  // The browser writes down that it was offline.
  mistakes.splice(0);
  await runWorker();
  await expect(part.getByText(/Bisa diunduh sampai .*, [\d,]+\sMB/)).toBeVisible({ timeout: 15_000 });
  await looksRight(page);

  await part.getByRole("button", { name: "Unduh" }).click();
  const dialog = page.getByRole("dialog", { name: "Unduh salinan Rumah Sari & Bagas?" });
  await looksRight(page);
  const coming = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Unduh" }).click();
  const file = await coming;
  expect(file.suggestedFilename()).toMatch(/^Rumah Sari & Bagas \d{4}-\d\d-\d\d\.zip$/);
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL("/settings");

  // What people see when they open it.
  const opened = test.info().outputPath("copy");
  execFileSync("python3", ["-I", "-m", "zipfile", "-e", await file.path(), opened]);
  const reader = await page.context().newPage();
  await reader.goto(`file://${opened}/index.html`);
  await expect(reader.getByRole("heading", { level: 1 })).toHaveText("Rumah Sari & Bagas");
  await expect(reader.getByRole("heading", { name: "Listrik" })).toBeVisible();
  await looksRight(reader);
  await reader.close();
});
