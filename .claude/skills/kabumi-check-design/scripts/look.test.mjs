import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { createSocket } from "node:dgram";
import { once } from "node:events";
import { existsSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { networkInterfaces, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { WIDTHS, address, look, newPage, openChrome } from "./look.mjs";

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

const walk = (file, ...steps) => new Promise((done) => {
  execFile("node", [join(scripts, "flow.mjs"), file, ...steps], { timeout: 60000 }, (error, stdout, stderr) => done({ status: error?.code ?? 0, stdout, stderr }));
});

// Without this, a runner that loses Chrome would pass without looking at anything.
test("Chrome is there when CI runs", { skip: !process.env.CI && "not in CI" }, () => assert.ok(chrome));

test("finds planted faults and takes pictures", { skip: !chrome && "no Chrome" }, async () => {
  const file = join(dir, "bad.html");
  writeFileSync(file, `<!doctype html><meta name=viewport content="width=device-width"><style>.card{display:inline-block;width:70px;height:50px;background:#eee}</style>
    <p style="font-size:11px">Tiny words</p><p>Same words</p><p>Same words</p><button style="width:20px;height:20px" aria-label="Close"></button>
    <label style="display:block;height:60px">Paid <input type=checkbox></label>
    <div style="width:80px;overflow:hidden;white-space:nowrap">A label that is much too long</div>
    ${'<div class="card"></div>'.repeat(5)}<div style="width:600px">wide</div><div style="position:relative;height:30px"><span>First</span><span style="position:absolute;left:10px;top:0">Second</span></div><button style="width:30px;height:60px">B</button><p style="position:relative;left:-60px;width:200px">Too far left</p><a href="#main" style="position:absolute;left:-999px">Skip</a>
    <div style="width:80px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis"><a href="#row" style="display:block;height:50px"><span>Inside a clipped row</span></a></div><div role="radio" style="width:10px;height:60px">R</div><div style="height:600px;overflow:auto"><div style="height:3000px"></div></div><div style="position:relative;height:30px"><b>24</b><svg width=16 height=16 style="position:absolute;left:4px;top:2px"><circle r=8 /></svg></div>
    <button style="width:50px;height:50px;padding:0;white-space:nowrap">Catat pengeluaran</button><br><a href="x" style="display:contents"><span>Boxless</span></a><br><div style="display:flex;width:200px"><button style="width:100px;height:50px;padding:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Shortened on the left side</button><button style="width:100px;height:50px;padding:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Shortened on the right side</button></div><div style="position:relative;height:60px"><div style="overflow:hidden;height:20px"><span style="position:absolute;top:30px;left:0">Escaped menu</span></div><span style="position:absolute;top:30px;left:0">Under it</span></div><button style="height:50px"><svg width=16 height=16></svg> Fine</button><img src="missing.png" width=50 height=50><script>console.error("planted")</script>`);
  const { phone, desktop } = await look(file, { out: join(dir, "out"), wait: 0 });
  assert.match(phone.scrolls_sideways, /390 px/);
  assert.equal(desktop.scrolls_sideways, false);
  assert.deepEqual(phone.outside_the_screen, ["wide", "Too far left"]);
  assert.deepEqual(phone.cut_off_text, ["A label that is much too long", "Inside a clipped row", "Shortened on the left side", "Shortened on the right side"]);
  assert.deepEqual(phone.text_under_13px, ["Tiny words"]);
  assert.deepEqual(phone.targets_under_24px, ["Close: 20x20", "R: 10x60"]);
  assert.deepEqual(phone.targets_under_44px, ["B: 30x60"]);
  assert.deepEqual(phone.words_that_collide, ["First / Second", "Escaped menu / Under it"]);
  assert.deepEqual(phone.words_over_an_icon, ["24"]);
  assert.deepEqual(phone.words_wider_than_their_button, ["Catat pengeluaran"]);
  assert.equal(phone.said_more_than_once["Same words"], 2);
  assert.equal(phone.five_or_more_equal_boxes["70x50"], 5);
  assert.deepEqual(phone.whole_picture_misses, ["the part of <div> that has to be scrolled"]);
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
  assert.deepEqual(desktop.text_that_did_not_grow, []);
  writeFileSync(file, `<!doctype html><style>html{font-size:62.5%}p{font-size:1.6rem}</style><h1 style="font-size:24px">Fixed</h1><p>Words`);
  const { phone } = await look(file, { out: join(dir, "theme"), wait: 0, text: 200 });
  assert.deepEqual(phone.text_that_did_not_grow, ["Fixed"]);
  assert.deepEqual(phone.text_sizes, { 24: 1, 32: 1 });
});

test("walks a flow and stops at the first step that fails", { skip: !chrome && "no Chrome" }, async () => {
  const file = join(dir, "flow.html");
  writeFileSync(file, `<!doctype html><meta name=viewport content="width=device-width"><button onclick="history.pushState(1,'');out.textContent='Hello '+who.value">Say hello</button>
    <label>Name <input id=who></label><p id=out></p><script>onpopstate=()=>{out.textContent=''}</script><div style="height:2000px"></div><button style="margin-bottom:0">Covered</button><div style="position:fixed;left:0;right:0;bottom:0;height:200px;background:#eee">Bar</div>`);
  const flow = (...steps) => walk(file, ...steps);
  const good = await flow("type Name=Sari", "tap Say hello", "see Hello Sari", "back", "gone Hello Sari", "key Tab", `shot ${join(dir, "flow.png")}`);
  assert.equal(good.status, 0, good.stderr);
  assert.ok(statSync(join(dir, "flow.png")).size > 300);
  assert.match((await flow("see Goodbye")).stderr, /step 1/);
  assert.match((await flow("tap Say hello", "tap Covered")).stderr, /step 2.*covered/s);
  assert.equal((await flow("jump high")).status, 2);
});

test("fills in every kind of field, and says when it cannot", { skip: !chrome && "no Chrome" }, async () => {
  const file = join(dir, "form.html");
  writeFileSync(file, `<!doctype html><meta name=viewport content="width=device-width"><label>Jumlah orang <input id=people></label>
    <label>Jumlah <input id=sum oninput="value=value.replace(/\\D/g,'').replace(/\\B(?=(\\d{3})+$)/g,'.')"></label><label>Tanggal <input type=date id=day></label>
    <label>Jenis <select id=kind><option>Air<option>Listrik</select></label><label>Kunci <input readonly value=lama></label>
    <button onclick="out.textContent=[people.value,sum.value,day.value,kind.value].join('/')">Cek</button><button disabled>Mati</button><p id=out></p><p style="opacity:0">Rahasia</p>`);
  const good = await walk(file, "type Jumlah=50000", "type Tanggal=2026-12-31", "type Jenis=Listrik", "tap Cek", "see /50.000/2026-12-31/Listrik", "gone Rahasia", "type Jumlah=", "tap Cek", "see //2026");
  assert.equal(good.status, 0, good.stderr);
  await Promise.all([["type Kunci=baru", /read-only/], ["type Jenis=Gas", /no choice/], ["type Tanggal=besok", /now holds/], ["type Jum=5", /2 fields/], ["tap Mati", /disabled/], ["see Rahasia", /not visible/]].map(async ([step, reason]) => {
    assert.match((await walk(file, step)).stderr, reason, step);
  }))
});

test("answers browser dialogs and reaches a button below a fixed bar", { skip: !chrome && "no Chrome" }, async () => {
  const file = join(dir, "bar.html");
  writeFileSync(file, `<!doctype html><meta name=viewport content="width=device-width"><p id=out></p><div style="height:1200px"></div><button onclick="if(confirm('Hapus?'))out.textContent='Terhapus'">Hapus</button><div style="height:1200px"></div><nav style="position:fixed;bottom:0;left:0;right:0;height:64px;background:#fff">Menu</nav><script>alert('Halo')</script>`);
  const good = await walk(file, "tap Hapus", "see Terhapus");
  assert.equal(good.status, 0, good.stderr);
  assert.match(good.stdout, /Halo.*Hapus\?/);
  assert.match((await look(file, { out: join(dir, "bar"), wait: 0 })).phone.problems[0], /Halo/);
});

test("does not scroll without need, and reads only what can be seen", { skip: !chrome && "no Chrome" }, async () => {
  const file = join(dir, "menu.html");
  writeFileSync(file, `<!doctype html><meta name=viewport content="width=device-width"><p>Lunas <span hidden>Lunas semua</span></p><button>Simpan<span style="opacity:0">Simpan</span></button>
    <button onclick="m.hidden=false">Menu</button><div id=m hidden><button onclick="out.textContent='dipilih'">Hapus</button></div><p id=out></p>
    <label style="text-transform:uppercase">Jumlah <input oninput="value=value.replace(/\\D/g,'')"></label><label>Lunas <input type=checkbox></label><details><summary>Rincian</summary>Biaya admin</details>
    <div style="height:120px;overflow:auto">${["Air", "Listrik", "Internet"].map((name) => `<button style="display:block;height:60px" onclick="out.textContent='buka ${name}'">${name}</button>`).join("")}</div>
    <label>Pelat <input oninput="value=value.toUpperCase().replace(/^([A-Z])(\\d+)([A-Z]+)$/,'$1 $2 $3')"></label><label>Koma <input oninput="value=value.replace('.',',')"></label><div style="height:3000px"></div><script>onscroll=()=>{m.hidden=true}</script>`);
  const good = await walk(file, "see Lunas", "gone Lunas semua", "see Simpan", "tap Menu", "tap Hapus", "see dipilih", "type JUMLAH=1250",
    "type Jumlah=50.000", "type Koma=12.50", "type Pelat=b1234xyz", "gone Biaya admin", "tap Rincian", "see Biaya admin", "tap Internet", "see buka Internet");
  assert.equal(good.status, 0, good.stderr);
  for (const [step, reason] of [["gone Lunas", /still visible/], ["type Jumlah=12.50", /now holds "1250"/], ["type Jumlah=-5", /now holds "5"/], ["type Lunas=ya", /use tap/]]) {
    assert.match((await walk(file, step)).stderr, reason, step);
  }
});

const outside = Object.values(networkInterfaces()).flat().find((net) => net.family === "IPv4" && !net.internal)?.address;
test("a page cannot reach another machine", { skip: (!chrome && "no Chrome") || (!outside && "no network") }, async () => {
  const asked = [];
  const udp = createSocket("udp4").on("message", () => asked.push("udp")).bind(0);
  const server = createServer((request, response) => {
    asked.push(request.url);
    const away = `${outside}:${server.address().port}`;
    response.setHeader("content-type", "text/html");
    response.end(request.url !== "/start" ? "x" : `<p>Here<script>fetch("http://${away}/fetch").catch(()=>{});
      const call=new RTCPeerConnection({iceServers:[{urls:"stun:${outside}:${udp.address().port}"}]});call.createDataChannel("x");call.createOffer().then((o)=>call.setLocalDescription(o));
      setTimeout(()=>{location="http://${away}/away"},700)</script>`);
  }).listen(0);
  await Promise.all([once(server, "listening"), once(udp, "listening")]);
  const browser = await openChrome();
  try {
    // No picture here: Chrome can hang on one while the page moves to a blocked address.
    const page = await newPage(browser, WIDTHS.phone);
    await page.open(`http://localhost:${server.address().port}/start`, 1200);
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections();
    udp.close();
  }
  assert.ok(asked.includes("/start"));
  assert.deepEqual(asked.filter((what) => ["/fetch", "/away", "udp"].includes(what)), []);
});
