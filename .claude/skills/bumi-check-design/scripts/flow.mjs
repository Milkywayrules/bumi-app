#!/usr/bin/env node
// Walks through a local page as a person on a phone, and stops at the first step that fails.
// Usage: flow.mjs <file.html | http://localhost:PORT/…> [--desktop] "step" "step" …
//   tap TEXT          tap the control or element with this text or name
//   type LABEL=VALUE  fill in the field with this label. A date is 2026-12-31, a choice is its text
//   see TEXT          this text must become visible        gone TEXT  … must disappear
//   key NAME          press Tab, Enter, Escape or Space
//   back, reload      as in the browser                    offline, online
//   shot FILE.png     take a picture
import { realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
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
  if (field) {
    text = text.toLowerCase();
    const label = (l) => { const copy = l.cloneNode(true); copy.querySelectorAll("input,select,textarea").forEach((x) => x.remove()); return tidy(copy.textContent).toLowerCase(); };
    const names = (el) => [tidy(el.getAttribute("aria-label")).toLowerCase(), ...[...(el.labels || [])].map(label)];
    const fields = all.filter((el) => el.matches("input,textarea,select"));
    const near = fields.filter((el) => names(el).some((n) => n.startsWith(text)));
    const exact = fields.find((el) => names(el).includes(text));
    if (!exact && near.length > 1) throw new Error(`${near.length} fields start with this label`);
    return exact ?? near[0];
  }
  const name = (el) => [tidy(el.innerText), tidy(el.getAttribute("aria-label"))];
  const controls = all.filter((el) => el.matches("a,button,input,select,textarea,summary,label,[role],[tabindex]"));
  return controls.find((el) => name(el).includes(text)) ?? controls.find((el) => name(el).some((n) => n.includes(text)))
    ?? all.filter((el) => name(el).some((n) => n.includes(text))).at(-1);
}

// Runs inside the page. Some fields open a picker of the browser, which cannot be tapped here.
function fill(el, value) {
  if (el.readOnly) throw new Error("it is read-only");
  if (el.matches("[type=checkbox],[type=radio],[type=file],[type=submit],[type=button]")) throw new Error("nothing can be typed here, use tap");
  el.focus();
  const picker = el.matches("select,[type=date],[type=time],[type=month],[type=week],[type=datetime-local],[type=range],[type=color]");
  if (!picker) {
    el.select();
    document.execCommand("delete");
    return false;
  }
  if (el.matches("select")) {
    const option = [...el.options].find((o) => !o.disabled && [o.text.trim(), o.value].includes(value));
    if (!option) throw new Error(`it has no choice "${value}"`);
    value = option.value;
  }
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, value);
  for (const type of ["input", "change"]) el.dispatchEvent(new Event(type, { bubbles: true }));
  return true;
}

// Runs inside the page. Collects only text that can be seen, so hidden and faded text does not count.
function sees(text) {
  let all = "";
  const collect = (el) => {
    const block = !getComputedStyle(el).display.startsWith("inline");
    const shown = el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    if (block) all += " ";
    for (const node of el.childNodes) {
      if (node.nodeType === 3 && shown && !(el.tagName === "DETAILS" && !el.open)) all += node.data;
      if (node.nodeType === 1) collect(node);
    }
    if (block || el.tagName === "BR") all += " ";
  };
  collect(document.body);
  return all.replace(/\s+/g, " ").toLowerCase().includes(text);
}

async function walk(target, steps, metrics) {
  const chrome = await openChrome();
  let at = 0;
  let problems = [];
  try {
    const page = await newPage(chrome, metrics);
    problems = page.problems;
    await page.open(address(target), 300);
    const q = JSON.stringify;
    const settle = () => new Promise((done) => setTimeout(done, 250));
    const visible = (text) => page.run(`(${sees})(${q(text.toLowerCase())})`);
    const until = async (check) => {
      for (let i = 0; i < 20; i++) { if (await check()) return true; await new Promise((done) => setTimeout(done, 150)); }
      return false;
    };
    const tap = async (text, field = false) => {
      const spot = await page.run(`(() => {
        const el = (${find})(${q(text)}, ${field});
        if (!el) return "nothing with this text can be seen";
        if (el.matches(":disabled") || el.closest("[aria-disabled=true]")) return "it is disabled";
        let top;
        const free = (strict) => {
          const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
          top = document.elementFromPoint(x, y);
          return top && (el.contains(top) || (!strict && top.contains(el)) || [...(el.labels || [])].some((l) => l.contains(top))) && { x, y };
        };
        // Scroll only when needed, because some menus close when the page moves.
        const now = free(true);
        if (now) return now;
        el.scrollIntoView({ block: "center", behavior: "instant" });
        return free() || "it is covered by: " + (top?.innerText || top?.tagName || "the edge").trim().slice(0, 40);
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
        const label = pair.slice(0, cut), value = pair.slice(cut + 1);
        await tap(label, true);
        if (!(await page.run(`(${fill})(window.flowField = (${find})(${q(label)}, true), ${q(value)})`))) {
          if (value) await page.send("Input.insertText", { text: value });
          await settle();
        }
        // A field may format what is typed, such as 50.000 for 50000.
        const now = await page.run(`(() => { const el = window.flowField; if (!el) return ""; return el.matches("select") ? el.selectedOptions[0]?.text.trim() + " " + el.value : el.value; })()`);
        // Only grouping may be added: 12.50 that turns into 1250 is a wrong amount.
        const amount = (s) => s.toLowerCase().replace(/(?<=\d)[.,\s](?=(\d{3})+(?!\d))/g, "").replace(/(?<=\d),(?=\d)/g, ".");
        const holds = now.toLowerCase().includes(value.toLowerCase()) || amount(now).includes(amount(value)) || now.replace(/[\s()-]/g, "").toLowerCase().includes(value.toLowerCase());
        if (value ? !holds : now) throw new Error(`the field now holds "${now}"`);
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
      // A bare name goes to the temporary folder, so that no picture is committed by accident.
      const file = verb === "shot" && (basename(rest) === rest ? join(tmpdir(), rest) : rest);
      if (file) writeFileSync(file, await page.picture(), "base64");
      console.log(`ok ${at} ${step}${file && file !== rest ? `, saved as ${file}` : ""}`);
    }
  } catch (error) {
    throw new Error(at ? `step ${at} "${steps[at - 1]}": ${error.message.split("\n")[0].replace(/^Error: /, "")}` : error.message);
  } finally {
    if (problems.length) console.log(`The page reported: ${problems.join(" | ")}`);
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
