#!/usr/bin/env node
// Takes pictures of a local page and measures what a person would notice.
// Usage: look.mjs <file.html | http://localhost:PORT/…> [--out DIR] [--dark] [--text 200] [--wait MS]
// Needs Node 22 and Chrome (or CHROME_PATH). No packages.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const WIDTHS = {
  phone: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true },
  desktop: { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false },
};

export function address(target) {
  if (!/^[a-z][a-z0-9+.-]*:/i.test(target)) {
    if (!existsSync(target)) throw new Error(`${target} does not exist`);
    return pathToFileURL(resolve(target)).href;
  }
  const url = new URL(target);
  if (url.protocol === "file:") return url.href;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!local || !/^https?:$/.test(url.protocol)) throw new Error("only local files and local servers are opened");
  return url.href;
}

// Runs inside the page.
function measure() {
  const width = document.documentElement.clientWidth;
  const shown = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const box = (el) => el.getBoundingClientRect();
  const say = (el) => (el.innerText || el.getAttribute("aria-label") || el.tagName).trim().replace(/\s+/g, " ").slice(0, 40);
  const all = [...document.body.querySelectorAll("*")].filter((el) => shown(el) && box(el).width > 0);
  const texts = all.filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()));
  // Text for screen readers only is often clipped to one pixel.
  const visible = texts.filter((el) => box(el).width > 2 && box(el).height > 2);
  const sizes = {};
  for (const el of visible) {
    const size = Math.round(parseFloat(getComputedStyle(el).fontSize) * 10) / 10;
    sizes[size] = (sizes[size] || 0) + 1;
  }
  const count = {};
  for (const el of visible) {
    const text = say(el);
    if (text.length > 2) count[text] = (count[text] || 0) + 1;
  }
  const twins = {};
  for (const el of all) {
    const style = getComputedStyle(el);
    const boxed = style.backgroundColor !== "rgba(0, 0, 0, 0)" || parseFloat(style.borderTopWidth) > 0 || style.boxShadow !== "none";
    if (!boxed || !el.parentElement || box(el).width < 60 || box(el).height < 40) continue;
    const key = `${Math.round(box(el).width)}x${Math.round(box(el).height)}`;
    twins[key] = (twins[key] || 0) + 1;
  }
  // Closed drawers, links that appear on focus and text for screen readers wait outside on purpose.
  const setAside = (el) => box(el).right <= 0;
  const controls = all.filter((el) => el.matches("a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=menuitem],[role=option],[role=radio],[role=tab],[role=checkbox],[role=switch]"));
  // A label that belongs to a control is part of its target.
  const target = (el) => [el, ...(el.labels || [])].reduce((big, x) => (box(x).width * box(x).height > box(big).width * box(big).height ? x : big), el);
  const targets = (from, to) => controls.filter((el) => {
    const inText = el.matches("a[href]") && getComputedStyle(el).display === "inline" && el.closest("p,li,dd");
    const side = Math.min(box(target(el)).width, box(target(el)).height);
    return !inText && !setAside(el) && side >= from && side < to;
  }).slice(0, 12).map((el) => `${say(el)}: ${Math.round(box(target(el)).width)}x${Math.round(box(target(el)).height)}`);
  // Words that run into each other. A bar that floats over the page is a layer of its own.
  const layer = (el) => { for (let p = el; p; p = p.parentElement) if (/fixed|sticky/.test(getComputedStyle(p).position) || p.matches("dialog,[popover]")) return p; return null; };
  // The part of a line of text that the boxes around it leave visible.
  const seen = (el, rect) => {
    let { left, right, top, bottom } = rect, floats = false;
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p), b = box(p);
      // Something with an absolute position leaves every box up to the next one with a position.
      const past = floats && s.position === "static" && s.transform === "none";
      if (!past) floats = s.position === "absolute";
      if (past || /^(inline|contents)$/.test(s.display)) continue;
      if (s.overflowX !== "visible") { left = Math.max(left, b.left); right = Math.min(right, b.right); }
      if (s.overflowY !== "visible") { top = Math.max(top, b.top); bottom = Math.min(bottom, b.bottom); }
      if (s.position === "fixed") break;
    }
    return right > left && bottom > top ? { left, right, top, bottom, height: bottom - top } : null;
  };
  const words = visible.map((el) => {
    const range = document.createRange();
    const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.data.trim());
    const rects = own.flatMap((n) => { range.selectNodeContents(n); return [...range.getClientRects()]; });
    return { el, rects, seen: rects.map((r) => seen(el, r)).filter(Boolean), layer: layer(el) };
  });
  const overlap = (r, q) => Math.min(r.right, q.right) - Math.max(r.left, q.left) > 2 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > Math.min(r.height, q.height) / 3;
  // Text on a large picture is often meant that way. On an icon it rarely is, apart from initials or a progress ring.
  const icons = all.filter((el) => el.matches("svg,img") && !el.parentElement.closest("svg") && box(el).width <= 64 && box(el).height <= 64).map((el) => ({ el, rect: box(el), layer: layer(el) }));
  const onIcons = words.filter((word) => icons.some((icon) => icon.layer === word.layer && word.rects.some((r) => overlap(r, icon.rect)) && !icon.el.contains(word.el)));
  const collisions = [];
  words.forEach((a, i) => words.slice(i + 1).forEach((b) => {
    if (a.layer !== b.layer || a.el.contains(b.el) || b.el.contains(a.el)) return;
    if (a.seen.some((r) => b.seen.some((q) => overlap(r, q)))) collisions.push(`${say(a.el)} / ${say(b.el)}`);
  }));
  // Text can be clipped by its own box or by any box around it.
  const cutOff = ({ el, rects }) => {
    let across = true, down = true;
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p), b = box(p);
      if (s.display !== "contents" && (b.width <= 2 || b.height <= 2)) return false;
      // What can be scrolled into view is not cut off.
      if (/auto|scroll/.test(s.overflowX)) across = false;
      if (/auto|scroll/.test(s.overflowY)) down = false;
      const clipX = across && /hidden|clip/.test(s.overflowX), clipY = down && /hidden|clip/.test(s.overflowY);
      if (!clipX && !clipY) continue;
      if (s.textOverflow === "ellipsis" && p.scrollWidth > p.clientWidth + 1) return true;
      const inside = (r) => r.right > b.left && r.left < b.right && r.bottom > b.top && r.top < b.bottom;
      const past = (r) => (clipX && (r.left < b.left - 2 || r.right > b.right + 2)) || (clipY && (r.top < b.top - r.height / 4 || r.bottom > b.bottom + r.height / 4));
      if (rects.some(inside) && rects.some(past)) return true;
    }
    return false;
  };
  const tooWide = words.filter((word) => {
    const { el, rects } = word;
    const button = el.closest("button,[role=button],[role=tab],a[href]");
    if (!button || /^(inline|contents)$/.test(getComputedStyle(button).display) || cutOff(word)) return false;
    return rects.some((r) => r.left < box(button).left - 1 || r.right > box(button).right + 1);
  });
  const tall = document.documentElement.scrollHeight;
  const inner = [document.body, ...all].filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 40 && el.clientHeight > document.documentElement.clientHeight / 2);
  return {
    whole_picture_misses: [...(tall > 6000 ? [`everything below 6000 px of ${tall} px`] : []), ...inner.slice(0, 3).map((el) => `the part of <${el.tagName.toLowerCase()}> that has to be scrolled`)],
    scrolls_sideways: document.documentElement.scrollWidth > width + 1 ? `${document.documentElement.scrollWidth} px of content in ${width} px` : false,
    outside_the_screen: all.filter((el) => (box(el).right > width + 1 || (box(el).left < -1 && !setAside(el))) && !all.some((p) => p !== el && p.contains(el) && /auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX))).slice(0, 8).map(say),
    cut_off_text: words.filter(cutOff).slice(0, 8).map(({ el }) => say(el)),
    text_sizes: sizes,
    text_under_13px: visible.filter((el) => parseFloat(getComputedStyle(el).fontSize) < 13).slice(0, 12).map(say),
    words_that_collide: collisions.slice(0, 8),
    words_over_an_icon: onIcons.slice(0, 8).map(({ el }) => say(el)),
    words_wider_than_their_button: tooWide.slice(0, 8).map(({ el }) => say(el)),
    targets_under_24px: targets(0, 24),
    targets_under_44px: targets(24, 44),
    said_more_than_once: Object.fromEntries(Object.entries(count).filter(([, n]) => n > 1)),
    five_or_more_equal_boxes: Object.fromEntries(Object.entries(twins).filter(([, n]) => n >= 5)),
    pictures_without_text: [...document.images].filter((i) => shown(i) && !i.hasAttribute("alt")).length,
  };
}

