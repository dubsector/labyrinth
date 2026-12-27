// The Live page: where a dot goes, what is asked for and how often, and that nothing a
// scanner sent becomes more than text. The page's own script runs here with a small
// stand-in for the browser and a clock that is turned by hand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { dashboard } from "../src/dashboard.js";
import { recordHit } from "../src/record.js";
import { spotOf, readSpot } from "../src/distance.js";
import { afterFor } from "../src/classify.js";
import { heading } from "../src/shell.js";
import { THEMES } from "../src/options.js";
import { GATES, LAND, middleOf } from "../src/gates.js";
import { LIVE, KINDS, LIVE_JS, drawnFrom, drawLive, live, placeFor, newest, forgetLive } from "../src/live.js";

const row = (more) => ({ t: 1798300000, ip: "192.0.2.1", path: "/.env", kind: "env", asn: "64500", country: "DE", city: "Berlin", spot: spotOf({ latitude: "52.5", longitude: "13.4", colo: "FRA" }), ms: 12000, stayed: 1, ...more });

test("place and data center go into one number and come out again", () => {
  for (let lat = -90; lat <= 90; lat += 7.3) for (let lon = -180; lon <= 180; lon += 11.7) {
    const { at, gate } = readSpot(spotOf({ latitude: String(lat), longitude: String(lon), colo: "SIN" }));
    assert.ok(Math.abs(at[0] - lat) <= 0.51 && Math.abs(at[1] - lon) <= 0.51, `${lat} ${lon} ${at}`);
    assert.equal(gate, "SIN");
  }
  for (const colo of ["AAA", "ZZZ", "FRA"]) assert.deepEqual(readSpot(spotOf({ colo })), { at: null, gate: colo });
  assert.deepEqual(readSpot(spotOf({ latitude: 90, longitude: 180 })), { at: [90, 180], gate: "" });
  assert.deepEqual(readSpot(spotOf({ latitude: 0, longitude: 0 })), { at: [0, 0], gate: "" });
  // Rows from before hold a 1, and nothing else is read as a place.
  for (const cf of [undefined, null, {}, { latitude: "", longitude: "" }, { latitude: "x", longitude: "1" }, { latitude: 91, longitude: 0 }, { colo: "fra" }, { colo: "FRANKFURT" }]) assert.equal(spotOf(cf), 1);
  for (const n of [1, 0, -5, NaN, undefined, "x", 1e15, Infinity]) assert.equal(readSpot(n), null, String(n));
  assert.ok(Number.isSafeInteger(spotOf({ latitude: 90, longitude: 180, colo: "ZZZ" })));
});

test("a record holds the place to a whole degree and no closer", () => {
  const points = [];
  const hit = { path: "/.env", kind: "env", ip: "192.0.2.1", site: "shop.test", delayMs: 7000, lures: null };
  const env = { LABYRINTH_AE: { writeDataPoint: (p) => points.push(p) } };
  recordHit(env, hit, { cf: { latitude: "52.52437", longitude: "13.41053", colo: "FRA", country: "DE" } }, {});
  assert.deepEqual(readSpot(points[0].doubles[0]), { at: [53, 13], gate: "FRA" });
  assert.ok(!JSON.stringify(points[0]).includes("52.5"));
  recordHit(env, hit, null, {});
  assert.equal(points[1].doubles[0], 1);
  assert.equal(points[1].doubles.length, points[0].doubles.length);
});

test("the gates and the land are where they belong", () => {
  const gates = new Map(GATES.split("|").map((one) => { const [lat, lon, name] = one.slice(3).split(","); return [one.slice(0, 3), [Number(lat), Number(lon), name]]; }));
  assert.ok(gates.size > 300);
  for (const [code, [lat, lon, name]] of gates) assert.ok(/^[A-Z]{3}$/.test(code) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && name, code);
  const near = (code, lat, lon) => assert.ok(Math.abs(gates.get(code)[0] - lat) < 1.5 && Math.abs(gates.get(code)[1] - lon) < 1.5, code);
  near("FRA", 50.1, 8.7); near("SIN", 1.35, 103.8); near("GRU", -23.5, -46.6); near("IAD", 39, -77.5); near("SYD", -33.9, 151.2);
  const land = atob(LAND);
  const isLand = (lat, lon) => { const n = Math.round((89 - lat) / 2) * 180 + Math.round((lon + 179) / 2); return (land.charCodeAt(n >> 3) >> (n & 7)) & 1; };
  for (const [lat, lon] of [[51, 11], [39, -99], [-11, -55], [23, 13], [-25, 133]]) assert.equal(isLand(lat, lon), 1, `${lat} ${lon}`);
  for (const [lat, lon] of [[1, -31], [31, -45], [-31, 85], [21, -161]]) assert.equal(isLand(lat, lon), 0, `${lat} ${lon}`);
});

