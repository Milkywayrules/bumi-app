#!/usr/bin/env node
// Walks through a local page as a person on a phone, and stops at the first step that fails.
// Usage: flow.mjs <file.html | http://localhost:PORT/…> [--desktop] "step" "step" …
//   tap TEXT          tap the control or element with this text or name
//   type LABEL=VALUE  fill in the field with this label
//   see TEXT          this text must become visible        gone TEXT  … must disappear
//   key NAME          press Tab, Enter, Escape or Space
//   back, reload      as in the browser                    offline, online
//   shot FILE.png     take a picture
import { realpathSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { WIDTHS, address, newPage, openChrome } from "./look.mjs";

const STEP = /^(?:(tap|see|gone|key|shot) (.+)|(type) ([^=]+=.*)|(back|reload|offline|online))$/;
const KEYS = { Tab: 9, Enter: 13, Escape: 27, Space: 32 };

// Runs inside the page. The last match is the innermost one.
function find(text, field) {
  const shown = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getBoundingClientRect().width > 0;
  const tidy = (value) => (value || "").trim().replace(/\s+/g, " ");
  // While a dialog is open, the page behind it cannot be used.
  const root = [...document.querySelectorAll("dialog:modal")].at(-1) ?? document.body;
  const all = [...root.querySelectorAll("*")].filter(shown);
  if (field) return all.find((el) => el.matches("input,textarea,select") && [tidy(el.getAttribute("aria-label")), ...[...(el.labels || [])].map((l) => tidy(l.innerText))].some((name) => name.startsWith(text)));
  const name = (el) => [tidy(el.innerText), tidy(el.getAttribute("aria-label"))];
  const controls = all.filter((el) => el.matches("a,button,input,select,textarea,summary,label,[role],[tabindex]"));
  return controls.find((el) => name(el).includes(text)) ?? controls.find((el) => name(el).some((n) => n.includes(text)))
    ?? all.filter((el) => name(el).some((n) => n.includes(text))).at(-1);
}

async function walk(target, steps, metrics) {
  const chrome = await openChrome();
  let at = 0;
  try {
    const page = await newPage(chrome, metrics);
    await page.open(address(target), 300);
    const q = JSON.stringify;
    const settle = () => new Promise((done) => setTimeout(done, 250));
    const visible = (text) => page.run(`document.body.innerText.replace(/\\s+/g, " ").toLowerCase().includes(${q(text.toLowerCase())})`);
    const until = async (check) => {
      for (let i = 0; i < 20; i++) { if (await check()) return true; await new Promise((done) => setTimeout(done, 150)); }
      return false;
    };
    const tap = async (text, field = false) => {
      const spot = await page.run(`(() => {
        const el = (${find})(${q(text)}, ${field});
        if (!el) return "nothing with this text can be seen";
        el.scrollIntoView({ block: "nearest", behavior: "instant" });
        const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        const top = document.elementFromPoint(x, y);
        if (!top || !(el.contains(top) || top.contains(el) || [...(el.labels || [])].some((l) => l.contains(top)))) return "it is covered by: " + (top?.innerText || top?.tagName || "the edge").trim().slice(0, 40);
        return { x, y };
      })()`);
      if (typeof spot === "string") throw new Error(spot);
      if (metrics.mobile) {
        await page.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [spot] });
        await page.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } else for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, ...spot, button: "left", clickCount: 1 });
      await settle();
    };
    for (const step of steps) {
      at++;
      const [, plain, rest, type, pair, bare] = step.match(STEP);
      const verb = plain ?? type ?? bare;
      if (verb === "tap") await tap(rest);
      if (verb === "type") {
        const cut = pair.indexOf("=");
        await tap(pair.slice(0, cut), true);
        await page.run("document.activeElement.select?.()");
        await page.send("Input.insertText", { text: pair.slice(cut + 1) });
      }
      if (verb === "see" && !(await until(() => visible(rest)))) throw new Error("this text is not visible");
      if (verb === "gone" && !(await until(async () => !(await visible(rest))))) throw new Error("this text is still visible");
      if (verb === "key") {
        const key = { key: rest === "Space" ? " " : rest, code: rest, windowsVirtualKeyCode: KEYS[rest], text: { Enter: "\r", Space: " " }[rest] };
        await page.send("Input.dispatchKeyEvent", { type: "keyDown", ...key });
        await page.send("Input.dispatchKeyEvent", { type: "keyUp", ...key, text: undefined });
        await settle();
      }
      if (verb === "back") { await page.run("void setTimeout(() => history.back())"); await settle(); }
      if (verb === "reload") { await page.send("Page.reload"); await new Promise((done) => setTimeout(done, 1000)); }
      if (verb === "offline" || verb === "online") await page.send("Network.emulateNetworkConditions", { offline: verb === "offline", latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      if (verb === "shot") writeFileSync(rest, await page.picture(), "base64");
      console.log(`ok ${at} ${step}`);
    }
    if (page.problems.length) console.log(`The console reported: ${page.problems.join(" | ")}`);
  } catch (error) {
    throw new Error(at ? `step ${at} "${steps[at - 1]}": ${error.message}` : error.message);
  } finally {
    await chrome.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const desktop = args.includes("--desktop");
  const [target, ...steps] = args.filter((arg) => arg !== "--desktop");
  const wrong = steps.find((step) => !STEP.test(step) || (step.startsWith("key ") && !(step.slice(4) in KEYS)));
  if (!steps.length || wrong) {
    console.error(wrong ? `Unknown step: ${wrong}` : 'Usage: flow.mjs <file.html | http://localhost:PORT/…> [--desktop] "tap Catat" "see Simpan" …');
    process.exit(2);
  }
  try {
    await walk(target, steps, WIDTHS[desktop ? "desktop" : "phone"]);
  } catch (error) {
    console.error(`FAIL: ${error.message}`);
    process.exit(1);
  }
}