// Run once before and once after the text is enlarged. Returns what kept its size.
function compareText() {
  const size = (el) => parseFloat(getComputedStyle(el).fontSize);
  const before = window.lookSizes;
  if (before) return [...before].filter(([el, old]) => el.isConnected && size(el) <= old).map(([el]) => el.innerText.trim().replace(/\s+/g, " ").slice(0, 40)).slice(0, 8);
  window.lookSizes = new Map([...document.body.querySelectorAll("*")].filter((el) => el.checkVisibility() && [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())).map((el) => [el, size(el)]));
}

export async function openChrome() {
  const names = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"];
  const path = names.find((name) => name && existsSync(name));
  if (!path) throw new Error("Chrome not found. Set CHROME_PATH");
  const profile = mkdtempSync(join(tmpdir(), "look-"));
  const flags = ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--hide-scrollbars", "--disable-background-networking", "--disable-component-update",
    // Whatever the page asks for, only this machine answers. Nothing listens on port 9.
    "--proxy-server=http://127.0.0.1:9", "--proxy-bypass-list=<-loopback>;localhost;127.0.0.1;[::1]", "--webrtc-ip-handling-policy=disable_non_proxied_udp"];
  // Chrome refuses its sandbox for root, which is what containers run as.
  if (process.getuid?.() === 0) flags.push("--no-sandbox");
  const chrome = spawn(path, [...flags, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const close = async () => {
    if (chrome.exitCode === null && chrome.signalCode === null) await new Promise((done) => { chrome.once("exit", done); setTimeout(() => chrome.kill(), 3000).unref(); });
    // Helpers of Chrome can still write for a moment after it stops.
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  };
  try {
    const socket = await new Promise((done, fail) => {
      let log = "";
      const late = setTimeout(() => fail(new Error("Chrome did not start in 20 seconds")), 20000);
      chrome.stderr.on("data", (part) => {
        log += part;
        const found = log.match(/ws:\/\/\S+/);
        if (found) { clearTimeout(late); done(found[0]); }
      });
      chrome.on("error", fail);
      chrome.on("exit", () => fail(new Error(`Chrome stopped: ${log.slice(-300)}`)));
    });
    const ws = new WebSocket(socket);
    await new Promise((done, fail) => { ws.onopen = done; ws.onerror = () => fail(new Error("no connection to Chrome")); });
    let id = 0;
    const waiting = new Map();
    const listeners = new Set();
    ws.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.id) {
        const { done, fail, late } = waiting.get(message.id) ?? {};
        if (!done) return;
        clearTimeout(late);
        waiting.delete(message.id);
        message.error ? fail(new Error(message.error.message)) : done(message.result);
      } else for (const listen of listeners) listen(message);
    };
    const send = (method, params = {}, sessionId) => new Promise((done, fail) => {
      const own = ++id;
      const late = setTimeout(() => { waiting.delete(own); fail(new Error("the page did not answer for 20 seconds")); }, 20000);
      waiting.set(own, { done, fail, late });
      ws.send(JSON.stringify({ id: own, method, params, sessionId }));
    });
    await send("Browser.setDownloadBehavior", { behavior: "deny" });
    return { send, listeners, close: async () => { await send("Browser.close").catch(() => {}); ws.close(); await close(); } };
  } catch (error) {
    await close();
    throw error;
  }
}