test("without a place of its own, a dot stands in its country, and each network a little apart", () => {
  const berlin = readSpot(row().spot);
  assert.deepEqual(placeFor(berlin, "FR", 1), [53, 13]);
  const middle = middleOf("DE");
  const spots = new Set();
  for (const asn of [0, 1, 64500, 64501, 4200000000, "x"]) {
    const at = placeFor(null, "DE", asn);
    assert.ok(Math.abs(at[0] - middle[0]) <= 2.1 && Math.abs(at[1] - middle[1]) <= 2.1);
    assert.deepEqual(at, placeFor({ at: null, gate: "FRA" }, "DE", asn));
    spots.add(at.join());
  }
  assert.ok(spots.size >= 4);
  for (const country of ["", "XX", "T1", "constructor", "__proto__", undefined]) assert.equal(placeFor(null, country, 1), null, String(country));
});

test("rows become dots, with the words of the Activity page", () => {
  const said = [];
  const log = console.log;
  console.log = (...words) => said.push(words.join(" "));
  try {
    const bots = drawnFrom([row(), row(), row({ ip: "192.0.2.2", spot: 1, kind: "git", path: "/.git/config", ms: "0", stayed: 0 }), row({ spot: spotOf({ colo: "QQQ" }) }), row({ spot: spotOf({ colo: "QQQ" }), t: 5 })]);
    assert.equal(new Set(bots.map((b) => b.id)).size, 5, "two records alike are two bots");
    assert.deepEqual([bots[0].at, bots[0].gate, bots[0].ms, bots[0].stayed, bots[0].what, bots[0].kind], [[53, 13], "FRA", 12000, true, "Passwords and keys", 0]);
    assert.deepEqual([bots[2].gate, bots[2].stayed, bots[2].kind, KINDS[bots[2].kind][0]], ["", false, 1, "Source code"]);
    assert.deepEqual(bots.slice(3).map((b) => b.gate), ["", ""]);
    assert.equal(said.filter((s) => s.includes("QQQ")).length, 1, "an unknown data center is noted once");
    // The same answer read again has the same names, so the page can leave out what it has.
    assert.deepEqual(drawnFrom([row(), row()]).map((b) => b.id), bots.slice(0, 2).map((b) => b.id));
    // What has no color of its own keeps its own words.
    const other = drawnFrom([row({ path: "/x", kind: "zzz" })], () => "Something else")[0];
    assert.deepEqual([KINDS[other.kind][0], other.what], ["Other", "Something else"]);
    assert.deepEqual(drawnFrom([]), []);
  } finally {
    console.log = log;
  }
  // Every color has a name that the Activity page has too.
  const words = new Set(["/.env", "/.git/config", "/config.json", "/backup.sql", "/wp-login.php", "/admin", "/@fs/x", "/owa/", "/shell.php"].map((path, i) => afterFor(null)(path, ["env", "git", "json", "sql", "html", "login", "vite", "mail", "shell"][i])));
  assert.deepEqual([...words].sort(), KINDS.slice(0, -1).map(([name]) => name).sort());
});

// ---- the dashboard's side -------------------------------------------------------------------

