import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { address, look } from "./look.mjs";

const dir = mkdtempSync(join(tmpdir(), "look-test-"));
test.after(() => rmSync(dir, { recursive: true, force: true }));

test("opens only local pages", () => {
  for (const bad of ["https://example.com", "http://localhost.example.com", "ftp://localhost/x", "data:text/html,x", "javascript:1"]) {
    assert.throws(() => address(bad), /only local/, bad);
  }
  assert.throws(() => address(join(dir, "missing.html")), /does not exist/);
  assert.equal(address("http://localhost:5173/a"), "http://localhost:5173/a");
});

const chrome = process.env.CHROME_PATH || ["/usr/bin/google-chrome", "/usr/bin/chromium"].find((path) => existsSync(path));

// Without this, a runner that loses Chrome would pass without looking at anything.
test("Chrome is there when CI runs", { skip: !process.env.CI && "not in CI" }, () => assert.ok(chrome));

test("finds planted faults and takes pictures", { skip: !chrome && "no Chrome" }, async () => {
  const file = join(dir, "bad.html");
  writeFileSync(file, `<!doctype html><meta name=viewport content="width=device-width"><style>.card{display:inline-block;width:70px;height:50px;background:#eee}</style>
    <p style="font-size:11px">Tiny words</p><p>Same words</p><p>Same words</p><button style="width:20px;height:20px" aria-label="Close"></button>
    <label style="display:block;height:60px">Paid <input type=checkbox></label>
    <div style="width:80px;overflow:hidden;white-space:nowrap">A label that is much too long</div>
    ${'<div class="card"></div>'.repeat(5)}<div style="width:600px">wide</div><img src="missing.png" width=50 height=50><script>console.error("planted")</script>`);
  const { phone, desktop } = await look(file, { out: join(dir, "out"), wait: 0 });
  assert.match(phone.scrolls_sideways, /390 px/);
  assert.equal(desktop.scrolls_sideways, false);
  assert.deepEqual(phone.outside_the_screen, ["wide"]);
  assert.deepEqual(phone.cut_off_text, ["A label that is much too long"]);
  assert.equal(phone.text_under_16px, 1);
  assert.deepEqual(phone.targets_under_48px, ["Close: 20x20"]);
  assert.equal(phone.said_more_than_once["Same words"], 2);
  assert.equal(phone.five_or_more_equal_boxes["70x50"], 5);
  assert.equal(phone.pictures_without_text, 1);
  assert.ok(phone.problems.includes("planted"));
  assert.ok(phone.problems.some((problem) => problem.includes("did not load")));
  for (const name of ["phone.png", "phone-whole.png", "phone-sheet.png", "desktop.png", "measures.json"]) {
    assert.ok(statSync(join(dir, "out", name)).size > 300, name);
  }
});

test("enlarged text and the dark theme reach the page", { skip: !chrome && "no Chrome" }, async () => {
  const file = join(dir, "theme.html");
  writeFileSync(file, `<!doctype html><style>p{font-size:1rem}@media (prefers-color-scheme:dark){p{font-size:1.5rem}}</style><p>Words`);
  const { desktop } = await look(file, { out: join(dir, "theme"), wait: 0, dark: true, text: 200 });
  assert.deepEqual(desktop.text_sizes, { 48: 1 });
  assert.equal(desktop.text_grew, true);
  writeFileSync(file, `<!doctype html><p style="font-size:16px">Words`);
  assert.equal((await look(file, { out: join(dir, "theme"), wait: 0, text: 200 })).phone.text_grew, false);
});
