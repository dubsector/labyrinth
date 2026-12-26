// Takes pictures of the files tools/preview.mjs wrote, at a desktop width and
// at a phone's, and checks that no page is wider than its window (a page that
// scrolls sideways on a phone is a bug). Needs Chrome or Chromium; nothing
// else. It drives the browser over its own debugging port, on this machine
// only, and opens nothing but the local files.
//
//   node tools/screenshots.mjs            every .html file in preview-out/
//   CHROME=/path/to/chrome node tools/screenshots.mjs
//   WIDE=1 node tools/screenshots.mjs     also at 2560 pixels, as on a 2K screen
//   LIGHT=1 node tools/screenshots.mjs    as on a computer set to light
//   SLICE=1600 node tools/screenshots.mjs   also cut each picture into parts
//                                         that many pixels tall, for a close look
//
// Each picture is saved next to its page as <name>-<width>.png, and its parts
// under preview-out/parts/.
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WIDTHS = [
  ...(process.env.WIDE ? [{ width: 2560, height: 1300, scale: 1, mobile: false }] : []),
  { width: 1440, height: 900, scale: 1, mobile: false },
  { width: 390, height: 844, scale: 2, mobile: true },
];
const CANDIDATES = [
  process.env.CHROME,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
];
const chrome = CANDIDATES.find((path) => path && existsSync(path));
if (!chrome) throw new Error("No Chrome found. Set CHROME to its path.");

const dir = fileURLToPath(new URL("../preview-out/", import.meta.url));
const pages = (await readdir(dir)).filter((name) => name.endsWith(".html")).sort();
if (!pages.length) throw new Error("Nothing in preview-out/. Run: npm run preview");

const profile = await mkdtemp(join(tmpdir(), "labyrinth-shots-"));
const browser = spawn(chrome, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Chrome writes the port it chose into its profile once it is listening.
let port = 0;
for (let i = 0; i < 100 && !port; i++) {
  await sleep(100);
  try {
    port = Number((await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]);
  } catch {
    // Not there yet.
  }
}
if (!port) throw new Error("Chrome did not start.");

// One tab, spoken to in the browser's own protocol: a numbered question, and
// the answer that carries the same number.
async function tab() {
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let last = 0;
  const waiting = new Map();
  const events = new Map();
  socket.onmessage = (message) => {
    const data = JSON.parse(message.data);
    if (data.id && waiting.has(data.id)) {
      const { resolve, reject } = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error) reject(new Error(data.error.message));
      else resolve(data.result);
    } else if (data.method && events.has(data.method)) {
      events.get(data.method)(data.params);
      events.delete(data.method);
    }
  };
  return {
    send: (method, params = {}) => new Promise((resolve, reject) => (waiting.set(++last, { resolve, reject }), socket.send(JSON.stringify({ id: last, method, params })))),
    once: (method) => new Promise((resolve) => events.set(method, resolve)),
    close: () => socket.close(),
  };
}

const slice = Number(process.env.SLICE) > 0 ? Number(process.env.SLICE) : 0;
if (slice) await mkdir(join(dir, "parts"), { recursive: true });
let wide = 0;
try {
  for (const name of pages) {
    for (const size of WIDTHS) {
      const t = await tab();
      await t.send("Page.enable");
      await t.send("Emulation.setDeviceMetricsOverride", { width: size.width, height: size.height, deviceScaleFactor: size.scale, mobile: size.mobile });
      await t.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: process.env.LIGHT ? "light" : "dark" }] });
      const loaded = t.once("Page.loadEventFired");
      await t.send("Page.navigate", { url: pathToFileURL(join(dir, name)).href });
      await loaded;
      await sleep(150);
      const measured = await t.send("Runtime.evaluate", {
        expression: "JSON.stringify({ page: document.documentElement.scrollWidth, window: innerWidth, height: document.documentElement.scrollHeight })",
        returnByValue: true,
      });
      const m = JSON.parse(measured.result.value);
      const shot = await t.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: size.width, height: Math.min(m.height, 12000), scale: 1 } });
      const file = name.replace(/\.html$/, `-${size.width}.png`);
      await writeFile(join(dir, file), Buffer.from(shot.data, "base64"));
      for (let y = 0, part = 1; slice && y < m.height; y += slice, part++) {
        const piece = await t.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y, width: size.width, height: Math.min(slice, m.height - y), scale: 1 } });
        await writeFile(join(dir, "parts", name.replace(/\.html$/, `-${size.width}-${part}.png`)), Buffer.from(piece.data, "base64"));
      }
      const fits = m.page <= m.window;
      if (!fits) wide++;
      console.log(`${file}  page ${m.page}px wide in a ${m.window}px window, ${m.height}px tall  ${fits ? "fits" : "SCROLLS SIDEWAYS"}`);
      t.close();
    }
  }
} finally {
  browser.kill();
  await sleep(300);
  await rm(profile, { recursive: true, force: true }).catch(() => {});
}
if (wide) {
  console.error(`${wide} page(s) are wider than their window.`);
  process.exit(1);
}