const SECRET = "k".repeat(40);
const sign = (s) => createHmac("sha256", SECRET).update(s).digest("base64url");
const payload = Buffer.from(JSON.stringify({ email: "owner@site.test", at: Date.now(), exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
const COOKIE = `labyrinth_session=${payload}.${sign(payload)}`;
const settings = (more) => ({
  LABYRINTH_ROLE: "dashboard", LABYRINTH_DASHBOARD_PATH: "/", OIDC_ISSUER: "https://id.test", OIDC_CLIENT_ID: "c", OIDC_CLIENT_SECRET: "s", LABYRINTH_COOKIE_SECRET: SECRET, LABYRINTH_ALLOWED_EMAILS: "owner@site.test",
  CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_IGNORE_IPS: "203.0.113.7", LABYRINTH_KV: { get: async () => null, put: async () => {} }, ...more,
});
const ask = (env, path, cookie = COOKIE) => dashboard(new Request(`https://lab.test${path}`, { headers: { ...(cookie && { cookie }), "cf-connecting-ip": "203.0.113.7" } }), env, { waitUntil() {} });
async function withRows(rows, work) {
  const queries = [];
  const before = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith("/openid-configuration")) return Response.json({ issuer: "https://id.test", authorization_endpoint: "https://id.test/authorize", token_endpoint: "https://id.test/token", jwks_uri: "https://id.test/jwks" });
    if (!String(url).includes("analytics_engine/sql")) return new Response("{}", { status: 404 });
    queries.push(String(init.body));
    if (!rows) return new Response("no", { status: 500 });
    return Response.json({ data: /AS spot/.test(String(init.body)) ? rows : [{ n: "77", ms: "3600000" }] });
  };
  forgetLive();
  try { return await work(queries); } finally { globalThis.fetch = before; forgetLive(); }
}

test("only somebody signed in sees any of it", () => withRows([row()], async (queries) => {
  const env = settings();
  assert.equal((await ask(env, "/live", "")).status, 302);
  const shut = await ask(env, "/live/new", "");
  assert.equal(shut.status, 403);
  assert.ok(!(await shut.text()).includes("192.0.2.1"));
  assert.equal(queries.length, 0);
  assert.equal((await ask(env, "/live")).status, 200);
  assert.equal(queries.filter((q) => /AS spot/.test(q)).length, 0, "the page itself asks for no probes");
  const res = await ask(env, "/live/new");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.match(res.headers.get("content-type"), /json/);
  const got = await res.json();
  assert.deepEqual([got.bots.length, got.bots[0].gate, got.hour], [1, "FRA", { n: 77, ms: 3600000 }]);
}));

test("the owner's own visits are left out, and two open pages share a query", () => withRows([row()], async (queries) => {
  const env = settings();
  const now = Date.now();
  await newest(env, now);
  assert.equal(queries.length, 2);
  for (const q of queries) assert.match(q, /203\.0\.113\.7/);
  await newest(env, now + 5000);
  assert.equal(queries.length, 2);
  await newest(env, now + 15000);
  assert.equal(queries.length, 3, "the numbers of the hour are kept longer");
  await newest(env, now + 61000);
  assert.equal(queries.length, 5);
  // Another list of own addresses does not get an answer made with the old one.
  await newest({ ...env, LABYRINTH_IGNORE_IPS: "203.0.113.8" }, now + 61000);
  assert.equal(queries.length, 7);
}));

test("a query that never ends holds up nobody else", async () => {
  const real = globalThis.fetch;
  forgetLive();
  try {
    globalThis.fetch = () => new Promise(() => {});
    newest(settings());
    globalThis.fetch = async () => Response.json({ data: [] });
    const got = await Promise.race([newest(settings()), new Promise((done) => setTimeout(done, 500, "stuck"))]);
    assert.deepEqual(got.bots, []);
  } finally {
    globalThis.fetch = real;
    forgetLive();
  }
});

test("no answer is said as such, and not kept", () => withRows(null, async (queries) => {
  const res = await ask(settings(), "/live/new");
  assert.equal(res.status, 502);
  assert.match((await res.json()).error, /could not be read/);
  const had = queries.length;
  await ask(settings(), "/live/new");
  assert.ok(queries.length > had);
  assert.equal((await ask(settings({ LABYRINTH_AE_TOKEN: "" }), "/live/new")).status, 503);
}));

// ---- colors -----------------------------------------------------------------------------------

test("each color is seen on a panel of every theme", async () => {
  const light = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => { const [high, low] = [light(a), light(b)].sort((x, y) => y - x); return (high + 0.05) / (low + 0.05); };
  let bright = 0;
  for (const theme of Object.keys(THEMES).filter((name) => name !== "system")) {
    const css = heading({ email: "o@site.test", theme }, "", "live");
    const panel = /--panel:(#[0-9a-f]{6})/.exec(css)[1];
    const day = /color-scheme:light/.test(css);
    if (day) bright++;
    assert.equal(day, light(panel) > 0.4, `${theme} says whether it is dark`);
    for (const [name, dark, lit] of KINDS) {
      const c = contrast(day ? lit : dark, panel);
      assert.ok(c >= 3, `${theme}: ${name}: ${c.toFixed(2)}`);
    }
  }
  assert.ok(bright > 0);
  assert.equal(new Set(KINDS.flatMap(([, dark, lit]) => [dark, lit])).size, KINDS.length * 2);
  const html = await (await live(null, {}, { session: { email: "o@site.test" }, base: "", pages: { liveNew: "/live/new", bot: "/bot", live: "/live" } })).text();
  KINDS.forEach(([name, dark, lit], i) => {
    assert.ok(html.includes(`--k${i}:light-dark(${lit},${dark})`));
    assert.ok(html.includes(`.k${i}{background:var(--k${i})}`));
    assert.ok(html.includes(`<i class="spot k${i}"></i>${name}`));
  });
  assert.ok(!/https?:\/\/(?!github\.com|www\.w3\.org)/.test(html.replace(/<footer[\s\S]*/, "")), "nothing comes from another place");
});

// ---- the page's own script ----------------------------------------------------------------------

function browser({ still = false, answer }) {
  let now = 1798300000000;
  const timers = new Map();
  let id = 0, frame = null;
  const asks = [], heard = {}, canvasCalls = { text: [], all: [], strokes: [], bright: [] };
  let broken = "";
  const listen = (list) => (name, fn) => (list[name] = [...(list[name] || []), fn]);
  class El {
    constructor(tag) { Object.assign(this, { tagName: tag.toUpperCase(), children: [], own: "", className: "", style: {}, dataset: {}, title: "", hidden: false, heard: {}, parent: null, clientWidth: 640, width: 1280, height: 1280 }); this.classList = { add: (c) => (this.className += ` ${c}`) }; this.addEventListener = listen(this.heard); }
    get textContent() { return this.own + this.children.map((c) => (typeof c === "string" ? c : c.textContent)).join(""); }
    set textContent(v) { this.children = []; this.own = String(v); }
    set innerHTML(v) { throw new Error("the page writes no HTML"); }
    getBoundingClientRect() { return { left: 0, top: 0, width: 640 }; }
    append(...list) { for (const c of list) { if (c instanceof El) c.parent = this; this.children.push(c); } }
    prepend(c) { c.parent = this; this.children.unshift(c); }
    remove() { this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
    get firstChild() { return this.children[0]; }
    get lastChild() { return this.children[this.children.length - 1]; }
    get isConnected() { return this.top || Boolean(this.parent && this.parent.isConnected); }
    querySelector(tag) { return this.children.find((c) => c.tagName === tag.toUpperCase()) || null; }
    getContext() { return new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === "measureText" ? (s) => ({ width: s.length * 14 }) : (...a) => {
      if (k === "fillText") { canvasCalls.text.push(a); canvasCalls.bright.push(t.globalAlpha); }
      if (k === "stroke") canvasCalls.strokes.push([t.strokeStyle, t.lineWidth]);
      if (k === "arc" && !(a[2] >= 0)) broken = `a circle of ${a[2]}`;
      canvasCalls.all.push([k, ...a]);
    }), set: (t, k, v) => ((t[k] = v), true) }); }
  }
  const named = {};
  for (const name of ["n-now", "n-hour", "n-ms", "n-gates", "globe", "key", "state", "pause", "come", "none"]) { named[name] = new El(name === "come" ? "ol" : "div"); named[name].top = true; }
  for (let i = 0; i < KINDS.length + 1; i++) { const li = new El("li"); if (i < KINDS.length) li.append(new El("b")); named.key.append(li); }
  const body = new El("body"); body.top = true;
  const location = { href: "" };
  const document = { hidden: false, body, activeElement: body, getElementById: (n) => named[n], createElement: (t) => new El(t), addEventListener: listen(heard) };
  const RealDate = Date;
  class Clock extends RealDate { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } }
  const has = { ask: "/live/new", bot: "/bot", home: "/live", ...LIVE, gates: GATES, land: LAND, names: KINDS.map(([n]) => n), mark: [[0, 0, 1]] };
  const window = { devicePixelRatio: 1 };
  const set = (fn, ms) => (timers.set(++id, { at: now + ms, fn }), id);
  new Function("HAS", "document", "window", "matchMedia", "getComputedStyle", "requestAnimationFrame", "fetch", "setTimeout", "clearTimeout", "Date", "addEventListener", "location", LIVE_JS)(
    has, document, window, (q) => ({ matches: still && /motion/.test(q), addEventListener() {} }), (el) => ({ color: el.style.color || "", fontFamily: "x" }), (fn) => (frame = fn), async (url) => (asks.push({ at: now, url }), answer(now)), set, (n) => timers.delete(n), Clock, listen(heard), location,
  );
  const settle = async () => { for (let i = 0; i < 12; i++) await null; };
  return {
    named, document, asks, canvasCalls, settle, location, broken: () => broken, list: () => named.come.children,
    async pass(seconds, step = 1) {
      for (let s = 0; s < seconds; s += step) {
        now += step * 1000;
        for (const [n, t] of [...timers]) if (t.at <= now) { timers.delete(n); t.fn(); }
        await settle();
        if (!document.hidden) { const f = frame; canvasCalls.text = []; canvasCalls.bright = []; canvasCalls.all = []; canvasCalls.strokes = []; f(now); }
      }
    },
    fire(what, on = heard, e = { target: null }) { for (const fn of on[what] || []) fn(e); },
    press() { for (const fn of heard.pointerdown) fn({ target: named.pause }); for (const fn of named.pause.heard.click) fn({}); },
    now: () => now, set: (to) => (now = to),
  };
}
const answers = (rows, hour = { n: 1234567, ms: 7260000 }) => (now) => ({ ok: true, status: 200, json: async () => ({ now, bots: drawnFrom(rows(now)), hour }) });
// Bots that began while the page is open, each a second after the other.
const flood = (from, count, more = () => ({})) => answers((now) => Array.from({ length: count }, (_, i) => row({ ip: `192.0.2.${i}`, t: from + i + 50, ms: 50000, ...more(i) })).filter((r) => r.t <= now / 1000).reverse().slice(0, LIVE.rows));

