import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { address, look } from "./look.mjs";

const scripts = dirname(fileURLToPath(import.meta.url));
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

test("runs through a link to its folder", () => {
  symlinkSync(scripts, join(dir, "link"));
  assert.equal(spawnSync("node", [join(dir, "link", "look.mjs")]).status, 2);
  assert.equal(spawnSync("node", [join(dir, "link", "flow.mjs")]).status, 2);
});

// Without this, a runner that loses Chrome would pass without looking at anything.
test("Chrome is there when CI runs", { skip: !process.env.CI && "not in CI" }, () => assert.ok(chrome));

test("finds planted faults and takes pictures", { skip: !chrome && "no Chrome" }, async () => {
  const file = join(dir, "bad.html");
  writeFileSync(file, `<!doctype html><meta name=viewport content="width=device-width"><style>.card{display:inline-block;width:70px;height:50px;background:#eee}</style>
    <p style="font-size:11px">Tiny words</p><p>Same words</p><p>Same words</p><button style="width:20px;height:20px" aria-label="Close"></button>
    <label style="display:block;height:60px">Paid <input type=checkbox></label>
    <div style="width:80px;overflow:hidden;white-space:nowrap">A label that is much too long</div>
    ${'<div class="card"></div>'.repeat(5)}<div style="width:600px">wide</div><div style="position:relative;height:30px"><span>First</span><span style="position:absolute;left:10px;top:0">Second</span></div><button style="width:30px;height:60px">B</button><img src="missing.png" width=50 height=50><script>console.error("planted")</script>`);
  const { phone, desktop } = await look(file, { out: join(dir, "out"), wait: 0 });
  assert.match(phone.scrolls_sideways, /390 px/);
  assert.equal(desktop.scrolls_sideways, false);
  assert.deepEqual(phone.outside_the_screen, ["wide"]);
  assert.deepEqual(phone.cut_off_text, ["A label that is much too long"]);
  assert.deepEqual(phone.text_under_13px, ["Tiny words"]);
  assert.deepEqual(phone.targets_under_24px, ["Close: 20x20"]);
  assert.deepEqual(phone.targets_under_44px, ["B: 30x60"]);
  assert.deepEqual(phone.words_that_collide, ["First / Second"]);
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

test("walks a flow and stops at the first step that fails", { skip: !chrome && "no Chrome" }, () => {
  const file = join(dir, "flow.html");
  writeFileSync(file, `<!doctype html><meta name=viewport content="width=device-width"><button onclick="history.pushState(1,'');out.textContent='Hello '+who.value">Say hello</button>
    <label>Name <input id=who></label><p id=out></p><script>onpopstate=()=>{out.textContent=''}</script><div style="height:2000px"></div><button style="margin-bottom:0">Covered</button><div style="position:fixed;left:0;right:0;bottom:0;height:200px;background:#eee">Bar</div>`);
  const flow = (...steps) => spawnSync("node", [join(scripts, "flow.mjs"), file, ...steps], { encoding: "utf8" });
  const good = flow("type Name=Sari", "tap Say hello", "see Hello Sari", "back", "gone Hello Sari", "key Tab", `shot ${join(dir, "flow.png")}`);
  assert.equal(good.status, 0, good.stderr);
  assert.ok(statSync(join(dir, "flow.png")).size > 300);
  assert.match(flow("see Goodbye").stderr, /step 1/);
  assert.match(flow("tap Say hello", "tap Covered").stderr, /step 2.*covered/s);
  assert.equal(flow("jump high").status, 2);
});