export async function newPage(chrome, metrics, media = []) {
  const { targetId } = await chrome.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await chrome.send("Target.attachToTarget", { targetId, flatten: true });
  const send = (method, params) => chrome.send(method, params, sessionId);
  const problems = [];
  const asked = new Map();
  let loaded;
  const load = new Promise((done) => { loaded = done; });
  chrome.listeners.add((message) => {
    if (message.sessionId !== sessionId) return;
    if (message.method === "Page.loadEventFired") loaded();
    if (message.method === "Page.javascriptDialogOpening") {
      problems.push(`a browser dialog opened and was accepted: ${message.params.message}`);
      send("Page.handleJavaScriptDialog", { accept: true }).catch(() => {});
    }
    if (message.method === "Runtime.exceptionThrown") problems.push(message.params.exceptionDetails.exception?.description?.split("\n")[0] ?? message.params.exceptionDetails.text);
    if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") problems.push(message.params.args.map((a) => a.value ?? a.description).join(" ").slice(0, 200));
    if (message.method === "Network.requestWillBeSent") asked.set(message.params.requestId, message.params.request.url);
    if (message.method === "Network.loadingFailed" && !message.params.canceled) problems.push(`a file did not load: ${asked.get(message.params.requestId)?.slice(0, 120)} ${message.params.errorText}`);
  });
  await Promise.all([send("Page.enable"), send("Runtime.enable"), send("Network.enable")]);
  await send("Emulation.setDeviceMetricsOverride", metrics);
  await send("Emulation.setTouchEmulationEnabled", { enabled: metrics.mobile });
  // Movement is switched off so that every picture shows the settled screen.
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }, ...media] });
  const open = async (url, wait) => {
    const { errorText } = await send("Page.navigate", { url });
    if (errorText) throw new Error(`${url} did not open: ${errorText}`);
    await Promise.race([load, new Promise((done) => setTimeout(done, 15000).unref())]);
    await run("document.fonts.ready.then(() => true)");
    await new Promise((done) => setTimeout(done, wait));
  };
  const run = async (expression) => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const picture = async (whole = false) => {
    const clip = whole ? await run("({ x: 0, y: 0, width: document.documentElement.clientWidth, height: Math.min(document.documentElement.scrollHeight, 6000), scale: 1 })") : undefined;
    return (await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: whole, clip })).data;
  };
  return { send, open, run, picture, problems, close: () => chrome.send("Target.closeTarget", { targetId }) };
}