test("a bot is shown a minute and a half late, with the time it really waited", async () => {
  const start = 1798300000;
  const page = browser({ answer: answers(() => [row({ t: start + 10, ms: 30000 })]) });
  await page.pass(16);
  assert.equal(page.asks.length, 2);
  assert.equal(page.named["n-hour"].textContent, "1,234,567");
  assert.equal(page.named["n-ms"].textContent, "2h 1m");
  assert.match(page.named.state.textContent, /a minute and a half after/);
  assert.equal(page.list().length, 0, "it came 20 seconds before the start, which is shown at 70");
  await page.pass(64);
  assert.equal(page.list().length, 1);
  const line = page.list()[0];
  assert.match(line.textContent, /192\.0\.2\.1 Berlin, DE · gate Frankfurt/);
  assert.match(line.textContent, /0:10stuck/);
  assert.equal(line.firstChild.href, "/bot?ip=192.0.2.1");
  assert.deepEqual([page.named["n-now"].textContent, page.named["n-gates"].textContent], ["1", "1"]);
  assert.equal(page.named.key.children[0].children[0].textContent, "1");
  await page.pass(25);
  assert.match(line.textContent, /30sstayed to the end/);
  assert.deepEqual([page.named["n-now"].textContent, page.named["n-gates"].textContent], ["0", "0"]);
  assert.equal(page.list().length, 1, "the same record is not shown twice");
});

