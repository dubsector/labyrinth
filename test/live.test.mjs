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
import { GATES, LAND } from "../src/gates.js";
import { COASTS, BORDERS, OPEN, LANDS, middleOf } from "../src/lands.js";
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

test("a page that knows some asks only for what came after, and a while before that", () => withRows([row()], async (queries) => {
  const env = settings(), now = 1798300000000, from = () => Number(/>= (\d+)/.exec(queries.filter((q) => /AS spot/.test(q)).at(-1))[1]);
  await newest(env, now);
  assert.equal(from(), 1798300000 - LIVE.back);
  await newest(env, now, 1798300000 - 40);
  assert.ok(from() <= 1798300000 - 40 - LIVE.over && from() > 1798300000 - 40 - LIVE.over - 30);
  const had = queries.length;
  await newest(env, now + 1000, 1798300000 - 39);
  assert.equal(queries.length, had, "two pages that know nearly the same share a query");
  // Never further back than an hour, and nothing but a number gets in.
  for (const odd of [5, -1, NaN]) { forgetLive(); await newest(env, now, odd); assert.equal(from(), 1798300000 - LIVE.back); }
  await ask(env, "/live/new?after=1)%20OR%20(1");
  assert.ok(queries.every((q) => !/OR \(1/.test(q)));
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

// What the page itself sends: its data, and all that has a name in it.
const PAGE = await (await live(null, {}, { session: { email: "o@site.test" }, base: "", pages: { liveNew: "/live/new", bot: "/bot", live: "/live" } })).text();
const SENT = JSON.parse(/const HAS = (\{.*?\});/.exec(PAGE)[1]);
const IDS = [...drawLive().matchAll(/<(\w+)([^>]* id="([a-z-]+)"[^>]*)>/g)].map(([, tag, all, id]) => ({ tag, id, hidden: / hidden/.test(all) }));

function browser({ still = false, wide = 640, answer, room = "" }) {
  let now = 1798300000000;
  const timers = new Map();
  let id = 0, frame = null;
  const asks = [], heard = {}, media = {}, canvasCalls = { text: [], lands: [], all: [], strokes: [], bright: [], filled: [] };
  let broken = "", rect = false, inner = false, round = null;
  const listen = (list) => (name, fn) => (list[name] = [...(list[name] || []), fn]);
  class El {
    constructor(tag) { Object.assign(this, { tagName: tag.toUpperCase(), children: [], own: "", className: "", style: {}, said: {}, dataset: {}, title: "", hidden: false, heard: {}, parent: null, clientWidth: wide, width: 1280, height: 1280 }); this.classList = { add: (c) => (this.className += ` ${c}`) }; this.addEventListener = listen(this.heard); }
    get textContent() { return this.own + this.children.map((c) => (typeof c === "string" ? c : c.textContent)).join(""); }
    set textContent(v) { this.children = []; this.own = String(v); }
    set innerHTML(v) { throw new Error("the page writes no HTML"); }
    setAttribute(name, value) { this.said[name] = value; }
    focus() { document.activeElement = this; }
    getBoundingClientRect() { return { left: 0, top: 0, width: this.tagName === "NAV" ? 44 : 640, height: this.tagName === "NAV" ? 130 : 640 }; }
    get parentNode() { return this.parent; }
    append(...list) { for (const c of list) { if (c instanceof El) c.parent = this; this.children.push(c); } }
    insertBefore(c, other) { c.parent = this; this.children.splice(this.children.indexOf(other), 0, c); }
    prepend(c) { c.parent = this; this.children.unshift(c); }
    remove() { this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
    get firstChild() { return this.children[0]; }
    get lastChild() { return this.children[this.children.length - 1]; }
    get isConnected() { return this.top || Boolean(this.parent && this.parent.isConnected); }
    querySelector(tag) { return this.children.find((c) => c.tagName === tag.toUpperCase()) || null; }
    getContext() { return new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === "measureText" ? (s) => ({ width: s.length * 14 }) : (...a) => {
      // What the globe hides is drawn again, fainter, inside of its circle. That is no line of its own.
      if (k === "beginPath" || k === "rect") rect = k === "rect";
      if (k === "clip" || k === "restore") inner = k === "clip" && !rect;
      if (inner && k !== "clip") return;
      // The names of the countries are the thin ones.
      if (k === "fillText" && /^400/.test(t.font)) canvasCalls.lands.push(a);
      else if (k === "fillText") { canvasCalls.text.push(a); canvasCalls.bright.push(t.globalAlpha); }
      // Circles that are filled, each with how bright it is.
      if (k === "beginPath") round = null;
      if (k === "arc" || k === "ellipse") round = [a[0], a[1], a[2]];
      if (k === "fill" && round) canvasCalls.filled.push([...round, t.globalAlpha]);
      if (k === "stroke") canvasCalls.strokes.push([t.strokeStyle, t.lineWidth, t.globalAlpha]);
      if (k === "arc" && !(a[2] >= 0)) broken = `a circle of ${a[2]}`;
      canvasCalls.all.push([k, ...a]);
    }), set: (t, k, v) => ((t[k] = v), true) }); }
  }
  const named = {};
  for (const { tag, id, hidden } of IDS) { named[id] = new El(tag); named[id].top = true; named[id].hidden = hidden; }
  new El("nav").append(named.closer, named.farther, named.back);
  for (let i = 0; i < KINDS.length + 1; i++) { const li = new El("li"); if (i < KINDS.length) li.append(new El("b")); named.key.append(li); }
  const body = new El("body"); body.top = true;
  const location = { href: "", origin: "https://lab.test" };
  // Connections to the room: each is there at once, and says what a test has it say.
  const sockets = [];
  class WebSocket { constructor(url) { this.url = url; sockets.push(this); } close() { this.shut = true; } say(got) { this.onmessage({ data: JSON.stringify({ now, ...got }) }); } drop() { this.onclose({}); } }
  const document = { hidden: false, body, activeElement: body, getElementById: (n) => named[n], createElement: (t) => new El(t), addEventListener: listen(heard) };
  const RealDate = Date;
  class Clock extends RealDate { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } }
  const has = { ...SENT, mark: [[0, 0, 1]], room };
  const window = { devicePixelRatio: 1 };
  const set = (fn, ms) => (timers.set(++id, { at: now + ms, fn }), id);
  const script = new Function("HAS", "document", "window", "matchMedia", "getComputedStyle", "requestAnimationFrame", "fetch", "setTimeout", "clearTimeout", "Date", "addEventListener", "location", "WebSocket", `${LIVE_JS}
return { arcs, clock, RINGS, OUTER, FULL, DOOR, STEPS, MAZE, WIDE, GATE, R, CX, CY, MARK, HOVER, walls, above, wayFrom, comesOut, reachOf, RUN, LAP, ROUND, turned: () => whirl, zoomed: () => zoom, cityOf: (a) => gates.get(a.gate).name, big: () => big, lie: () => onGlobe().map((a) => ({ a, at: turn(gates.get(a.gate).p) })) };`)(
    has, document, window, (q) => ({ matches: still && /motion/.test(q), addEventListener: listen(media) }), (el) => ({ color: el.style.color || "", fontFamily: "x" }), (fn) => (frame = fn), async (url) => (asks.push({ at: now, url }), answer(now)), set, (n) => timers.delete(n), Clock, listen(heard), location, WebSocket,
  );
  const settle = async () => { for (let i = 0; i < 12; i++) await null; };
  return {
    script, named, document, asks, sockets, media, canvasCalls, settle, location, broken: () => broken, list: () => named.come.children,
    async pass(seconds, step = 1) {
      for (let s = 0; s < seconds; s += step) {
        now += step * 1000;
        for (const [n, t] of [...timers]) if (t.at <= now) { timers.delete(n); t.fn(); }
        await settle();
        if (!document.hidden) { const f = frame; canvasCalls.text = []; canvasCalls.lands = []; canvasCalls.bright = []; canvasCalls.all = []; canvasCalls.strokes = []; canvasCalls.filled = []; f(now); }
      }
    },
    fire(what, on = heard, e = { target: null }) { for (const fn of on[what] || []) fn(e); },
    press() { for (const fn of heard.pointerdown) fn({ target: named.pause }); for (const fn of named.pause.heard.click) fn({}); },
    now: () => now, set: (to) => (now = to),
  };
}
// The dots that run along the lines in a picture: each is a circle with a light one on it.
const runners = (page) => page.canvasCalls.filled.flatMap(([x, y, size, bright], i, all) => { const core = all[i + 1]; return core && core[0] === x && core[1] === y && bright > 0 && size > 3.5 && core[2] < size * 0.51 ? [{ x, y, size, bright }] : []; });
const answers = (rows, hour = { n: 1234567, ms: 7260000 }) => (now) => ({ ok: true, status: 200, json: async () => ({ now, bots: drawnFrom(rows(now)), hour }) });
// From where on a line is to be seen: one from behind the globe first is hidden by it, up to where it
// comes over the edge for the first time. The door is in front, so all after that is in front too.
const seenFrom = (at, point, R) => {
  for (let t = 0; t <= 1; t += 0.0025) { const [x, y] = point(t); if (at[2] > -0.1 || Math.hypot(x - 640, y - 1280 * 0.58) >= R) return t; }
  return 1;
};
// Turns the globe by hand, three degrees at a time, and gives every position a moment.
const around = async (page, steps, work) => {
  const on = hand(page);
  on("pointerdown", finger(3000, 300));
  for (let i = 1; i <= steps; i++) { on("pointermove", finger(3000 - i * 12, 300)); for (let n = 0; n < 6; n++) await page.pass(0.1, 0.1); work(i); }
};
// Bots that began while the page is open, each a second after the other.
const flood = (from, count, more = () => ({})) => answers((now) => Array.from({ length: count }, (_, i) => row({ ip: `192.0.2.${i}`, t: from + i + 50, ms: 50000, ...more(i) })).filter((r) => r.t <= now / 1000).reverse().slice(0, LIVE.rows));

test("a bot is shown a minute and a half late, with the time it really waited", async () => {
  const start = 1798300000;
  const page = browser({ answer: answers(() => [row({ t: start + 10, ms: 30000 })]) });
  await page.pass(16);
  assert.equal(page.asks.length, 2);
  assert.equal(page.named["n-hour"].textContent, "1,234,567");
  assert.equal(page.named["n-ms"].textContent, "2h 1m");
  assert.match(page.named.state.textContent, /^About 90 seconds behind$/);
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

test("with reduced motion only the globe turns, and it begins with the side they come from", async () => {
  const start = 1798300000;
  const pacific = { spot: spotOf({ latitude: -34, longitude: 151, colo: "SYD" }) };
  const pictures = async (still) => {
    const page = browser({ still, answer: answers(() => [row({ t: start - 5, ms: 60000, ...pacific })]) });
    await page.settle();
    await page.pass(40);
    const names = page.canvasCalls.text.map(([said]) => said), at = JSON.stringify(page.canvasCalls.lands);
    // The dot on an arc and the ring around a bot.
    let lively = 0;
    for (let i = 0; i < 35; i++) {
      await page.pass(0.2, 0.2);
      lively += page.canvasCalls.all.filter(([k, , , size]) => k === "arc" && (size === 10 || (size > 9 && size < 45))).length;
    }
    return { turns: at !== JSON.stringify(page.canvasCalls.lands), lively: lively > 0, names, fresh: /fresh/.test(page.list()[0].firstChild.className) };
  };
  const quiet = await pictures(true);
  assert.deepEqual([quiet.turns, quiet.lively, quiet.fresh], [true, false, false]);
  assert.ok(quiet.names.includes("Sydney"), quiet.names.join());
  const full = await pictures(false);
  assert.deepEqual([full.turns, full.lively], [true, true]);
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

test("where a later answer comes quicker than the first one, the dots make up for it little by little", async () => {
  let asked = 0;
  // The first answer takes a second and a half, so the page is that far behind.
  const page = browser({ answer: (now) => { const got = answers(() => [row({ kind: "login", path: "/admin", t: 1798300060, ms: 159000 })])(now), late = asked++ ? 0 : 1500; return { ...got, json: async () => ({ ...(await got.json()), now: now - late }) }; } });
  await page.settle();
  let had = [], most = 0, moved = 0;
  for (let i = 0; i < 900; i++) {
    await page.pass(0.04, 0.04);
    const now = runners(page);
    if (now.length === 1 && had.length === 1) { most = Math.max(most, Math.hypot(now[0].x - had[0].x, now[0].y - had[0].y)); moved++; }
    had = now;
  }
  assert.ok(moved > 300, String(moved));
  assert.ok(most < 34, String(most));
  // And after a while it is right.
  assert.equal(page.script.clock(), page.now() - LIVE.behind * 1000);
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

test("whoever was there in the last ten minutes leaves a line and a dot that fade away, and lead to its page", async () => {
  const start = 1798300000, faint = (page) => page.canvasCalls.all.filter(([k, , , r]) => k === "arc" && r >= 3 && r < 8);
  const sizes = [];
  const page = browser({ still: true, answer: answers(() => [row({ t: start - 90 - 60 }), row({ t: start - 90 - 62 }), row({ ip: "192.0.2.2", t: start - 90 - LIVE.trail - 5 })]) });
  await page.settle();
  await page.pass(3);
  assert.equal(faint(page).length, 1, "one for the same kind of the same bot, and none for the one before that");
  assert.equal(page.named["n-now"].textContent, "0");
  assert.equal(page.canvasCalls.text.length, 0, "it has no name");
  const [, x, y] = faint(page)[0];
  page.fire("click", page.named.globe.heard, { clientX: x / 2, clientY: y / 2 });
  assert.equal(page.location.href, "/bot?ip=192.0.2.1");
  // Held, so that it does not turn away.
  hand(page)("pointerdown", finger(300, 300));
  for (let i = 0; i < 5; i++) { sizes.push(faint(page)[0][3]); await page.pass((LIVE.trail - 70) / 5); }
  assert.equal(faint(page).length, 1);
  sizes.push(faint(page)[0][3]);
  assert.ok(sizes.every((r, i) => !i || r < sizes[i - 1] - 0.3), `it shrinks all the time: ${sizes}`);
  assert.ok(sizes[0] < 7.5 && sizes.at(-1) < 3.2, String(sizes));
  await page.pass(20);
  assert.equal(faint(page).length, 0, "after ten minutes it is gone");
  assert.equal(page.broken(), "");
});

test("a line comes round the edge of the globe bit by bit, whichever way it is turned", async () => {
  const start = 1798300000;
  const page = browser({ still: true, answer: answers(() => [row({ t: start + 200, ms: 400000 }), row({ ip: "192.0.2.7", t: start - 100, path: "/.git/config", kind: "git" })]) }), on = hand(page);
  await page.settle();
  await page.pass(3);
  let hidden = 0, whole = 0;
  on("pointerdown", finger(600, 300));
  for (let i = 1; i <= 220; i++) {
    on("pointermove", finger(600 - i * 8, 300));
    await page.pass(0.04, 0.04);
    const all = page.canvasCalls.all, clips = all.filter(([k]) => k === "clip").length;
    // The line is drawn in every position, never not at all.
    assert.equal(page.canvasCalls.strokes.filter(([, w]) => w === 6.5).length, 1, `position ${i}`);
    clips ? hidden++ : whole++;
  }
  assert.ok(hidden > 40 && whole > 40, hidden + " " + whole);
  assert.equal(page.broken(), "");
});

test("a burst leaves no more trails than the globe can bear, and none of it is lost", async () => {
  const start = 1798300000, rows = Array.from({ length: 200 }, (_, i) => row({ ip: `192.0.2.${i}`, t: start - 100, ms: 900 }));
  const page = browser({ still: true, answer: answers(() => rows) });
  await page.settle();
  await page.pass(6);
  assert.ok(page.canvasCalls.all.filter(([k, , , r]) => k === "arc" && r >= 3 && r < 8).length <= LIVE.trails);
  assert.ok(LIVE.rows >= 200);
  assert.match(page.asks.at(-1).url, /^\/live\/new/);
  await page.pass(15);
  assert.equal(page.asks.at(-1).url, `/live/new?after=${start - 100}`);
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
  const names = [], depths = [];
  for (let i = 0; i < 1100; i++) {
    await page.pass(0.1, 0.1);
    const flies = page.canvasCalls.all.some(([k, , , r]) => k === "arc" && r === 10);
    if (flies && !ran) runs++;
    ran = flies;
    const arcs = page.canvasCalls.strokes.filter(([, width]) => width === 6.5);
    assert.ok(arcs.length <= 1);
    // The arc grows from one picture to the next until it is there, and that happens once.
    const whole = arcs.length ? page.canvasCalls.all.filter(([k, , y]) => k === "lineTo" && Math.abs(y - page.script.DOOR[1]) < 0.01).length : 0;
    if (whole && !length) drawn++;
    length = whole;
    const at = page.canvasCalls.text.findIndex(([said]) => said === "Passwords and keys");
    if (arcs.length) { there++; names.push(at < 0 ? 0 : page.canvasCalls.bright[at]); depths.push(page.script.lie()[0].at[2]); } else if (there) gone++;
    assert.ok(!page.canvasCalls.text.some(([said]) => said === "Source code"), "a single other request does not change its name");
  }
  assert.equal(drawn, 1);
  // One after the other for as long as the arc is there: each runs up and through the maze first.
  assert.ok(runs >= Math.floor(there / 50) && runs >= 13, runs + " in " + there);
  assert.ok(there > 600 && gone > 0, there + " " + gone);
  // It comes, stays, and goes, each once.
  const full = names.indexOf(1), end = names.lastIndexOf(1);
  assert.ok(full >= 0 && full < 10, String(full));
  // The globe turns once in this time. A new visit never touches the name. It only fades and comes up on
  // the other side of its line where that comes round the edge, or goes below the maze: once for each time.
  const fades = names.flatMap((b, i) => (i > full && i <= end && b < 1 && names[i - 1] === 1 ? [i] : []));
  assert.ok(fades.length <= 4 && fades.every((i, n) => (!n || i - fades[n - 1] > 20) && names.indexOf(1, i) - i < 15 && depths[i] < 0.25), fades.map((i) => [i, names.indexOf(1, i) - i, depths[i]].join()).join(" "));
  assert.ok(names.slice(end).every((b, i, all) => !i || b <= all[i - 1]));
  assert.equal(page.named["n-now"].textContent, "0");
});

test("the dots run down to a bot that takes something, once it has asked, and up from one that does not", async () => {
  const start = 1798300000;
  assert.deepEqual([["env", true], ["sql", true], ["rest", true], ["login", false], ["exploit", false], ["html", false], ["zzz", false]].map(([kind, takes]) => drawnFrom([row({ kind })])[0].takes === takes), Array(7).fill(true));
  // Height of the first dot in each picture, for half a minute, and how many run at once. In the maze they are smaller.
  const watch = async (kind, path) => {
    const page = browser({ answer: answers(() => [row({ kind, path, t: start + 60, ms: 60000 })]) });
    await page.settle();
    await page.pass(89);
    const laps = [];
    let had = false, most = 0;
    for (let i = 0; i < 300; i++) {
      await page.pass(0.1, 0.1);
      const dots = page.canvasCalls.all.filter(([k, , , size]) => k === "arc" && [10, 8, 6].some((s) => Math.abs(size - s) < 0.01)), lead = dots.find(([, , , size]) => size === 10);
      if (lead) { if (!had) laps.push([]); laps[laps.length - 1].push(lead[2]); most = Math.max(most, dots.length); }
      had = Boolean(lead);
    }
    return { most, ways: laps.slice(0, -1).filter((lap) => lap.length > 5).map((lap) => (lap[lap.length - 1] > lap[0] ? "down" : "up")) };
  };
  const taker = await watch("env", "/.env"), asker = await watch("login", "/admin");
  assert.ok(taker.ways.length >= 4 && asker.ways.length >= 4, JSON.stringify([taker, asker]));
  assert.deepEqual([taker.ways[0], ...new Set(taker.ways.slice(1))], ["up", "down"]);
  assert.deepEqual([...new Set(asker.ways)], ["up"]);
  assert.deepEqual([taker.most, asker.most], [3, 1]);
  // Where nothing may run, an arrow on the line says it.
  const arrow = async (kind, path) => {
    const page = browser({ still: true, answer: answers(() => [row({ kind, path, t: start + 30, ms: 60000 })]) });
    await page.settle();
    await page.pass(100);
    const all = page.canvasCalls.all, at = all.findIndex(([k], i) => k === "moveTo" && all.slice(i + 1, i + 4).map(([k]) => k).join() === "lineTo,lineTo,closePath");
    assert.ok(at >= 0, kind);
    return all[at][2] > (all[at + 1][2] + all[at + 2][2]) / 2 ? "down" : "up";
  };
  assert.deepEqual([await arrow("env", "/.env"), await arrow("login", "/admin")], ["down", "up"]);
});

test("on a page that asks for nothing any more, a new size or theme changes no bot", async () => {
  const start = 1798300000, long = LIVE.idle - 60, page = browser({ answer: answers(() => [row({ t: start + long, ms: (long + 90) * 1000 })]) });
  await page.settle();
  await page.pass(LIVE.idle + 20, 5);
  assert.match(page.named.state.textContent, /30 minutes without a click/);
  await page.pass(300, 5);
  const strength = () => page.canvasCalls.strokes.filter(([, width]) => width === 6.5).map(([, , alpha]) => alpha > 0.2);
  assert.deepEqual(strength(), [true]);
  for (const [what, on] of [["resize"], ["change", page.media]]) {
    for (let i = 0; i < 12; i++) { page.fire(what, on); await page.pass(1); }
    assert.deepEqual(strength(), [true], what);
  }
});

// Bots that come and go, each after so many things at once, or one to six of them. The same seed gives
// the same bots. As the page asks again it hears of those that have come since.
const comeAndGo = (count, every, stay, things, seed) => {
  const next = (n) => (seed = (seed * 48271) % 2147483647) % n, kinds = [["env", "/.env"], ["login", "/admin"], ["sql", "/dump.sql"], ["exploit", "/x"], ["git", "/.git/config"], ["json", "/config.json"]];
  const all = Array.from({ length: count }, (_, i) => {
    const from = 1798300000 - 100 + Math.floor(i * every), spot = spotOf({ latitude: next(100) - 40, longitude: next(360) - 180, colo: "" }), first = next(6);
    return Array.from({ length: things || 1 + next(6) }, (_, n) => { const [kind, path] = kinds[(first + n) % 6], ms = (5 + next(stay)) * 1000; return row({ ip: "192.0.2." + i, kind, path, spot, t: from + ms / 1000, ms }); });
  }).flat();
  return answers((now) => all.filter((r) => r.t - r.ms / 1000 <= now / 1000 - 60).sort((a, b) => b.t - a.t).slice(0, LIVE.rows));
};

// The arcs in the last picture, each with the width of its middle line, and where they are half way.
const arcsOf = (page) => {
  const out = [], all = page.canvasCalls.all;
  let at = 0;
  all.forEach(([k, x, y], i) => { if (k === "moveTo") at = i; if (k === "lineTo" && i === at + 13 && all.slice(at + 1, i).every(([k]) => k === "lineTo")) out.push([x, y]); });
  const wide = page.canvasCalls.strokes.filter((_, i, list) => i >= 2 && Math.abs(list[i - 2][1] / list[i][1] - 22 / 6.5) < 0.01 && Math.abs(list[i - 1][1] / list[i][1] - 12 / 6.5) < 0.01).map(([color, width]) => [color, width]);
  return { wide, ways: out };
};
const atOnce = (start, list) => answers(() => list.flatMap(([kind, path, count, ms, begin = 0]) => Array.from({ length: count }, (_, i) => row({ kind, path: `${path}${i}`, t: start + begin + ms / 1000, ms }))).sort((a, b) => b.t - a.t));

test("a bot that is after several things at once has an arc for each kind, thicker for more of them, with their number", async () => {
  const start = 1798300000 - 85;
  const page = browser({ answer: atOnce(start, [["env", "/.env.", 6, 40000], ["git", "/.git/", 3, 40000], ["sql", "/dump.sql", 1, 40000]]) });
  await page.settle();
  let before = null, most = 0;
  const begins = new Map();
  for (let i = 0; i < 300; i++) {
    await page.pass(0.1, 0.1);
    const { wide } = arcsOf(page), by = new Map(wide);
    assert.equal(by.size, wide.length, "no two of one kind");
    for (const color of by.keys()) if (!begins.has(color)) begins.set(color, i);
    // It grows little by little.
    if (before) for (const [color, width] of by) if (before.has(color)) assert.ok(Math.abs(width - before.get(color)) < 1.4, width + " after " + before.get(color));
    before = by;
    most = Math.max(most, wide.length);
  }
  assert.equal(most, 3);
  // They set off one after the other, so that their dots do not go through the maze as one.
  const at = [...begins.values()];
  assert.ok(at[1] - at[0] >= 6 && at[2] - at[1] >= 6 && at[2] - at[0] <= 16, at.join());
  const { wide } = arcsOf(page), [env, git, sql] = [...before.values()].sort((a, b) => b - a);
  assert.equal(wide.length, 3);
  assert.ok(env > git && git > sql && sql === 6.5, [env, git, sql].join());
  const said = page.canvasCalls.text.map(([one]) => one);
  for (const one of ["Passwords and keys", "Source code", "Backups and database dumps", " ×6", " ×3"]) assert.ok(said.includes(one), one + " in " + said.join());
  assert.ok(!said.includes(" ×1"));
  // One bot, and one dot.
  assert.equal(page.named["n-now"].textContent, "1");
  assert.deepEqual(page.named.key.children.slice(0, 4).map((li) => li.children[0].textContent), ["1", "1", "", "1"]);
  await page.pass(60);
  assert.deepEqual(arcsOf(page).wide, []);
  assert.equal(page.broken(), "");
});

test("what overlaps by a second is still one after the other, and one more at the same time moves to its own arc", async () => {
  const start = 1798300000 - 85;
  // A password file for 20 seconds, then source code for 30, and in the middle of that passwords again.
  const page = browser({ answer: atOnce(start, [["env", "/.env", 1, 20000], ["git", "/.git/config", 1, 30000, 19], ["env", "/.env.old", 1, 15000, 30]]) });
  await page.settle();
  const seen = [];
  for (let i = 0; i < 50; i++) { await page.pass(1); seen.push(arcsOf(page).wide.length); }
  assert.equal(Math.max(...seen.slice(0, 32)), 1, seen.join());
  assert.equal(seen[40], 2, seen.join());
  assert.ok(seen.every((n, i) => !i || Math.abs(n - seen[i - 1]) <= 1), seen.join());
});

test("names on the globe never cover each other, and no more than forty arcs are drawn", async () => {
  const near = ["FRA", "AMS", "BRU", "CDG", "LHR", "DUS", "LUX", "ZRH"];
  const kinds = [["env", "/.env"], ["git", "/.git/config"], ["sql", "/backup.sql"], ["login", "/admin"]];
  const page = browser({ still: false, answer: flood(1798300000 - 95, 300, (i) => ({ kind: kinds[i % 4][0], path: kinds[i % 4][1], spot: spotOf({ latitude: 50, longitude: 5 + (i % 5), colo: near[i % near.length] }) })) });
  await page.settle();
  let names = 0, most = 0, lands = 0;
  for (let i = 0; i < 80; i++) {
    await page.pass(1);
    const boxes = [...page.canvasCalls.text.map(([said, x, y]) => [x, y - 20, x + said.length * 14, y + 6]), ...page.canvasCalls.lands.map(([said, x, y]) => [x, y - 12, x + said.length * 14, y + 12])];
    lands = Math.max(lands, page.canvasCalls.lands.length);
    // Nor do they go under the buttons, which are at the top on the right.
    for (const [, top, right] of boxes) assert.ok(right <= 1280 - 88 || top >= 260);
    if (i === 40) for (const fn of page.named.closer.heard.click) fn({});
    names = Math.max(names, boxes.length);
    most = Math.max(most, page.canvasCalls.strokes.filter(([, width]) => width === 6.5).length);
    boxes.forEach((a, k) => boxes.slice(k + 1).forEach((b) => assert.ok(a[0] >= b[2] || a[2] <= b[0] || a[1] >= b[3] || a[3] <= b[1], `${a} on ${b}`)));
  }
  assert.ok(names >= 3, String(names));
  assert.ok(lands >= 5, String(lands));
  // The newest one may be just about to fly.
  assert.ok(most <= LIVE.arcs && most >= LIVE.arcs - 1, String(most));
  assert.ok(page.list().length <= LIVE.lines + 5);
  assert.equal(page.broken(), "");
});

const four = [["env", "/.env", 39, -77, "IAD"], ["login", "/admin", -23, -46, "GRU"], ["sql", "/backup.sql", 51, 0, "LHR"], ["exploit", "/x", -26, 28, "JNB"]];
const fromFour = (places = four) => answers(() => places.map(([kind, path, latitude, longitude, colo], i) => row({ ip: "192.0.2." + i, kind, path, t: 1798300600, ms: (720 - i) * 1000, spot: spotOf({ latitude, longitude, colo }) })));

test("a name on the globe is next to its own line, also on a phone", async () => {
  const page = browser({ wide: 390, answer: fromFour() });
  await page.settle();
  await page.pass(12, 0.1);
  let names = 0;
  await around(page, 90, (i) => {
    const { lie, wayFrom, R, big } = page.script, size = big();
    for (const { a, at } of lie()) {
      const said = page.canvasCalls.text.find(([what], n) => what === a.what && page.canvasCalls.bright[n] > 0.5);
      if (!said) continue;
      // Its dot is before it or after it, on the side of the line.
      const end = said[1] + a.what.length * 14, dots = [said[1] - size / 2, end + size / 2].filter((x) => page.canvasCalls.filled.some((one) => Math.hypot(one[0] - x, one[1] - said[2] + size * 0.34) < 0.01));
      assert.equal(dots.length, 1);
      const point = wayFrom(at, a.beside, R), from = seenFrom(at, point, R), box = [Math.min(said[1], dots[0] - size / 2), said[2] - size * 0.8, Math.max(end, dots[0] + size / 2), said[2] + size * 0.2];
      let near = 1e9;
      for (let t = from; t <= 1; t += 0.01) { const [x, y] = point(t); near = Math.min(near, Math.hypot(Math.max(box[0] - x, 0, x - box[2]), Math.max(box[1] - y, 0, y - box[3]))); }
      names++;
      assert.ok(near < size * 1.5, [i, a.what, near].join());
    }
  });
  assert.ok(names > 250, String(names));
});

// Where the names are in a picture: what they say, where they begin, how bright they are.
const namesIn = (page) => page.canvasCalls.text.map(([said, x, y], i) => ({ said, x, y, bright: page.canvasCalls.bright[i] })).filter(({ bright }) => bright > 0);
const onEachOther = (names, size) => names.some((a, i) => names.slice(i + 1).some((b) => a.x < b.x + b.said.length * 14 && b.x < a.x + a.said.length * 14 && Math.abs(a.y - b.y) < size * 0.8));

test("a name on the globe never leaps: it fades, comes up elsewhere, and stays there for a while", async () => {
  for (const wide of [680, 332]) {
    const page = browser({ wide, answer: fromFour() });
    await page.settle();
    await page.pass(4, 0.1);
    const size = page.script.big(), had = new Map(), top = new Map(), last = new Map(), quick = [], leaps = [], sudden = [];
    let there = 0, pictures = 0;
    // A name that leaps or goes does so for good reason, but not twice within 0.6 seconds.
    const change = (said, i, list) => { list.push(i + " " + said); if (i - (last.get(said) ?? -99) <= 15) quick.push(i + " " + said); last.set(said, i); };
    for (let i = 0; i < 2700; i++) {
      await page.pass(0.04, 0.04);
      const names = namesIn(page), now = new Map(names.map((one) => [one.said, one]));
      assert.ok(!onEachOther(names, size), i + ": " + JSON.stringify(names));
      for (const [said, one] of now) {
        const before = had.get(said);
        if (before && Math.hypot(one.x - before.x, one.y - before.y) > 30) change(said, i, leaps);
        top.set(said, Math.max(top.get(said) || 0, one.bright));
      }
      for (const [said, { bright }] of had) if (!now.has(said)) { if (bright > 0.5) change(said, i, sudden); else if (top.get(said) > 0.5) change(said, i, []); top.set(said, 0); }
      had.clear();
      for (const [said, one] of now) had.set(said, one);
      pictures++;
      there += names.filter(({ said, bright }) => said.length > 11 && bright > 0.3).length;
    }
    assert.deepEqual([leaps, quick], [[], []], "on a page of " + wide);
    // Only where a line swings round fast may another name come upon one before it has faded.
    assert.ok(sudden.length <= 2, sudden.join());
    assert.ok(there / pictures > (wide > 600 ? 3.6 : 3), there / pictures + " of 4 names on a page of " + wide);
  }
});

test("the mark hovers over the middle of the maze, goes up and down a little, and stands still with reduced motion", async () => {
  for (const still of [false, true]) {
    const page = browser({ still, answer: quiet }), { MARK, MAZE, HOVER, WIDE, ROUND, DOOR } = page.script, heights = [];
    // In here the mark is only its first square, on the left at the top of sixteen by sixteen.
    const k = page.named.globe.width / 1280, cell = Math.round(k * 7), mark = () => page.canvasCalls.all.filter(([k, , , w, h]) => k === "rect" && w === cell && h === cell);
    await page.settle();
    for (let i = 0; i < ROUND / 100; i++) {
      await page.pass(0.1, 0.1);
      const [[, x, y], ...more] = mark();
      assert.deepEqual([more.length, x], [0, MARK[0] * k - cell * 8]);
      heights.push(y / k + (cell * 8) / k);
    }
    const [top, low] = [Math.min(...heights), Math.max(...heights)];
    if (still) assert.ok(top === low && Math.abs(top - MARK[1]) <= HOVER, top + " to " + low);
    else {
      assert.ok(Math.abs(MARK[1] - HOVER - top) < 0.1 && Math.abs(MARK[1] + HOVER - low) < 0.1, top + " to " + low);
      // Softly, and six times while the maze turns once.
      assert.ok(heights.every((y, i) => !i || Math.abs(y - heights[i - 1]) < 1));
      assert.equal(heights.filter((y, i) => i && y >= MARK[1] && heights[i - 1] < MARK[1]).length, 6);
    }
    // It is over the middle of the maze, and its chin never reaches the door.
    assert.ok(HOVER > 0 && MARK[0] === MAZE[0] && low + 64 < DOOR[1] && Math.abs(MARK[1] - MAZE[1]) < WIDE / 2, [top, low, DOOR[1]].join());
  }
});

test("names that somebody pushes onto each other by turning the globe do not lie on each other", async () => {
  const page = browser({ wide: 390, answer: fromFour() });
  await page.settle();
  await page.pass(12, 0.1);
  const on = hand(page);
  on("pointerdown", finger(3000, 300));
  for (let i = 1; i <= 400; i++) {
    on("pointermove", finger(3000 - i * 4, 300));
    await page.pass(0.04, 0.04);
    const names = namesIn(page);
    assert.ok(!onEachOther(names, page.script.big()), i + ": " + JSON.stringify(names));
  }
});

test("where many bots are after the same, their names leave room for those of the cities", async () => {
  const cities = [[51, 0, "LHR"], [49, 2, "CDG"], [50, 8, "FRA"], [52, 5, "AMS"], [59, 18, "ARN"], [40, -4, "MAD"], [42, 12, "FCO"], [56, 38, "DME"], [48, 16, "VIE"], [38, 24, "ATH"]], page = browser({ wide: 390, answer: fromFour(cities.map((city, i) => [...four[i % 2], ...city].filter((_, n) => n < 2 || n > 4))) });
  await page.settle();
  await page.pass(12, 0.1);
  let written = 0, could = 0;
  await around(page, 90, () => {
    for (const { a, at } of page.script.lie()) if (at[2] > 0.25) { could++; if (page.canvasCalls.text.some(([what]) => what === page.script.cityOf(a))) written++; }
  });
  // The names of the lines have to be between the door and these cities. That is little room on a phone,
  // so not all get one. Where the lines take no care of the cities it is less than half of them.
  assert.ok(could > 100 && written / could > 0.54, written + " of " + could);
});

test("the maze, the mark and the lines stay on top of the globe at every step of the zoom", async () => {
  const page = browser({ answer: fromFour() }), on = hand(page), { DOOR, MAZE, WIDE, MARK, R, CX, CY, above, wayFrom, lie, zoomed } = page.script;
  await page.settle();
  await page.pass(5, 0.1);
  const had = lie().map(({ at, a }) => [at, a.beside]), steps = new Set();
  for (let i = 0; i < 12; i++) {
    const zoom = zoomed();
    steps.add(zoom);
    // Seen from the middle of the globe, all of it is as far out as before, in parts of the globe.
    for (const p of [DOOR, MAZE, MARK]) { const [x, y] = above(p); assert.ok(Math.abs((x - CX) / zoom - (p[0] - CX)) < 1e-6 && Math.abs((y - CY) / zoom - (p[1] - CY)) < 1e-6); }
    for (const [at, beside] of had) {
      const [x, y] = wayFrom(at, beside, R * zoom)(1), [dx, dy] = above(DOOR);
      assert.ok(Math.hypot(x - dx, y - dy) < 1e-6, zoom + ": " + [x, y, dx, dy].join());
    }
    // The mark is drawn there and as large, or not at all where the maze is out of the picture.
    await page.pass(0.1, 0.1);
    const k = page.named.globe.width / 1280, cell = Math.max(1, Math.round(k * 7 * zoom));
    const mark = page.canvasCalls.all.filter(([what, , , w, h]) => what === "rect" && w === cell && h === cell);
    assert.equal(mark.length, above(MAZE)[1] + WIDE * zoom > 0 ? 1 : 0, String(zoom));
    if (mark.length) assert.ok(Math.abs(mark[0][1] - (above(MARK)[0] * k - cell * 8)) <= 1, zoom + ": " + mark[0]);
    on("keydown", { key: "+" });
    await page.pass(1, 0.1);
  }
  assert.ok(steps.size > 5 && Math.min(...steps) === 1 && Math.max(...steps) === 12, [...steps].join());
});

test("every line is an arch that comes up to the entrance from below, and no dot goes into the maze", async () => {
  const page = browser({ answer: fromFour() }), { DOOR, MAZE, WIDE, R, wayFrom, lie } = page.script;
  await page.settle();
  assert.ok(DOOR[0] === MAZE[0] && DOOR[1] > MAZE[1] && DOOR[1] < 1280 * 0.58 - R);
  let dots = 0;
  await around(page, 60, (i) => {
    for (const { at, a } of lie()) for (let t = 0; t <= 1; t += 0.02) assert.ok(wayFrom(at, a.beside, R)(t)[1] >= DOOR[1] - 1e-6, [i, at, t].join());
    for (const { x, y } of runners(page)) { dots++; assert.ok(y >= DOOR[1] - 1e-6, [i, x, y].join()); }
  });
  assert.ok(dots > 100, String(dots));
});

test("the arrow that says which way stands on the part of the line that is to be seen", async () => {
  const page = browser({ still: true, answer: fromFour() });
  await page.settle();
  await page.pass(5, 0.1);
  let arrows = 0;
  await around(page, 90, (i) => {
    const { lie, wayFrom, R } = page.script, all = page.canvasCalls.all, lines = lie().map(({ at, a }) => [at, wayFrom(at, a.beside, R)]);
    all.forEach(([k, x, y], n) => {
      if (k !== "moveTo" || all.slice(n + 1, n + 4).map(([k]) => k).join() !== "lineTo,lineTo,closePath") return;
      const middle = [x, y].map((v, d) => v / 2 + (all[n + 1][d + 1] + all[n + 2][d + 1]) / 4);
      // The line that it is on, and where.
      let best = [1e9];
      for (const [at, point] of lines) for (let t = 0.05; t < 0.97; t += 0.0025) { const far = Math.hypot(point(t)[0] - middle[0], point(t)[1] - middle[1]); if (far < best[0]) best = [far, at, point, t]; }
      const [far, at, point, t] = best;
      arrows++;
      assert.ok(far < 1.5, i + ": " + far);
      if (at[2] < -0.2) assert.ok(t > seenFrom(at, point, R), [i, at, t, seenFrom(at, point, R)].join());
    });
  });
  assert.ok(arrows > 250, String(arrows));
});

// ---- turned by hand -------------------------------------------------------------------------------

// Where the middle of the picture lies on the globe: the country whose name is nearest to it.
const spotAt = (page, said) => { const at = page.canvasCalls.lands.find(([name]) => name === said); return at && [at[1] + said.length * 7, at[2]]; };
const finger = (x, y, more = {}) => ({ pointerId: 1, button: 0, buttons: 1, clientX: x, clientY: y, pointerType: "mouse", ...more });
const hand = (page) => (what, e) => { const heard = { stopped: 0, preventDefault() { heard.stopped++; }, ...e }; page.fire(what, page.named.globe.heard, heard); return heard.stopped; };
const quiet = answers(() => []);

test("the lines and the names of the countries are whole", () => {
  for (const [packed, least] of [[COASTS, 100], [BORDERS, 200], [OPEN, 5]]) {
    const bytes = Buffer.from(packed, "base64");
    let at = 0, lines = 0;
    const next = () => { let n = 0, bit = 0, byte; do { byte = bytes[at++]; n += (byte & 127) * 2 ** bit; bit += 7; } while (byte > 127); return n % 2 ? -(n + 1) / 2 : n / 2; };
    while (at < bytes.length) {
      const count = next();
      assert.ok(count >= 2);
      let [lon, lat] = [0, 0];
      for (let i = 0; i < count; i++) { lon += next(); lat += next(); assert.ok(Math.abs(lon) <= 1800 && Math.abs(lat) <= 900, lon + "," + lat); }
      lines++;
    }
    assert.equal(at, bytes.length);
    assert.ok(lines >= least, String(lines));
  }
  const all = LANDS.split(" ");
  assert.equal(new Set(all.map((one) => one.slice(0, 2))).size, all.length);
  for (const one of all) assert.match(one, /^[A-Z]{2}-?\d{1,2}(\.\d)?,-?\d{1,3}(\.\d)?(,\d)?$/);
  // The large ones come first, and the smallest are only named from near.
  assert.deepEqual(all.map((one) => Number(one.split(",")[2] || 10)), all.map((one) => Number(one.split(",")[2] || 10)).sort((a, b) => a - b));
  for (const code of ["VA", "LI", "MC", "SM"]) assert.ok(Number(all.find((one) => one.startsWith(code)).split(",")[2]) >= 7, code);
});

test("the dots are on land and not in the sea", () => {
  const bits = Buffer.from(LAND, "base64");
  const land = (lat, lon) => { const i = Math.round((89 - lat) / 2) * 180 + Math.round((lon + 179) / 2); return (bits[i >> 3] >> (i & 7)) & 1; };
  for (const at of [[67, 101], [65, 121], [69, 131], [67, 41], [65, -19], [67, -51], [51, 11], [-25, 135], [-9, -51], [41, -101], [-89, 1]]) assert.equal(land(...at), 1, at.join());
  for (const at of [[67, -1], [67, -5], [69, 1], [65, -5], [69, -61], [67, -59], [1, -31], [-41, 1], [31, -151]]) assert.equal(land(...at), 0, at.join());
});

test("the globe follows the mouse, and turns by itself again a while after", async () => {
  const page = browser({ answer: quiet }), on = hand(page);
  await page.settle();
  await page.pass(2);
  const before = spotAt(page, "Brazil");
  assert.ok(before, "Brazil is in front");
  on("pointerdown", finger(300, 300));
  assert.equal(page.named.globe.className, "held");
  on("pointermove", finger(330, 280));
  await page.pass(1);
  const after = spotAt(page, "Brazil");
  // Thirty pixels of the page are sixty of the picture, and near the middle the ground stays under the hand.
  assert.ok(after[0] - before[0] > 35 && after[0] - before[0] < 65, String(after[0] - before[0]));
  assert.ok(before[1] - after[1] > 20 && before[1] - after[1] < 45, String(before[1] - after[1]));
  // It is held.
  await page.pass(60);
  assert.deepEqual(spotAt(page, "Brazil"), after);
  on("pointerup", finger(330, 280));
  assert.equal(page.named.globe.className, "");
  await page.pass(7);
  assert.deepEqual(spotAt(page, "Brazil"), after);
  await page.pass(4);
  assert.notDeepEqual(spotAt(page, "Brazil"), after, "it turns again after about eight seconds");
  await page.pass(60);
  assert.notDeepEqual(spotAt(page, "Brazil"), after);
  assert.equal(page.broken(), "");
});

test("a finger that scrolls the page over the globe does not stop it", async () => {
  const page = browser({ answer: quiet }), on = hand(page), touch = (x, y) => finger(x, y, { pointerType: "touch" });
  await page.settle();
  await page.pass(2);
  const turns = async () => { const at = spotAt(page, "Brazil"); await page.pass(3); return JSON.stringify(at) !== JSON.stringify(spotAt(page, "Brazil")); };
  on("pointerdown", touch(300, 300));
  on("pointermove", touch(301, 290));
  on("pointercancel", touch(301, 290));
  assert.equal(await turns(), true);
  on("pointerdown", touch(300, 300));
  on("pointermove", touch(320, 300));
  on("pointerup", touch(320, 300));
  await page.pass(1);
  assert.equal(await turns(), false, "but one that turned it does");
});

test("it goes on turning when nothing is asked for any more, but not while it is paused", async () => {
  const page = browser({ answer: quiet });
  await page.settle();
  await page.pass(LIVE.idle + 60, 5);
  const asks = page.asks.length, at = JSON.stringify(page.canvasCalls.lands);
  await page.pass(5);
  assert.equal(page.asks.length, asks);
  assert.match(page.named.state.textContent, /30 minutes without a click/);
  assert.notEqual(JSON.stringify(page.canvasCalls.lands), at);
  page.press();
  page.press();
  assert.match(page.named.state.textContent, /^Paused/);
  page.canvasCalls.lands = [];
  await page.pass(5);
  assert.deepEqual(page.canvasCalls.lands, []);
});

test("it never turns over its poles", async () => {
  const page = browser({ answer: quiet }), on = hand(page);
  await page.settle();
  await page.pass(1);
  on("pointerdown", finger(300, 300));
  for (let i = 1; i <= 40; i++) on("pointermove", finger(300, 300 + i * 60));
  await page.pass(1);
  assert.ok(spotAt(page, "Greenland") || spotAt(page, "Canada") || spotAt(page, "Russia"));
  assert.equal(page.broken(), "");
});

test("the end of a drag is no click on a bot", async () => {
  const page = browser({ still: true, answer: answers((now) => [row({ t: Math.floor(now / 1000) - 5, ms: 200000 })]) }), on = hand(page);
  await page.settle();
  await page.pass(3);
  const dot = page.canvasCalls.all.filter(([k, , , size]) => k === "arc" && size === 9).at(-1), at = [dot[1] / 2, dot[2] / 2];
  on("pointerdown", finger(at[0] - 40, at[1]));
  on("pointermove", finger(...at));
  on("pointerup", finger(...at));
  await page.pass(1);
  const now = page.canvasCalls.all.filter(([k, , , size]) => k === "arc" && size === 9).at(-1);
  on("click", finger(now[1] / 2, now[2] / 2));
  assert.equal(page.location.href, "");
  on("pointerdown", finger(now[1] / 2, now[2] / 2));
  on("pointerup", finger(now[1] / 2, now[2] / 2));
  on("click", finger(now[1] / 2, now[2] / 2));
  assert.match(page.location.href, /^\/bot\?/);
});

test("the wheel scrolls the page until the globe was clicked, and at the ends of the zoom", async () => {
  const page = browser({ answer: quiet }), on = hand(page), wheel = (deltaY, more = {}) => on("wheel", { deltaY, deltaMode: 0, ctrlKey: false, ...more });
  await page.settle();
  await page.pass(1);
  assert.equal(wheel(-100), 0);
  on("pointerdown", finger(300, 300));
  on("pointerup", finger(300, 300));
  assert.equal(wheel(100), 0, "it cannot be smaller");
  assert.equal(wheel(-100), 1);
  assert.equal(page.named.back.hidden, false);
  assert.equal(page.named.globe.style.touchAction, "none");
  let turns = 0;
  while (wheel(-100)) assert.ok(turns++ < 100);
  assert.equal(page.named.closer.said["aria-disabled"], "true");
  on("pointerleave", finger(0, 0));
  assert.equal(wheel(100), 0, "the mouse was elsewhere since");
  assert.equal(wheel(100, { ctrlKey: true }), 1, "two fingers on a touchpad");
  page.named.back.focus();
  for (const fn of page.named.back.heard.click) fn({});
  assert.equal(page.document.activeElement, page.named.globe, "whoever uses the keyboard is not lost");
  assert.equal(page.named.back.hidden, true);
  assert.equal(page.named.farther.said["aria-disabled"], "true");
  assert.equal(page.named.globe.style.touchAction, "");
});

test("two fingers zoom, and one that is lifted leaves the other turning", async () => {
  const page = browser({ answer: quiet }), on = hand(page);
  await page.settle();
  await page.pass(1);
  on("pointerdown", finger(300, 300, { pointerId: 1, pointerType: "touch" }));
  on("pointerdown", finger(340, 300, { pointerId: 2, pointerType: "touch" }));
  on("pointermove", finger(420, 300, { pointerId: 2, pointerType: "touch" }));
  assert.equal(page.named.back.hidden, false);
  on("pointerup", finger(420, 300, { pointerId: 2, pointerType: "touch" }));
  assert.equal(page.named.globe.className, "held");
  on("pointercancel", finger(300, 300, { pointerId: 1, pointerType: "touch" }));
  assert.equal(page.named.globe.className, "");
  await page.pass(1);
  assert.equal(page.broken(), "");
});

test("small steps of a wheel or of two fingers add up", async () => {
  const page = browser({ answer: quiet }), on = hand(page);
  await page.settle();
  await page.pass(1);
  for (let i = 0; i < 40; i++) on("wheel", { deltaY: -2, deltaMode: 0, ctrlKey: true });
  assert.equal(page.named.back.hidden, false);
  for (const fn of page.named.back.heard.click) fn({});
  on("pointerdown", finger(300, 300, { pointerId: 1, pointerType: "touch" }));
  on("pointerdown", finger(400, 300, { pointerId: 2, pointerType: "touch" }));
  for (let i = 1; i <= 60; i++) on("pointermove", finger(400 + i, 300, { pointerId: 2, pointerType: "touch" }));
  assert.equal(page.named.back.hidden, false);
});

test("a finger that scrolls the page over the globe does not tip it", async () => {
  const page = browser({ answer: quiet }), on = hand(page), touch = { pointerType: "touch" };
  await page.settle();
  await page.pass(1);
  const before = spotAt(page, "Brazil");
  on("pointerdown", finger(300, 300, touch));
  on("pointermove", finger(300, 240, touch));
  on("pointercancel", finger(300, 240, touch));
  await page.pass(1);
  // It turns on, and a second of that is next to nothing up or down.
  assert.ok(Math.abs(spotAt(page, "Brazil")[1] - before[1]) < 2);
  assert.equal(page.named.back.hidden, true);
});

test("a mouse button that was let go somewhere else no longer holds the globe", async () => {
  const page = browser({ answer: quiet }), on = hand(page);
  await page.settle();
  await page.pass(1);
  on("pointerdown", finger(300, 300));
  on("pointermove", finger(310, 300));
  await page.pass(1);
  const before = spotAt(page, "Brazil");
  on("pointermove", finger(400, 300, { buttons: 0 }));
  await page.pass(1);
  assert.deepEqual(spotAt(page, "Brazil"), before);
  assert.equal(page.named.globe.className, "");
});

test("coasts, borders and disputed lines are drawn", async () => {
  const page = browser({ answer: quiet });
  await page.settle();
  await page.pass(1);
  const calls = page.canvasCalls.all;
  assert.ok(calls.filter(([k]) => k === "lineTo").length > 1500);
  assert.equal(calls.filter(([k]) => k === "setLineDash").length, 2);
});

test("the keys turn and zoom it, and all others stay the browser's", async () => {
  const page = browser({ answer: quiet }), on = hand(page), key = (name, more = {}) => on("keydown", { key: name, ...more });
  await page.settle();
  await page.pass(1);
  const before = spotAt(page, "Brazil");
  assert.equal(key("ArrowRight"), 1);
  await page.pass(1);
  assert.ok(spotAt(page, "Brazil")[0] < before[0]);
  for (const name of ["ArrowLeft", "ArrowUp", "ArrowDown", "+", "=", "-", "0"]) assert.equal(key(name), 1, name);
  for (const name of ["Tab", "Enter", "a", "PageDown", "toString"]) assert.equal(key(name), 0, name);
  assert.equal(key("ArrowLeft", { altKey: true }), 0);
  assert.equal(key("+", { ctrlKey: true }), 0);
});

test("it is turned by hand also while the page is paused, and time stands still", async () => {
  const page = browser({ answer: flood(1798300000 - 95, 3) }), on = hand(page);
  await page.settle();
  await page.pass(20);
  assert.ok(page.canvasCalls.text.length > 0);
  page.press();
  page.canvasCalls.lands = [];
  page.set(page.now() + 600000);
  page.canvasCalls.text = [];
  on("pointerdown", finger(300, 300));
  // Away and back again: every name is still there and can be read.
  for (const x of [420, 700, 420, 300]) on("pointermove", finger(x, 300));
  page.canvasCalls.text = [];
  page.canvasCalls.bright = [];
  on("pointermove", finger(306, 300));
  assert.ok(page.canvasCalls.text.length > 0, "the bots are still there");
  assert.ok(page.canvasCalls.bright.every((alpha) => alpha > 0.5), page.canvasCalls.bright.join());
  assert.ok(page.canvasCalls.lands.length > 0, "and the countries too");
});

// ---- with a room: bots as they come and go -----------------------------------------------------

const here = (page, id, more = {}) => ({ ...drawnFrom([row()])[0], id: `v${id}`, from: page.now(), until: page.now() + 120000, ms: 0, stayed: false, account: 0, ...more });

test("with a connection to the room a bot is shown while it waits, and settles when it leaves", async () => {
  const page = browser({ room: "/live/room", answer: answers(() => []) });
  await page.settle();
  assert.equal(page.sockets[0].url, "wss://lab.test/live/room");
  page.sockets[0].say({ list: [here(page, 1, { from: page.now() - 20000 })] });
  await page.pass(1);
  assert.equal(page.named.state.textContent, "Live, as it happens");
  assert.match(page.named["n-now-says"].textContent, /right now/);
  assert.match(page.list()[0].textContent, /0:21stuck/);
  const second = here(page, 2, { ip: "192.0.2.2" });
  page.sockets[0].say({ enter: [second] });
  assert.equal(page.named["n-now"].textContent, "2", "at once, without a second going by");
  await page.pass(7);
  assert.match(page.list()[0].textContent, /192\.0\.2\.2 .*0:07stuck/);
  page.sockets[0].say({ leave: [{ ...second, ms: 7000, stayed: true }] });
  assert.match(page.list()[0].textContent, /7sstayed to the end/);
  assert.equal(page.named["n-now"].textContent, "1");
  assert.equal(page.script.arcs.size, 2, "its line stays a moment");
  await page.pass(12);
  assert.equal(page.script.arcs.size, 1, "and is gone, however long the bot could have stayed");
  // A short visit has only its end.
  page.sockets[0].say({ leave: [here(page, 3, { ip: "192.0.2.3", ms: 400 })] });
  assert.match(page.list()[0].textContent, /192\.0\.2\.3 .*under 1shung up/);
});

test("the record of a visit that was seen live is not a second visit, and one the room missed finds its place", async () => {
  const start = 1798300000;
  let rows = [];
  const page = browser({ room: "/live/room", answer: (now) => answers(() => rows)(now) });
  await page.settle();
  page.sockets[0].say({ list: [] });
  const [one, two] = [here(page, 1), here(page, 2)];
  page.sockets[0].say({ enter: [one, two] });
  await page.pass(8);
  for (const b of [one, two]) page.sockets[0].say({ leave: [{ ...b, ms: 8000, stayed: true }] });
  await page.pass(20);
  page.sockets[0].say({ enter: [here(page, 4, { ip: "192.0.2.4" })] });
  rows = [row({ t: start + 20, ms: 3000, ip: "192.0.2.9" }), row({ t: start + 9, ms: 8000, stayed: 1 }), row({ t: start + 8, ms: 8000, stayed: 1 })];
  await page.pass(48);
  assert.deepEqual(page.asks.map((a) => a.at / 1000 - start), [0, 15, 75], "once connected, asked once a minute, not four times");
  assert.deepEqual(page.list().map((li) => /192\.0\.2\.\d/.exec(li.textContent)[0]), ["192.0.2.4", "192.0.2.9", "192.0.2.1", "192.0.2.1"]);
});

test("when the connection is lost the records take over, no time runs back, and it comes back by itself", async () => {
  const page = browser({ room: "/live/room", answer: answers(() => []) });
  await page.settle();
  page.sockets[0].say({ list: [] });
  page.sockets[0].say({ enter: [here(page, 1), here(page, 2, { ip: "192.0.2.2" })] });
  await page.pass(10);
  const asked = page.asks.length;
  let had = page.script.clock();
  page.sockets[0].drop();
  assert.equal(page.asks.length, asked + 1);
  assert.match(page.named.state.textContent, /^About 90 seconds behind$/);
  for (let i = 0; i < 20; i++) { await page.pass(0.1, 0.1); const now = page.script.clock(); assert.ok(now >= had, "the time runs back"); had = now; }
  await page.pass(1);
  assert.equal(page.sockets.length, 2, "it tries again");
  // Meanwhile the first one left, and nobody heard of it.
  page.sockets[1].say({ list: [here(page, 2, { ip: "192.0.2.2" })] });
  await page.pass(1);
  assert.equal(page.named.state.textContent, "Live, as it happens");
  assert.equal(page.named["n-now"].textContent, "1");
  assert.equal(page.list().filter((li) => /FrankfurtleftPasswords/.test(li.textContent)).length, 1);
  assert.equal(page.list().length, 2);
});

test("a room that never answers leaves the page as it was, and is not asked all the time", async () => {
  const start = 1798300000;
  const page = browser({ room: "/live/room", answer: answers(() => [row({ t: start + 10, ms: 30000 })]) });
  await page.settle();
  for (let i = 0; i < 80; i++) { for (const s of page.sockets) if (!s.over) { s.over = true; s.drop(); } await page.pass(1); }
  assert.match(page.list()[0].textContent, /0:10stuck/, "a minute and a half late, as without a room");
  for (let i = 0; i < 520; i++) { for (const s of page.sockets) if (!s.over) { s.over = true; s.drop(); } await page.pass(1); }
  assert.ok(page.sockets.length <= 14, `${page.sockets.length} tries in ten minutes`);
});

test("before a connection ends the next one is there, and none is open while nobody looks", async () => {
  const page = browser({ room: "/live/room", answer: answers(() => []) });
  await page.settle();
  page.sockets[0].say({ list: [] });
  await page.pass(LIVE.renew + 1);
  assert.equal(page.sockets.length, 2);
  assert.ok(!page.sockets[0].shut, "the old one goes on until the new one says who is there");
  page.sockets[0].say({ enter: [here(page, 5)] });
  page.sockets[1].say({ list: [here(page, 5)] });
  assert.ok(page.sockets[0].shut);
  assert.equal(page.list().length, 1);
  page.document.hidden = true;
  page.fire("visibilitychange");
  assert.ok(page.sockets[1].shut);
  await page.pass(700);
  assert.equal(page.sockets.length, 2);
  page.document.hidden = false;
  page.fire("visibilitychange");
  assert.equal(page.sockets.length, 3);
  page.press();
  assert.ok(page.sockets[2].shut, "nor while it is paused");
});

// ---- what the review of the room found ---------------------------------------------------------

const begun = 1798300000;
const lines = (page) => page.list().map((li) => li.textContent);

test("whoever left without a word gets their time from the record, on the same line", async () => {
  let rows = [];
  const page = browser({ room: "/live/room", answer: (now) => answers(() => rows)(now) });
  await page.settle();
  page.sockets[0].say({ list: [] });
  // The end of the first gets lost on the way; it could have stayed for 25 seconds.
  page.sockets[0].say({ enter: [here(page, 1, { until: page.now() + 25000 })] });
  await page.pass(30);
  assert.match(lines(page)[0], /left/);
  // The second one leaves while the connection is down.
  page.sockets[0].say({ enter: [here(page, 2, { ip: "192.0.2.2" })] });
  await page.pass(3);
  page.sockets[0].drop();
  await page.pass(3);
  page.sockets[1].say({ list: [] });
  rows = [row({ t: begun + 34, ms: 4000, ip: "192.0.2.2", stayed: 0 }), row({ t: begun + 9, ms: 9000 })];
  await page.pass(62);
  assert.equal(page.list().length, 2, lines(page).join(" / "));
  assert.match(lines(page)[0], /192\.0\.2\.2 .*4shung up/);
  assert.match(lines(page)[1], /9sstayed to the end/);
});

test("a record of one account says nothing of a visit to another", async () => {
  let rows = [];
  const page = browser({ room: "/live/room", answer: (now) => answers(() => rows)(now) });
  await page.settle();
  page.sockets[0].say({ list: [] });
  page.sockets[0].say({ enter: [here(page, 1)] });
  rows = [row({ t: begun + 2, ms: 1000, tag: 2 })];
  await page.pass(80);
  assert.equal(page.list().length, 2);
  assert.equal(page.named["n-now"].textContent, "1", "the one here is still stuck");
  page.sockets[0].say({ leave: [{ ...here(page, 1), from: page.now() - 80000, ms: 80000, stayed: true }] });
  assert.ok(lines(page).some((l) => /1m 20sstayed to the end/.test(l)));
});

test("a record that was held back is shown at its own time while the page is live", async () => {
  let rows = [];
  const page = browser({ room: "/live/room", answer: (now) => answers(() => rows)(now) });
  await page.settle();
  page.sockets[0].say({ list: [] });
  page.sockets[0].say({ enter: [here(page, 1, { account: 1, until: page.now() + 20000 })] });
  // As the minute round brings them: inStep has moved both by the same while.
  rows = [row({ t: begun + 38 + LIVE.away, ms: 8000, ip: "192.0.2.3", tag: 2, away: LIVE.away }), row({ t: begun + 8 + LIVE.away, ms: 8000, tag: 2, away: LIVE.away })];
  await page.pass(80);
  assert.equal(page.list().length, 2);
  assert.equal(page.named["n-now"].textContent, "0");
  await page.pass(LIVE.away);
  assert.ok(lines(page).every((l) => /8sstayed to the end/.test(l)), lines(page).join(" / "));
  assert.equal(page.named["n-now"].textContent, "0", "nobody is stuck who was there minutes ago");
});

test("a line whose bots all went to other lines goes when they do", async () => {
  const page = browser({ room: "/live/room", answer: answers(() => []) });
  await page.settle();
  page.sockets[0].say({ list: [] });
  const [git, sql] = [drawnFrom([row({ path: "/.git/config", kind: "git" })])[0], drawnFrom([row({ path: "/backup/db.sql", kind: "sql" })])[0]];
  const one = here(page, 1);
  page.sockets[0].say({ enter: [one] });
  await page.pass(3);
  page.sockets[0].say({ leave: [{ ...one, ms: 3000, stayed: true }] });
  await page.pass(5);
  const two = [here(page, 2, { what: git.what, kind: git.kind }), here(page, 3, { what: git.what, kind: git.kind }), here(page, 4, { what: sql.what, kind: sql.kind })];
  for (const b of two) { page.sockets[0].say({ enter: [b] }); await page.pass(2); }
  for (const b of two) page.sockets[0].say({ leave: [{ ...b, ms: 3000, stayed: true }] });
  await page.pass(14);
  assert.equal(page.script.arcs.size, 0);
});

test("live without the numbers of the hour, the page still says who is there, and asks again soon", async () => {
  const page = browser({ room: "/live/room", answer: () => ({ ok: false, status: 502 }) });
  await page.settle();
  page.sockets[0].say({ list: [here(page, 1)] });
  await page.pass(35);
  assert.equal(page.named["n-now"].textContent, "1");
  assert.match(page.named.state.textContent, /^Live, as it happens\. The numbers/);
  assert.ok(page.asks.length >= 3);
});

test("word that comes late still completes the line, and never sets the clock back", async () => {
  const page = browser({ room: "/live/room", answer: answers(() => []) });
  await page.settle();
  page.sockets[0].say({ list: [] });
  const one = here(page, 1, { until: page.now() + 25000 });
  page.sockets[0].say({ enter: [one] });
  await page.pass(28);
  assert.match(lines(page)[0], /left/);
  page.sockets[0].say({ leave: [{ ...one, ms: 20000, stayed: true }] });
  assert.match(lines(page)[0], /20sstayed to the end/);
  const two = here(page, 2, { ip: "192.0.2.2" });
  page.sockets[0].say({ enter: [two] });
  await page.pass(50);
  page.sockets[0].onmessage({ data: JSON.stringify({ now: page.now() - 40000, enter: [here(page, 3, { ip: "192.0.2.3" })] }) });
  assert.ok(lines(page).some((l) => /192\.0\.2\.2 .*0:50stuck/.test(l)), lines(page).join(" / "));
});

test("without a room the newest that is heard of is on top, as ever", async () => {
  const page = browser({ answer: answers(() => [row({ t: begun + 100, ms: 600000, ip: "192.0.2.9" }), ...Array.from({ length: 8 }, (_, i) => row({ t: begun - 40 + i * 5, ms: 3000 }))]) });
  await page.settle();
  const late = browser({ answer: (now) => answers(() => [...(now > (begun + 60) * 1000 ? [row({ t: begun + 50, ms: 600000, ip: "192.0.2.9" })] : []), ...Array.from({ length: 8 }, (_, i) => row({ t: begun - 80 + i * 5, ms: 3000 }))])(now) });
  await late.settle();
  await late.pass(90);
  assert.match(lines(late)[0], /192\.0\.2\.9/);
});