export async function look(target, { out = mkdtempSync(join(tmpdir(), "pictures-")), dark = false, text = 100, wait = 500 } = {}) {
  const url = address(target);
  mkdirSync(out, { recursive: true });
  const chrome = await openChrome();
  try {
    const report = {};
    await Promise.all(Object.entries(WIDTHS).map(async ([name, metrics]) => {
      const page = await newPage(chrome, metrics, [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }]);
      await page.open(url, wait);
      let same;
      if (text !== 100) {
        await page.run(`(${compareText})()`);
        // The same as a larger text size in the browser's settings.
        await page.send("Page.setFontSizes", { fontSizes: { standard: Math.round(16 * text / 100), fixed: Math.round(13 * text / 100) } });
        await new Promise((done) => setTimeout(done, 300));
        same = await page.run(`(${compareText})()`);
      }
      const shot = await page.picture();
      writeFileSync(join(out, `${name}.png`), shot, "base64");
      writeFileSync(join(out, `${name}-whole.png`), await page.picture(true), "base64");
      report[name] = { ...(same && { text_that_did_not_grow: same }), ...(await page.run(`(${measure})()`)), problems: page.problems };
      await page.close();

      const { width, height } = metrics;
      const gap = 24;
      const sheetWidth = width * 3 + 130 + gap * 5;
      const sheet = await newPage(chrome, { width: sheetWidth, height: height + gap * 2, deviceScaleFactor: 1, mobile: false });
      const src = `data:image/png;base64,${shot}`;
      const html = `<body style="margin:${gap}px;display:flex;gap:${gap}px;align-items:start;background:#888">`
        + ["", `filter:blur(${Math.round(width / 50)}px)`, "filter:grayscale(1)"].map((s) => `<div style="overflow:hidden;flex:none"><img width=${width} height=${height} style="display:block;${s}"></div>`).join("")
        + `<img width=${name === "phone" ? 78 : 130}>`;
      await sheet.run(`document.write(${JSON.stringify(html)}); Promise.all([...document.images].map((i) => { i.src = ${JSON.stringify(src)}; return i.decode(); })).then(() => true)`);
      writeFileSync(join(out, `${name}-sheet.png`), await sheet.picture(), "base64");
      await sheet.close();
    }));
    writeFileSync(join(out, "measures.json"), JSON.stringify(report, null, 2) + "\n");
    return { out: resolve(out), ...report };
  } finally {
    await chrome.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const options = {};
  let target;
  const usage = () => { console.error("Usage: look.mjs <file.html | http://localhost:PORT/…> [--out DIR] [--dark] [--text PERCENT] [--wait MS]"); process.exit(2); };
  while (args.length) {
    const arg = args.shift();
    if (arg === "--dark") options.dark = true;
    else if (arg === "--out") options.out = args.shift() ?? usage();
    else if (arg === "--text" || arg === "--wait") {
      const value = Number(args.shift());
      if (!Number.isFinite(value) || value < 0) usage();
      options[arg.slice(2)] = value;
    } else if (arg.startsWith("--") || target) usage();
    else target = arg;
  }
  if (!target) usage();
  try {
    const { out, ...report } = await look(target, options);
    console.log(JSON.stringify(report, null, 2));
    console.log(`Pictures: ${out}`);
  } catch (error) {
    console.error(`FAIL: ${error.message}`);
    process.exit(1);
  }
}