test("what a scanner sent is text, and an odd address is no link", async () => {
  const evil = '"><img src=x onerror=alert(1)>';
  const page = browser({ answer: answers((now) => [row({ t: now / 1000 - 100, path: evil, city: evil, ip: "javascript:alert(1)", country: "<b>" })]) });
  await page.pass(3);
  assert.equal(page.list()[0].firstChild.tagName, "DIV");
  assert.ok(page.list()[0].textContent.includes(evil));
  assert.ok(!drawLive().includes("onerror"));
});

test("nobody looking, nobody asking", async () => {
  const page = browser({ answer: answers(() => []) });
  await page.settle();
  await page.pass(60);
  assert.equal(page.asks.length, 5);
  page.document.hidden = true;
  page.fire("visibilitychange");
  await page.pass(3600, 5);
  assert.equal(page.asks.length, 5);
  page.document.hidden = false;
  page.fire("visibilitychange");
  await page.settle();
  assert.equal(page.asks.length, 6);
  page.press();
  assert.match(page.named.state.textContent, /Paused/);
  assert.equal(page.named.pause.textContent, "Go on");
  await page.pass(600, 5);
  assert.equal(page.asks.length, 6);
  page.press();
  await page.settle();
  assert.equal(page.asks.length, 7);
  assert.equal(page.named.pause.textContent, "Pause");
  // Half an hour without a click, and it stops until the next one.
  await page.pass(LIVE.idle + 600, 5);
  assert.ok(page.asks.length <= 7 + LIVE.idle / LIVE.every + 1, String(page.asks.length));
  assert.match(page.named.state.textContent, /30 minutes without a click/);
  const had = page.asks.length;
  page.fire("pointerdown");
  await page.settle();
  assert.equal(page.asks.length, had + 1);
});

test("four hours in front of it are fewer than 1,500 requests", async () => {
  const page = browser({ answer: answers(() => []) });
  for (let i = 0; i < 24; i++) { await page.pass(600, 5); page.fire("pointerdown"); await page.settle(); }
  assert.ok(page.asks.length > 900 && page.asks.length < 1500, String(page.asks.length));
});

test("an ended session stops it, and a lost answer does not", async () => {
  let status = 502;
  const page = browser({ answer: () => ({ ok: false, status, json: async () => ({}) }) });
  await page.pass(31);
  assert.equal(page.asks.length, 3);
  assert.match(page.named.state.textContent, /Trying again/);
  status = 403;
  await page.pass(15);
  assert.match(page.named.state.textContent, /session has ended/);
  assert.equal(page.named.pause.hidden, true);
  const had = page.asks.length;
  await page.pass(600, 5);
  page.fire("pointerdown");
  await page.settle();
  assert.equal(page.asks.length, had);
});

test("one color for a kind on the globe, in the list and in the key", async () => {
  const kinds = [["env", "/.env"], ["git", "/.git/config"], ["sql", "/backup.sql"], ["login", "/admin"]];
  for (const [kind, path] of kinds) {
    const page = browser({ still: true, answer: answers((now) => [row({ kind, path, t: Math.floor(now / 1000) - 60, ms: 60000 })].slice(0, page && page.asks.length > 1 ? 0 : 1)) });
    await page.settle();
    await page.pass(2);
    const i = KINDS.findIndex(([name]) => name === afterFor(null)(path, kind));
    assert.ok(page.canvasCalls.strokes.some(([color, width]) => color === `var(--k${i})` && width === 6.5), path);
    assert.ok(!page.canvasCalls.strokes.some(([color]) => /--k/.test(color) && color !== `var(--k${i})`));
    const what = page.list()[0].firstChild.children.find((c) => c.className === "what");
    assert.equal(what.children[0].className, `spot k${i}`);
    assert.deepEqual(page.named.key.children.slice(0, KINDS.length).map((li) => li.children[0].textContent), KINDS.map((_, k) => (k === i ? "1" : "")));
    // The color is not the only sign: the kind is there in words.
    assert.ok(page.canvasCalls.text.some(([said]) => said === KINDS[i][0]), KINDS[i][0]);
  }
});

test("with reduced motion nothing moves, and it faces the side they come from", async () => {
  const start = 1798300000;
  const pacific = { spot: spotOf({ latitude: -34, longitude: 151, colo: "SYD" }) };
  const pictures = async (still) => {
    const page = browser({ still, answer: answers(() => [row({ t: start - 5, ms: 60000, ...pacific })]) });
    await page.settle();
    await page.pass(40);
    const one = JSON.stringify(page.canvasCalls.all), was = page.canvasCalls.all;
    const names = page.canvasCalls.text.map(([said]) => said);
    await page.pass(7);
    return { same: one === JSON.stringify(page.canvasCalls.all), names, fresh: /fresh/.test(page.list()[0].firstChild.className) };
  };
  const quiet = await pictures(true);
  assert.deepEqual([quiet.same, quiet.fresh], [true, false]);
  assert.ok(quiet.names.includes("Sydney"), quiet.names.join());
  assert.equal((await pictures(false)).same, false);
});

test("a hang-up is said as one, and nothing is claimed before the first answer", async () => {
  const start = 1798300000;
  const page = browser({ answer: answers(() => [row({ t: start - 95, ms: 400, stayed: 0 }), row({ t: start - 99, ms: 400 }), row({ t: start - 200, ms: 5000, stayed: 0 })]) });
  await page.settle();
  await page.pass(2);
  assert.deepEqual(page.list().map((li) => li.textContent.match(/(under 1s|at once|\d+s)(hung up|answered|stayed to the end)/).slice(1).join(" ")), ["under 1s hung up", "at once answered", "5s hung up"]);
  const none = browser({ answer: () => ({ ok: false, status: 502, json: async () => ({}) }) });
  await none.settle();
  await none.pass(5);
  assert.deepEqual([none.named["n-now"].textContent, none.named["n-gates"].textContent], ["-", "-"]);
  assert.equal(drawLive().match(/<div class="big" id="[a-z-]+">-<\/div>/g).length, 4);
});

test("the clock never runs back, whatever an answer takes", async () => {
  let slow = 0;
  const from = 1798300000 - 90;
  const page = browser({ answer: (now) => { const got = flood(from, 200)(now), late = (slow = slow ? 0 : 2000); return { ...got, json: async () => ({ ...(await got.json()), now: now - late }) }; } });
  await page.settle();
  let before = 0;
  for (let i = 0; i < 90; i++) {
    await page.pass(1);
    const line = page.list().find((li) => /192\.0\.2\.45 /.test(li.textContent));
    const [, m, s] = (line && /(\d+):(\d\d)stuck/.exec(line.textContent)) || [0, 0, 0];
    if (before && !(line && /stuck/.test(line.textContent))) break;
    assert.ok(Number(m) * 60 + Number(s) >= before, "back in time");
    before = Number(m) * 60 + Number(s);
  }
  assert.ok(before > 10);
  assert.equal(page.broken(), "");
});

test("those that came and went while nobody looked are lines, and do not fly in", async () => {
  const start = 1798300000;
  let rows = [];
  const page = browser({ answer: answers(() => rows) });
  await page.settle();
  await page.pass(5);
  page.press();
  await page.pass(1800, 60);
  rows = Array.from({ length: 40 }, (_, i) => row({ ip: `192.0.2.${i}`, t: start + 1500 - i * 10, ms: 5000 }));
  page.press();
  await page.settle();
  assert.equal(page.named.pause.textContent, "Pause", "the button answers at once");
  await page.pass(1);
  assert.equal(page.list().length, LIVE.lines);
  assert.deepEqual(page.named.key.children.slice(0, KINDS.length).map((li) => li.children[0].textContent).join(""), "");
  assert.equal(page.canvasCalls.text.length, 0);
  assert.equal(page.named["n-now"].textContent, "0");
});

test("the list keeps those that are stuck and the line somebody is on", async () => {
  const start = 1798300000;
  const page = browser({ answer: answers((now) => [...Array.from({ length: 45 }, (_, i) => row({ ip: `192.0.2.${i}`, t: Math.min(start - 130 + i, Math.floor(now / 1000)), ms: 900 })).reverse(), row({ ip: "198.51.100.9", t: start - 5, ms: 3000000 })]) });
  await page.settle();
  await page.pass(1);
  assert.equal(page.list().length, LIVE.lines);
  assert.ok(page.list().some((li) => /198\.51\.100\.9 .*stuck/.test(li.textContent)));
  const last = page.list()[LIVE.lines - 2].firstChild;
  page.document.activeElement = last;
  await page.pass(30);
  assert.ok(last.isConnected);
  assert.equal(page.list().length, LIVE.lines);
});

test("many requests of one address are one that is stuck, and a dot leads to its page", async () => {
  const page = browser({ still: true, answer: answers((now) => (page && page.asks.length > 1 ? [] : Array.from({ length: 20 }, () => row({ t: Math.floor(now / 1000) - 60, ms: 60000 })))) });
  await page.settle();
  await page.pass(2);
  assert.equal(page.named["n-now"].textContent, "1");
  // Its dot is the only full circle that is that small.
  const [, x, y] = page.canvasCalls.all.find(([k, , , r]) => k === "arc" && r === 9);
  page.fire("click", page.named.globe.heard, { clientX: 5, clientY: 5 });
  assert.equal(page.location.href, "");
  page.fire("click", page.named.globe.heard, { clientX: x / 2 + 4, clientY: y / 2 - 4 });
  assert.equal(page.location.href, "/bot?ip=192.0.2.1");
});

test("a computer whose clock is set back goes on asking", async () => {
  const page = browser({ answer: answers(() => []) });
  await page.pass(20);
  const had = page.asks.length;
  page.document.hidden = true;
  page.fire("visibilitychange");
  page.set(page.now() - 3600000);
  page.document.hidden = false;
  page.fire("visibilitychange");
  await page.settle();
  assert.equal(page.asks.length, had + 1);
});

test("a bot that asks one thing after the other is one arc that is drawn once, its name stays, and a dot keeps running along it", async () => {
  const start = 1798300000;
  // One visit of 2 to 5 seconds after the other, for 60 seconds, each written down late, and the polls overlap.
  const visits = Array.from({ length: 16 }, (_, i) => ({ seen: start - 60 + i * 4 + (i * 7) % 23, row: row({ t: start - 60 + i * 4, ms: 2000 + (i % 4) * 1000, path: i % 5 === 4 ? "/.git/config" : "/.env", kind: i % 5 === 4 ? "git" : "env" }) }));
  const page = browser({ answer: answers((now) => visits.filter((v) => v.seen <= now / 1000).map((v) => v.row).sort((a, b) => b.t - a.t)) });
  await page.settle();
  let runs = 0, ran = false, there = 0, gone = 0, drawn = 0, length = 0;
  const names = [];
  for (let i = 0; i < 1100; i++) {
    await page.pass(0.1, 0.1);
    const flies = page.canvasCalls.all.some(([k, , , r]) => k === "arc" && r === 10);
    if (flies && !ran) runs++;
    ran = flies;
    const arcs = page.canvasCalls.strokes.filter(([, width]) => width === 6.5);
    assert.ok(arcs.length <= 1);
    // The arc grows from one picture to the next until it is there, and that happens once.
    const whole = arcs.length ? page.canvasCalls.all.filter(([k, , y]) => k === "lineTo" && Math.abs(y - 146) < 0.01).length : 0;
    if (whole && !length) drawn++;
    length = whole;
    const at = page.canvasCalls.text.findIndex(([said]) => said === "Passwords and keys");
    if (arcs.length) { there++; names.push(at < 0 ? 0 : page.canvasCalls.bright[at]); } else if (there) gone++;
    assert.ok(!page.canvasCalls.text.some(([said]) => said === "Source code"), "a single other request does not change its name");
  }
  assert.equal(drawn, 1);
  assert.ok(runs >= 25, String(runs));
  assert.ok(there > 600 && gone > 0, there + " " + gone);
  // It comes, stays, and goes, each once.
  const full = names.indexOf(1), end = names.lastIndexOf(1);
  assert.ok(full >= 0 && full < 10, String(full));
  assert.ok(names.slice(full, end + 1).every((b) => b === 1));
  assert.ok(names.slice(end).every((b, i, all) => !i || b <= all[i - 1]));
  assert.equal(page.named["n-now"].textContent, "0");
});

test("names on the globe never cover each other, and no more than forty arcs are drawn", async () => {
  const near = ["FRA", "AMS", "BRU", "CDG", "LHR", "DUS", "LUX", "ZRH"];
  const kinds = [["env", "/.env"], ["git", "/.git/config"], ["sql", "/backup.sql"], ["login", "/admin"]];
  const page = browser({ still: false, answer: flood(1798300000 - 95, 300, (i) => ({ kind: kinds[i % 4][0], path: kinds[i % 4][1], spot: spotOf({ latitude: 50, longitude: 5 + (i % 5), colo: near[i % near.length] }) })) });
  await page.settle();
  let names = 0, most = 0;
  for (let i = 0; i < 80; i++) {
    await page.pass(1);
    const boxes = page.canvasCalls.text.map(([said, x, y]) => [x, y - 20, x + said.length * 14, y + 6]);
    names = Math.max(names, boxes.length);
    most = Math.max(most, page.canvasCalls.strokes.filter(([, width]) => width === 6.5).length);
    boxes.forEach((a, k) => boxes.slice(k + 1).forEach((b) => assert.ok(a[0] >= b[2] || a[2] <= b[0] || a[1] >= b[3] || a[3] <= b[1], `${a} on ${b}`)));
  }
  assert.ok(names >= 3, String(names));
  // The newest one may be just about to fly.
  assert.ok(most <= LIVE.arcs && most >= LIVE.arcs - 1, String(most));
  assert.ok(page.list().length <= LIVE.lines + 5);
  assert.equal(page.broken(), "");
});
