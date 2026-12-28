// The Live page: a turning globe, and a list that says the same in words. Each request
// that was trapped is a dot where the bot's address is registered, a short line to the
// gate that caught it, which is one of Cloudflare's data centers, and an arc from there up
// to the maze below the Labyrinth mark. Both float above the globe, so the picture says nothing
// about where a site is. The owner's own addresses and the test hits are left out, as
// everywhere (withoutIgnored in store.js), and the quiet gates are all there are.
//
// A probe is written down when the bot has left, and takes a moment to turn up. So the
// page shows everything LIVE.behind seconds late, each at its own pace, and says so.
//
// While it is open and somebody looks at it, the page asks for the newest probes every 15
// seconds. That is one request and one query, or none while the last answer is fresh:
// 240 requests an hour of the 100,000 a day. The first answer goes back an hour, the ones
// after it only as far as what is new, so that a burst has room.
import { sql, canQuery, readDoc, withoutIgnored, datasetOf, KEYS } from "./store.js";
import { page, htmlResponse, secure, heading, freshNonce, MINOTAUR } from "./shell.js";
import { afterFor } from "./classify.js";
import { normalizeRules } from "./rules.js";
import { withDecisions } from "./decide.js";
import { REPORT_CSS, trapName } from "./report.js";
import { readSpot } from "./distance.js";
import { GATES, LAND } from "./gates.js";
import { COASTS, BORDERS, OPEN, LANDS, middleOf } from "./lands.js";

export const LIVE = { every: 15, kept: 10, rows: 300, back: 3600, over: 180, behind: 90, idle: 1800, arcs: 40, lines: 30, trail: 600, trails: 80 };

// What they were after, in the words of the Activity page, with the color for the dark and
// the one for daylight. Whatever is not here has the last one. Green is Labyrinth's own.
export const KINDS = [
  ["Passwords and keys", "#f5b82e", "#a86a00"],
  ["Source code", "#4aa8ff", "#1560b8"],
  ["Config files", "#2fd4c0", "#0b7d70"],
  ["Backups and database dumps", "#b48cff", "#6a3fc4"],
  ["WordPress", "#ff7ac0", "#c2267e"],
  ["Admin logins", "#ff8a3d", "#c4500a"],
  ["Break-in attempts", "#ff4d4d", "#c01818"],
  ["Mail server", "#b6e04a", "#587a00"],
  ["Planted backdoors", "#e24dff", "#9a1bb8"],
  ["Other", "#9aa6a0", "#6b6f6a"],
];

// What hands something out: a file, a copy, a list or data. On the globe that runs back down to
// the bot. Everything else is somebody who looks around, signs in or breaks in, and runs up.
const TAKEN = new Set("env git json sql yml toml settings api rest graphql registry store builds queue map cloud vite old health folder php key gz tar zip big locked trail note renew circle".split(" "));

// ---- what is new ---------------------------------------------------------------------------

const text = (v) => String(v ?? "");
const isGate = (code) => /^[A-Z]{3}$/.test(code) && `|${GATES}`.includes(`|${code}`);
const missing = new Set();

// Where a dot goes. Without a place of its own it stands in the middle of its country,
// moved a little by the number of its network, so that they do not all stand on one spot.
export function placeFor(spot, country, asn) {
  if (spot && spot.at) return spot.at;
  const middle = middleOf(text(country));
  if (!middle) return null;
  const n = Math.imul(Number(asn) || 0, 0x9e3779b1) >>> 0;
  return [middle[0] + ((n & 255) / 255 - 0.5) * 4, middle[1] + (((n >> 8) & 255) / 255 - 0.5) * 4].map((v) => Math.round(v * 10) / 10);
}

// The newest probes, the newest first, as the page draws them.
export function drawnFrom(rows, after = afterFor(null)) {
  const twins = new Map();
  return rows.map((r) => {
    const spot = readSpot(r.spot);
    let gate = spot ? spot.gate : "";
    if (gate && !isGate(gate)) {
      if (!missing.has(gate) && missing.size < 50) console.log("labyrinth", "a data center that gates.js does not know:", gate);
      missing.add(gate);
      gate = "";
    }
    const what = after(text(r.path), text(r.kind));
    const kind = KINDS.findIndex(([name]) => name === what);
    // A record has no number of its own. Two that are the same in all of this are told apart by their order.
    const same = [r.t, r.ip, r.path, r.kind, r.ms].join("|");
    twins.set(same, (twins.get(same) || 0) + 1);
    return {
      id: `${same}|${twins.get(same)}`, t: Number(r.t), ms: Math.max(0, Math.round(Number(r.ms) || 0)), stayed: Number(r.stayed) > 0,
      ip: text(r.ip), city: text(r.city), cc: text(r.country), at: placeFor(spot, r.country, r.asn), gate,
      what, kind: kind < 0 ? KINDS.length - 1 : kind, trap: trapName(text(r.kind)), path: text(r.path), takes: TAKEN.has(text(r.kind)),
    };
  });
}

// Answers are used again by this copy of the Worker: the probes for ten seconds, so that
// two open pages share one query, and the numbers of the last hour for a minute. Only an
// answer that is there is kept: one still on its way ends with the request that asked for it.
const held = new Map();
export const forgetLive = () => held.clear();
async function again(name, seconds, make, now) {
  const had = held.get(name);
  if (had && now - had.at < seconds * 1000) return had.answer;
  const answer = await make();
  if (held.size > 20) held.clear();
  held.set(name, { at: now, answer });
  return answer;
}

//   after: the newest probe that the page knows, in seconds, or 0. Some turn up late, so an
//          answer goes back a while before that. In steps, for pages that share a query.
export async function newest(env, now = Date.now(), after = 0) {
  const since = Math.floor(now / 1000) - LIVE.back, begin = Math.max(since, after > 0 ? Math.floor((after - LIVE.over) / 30) * 30 : 0);
  // Whom to leave out can change from one minute to the next, so it is a part of the name.
  const others = withoutIgnored(env, now);
  const from = `FROM ${datasetOf(env)} WHERE toUnixTimestamp(timestamp) >= `;
  const [bots, hour] = await Promise.all([
    again(`bots ${begin === since ? 0 : begin} ${others}`, LIVE.kept, async () => {
      const [rows, rules, decisions] = await Promise.all([
        sql(env, `SELECT toUnixTimestamp(timestamp) AS t, index1 AS ip, blob1 AS path, blob2 AS kind, blob5 AS asn, blob7 AS country, blob8 AS city, double1 AS spot, double2 AS ms, double3 AS stayed ${from}${begin}${others} ORDER BY t DESC LIMIT ${LIVE.rows}`),
        readDoc(env, KEYS.rules),
        readDoc(env, KEYS.decisions),
      ]);
      return drawnFrom(rows, afterFor(withDecisions(normalizeRules(rules), decisions)));
    }, now),
    again(`hour ${others}`, 60, async () => {
      const [r = {}] = await sql(env, `SELECT sum(_sample_interval) AS n, sum(double2 * _sample_interval) AS ms ${from}${since}${others}`);
      return { n: Number(r.n) || 0, ms: Number(r.ms) || 0 };
    }, now),
  ]);
  return { now, bots, hour };
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "x-robots-tag": "noindex" } });
export async function liveNew(request, env) {
  if (!canQuery(env)) return json({ error: "The key for the numbers is missing." }, 503);
  try {
    return json(await newest(env, Date.now(), Number(new URL(request.url).searchParams.get("after")) || 0));
  } catch (err) {
    console.log("labyrinth", "the live page got no answer:", String(err && err.message));
    return json({ error: "The numbers could not be read just now." }, 502);
  }
}

// ---- the page --------------------------------------------------------------------------------

const LIVE_CSS =
  // Each theme says whether it is a dark one (color-scheme in shell.js), and the colors follow.
  `:root{--land:light-dark(#a3b496,#3f7355);--sea:light-dark(#fdfbf4,#0f1513);--shore:light-dark(#c9c4b4,#1f3a2a);--border:light-dark(#8b9c7f,#35634a);--country:light-dark(#5b6156,#8fa99a);${KINDS.map(([, dark, light], i) => `--k${i}:light-dark(${light},${dark})`).join(";")}}` +
  `.tiles.four{grid-template-columns:2fr 1fr 1fr 1fr}.btn[hidden]{display:none}.round{position:relative}.round .zoom{position:absolute;right:0;top:0;display:grid;gap:.4rem}.round .zoom .btn{min-width:2.6rem;margin:0;padding:.35rem .6rem;text-align:center}.round .zoom .btn[aria-disabled=true]{opacity:.5;cursor:default}#globe{cursor:grab;touch-action:pan-y;user-select:none;border-radius:12px}#globe:focus-visible{outline:2px solid var(--green);outline-offset:4px}#globe.held{cursor:grabbing}#globe.over{cursor:pointer}.live{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:1.25rem;align-items:start}` +
  `.lead{margin:0 0 1.25rem}.round{width:min(100%,680px);margin:0 auto}#globe{display:block;width:100%;aspect-ratio:1}` +
  `.key{display:flex;flex-wrap:wrap;gap:.35rem 1.1rem;margin:.75rem 0 0;padding:0;list-style:none;font-size:14px;color:var(--dim)}.key b{color:var(--text);font-weight:600;margin-left:.35em}` +
  `.spot{display:inline-block;flex:none;width:.7em;height:.7em;border-radius:50%;margin-right:.45em}.spot.gate{border-radius:0;transform:rotate(45deg) scale(.8);background:var(--green)}${KINDS.map((_, i) => `.k${i}{background:var(--k${i})}`).join("")}` +
  `.asks{display:flex;gap:.75rem;align-items:center;justify-content:space-between;margin:0 0 .75rem;color:var(--dim);font-size:15px}.asks .on{color:var(--green)}` +
  `.come{list-style:none;margin:0;padding:0;max-height:min(720px,80vh);overflow:auto}.come li{border-top:1px solid var(--line)}.come li:first-child{border-top:0}` +
  `.come .one{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:.1rem .9rem;padding:.55rem .4rem;color:inherit;text-decoration:none}.come a.one:hover{background:var(--raised)}` +
  `.come .t{grid-row:1/3;color:var(--hint);font-size:14px;white-space:nowrap;font-variant-numeric:tabular-nums;padding-top:.1rem}.come .addr{grid-column:2;font-weight:600;overflow-wrap:anywhere}.come .addr small{font-weight:400;font-size:14px;color:var(--dim);margin-left:.2em;overflow-wrap:break-word}` +
  `.come .what{grid-column:2;color:var(--dim);font-size:14px;overflow:hidden;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:5}.come .held{grid-row:1/3;grid-column:3;text-align:right;white-space:nowrap;font-size:14px;color:var(--dim)}.come .held b{display:block;color:var(--dim);font-size:16px;font-variant-numeric:tabular-nums}.come .stuck .held b{color:var(--green)}` +
  `.fresh{animation:fresh .6s ease-out}@keyframes fresh{from{background:var(--raised);opacity:0}}` +
  `@media (max-width:1100px){.tiles.four{grid-template-columns:repeat(3,minmax(0,1fr))}}` +
  `@media (max-width:1000px){.live{grid-template-columns:minmax(0,1fr)}.come{max-height:none}.round{width:min(100%,440px)}}` +
  `@media (max-width:640px){.tiles.four{grid-template-columns:repeat(2,minmax(0,1fr))}.tiles.four .tile:last-child{grid-column:1/-1}.come .held{grid-row:3;grid-column:2;text-align:left}.come .held b{display:inline;font-size:14px;margin-right:.4em}.live{gap:.75rem}}`;

const tile = (title, id, says, cls = "") => `<section class="card tile${cls}"><h2>${title}</h2><div class="big" id="${id}">-</div><p class="note">${says}</p></section>`;
export function drawLive() {
  return (
    `<p class="lead">Bots as they walk into the Labyrinth. A dot is where a bot's address is registered, which is often a data center and not where a person sits. A green diamond is a gate: the Cloudflare data center that caught it.</p>` +
    `<div class="tiles four">` +
    tile("Stuck", "n-now", "Addresses waiting for an answer, as it was a minute and a half ago. A long wait is only known near its end, so there can be more.", " hero") +
    tile("In the last hour", "n-hour", "Trapped requests.") +
    tile("Time wasted", "n-ms", "In the last hour.") +
    tile("Gates busy", "n-gates", "Data centers holding one of them.") +
    `</div><div class="live"><section class="card"><h2>Where they come from</h2>` +
    `<div class="round"><canvas id="globe" width="1280" height="1280" tabindex="0" role="application" aria-label="A globe. Colored arcs lead from where each bot's address is registered, through the gate that caught it, to a round maze below the Labyrinth mark. The list next to it says the same in words. The arrow keys turn it, plus and minus zoom, and 0 brings it back."></canvas>` +
    `<div class="zoom"><button type="button" class="btn" id="closer" aria-label="Zoom in" title="Zoom in">+</button><button type="button" class="btn" id="farther" aria-label="Zoom out" title="Zoom out" aria-disabled="true">&minus;</button><button type="button" class="btn" id="back" hidden>Reset</button></div></div>` +
    `<p class="note">Drag the globe to turn it, and zoom with the buttons. After a click on it, the mouse wheel zooms too. A bot has one line for each kind of thing it asks for at once. The more of them wait for an answer, the thicker the line. The dots run up and into the maze while a bot looks around, signs in or breaks in, and out of it and down to the bot while it takes something, such as a file or data. When there are many, they take turns in the maze. A bot that has left leaves a faint line, which fades away over ${LIVE.trail / 60} minutes.</p>` +
    `<ul class="key" id="key" aria-label="What the colors say">${KINDS.map(([name], i) => `<li><i class="spot k${i}"></i>${name}<b></b></li>`).join("")}<li><i class="spot gate"></i>Gate</li></ul></section>` +
    `<section class="card"><h2>Latest visits</h2><div class="asks"><span id="state" role="status">Asking for the newest bots</span><button type="button" class="btn" id="pause">Pause</button></div>` +
    `<ol class="come" id="come"></ol><p class="empty" id="none" hidden>No bot in the last hour.</p></section></div>`
  );
}
export async function live(request, env, { session, base, pages }) {
  const nonce = freshNonce();
  const has = { ask: pages.liveNew, bot: pages.bot, home: pages.live, ...LIVE, gates: GATES, land: LAND, coasts: COASTS, borders: BORDERS, open: OPEN, lands: LANDS, names: KINDS.map(([name]) => name), mark: MINOTAUR.flatMap((row, y) => row.map(([a, b]) => [a, y, b - a + 1])) };
  return htmlResponse(page("Labyrinth: live", heading(session, base, "live") + drawLive(), { app: base, css: REPORT_CSS + LIVE_CSS, script: `const HAS = ${JSON.stringify(has).replace(/</g, "\\u003c")};${LIVE_JS}`, nonce }), 200, [secure(nonce, true)]);
}

// Runs in the browser. What a scanner sent only ever goes in through textContent.
export const LIVE_JS = String.raw`
const $ = (id) => document.getElementById(id);
const RAD = Math.PI / 180;
const xyz = (lat, lon) => [Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lon * RAD)];
const still = matchMedia("(prefers-reduced-motion: reduce)");

// ---- the clock: everything is shown a while after it was, by the clock of the dashboard ----
// It is set by the answers of the dashboard. Where a later one says that it is behind, it goes
// a tenth faster until it is right, or all that moves would leap once.
let ahead = 0, right = 0;
const clock = () => Date.now() + ahead - HAS.behind * 1000;
const mmss = (ms) => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
const long = (ms) => { const s = Math.round(ms / 1000), m = Math.floor(s / 60), h = Math.floor(m / 60); return s < 60 ? s + "s" : m < 60 ? m + "m " + (s % 60) + "s" : h < 24 ? h + "h " + (m % 60) + "m" : Math.floor(h / 24) + "d " + (h % 24) + "h"; };

// ---- the bots ----
const gates = new Map(HAS.gates.split("|").map((one) => { const [lat, lon, name] = one.slice(3).split(","); return [one.slice(0, 3), { name, p: xyz(Number(lat), Number(lon)), named: 0, spot: null, leaves: false, gone: 1e9, best: null, off: 0 }]; }));
const known = new Set();
let bots = [], waiting = [];
const list = $("come");
const isAddress = (ip) => /^[0-9a-f:.]{3,45}$/.test(ip);
const pageOf = (b) => HAS.bot + "?ip=" + encodeURIComponent(b.ip);
function add(tag, cls, says, to) { const el = document.createElement(tag); if (cls) el.className = cls; if (says) el.textContent = says; to.append(el); return el; }
function lineOf(b) {
  const li = document.createElement("li");
  const one = document.createElement(isAddress(b.ip) ? "a" : "div");
  one.className = "one";
  if (one.tagName === "A") one.href = pageOf(b);
  li.append(one);
  add("span", "t", new Date(b.from).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }), one);
  const who = add("span", "addr", b.ip, one);
  who.append(" ");
  add("small", "", [[b.city, b.cc].filter(Boolean).join(", "), b.gate && "gate " + gates.get(b.gate).name].filter(Boolean).join(" \u00b7 "), who);
  const held = add("span", "held", "", one);
  b.count = add("b", "", "", held);
  b.said = add("span", "", "", held);
  const what = add("span", "what", "", one);
  add("i", "spot k" + b.kind, "", what);
  what.append(b.what + " \u00b7 " + b.trap + " \u00b7 " + b.path);
  what.title = b.path;
  b.li = li;
  return li;
}
function settle(b, now) {
  const over = now >= b.to;
  const count = over ? (b.ms < 1000 ? (b.stayed ? "at once" : "under 1s") : long(b.ms)) : mmss(now - b.from);
  if (b.count.textContent !== count) b.count.textContent = count;
  if (over === b.over) return;
  b.over = over;
  b.said.textContent = !over ? "stuck" : !b.stayed ? "hung up" : b.ms < 1000 ? "answered" : "stayed to the end";
  b.li.className = over ? "" : "stuck";
}
// One that begins now: in the list, and on the globe. One that has been gone for a while,
// because nobody looked, is only a line in the list.
function begin(b, now, fresh) {
  fresh = fresh && now - b.to < 60000;
  fly(b, now, fresh);
  leave(b, now);
  list.prepend(lineOf(b));
  settle(b, now);
  if (fresh && !still.matches) b.li.firstChild.classList.add("fresh");
  // The oldest line goes, but not one that is still stuck, nor the one somebody is on.
  while (list.children.length > HAS.lines) {
    const old = [...list.children].reverse();
    (old.find((li) => li !== b.li && li.className !== "stuck" && li.firstChild !== document.activeElement) || old[0]).remove();
  }
  bots.push(b);
}
function step(now, fresh) {
  for (const b of waiting) if (b.from <= now) begin(b, now, fresh);
  waiting = waiting.filter((b) => b.from > now);
  bots = bots.filter((b) => !b.over);
  const stuck = new Set(), busy = new Set(), n = HAS.names.map(() => 0);
  for (const b of bots) {
    settle(b, now);
    if (!b.over) (stuck.add(b.ip), b.gate && busy.add(b.gate));
  }
  for (const [id, a] of arcs) if (now - a.until > FADE) arcs.delete(id);
  for (const a of onGlobe()) n[a.kind]++;
  // Nothing is known before the first answer.
  say("n-now", first ? "-" : String(stuck.size));
  say("n-gates", first ? "-" : String(busy.size));
  [...$("key").children].forEach((li, i) => { const b = li.querySelector("b"), said = n[i] ? String(n[i]) : ""; if (b && b.textContent !== said) b.textContent = said; });
}
const say = (id, said) => { if ($(id).textContent !== said) $(id).textContent = said; };

// ---- the arcs ----
// A bot is one arc for each kind of thing it is after at the same time, side by side. An arc
// flies up once, stays with its name for as long as the bot is there, and fades once. A dot runs
// along it every five seconds, or three where it takes something. One that asks again within STAY is still there. The more requests of
// its kind are stuck, the thicker it is, and from two on their number stands next to its name.
const arcs = new Map();
// The records are to the second, so what overlaps by less than BOTH may be one after the other.
const LEAST = 2500, STAY = 4000, FADE = 5000, BOTH = 1500;
let made = 0;
function fly(b, now, fresh) {
  const from = Math.max(b.from, fresh ? now : 0), until = Math.max(b.to, from + LEAST) + STAY, key = b.ip + " " + b.gate;
  if (until <= now || !(b.at || b.gate)) return;
  const mine = [...arcs.values()].filter((a) => a.key === key), ask = { from, to: b.to, until, what: b.what, kind: b.kind, takes: b.takes };
  // The dots of one bot share the way into the maze, so each further arc sets off a little later.
  const arcOf = ({ what, kind }) => {
    let a = mine.find((a) => a.kind === kind);
    if (!a) {
      a = { id: ++made, key, ip: b.ip, gate: b.gate, p: b.at && xyz(b.at[0], b.at[1]), from: from + mine.length * 700, until: 0, held: 0, what, kind, asks: [], asked: new Map(), takes: false, lap: -1, dots: 1, goes: false, went: from + mine.length * 700, kept: true, time: 0, sweeps: [], glow: 1, pulse: 0, named: 0, n: 1, since: now, many: 0, room: 0, wide: 1, beside: null, left: false, spot: null, leaves: false, gone: 1e9, out: 0, slip: 0, off: 0 };
      arcs.set(a.id, a);
      mine.push(a);
    }
    return a;
  };
  const others = mine.filter((a) => a.asks.some((r) => r.to > from + BOTH));
  let a = null;
  if (others.length) {
    // Several at once: each of them belongs to the arc of its kind.
    for (const other of others) for (const r of other.asks.filter((r) => r.kind !== other.kind && r.to > from + BOTH)) {
      other.asks.splice(other.asks.indexOf(r), 1);
      arcOf(r).asks.push(r);
    }
    a = arcOf(ask);
  } else {
    // One after the other: one arc. It has the color and the name of what the bot asks for the
    // most, and does not change them for a single request.
    a = mine.find((a) => a.kind === b.kind) || mine.sort((a, b) => b.until - a.until)[0] || arcOf(ask);
  }
  a.asks.push(ask);
  const n = (a.asked.get(b.what) || 0) + 1;
  a.asked.set(b.what, n);
  if (n > (a.asked.get(a.what) || 0) + 2 && !mine.some((other) => other.kind === b.kind)) [a.what, a.kind] = [b.what, b.kind];
  for (const one of mine) {
    if (!one.asks.length) continue;
    one.until = Math.max(...one.asks.map((r) => r.until));
    one.held = Math.max(...one.asks.map((r) => r.to));
    // The last one stays, as the arc fades by it.
    one.asks = one.asks.filter((r) => r.until > now || r.until === one.until);
  }
}
// Whether something is being taken: by those that wait for an answer now, or by the last one that did.
function takesNow(a, now) {
  const here = a.asks.filter((r) => r.from <= now), stuck = here.filter((r) => r.to > now);
  return stuck.length ? stuck.some((r) => r.takes) : here.length ? here.reduce((had, r) => (r.to > had.to ? r : had)).takes : false;
}
// Whoever was there leaves a faint line and a dot, one for each kind of thing, for a while
// after the last request. So there is something to see also for who just opened the page.
// It gets thinner and fainter all the time, until nothing is left.
const trails = new Map();
function leave(b, now) {
  if (!(b.at || b.gate) || b.to < now - HAS.trail * 1000) return;
  const key = b.ip + " " + b.gate, id = key + " " + b.kind;
  let t = trails.get(id);
  if (!t) {
    const n = [...trails.values()].filter((other) => other.key === key).length;
    t = { key, ip: b.ip, gate: b.gate, p: b.at && xyz(b.at[0], b.at[1]), kind: b.kind, last: 0, glow: 0, beside: LANE * 0.7 * Math.ceil(n / 2) * (n % 2 ? 1 : -1) };
  }
  t.last = Math.max(t.last, b.to);
  // The one that was there last comes last, and the first ones go when there are too many.
  trails.delete(id);
  trails.set(id, t);
}
// Its strength is the time that is left, and it comes up only once the arc itself has been drawn.
function fadeTrails(now, past) {
  const extra = trails.size - HAS.trails;
  let i = 0;
  for (const [id, t] of trails) {
    const arc = [...arcs.values()].find((a) => a.key === t.key && a.kind === t.kind), left = 1 - (now - t.last) / (HAS.trail * 1000);
    if (arc && arc.beside !== null) t.beside = arc.beside;
    const to = i++ < extra ? 0 : within(left);
    if (!(arc && now - arc.from < 1500)) t.glow += Math.max(-past / 2000, Math.min(past / 1000, to - t.glow));
    if (t.glow <= 0 && !to) trails.delete(id);
  }
}
// How an arc is now, and how it lies next to the others of the same bot. All of it changes
// little by little, and a number only when it has been another one for a while.
const LANE = 36;
function arrange(shown, now, past) {
  const bots = new Map();
  for (const a of shown) {
    const n = Math.max(1, a.asks.filter((r) => r.from <= now && r.to > now).length);
    if (n === a.n) a.since = now;
    else if (Math.abs(now - a.since) >= BOTH) [a.n, a.since] = [n, now];
    if (a.n > 1) a.many = a.n;
    const step = past / 600, wide = Math.min(3.2, 1 + 0.55 * Math.log2(a.n));
    a.wide += Math.max(-step, Math.min(step, wide - a.wide));
    a.room = within(a.room + (a.n > 1 ? step : -step));
    bots.has(a.key) ? bots.get(a.key).push(a) : bots.set(a.key, [a]);
  }
  for (const lanes of bots.values()) {
    const takes = (a) => LANE * (0.6 + 0.4 * a.wide);
    let at = -lanes.reduce((sum, a) => sum + takes(a), 0) / 2;
    for (const a of lanes) {
      const to = at + takes(a) / 2;
      at += takes(a);
      a.beside = a.beside === null ? to : a.beside + (to - a.beside) * within(past / 350);
    }
  }
  return bots;
}
const onGlobe = () => [...arcs.values()].slice(-HAS.arcs);

// ---- the globe ----
const canvas = $("globe"), g = canvas.getContext("2d");
const W = 1280, CX = W / 2, CY = W * 0.58, R = W * 0.36, MARK = [CX, 201], TILT = 18 * RAD, NEAREST = 12;
let spots = [], beside = [W, 0, W, 0], drawn = 0, awake = 1, spin = 0.4, tilt = TILT, zoom = 1, CT = Math.cos(tilt), ST = Math.sin(tilt), sin = 0, cos = 1, colors = {}, big = 24, face = "monospace";
const turn = ([x, y, z]) => { const z1 = z * cos - x * sin; return [x * cos + z * sin, y * CT - z1 * ST, y * ST + z1 * CT]; };
const dots = [], land = atob(HAS.land);
for (let r = 0; r < 90; r++) {
  const lat = 89 - r * 2, wide = Math.max(0.05, Math.cos(lat * RAD));
  let had = -1;
  for (let c = 0; c < 180; c++) {
    const at = Math.floor(c * wide);
    if (at !== had && (land.charCodeAt((r * 180 + c) >> 3) >> ((r * 180 + c) & 7)) & 1) dots.push(xyz(lat, -179 + c * 2));
    had = at;
  }
}
// The lines of lands.js, each a row of points.
function linesOf(packed) {
  const bytes = atob(packed), out = [];
  let at = 0;
  const next = () => { let n = 0, bit = 0, byte; do { byte = bytes.charCodeAt(at++); n += (byte & 127) * 2 ** bit; bit += 7; } while (byte > 127); return n % 2 ? -(n + 1) / 2 : n / 2; };
  while (at < bytes.length) {
    let left = next(), lon = 0, lat = 0;
    const line = [];
    while (left-- > 0) { lon += next(); lat += next(); line.push(xyz(lat / 10, lon / 10)); }
    out.push(line);
  }
  return out;
}
const coasts = linesOf(HAS.coasts), borders = linesOf(HAS.borders), open = linesOf(HAS.open);
// The names of the countries come with the browser. Two of them it cuts too short.
const WHOLE = { US: "United States", GB: "United Kingdom" };
const nameOf = (() => { try { const all = new Intl.DisplayNames(["en"], { type: "region", style: "short" }); return (code) => WHOLE[code] || all.of(code) || ""; } catch { return () => ""; } })();
const countries = HAS.lands.split(" ").map((one) => { const [lat, lon, from] = one.slice(2).split(",").map(Number); return { code: one.slice(0, 2), p: xyz(lat, lon), from, named: 0, wide: 0, at: 0, left: 0, middle: 0 }; }).filter((c) => c.from).map((c) => ({ ...c, said: nameOf(c.code) })).filter((c) => c.said);
const canvasPixel = () => W / (canvas.getBoundingClientRect().width || W);
// The buttons lie over the picture, so no name goes there.
function measure() {
  const buttons = $("closer").parentNode.getBoundingClientRect(), k = canvasPixel();
  beside = [W - (buttons.width + 6) * k, 0, W, (buttons.height + 6) * k];
}
// The part of the lines that is in front.
function trace(lines, r) {
  g.beginPath();
  for (const line of lines) {
    let on = false;
    for (const p of line) {
      const z1 = p[2] * cos - p[0] * sin, z = p[1] * ST + z1 * CT;
      if (z <= 0) { on = false; continue; }
      const x = CX + (p[0] * cos + p[2] * sin) * r, y = CY - (p[1] * CT - z1 * ST) * r;
      on ? g.lineTo(x, y) : g.moveTo(x, y);
      on = true;
    }
  }
  g.stroke();
}
// ---- the maze below the mark ----
// It is a real one: from where the inner part is open a single way leads to the middle, and all
// else there is a dead end. For each ring: how far out it is, where it is open, and where a wall goes
// across the hall inside it, in degrees. The outer wall stands still, with its opening towards
// whoever looks, so that the lines have a place to end. All inside of it turns as one, and
// the outer hall goes all the way round, so that the inner part can be reached however it stands.
const RINGS = [[0.22, [320], []], [0.48, [150], [235]], [0.74, [0], [285]], [1, [90], []]], OUTER = RINGS.length - 1;
// WIDE is half its width on the canvas, and all other lengths are parts of that: how thick and how
// high the walls are, how thick the plate below them is, how far away the eye is that looks DOWN on
// it, and half the width of the GATE, where the outer wall is open.
const MAZE = [CX, 236], WIDE = 122, THICK = 0.055, HIGH = 0.012, PLATE = 0.012, EYE = 6, DOWN = 32 * RAD, GATE = 0.17, ROUND = 30000, HOVER = 6, FULL = 2 * Math.PI;
// So much green is in the floor, in the plate, in the sides of the walls from the dark side to the
// light one, and in the top of a wall. All of it is dimmer than the mark, which comes first. On a light
// page more green is darker, and the sides need more of a difference to be seen as such.
const SHADES = [0, 8, 16, 20, 23, 26, 29, 32, 35, 38, 60], DAY = [0, 9, 26, 50, 45, 40, 35, 30, 25, 20, 72], EDGE = 2, TOP = 10;
// Where a wall stands, for each hall and each ring by angle. Each goes round twice, so that the
// turn can be added to an angle without a look at where the circle ends.
const STEPS = 2048, walls = new Uint8Array(RINGS.length * 4 * STEPS);
RINGS.forEach(([radius, gaps, across], i) => {
  for (let a = 0; a < 2 * STEPS; a++) {
    const near = (all, far) => all.some((at) => Math.abs(((a * 360) / STEPS - at + 900) % 360 - 180) * RAD * radius < far);
    walls[i * 4 * STEPS + a] = near(across, THICK * 0.55);
    walls[(i * 4 + 2) * STEPS + a] = !near(gaps, i === OUTER ? GATE : 0.12);
  }
});
// Where something in the maze is on the canvas, by its angle, how far out it is and how high.
function seenAt(angle, far, z = HIGH) {
  const y = Math.sin(angle) * far, near = EYE / (EYE + y * Math.cos(DOWN) - z * Math.sin(DOWN));
  return [MAZE[0] + Math.cos(angle) * far * near * WIDE, MAZE[1] - (z * Math.cos(DOWN) + y * Math.sin(DOWN)) * near * WIDE, y];
}
// The maze is drawn in squares of about half the size of those of the mark. What the eye passes behind
// each of them, from the height of the walls down to the floor, stays the same while the maze turns. So
// this is worked out once: the places in the list of walls, how light a wall would be there, and how
// far back. What stands still is known at once, and nothing behind it is looked at.
let grid = {}, whirl = 0.34;
function lookDown() {
  const k = canvas.width / W, unit = Math.max(1, Math.round(k * 2.56)), left = Math.floor((MAZE[0] - WIDE * 1.1) * k), top = Math.floor((MAZE[1] - WIDE * 0.6) * k);
  const wide = Math.ceil((WIDE * 2.2 * k) / unit), high = Math.ceil((WIDE * 1.35 * k) / unit), from = [0], way = [], lit = [], back = [], floor = [], ramp = [], up = EYE * Math.sin(DOWN), away = EYE * Math.cos(DOWN);
  for (let i = 0; i < wide * high; i++) {
    const u = ((left + ((i % wide) + 0.5) * unit) / k - MAZE[0]) / WIDE, v = (MAZE[1] - (top + (Math.floor(i / wide) + 0.5) * unit) / k) / WIDE;
    const at = (z) => { const t = (z - up) / (v * Math.cos(DOWN) - up); return [u * t, t * (away + v * Math.sin(DOWN)) - away]; };
    for (let n = 0; n < 9; n++) {
      const [x, y] = at(HIGH * (1 - n / 8)), far = Math.hypot(x, y), angle = Math.atan2(y, x), ring = RINGS.findIndex(([radius]) => far < radius), hall = ring < 0 || far < RINGS[ring][0] - THICK;
      if (ring < 0 || (hall && (!ring || ring === OUTER))) continue;
      const place = (ring * 4 + (hall ? 0 : 2)) * STEPS + (Math.floor((1 - angle / FULL) * STEPS) % STEPS);
      if (ring === OUTER && !walls[place]) continue;
      way.push(place); back.push(y);
      lit.push(n ? 6 + Math.round(3 * Math.cos(angle + 0.6)) : TOP);
      if (ring === OUTER) break;
    }
    // Below the opening the plate is cut out as wide as that. There the lines come up from below, and
    // the floor begins little by little, so that they go under it and have no end to be seen.
    const ground = at(0), below = at(-PLATE), cut = Math.abs(ground[0]) < GATE && ground[1] < -0.86, on = Math.hypot(...ground) < 1;
    from.push(way.length);
    floor.push(cut ? 0 : on ? 1 : Math.hypot(...below) < 1 ? EDGE : 0);
    ramp.push(cut ? Math.ceil(within((ground[1] + 1.03) / 0.17) * 8) : 0);
  }
  grid = { size: canvas.width, unit, left, top, wide, high, from: Uint32Array.from(from), way: Uint16Array.from(way), lit: Uint8Array.from(lit), back: Float32Array.from(back), hit: new Int32Array(wide * high) };
  grid.floor = runsOf((i) => floor[i]);
  grid.ramp = runsOf((i) => ramp[i]);
}
// Squares of one shade next to each other become one: for each shade x, y and width, one after the other.
function runsOf(shadeOf) {
  const { unit, left, top, wide, high } = grid, runs = SHADES.map(() => []);
  for (let row = 0; row < high; row++) for (let col = 0, from = 0, had = 0; col <= wide; col++) {
    const shade = col < wide ? shadeOf(row * wide + col) : 0;
    if (shade === had) continue;
    if (had) runs[had].push(left + from * unit, top + row * unit, (col - from) * unit);
    [had, from] = [shade, col];
  }
  return runs;
}
// Above land it gets an edge. That lies under the lines, or it would cut them off next to the gate.
function edging() {
  if (grid.size !== canvas.width) lookDown();
  if (zoom <= 1.2) return;
  const { unit, floor } = grid;
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = colors.sea;
  for (const run of floor) for (let n = 0; n < run.length; n += 3) g.fillRect(run[n] - unit, run[n + 1] - unit, run[n + 2] + 2 * unit, 3 * unit);
  g.setTransform(canvas.width / W, 0, 0, canvas.width / W, 0, 0);
}
function maze() {
  const { unit, from, way, lit, floor, ramp, hit } = grid, turned = Math.floor(whirl * STEPS);
  // The first wall on the way of the eye hides all that is behind it.
  const standing = runsOf((i) => {
    hit[i] = -1;
    for (let n = from[i], end = from[i + 1]; n < end; n++) if (walls[way[n] + (way[n] < OUTER * 4 * STEPS ? turned : 0)]) return lit[hit[i] = n];
    return 0;
  });
  // In whole pixels of the screen, or there would be seams between the squares.
  g.setTransform(1, 0, 0, 1, 0, 0);
  const fill = (run) => { for (let n = 0; n < run.length; n += 3) g.fillRect(run[n], run[n + 1], run[n + 2], unit); };
  g.fillStyle = colors.maze[1];
  ramp.forEach((run, part) => { g.globalAlpha = part / 8; fill(run); });
  g.globalAlpha = 1;
  for (const runs of [floor, standing]) runs.forEach((run, shade) => { g.fillStyle = colors.maze[shade]; fill(run); });
  g.setTransform(canvas.width / W, 0, 0, canvas.width / W, 0, 0);
}
// Draws the walls again that are nearer than something that was drawn into the maze around these
// places. Each square goes by the place that is nearest to it, as a tail may lie further back than its dot.
function hide(places, size) {
  const { unit, left, top, wide, high, lit, back, hit } = grid, k = canvas.width / W, col = (at) => Math.floor((at * k - left) / unit), row = (at) => Math.floor((at * k - top) / unit);
  const xs = places.map(([x]) => x), ys = places.map(([, y]) => y), deeps = places.map(([, , deep]) => deep), most = Math.max(...deeps), least = Math.min(...deeps);
  const first = Math.max(0, col(Math.min(...xs) - size)), end = Math.min(wide - 1, col(Math.max(...xs) + size)), low = Math.min(high - 1, row(Math.max(...ys) + size));
  const deepAt = (c, r) => {
    const x = (left + (c + 0.5) * unit) / k, y = (top + (r + 0.5) * unit) / k;
    let near = 1e9, deep = 0;
    for (const at of places) { const far = (at[0] - x) ** 2 + (at[1] - y) ** 2; if (far < near) [near, deep] = [far, at[2]]; }
    return deep;
  };
  let color = 0;
  g.setTransform(1, 0, 0, 1, 0, 0);
  for (let r = Math.max(0, row(Math.min(...ys) - size)); r <= low; r++) for (let c = first, from = c, had = 0; c <= end + 1; c++) {
    const n = c > end ? -1 : hit[r * wide + c], shade = n >= 0 && back[n] < most && (back[n] < least || back[n] < deepAt(c, r)) ? lit[n] : 0;
    if (shade === had) continue;
    if (had) { if (had !== color) g.fillStyle = colors.maze[color = had]; g.fillRect(left + from * unit, top + r * unit, (c - from) * unit, unit); }
    [had, from] = [shade, c];
  }
  g.setTransform(k, 0, 0, k, 0, 0);
}
// The way through it, as corners: an angle, and how far out. The first of them are in the part that
// stands still, from the DOOR to where the inner part is open. That is somewhere else for each
// dot, as the inner part turns. From there on the way is always the same, and turns with it.
const FRONT = -Math.PI / 2, HALL = 0.87, DOOR = seenAt(FRONT, 1);
const INWARDS = [[0, HALL], [0, 0.61], [-150, 0.61], [-150, 0.35], [40, 0.35], [40, 0]].map(([angle, far]) => [angle * RAD, far]);
// How long it is up to each corner of the part that turns, and how long the part before it.
const ENDS = INWARDS.reduce((ends, [angle, far], i) => [...ends, i ? ends[i - 1] + Math.abs(far - INWARDS[i - 1][1]) + Math.abs(angle - INWARDS[i - 1][0]) * far : 0], []), INNER = ENDS[ENDS.length - 1];
const outerOf = (sweep) => 1 - HALL + Math.abs(sweep) * HALL;
// Where that is, for a part of the way from 0 at the door to 1 in the middle.
function inMaze(part, sweep) {
  const outer = outerOf(sweep), at = part * (outer + INNER), left = at - outer;
  if (at < 1 - HALL) return seenAt(FRONT, 1 - at);
  if (left < 0) return seenAt(FRONT + Math.sign(sweep) * (at - 1 + HALL) / HALL, HALL);
  let i = 1;
  while (i < ENDS.length - 1 && ENDS[i] < left) i++;
  const [a, b] = [INWARDS[i - 1], INWARDS[i]], t = Math.min(1, (left - ENDS[i - 1]) / (ENDS[i] - ENDS[i - 1]));
  return seenAt(a[0] + (b[0] - a[0]) * t + whirl * FULL, a[1] + (b[1] - a[1]) * t);
}
// How far round the outer hall a dot has to go, which is at the opening of the inner part in the
// very moment that it is there, by how far it was a moment ago. So the turn until then is added. It
// goes about the shorter way round, and keeps to it.
function sweepOf(sweep, since, down, time) {
  const outer = outerOf(sweep), part = outer / (outer + INNER), then = down ? time * (1 - part) : RUN + time * part;
  const to = (whirl + (then - since) / ROUND) * FULL - FRONT - sweep;
  return sweep + to - FULL * Math.round(to / FULL);
}
// The same for one that sets off, and how long it takes: the longer the way, the longer the time, so
// that all of them are about as fast. The one depends on the other, so both come nearer step by step.
function setOff(since, down) {
  let sweep = 0, time = QUICK;
  for (let n = 0; n < 8; n++) {
    time = Math.max(QUICK, Math.min(SLOW, (outerOf(sweep) + INNER) * PACE));
    sweep = sweepOf(sweep, since, down, time);
  }
  return [sweep, time];
}
// The colors as they are in this theme, and letters as large as those next to it.
function look() {
  const probe = add("i", "", "", document.body);
  const mixed = (color) => { probe.style.color = color; return getComputedStyle(probe).color; }, of = (name) => mixed("var(" + name + ")");
  colors = { land: of("--land"), sea: of("--sea"), rim: of("--shore"), border: of("--border"), country: of("--country"), green: of("--green"), text: of("--text"), maze: SHADES.map((part, i) => mixed("light-dark(" + [DAY[i], part].map((part) => "color-mix(in srgb, var(--green) " + part + "%, var(--sea))") + ")")), k: HAS.names.map((_, i) => of("--k" + i)) };
  probe.remove();
  face = getComputedStyle(document.body).fontFamily || face;
  const wide = canvas.clientWidth || 680;
  big = Math.max(24, (13 * W) / wide);
  for (const c of countries) c.wide = 0;
  measure();
  const size = Math.round(Math.min(W, wide * Math.min(2, window.devicePixelRatio || 1)));
  if (canvas.width !== size) canvas.width = canvas.height = size;
}
let written = [];
function write() {
  g.font = "600 " + big + "px " + face; g.lineJoin = "round"; g.lineWidth = big / 4; g.strokeStyle = colors.sea;
  for (const [said, x, y, color, bright, dot, at] of written) {
    if (dot) { g.globalAlpha = bright; for (const [fill, size] of [[colors.sea, 0.34], [dot, 0.24]]) { g.fillStyle = fill; g.beginPath(); g.arc(at, y - big * 0.34, big * size, 0, 7); g.fill(); } }
    g.globalAlpha = bright; g.strokeText(said, x, y); g.fillStyle = color; g.fillText(said, x, y);
  }
  g.globalAlpha = 1;
  written = [];
}
// The room of a name next to a point: above or below it, to the right or to the left, or right below.
function boxOf([x, y], w, side) {
  const off = big * 0.8, left = [x + off, x - off - w, x + off, x - off - w, x - w / 2][side], top = y + off * [-1.4, -1.4, 0.4, 0.4, 1.2][side];
  return [left - 4, top - 2, left + w + 4, top + big + 2];
}
// How far that is from all that is taken and from the edge. It is less than 0 where it is on something.
const roomOf = (box, taken) => taken.reduce((least, t) => Math.min(least, Math.max(t[0] - box[2], box[0] - t[2], t[1] - box[3], box[1] - t[3])), Math.min(box[0], W - box[2], box[1], W - box[3]));
// How long a name takes to come up, and to go.
const COME = 500, LEAVE = 300;
// A name keeps its place next to its point for as long as there is room. It never leaps to another
// one: it fades where it is, moving on with its line, and comes up elsewhere once it is gone. This is
// for the arc or the gate whose name has a place, and says how bright the name may be. A box with a
// fifth part, such as the sign of a gate, may be under a name for as long as that one fades.
function keep(one, box, taken, past) {
  const near = roomOf(box, taken.filter((t) => !t[4]));
  if (near < 0 || roomOf(box, taken) < -4) one.leaves = true;
  one.named = Math.min(1, one.named + (past || 500) / (one.leaves ? -LEAVE : COME));
  // Somebody who turns the globe by hand may push it onto something before it is gone.
  const bright = Math.max(0, Math.min(one.named, 1 + near / 8));
  if (one.leaves) one.named = bright;
  if (one.leaves && !bright) [one.spot, one.gone] = [null, 0];
  return bright;
}
// A place for a name that has none, clear of the first of these lists if there is one, or else of the
// next one. It says which, or -1. Where the name has just lost a place it takes a moment first, and then
// only one with room to spare will do for a while, or it would soon have to go again.
function find(one, places, boxAt, lists, past) {
  one.gone += past || 1e9;
  if (one.gone < 240) return -1;
  let spot;
  const which = lists.findIndex((taken) => (spot = places.find((spot) => roomOf(boxAt(spot), taken) >= (one.gone < 640 ? big : 0))) !== undefined);
  if (which >= 0) [one.spot, one.leaves, one.named] = [spot, false, 0];
  return which;
}
// With { many, room } a number comes after it, which has so much of its room as yet, and with { dot }
// one in the color of its arc on the side of that arc.
const widthOf = (said, { many = 0, room = 0, dot = "" } = {}) => (dot ? big : 0) + g.measureText(said).width + (room > 0 ? room * g.measureText(" \u00d7" + many).width : 0);
function name(said, box, color, bright, { many = 0, room = 0, dot = "", right = false } = {}) {
  const left = box[0] + 4 + (dot && !right ? big : 0), line = box[1] + 2 + big * 0.8;
  written.push([said, left, line, color, bright, dot, right ? box[2] - 4 - big * 0.5 : left - big * 0.5]);
  if (room > 0) written.push([" \u00d7" + many, left + g.measureText(said).width, line, color, bright * room]);
}
// The way from a place on the globe up to the door of the maze, which it reaches from below. Each comes
// from a direction of its own, and they only meet at the very end. Those of one bot part from each
// other on the way. One that starts behind the globe goes through a point a little OVER the edge, half
// way round to the top, and from there down to the door, which is in front of the globe. Far behind,
// that point is next to the maze. While its place passes right behind, it swings over the top to the
// other side. The maze hides it there, so that only a stub is to be seen of the line for a moment.
const OVER = 0.4;
function wayFrom(at, beside, r) {
  const front = within(at[2] / 0.2), hidden = within((-0.1 - at[2]) / 0.15), high = Math.max(0, at[1]), round = at[0] / Math.hypot(at[0], (0.045 * r) / R);
  const half = round * Math.sqrt((1 - at[1] / (Math.hypot(at[0], at[1]) || 1)) / 2), to = half + (0.38 * round + 0.35 * at[0] - half) * hidden;
  // Far behind the edge nobody sees where it begins. There it comes up from below that point, whatever
  // its place is, as it would have to turn back sharply from a place close behind the maze.
  const px = CX + (at[0] + (1.15 * to - at[0]) * hidden) * r, py = CY - (at[1] + (0.5 - at[1]) * hidden) * r;
  const [ux, uy] = [DOOR[0] - px, DOOR[1] - py], far = Math.hypot(ux, uy) || 1, aside = [(-uy / far) * beside * 2, (ux / far) * beside * 2];
  const ex = DOOR[0] + front * (56 * at[0] + 0.25 * beside) + (1 - front) * 60 * round, ey = DOOR[1] + 76;
  const x = CX + at[0] * (1.68 - 0.91 * high) * r + aside[0], y = DOOR[1] + 50 + 60 * high + 110 * Math.max(0, at[2]) + aside[1];
  const way = (cx, cy) => (t) => { const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t; return [a * px + b * cx + c * ex + d * DOOR[0], a * py + b * cy + c * ey + d * DOOR[1]]; };
  // What bends the line behind the globe so that it goes through that point.
  const up = r + 16 * 2 ** ((beside * round) / 54), [ox, oy] = way(0, 0)(OVER), part = 3 * (1 - OVER) ** 2 * OVER;
  const bx = (CX + to * up - ox) / part, by = (CY - Math.sqrt(1 - to * to) * up - oy) / part;
  return way(bx + (px + (x - px) * 0.72 - bx) * front, by + (py + (y - py) * 0.72 - by) * front);
}
const outside = ([x, y], r) => Math.hypot(x - CX, y - CY) >= r;
// Where such a line comes over the edge of the globe: 0 for one from in front, and 1 where it never does.
// All before that is behind the globe, and all after it is in front, where the door is. So it has no gap.
function overEdge(point, z, r) {
  if (z >= 0) return 0;
  let k = 0;
  while (k < 1 && !outside(point(k), r)) k += 1 / 32;
  if (!k || k >= 1) return k && 1;
  for (let step = 1 / 64; step > 0.0002; step /= 2) k += outside(point(k), r) ? -step : step;
  return k;
}
// How much of the line there is to be seen before that. It is less the further its place is behind the
// edge, so that nothing turns up at once.
const depth = (z) => within((z + 0.2) / 0.2);
// Draws what goes up from a place on the globe, as far as it has come.
function around(point, over, z, r, reach, line) {
  const d = depth(z);
  const path = (from, to) => { g.beginPath(); g.moveTo(...point(from)); for (let k = 1; k <= 25; k++) g.lineTo(...point(from + ((to - from) * k) / 25)); };
  if (d >= 1) { path(0, reach); return line(1); }
  if (d) { g.save(); g.beginPath(); g.arc(CX, CY, r, 0, 7); g.clip(); path(0, Math.min(reach, over + 0.03)); line(d); g.restore(); }
  if (reach <= over) return;
  // It begins a little before the edge, and what is too much there is cut along the edge. That cut is
  // small where the line comes back over the edge close to there, or it would go through that part too.
  let back = over;
  while (back < 1 && outside(point(back + 1 / 32), r)) back += 1 / 32;
  const [x, y] = point(over), [x2, y2] = point(back), [x0, y0] = point(over - 0.03), at = Math.atan2(y - CY, x - CX), cut = within((Math.hypot(x2 - x, y2 - y) - 30) / 120), wide = (60 * cut) / r;
  g.save(); g.beginPath(); g.rect(0, 0, W, W);
  g.moveTo(CX + Math.cos(at - wide) * r, CY + Math.sin(at - wide) * r); g.arc(CX, CY, r, at - wide, at + wide); g.arc(CX, CY, r - 60, at + wide, at - wide, true); g.closePath(); g.clip("evenodd");
  path(Math.max(0, over - 0.03 * cut * Math.min(1, 40 / Math.hypot(x0 - x, y0 - y))), reach); line(1); g.restore();
}
// How much such a line is one that swings over the top, by how far to the side its place is. The maze
// hides most of it then, so its name goes to its last part little by little, right below the door.
const swings = ([x, , z], wide) => within((-0.1 - z) / 0.15) * within(2 - Math.abs(x) / wide);
// The way on the ground from a bot to its gate, as points on the globe.
function roadOf(p, gate) {
  if (!p || !gate) return null;
  const q = gates.get(gate).p, angle = Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]))), whole = Math.sin(angle);
  if (whole < 0.001) return null;
  return Array.from({ length: 25 }, (_, k) => { const a = Math.sin(angle * (1 - k / 24)) / whole, b = Math.sin((angle * k) / 24) / whole; return [0, 1, 2].map((i) => a * p[i] + b * q[i]); });
}
// The part of it that is in front, up to the very edge, a little aside for each one of a bot.
function walk(road, aside, r) {
  let had = null;
  g.beginPath();
  const seen = road.map(turn), [x1, y1] = seen[0], [x2, y2] = seen[24], long = Math.hypot(x2 - x1, y2 - y1) * r || 1, bow = (aside * Math.min(1, long / 260) * r) / long;
  const put = ([x, y], k) => { const b = Math.sin((Math.PI * k) / 24) * bow; return [CX + x * r + (y2 - y1) * b, CY - y * r + (x2 - x1) * b]; };
  seen.forEach((p, k) => {
    if (had && had[2] > 0 !== p[2] > 0) {
      const t = had[2] / (had[2] - p[2]), at = put([had[0] + (p[0] - had[0]) * t, had[1] + (p[1] - had[1]) * t], k - 1 + t);
      p[2] > 0 ? g.moveTo(...at) : g.lineTo(...at);
    }
    if (p[2] > 0) had ? g.lineTo(...put(p, k)) : g.moveTo(...put(p, k));
    had = p;
  });
  g.stroke();
}
const diamond = (x, y, s) => { g.moveTo(x, y - s); g.lineTo(x + s, y); g.lineTo(x, y + s); g.lineTo(x - s, y); g.closePath(); };
const within = (v) => Math.max(0, Math.min(1, v));
// From 0 behind the globe to 1 in front of it, so that nothing pops up at its edge.
const side = (z) => within((z + 0.08) / 0.16);
// How long a dot runs along a line, how far the three of them are apart, and when the next one
// starts. In the maze PACE is the time for as long a way as half its width. No dot takes less than
// QUICK there, nor more than SLOW, or the last of three would still be under way when the next one
// starts. And no more than MANY of them go through it at once.
const RUN = 1600, LAG = 190, LAP = 5000, PACE = 530, QUICK = 2200, SLOW = LAP - RUN - 2 * LAG, MANY = 6;
// The dots inside of the maze, each with a short tail along its way. In the middle there is a soft
// glow where one ends, or where one begins. It is on the floor, so it comes first. Then come the
// dots, and those that are further back before the others.
function wander(inside) {
  const [mx, my] = seenAt(0, 0, 0);
  let lit = false;
  for (const { glow, color, part, down } of inside) {
    const near = down ? Math.min((1 - part) / 0.04, 1.2 - (1 - part) / 0.2) : part > 1 ? 2 - part : (part - 0.93) / 0.07;
    if (near <= 0) continue;
    lit = true; g.fillStyle = color; g.globalAlpha = 0.22 * glow * near;
    for (let far = 26; far > 5; far -= 4) { g.beginPath(); g.ellipse(mx, my, far, far * 0.55, 0, 0, 7); g.fill(); }
  }
  g.globalAlpha = 1; g.lineCap = "round";
  if (lit) hide([[mx, my, 0]], 26);
  const dots = inside.filter(({ part }) => part <= 1).map((one) => ({ ...one, at: inMaze(one.part, one.sweep) })).sort((a, b) => b.at[2] - a.at[2]);
  for (const { glow, color, part, down, sweep, size, at } of dots) {
    // It gets smaller as it goes in.
    const least = Math.min(7.5, size * 0.65), small = least + (size - least) * within(1 - part / 0.05), bright = glow * within((1 - part) * 20), tail = [at];
    for (let n = 1; n < 7; n++) tail.push(inMaze(within(part + (down ? n : -n) * 0.012), sweep));
    g.strokeStyle = g.fillStyle = color; g.globalAlpha = bright * 0.3;
    for (const [long, wide] of [[7, 0.7], [5, 1.1], [3, 1.5]]) { g.lineWidth = small * wide; g.beginPath(); g.moveTo(at[0], at[1]); for (let n = 1; n < long; n++) g.lineTo(tail[n][0], tail[n][1]); g.stroke(); }
    g.globalAlpha = bright; g.beginPath(); g.arc(at[0], at[1], small, 0, 7); g.fill();
    g.fillStyle = colors.text; g.beginPath(); g.arc(at[0], at[1], small * 0.42, 0, 7); g.fill();
    g.globalAlpha = 1; hide(tail, small);
  }
}
// What stays the same for a dot, or for three in a row, from when it sets off: which way it goes, and
// whether it goes through the maze. Where too many would be in it at the same time they take turns, and
// the one that has waited longest is the next one: whoever has been there since goes only where there is
// room for all those as well that have waited longer. Or one that comes at a bad moment would never get
// in. What is taken and what is asked for each leave half of the room to the other, if that is waiting
// for it. All others end at the door, or begin there.
function lapOf(a, lap, now, shown) {
  if (a.lap !== lap) {
    [a.lap, a.takes, a.time, a.sweeps] = [lap, takesNow(a, now), 0, []];
    a.dots = a.takes && lap > 0 ? 3 : 1;
    // When it is in there at the latest, as what is asked for has the line to go before. It goes by when it
    // sets off, which is not always now: another line of the same bot does so later, and one that comes
    // back among those that are drawn has done so before.
    const sets = a.from + lap * LAP, begins = sets + (a.dots > 1 ? 0 : RUN), ends = begins + SLOW + 2 * LAG;
    const others = shown.filter((one) => one !== a), alike = others.filter((one) => one.dots === a.dots), ahead = alike.filter((one) => !one.goes && one.went < a.went).length;
    // The most dots there are at once while it is in there. There can only be more of them from when
    // another one goes in, so it is enough to count at those moments.
    const most = (list) => {
      const there = list.filter((one) => one.goes && one.begins < ends && one.ends > begins);
      const at = (time) => there.reduce((sum, one) => sum + (one.begins <= time && one.ends > time ? one.dots : 0), a.dots);
      return Math.max(at(begins), ...there.filter((one) => one.begins > begins).map((one) => at(one.begins)));
    };
    const room = others.some((one) => one.dots !== a.dots && (ahead || !one.goes)) ? MANY / 2 : MANY;
    a.goes = a.kept && most(others) <= MANY && most(alike) + ahead * a.dots <= room;
    if (a.goes) [a.went, a.begins, a.ends] = [sets, begins, ends];
  }
  return a.takes && (lap > 0 || still.matches);
}
// Whatever comes or goes does so little by little, by the time since the last picture.
function draw(now, past = within((now - drawn) / 1000) * 1000) {
  // Where the clock stands, the maze turns on around dots that do not. So those in it go, and come
  // back little by little once the clock runs, however long it stood.
  const stands = now === drawn;
  awake = within(awake + (stands ? -past : Math.min(100, past)) / 400);
  drawn = now;
  sin = Math.sin(spin); cos = Math.cos(spin); CT = Math.cos(tilt); ST = Math.sin(tilt);
  const r = R * zoom;
  g.setTransform(canvas.width / W, 0, 0, canvas.width / W, 0, 0);
  g.clearRect(0, 0, W, W);
  g.beginPath(); g.arc(CX, CY, r, 0, 7); g.fillStyle = colors.sea; g.fill(); g.lineWidth = 3; g.strokeStyle = colors.rim; g.stroke();
  g.fillStyle = colors.land;
  for (const d of dots) { const [x, y, z] = turn(d); if (z > 0) { const s = (3.2 + 3.2 * z) * (0.7 + 0.3 * zoom) * within(z * 10); g.fillRect(CX + x * r - s / 2, CY - y * r - s / 2, s, s); } }
  g.lineJoin = "round"; g.strokeStyle = colors.border;
  g.lineWidth = 2.4; trace(coasts, r);
  g.lineWidth = 1.6; trace(borders, r);
  g.setLineDash([5, 6]); trace(open, r); g.setLineDash([]);
  // Where there are too many lines, those that are not among the last ones fade within a moment, and come
  // back the same way. One that has not been drawn yet has nothing to fade.
  const all = [...arcs.values()], shown = all.filter((a, i) => {
    const before = all.length - i;
    a.kept = before <= HAS.arcs;
    if (!a.kept && (a.lap < 0 || before > 2 * HAS.arcs)) a.glow = 0;
    a.glow = within(a.glow + (a.kept && now >= a.until ? -past / FADE : (a.kept ? past : -past) / 400));
    if (a.kept || a.glow) return true;
    [a.goes, a.spot, a.named] = [false, null, 0];
    return false;
  });
  spots = [];
  // All the gates, small and quiet. One that holds a bot is larger, and has its name.
  const busy = new Map();
  for (const a of shown) {
    a.pulse = within(a.pulse + (now < a.held ? past : -past) / 600);
    if (a.gate) busy.set(a.gate, Math.max(a.glow, busy.get(a.gate) || 0));
  }
  g.beginPath();
  for (const [code, gate] of gates) { const [x, y, z] = turn(gate.p); if (z > 0 && !busy.has(code)) diamond(CX + x * r, CY - y * r, 5 * within(z * 8)); }
  g.globalAlpha = 0.5; g.fillStyle = colors.green; g.fill(); g.globalAlpha = 1;
  const flying = [], inside = [], names = [], sets = arrange(shown, now, past), under = [];
  edging();
  // The trails lie under all that is there now.
  fadeTrails(now, past);
  for (const t of trails.values()) {
    const own = t.p && turn(t.p), at = t.gate ? turn(gates.get(t.gate).p) : own, mine = own ? side(own[2]) * t.glow : 0;
    // At its best still thinner than the line of a bot that is there.
    g.strokeStyle = g.fillStyle = colors.k[t.kind]; g.lineCap = "round";
    const bright = 0.6 * t.glow ** 0.7, point = wayFrom(at, t.beside, r);
    g.lineWidth = 1 + 3.4 * t.glow;
    around(point, overEdge(point, at[2], r), at[2], r, 1, (there) => { g.globalAlpha = bright * there; g.stroke(); });
    if (t.road === undefined) t.road = roadOf(t.p, t.gate);
    if (t.road) { g.globalAlpha = bright; g.lineWidth = 1 + 2.4 * t.glow; walk(t.road, t.beside, r); }
    if (mine > 0) {
      const x = CX + own[0] * r, y = CY - own[1] * r;
      g.globalAlpha = 0.85 * mine; g.beginPath(); g.arc(x, y, 3 + 4.5 * t.glow, 0, 7); g.fill();
      if (isAddress(t.ip)) spots.push([x, y, t]);
    }
  }
  g.globalAlpha = 1;
  for (const a of shown) {
    const age = now - a.from, color = colors.k[a.kind];
    const own = a.p && turn(a.p), at = a.gate ? turn(gates.get(a.gate).p) : own;
    const reach = still.matches ? 1 : within(age / RUN);
    const point = wayFrom(at, a.beside, r), rim = overEdge(point, at[2], r), hides = rim * (1 - depth(at[2])), low = swings(at, 0.085), out = hides + Math.max(0, 0.75 - hides) * low, clear = 1 - within((out - 0.85) / 0.12);
    // A line that only just touches the edge comes out here in one picture and there in the next. Its name
    // does not leap with it, but comes after it slowly. Where that is far, it goes and comes up again there.
    const leap = out - a.out;
    if (!a.spot || !past) a.slip = 0;
    else { if (Math.abs(leap) > 0.01 + past * 0.0008) a.slip -= leap; a.slip -= Math.sign(a.slip) * Math.min(Math.abs(a.slip), past * 0.0002); }
    [a.out, a.low] = [out, low > 0];
    a.off = a.slip && Math.hypot(...point(out).map((v, i) => v - point(out + a.slip)[i])) > big * 1.2 ? a.off + past : 0;
    g.lineCap = "round"; g.lineJoin = "round"; g.strokeStyle = color;
    if (reach > 0) around(point, rim, at[2], r, reach, (there) => {
      for (const [width, alpha] of [[22, 0.1], [12, 0.16], [6.5, 0.95]]) { g.globalAlpha = alpha * a.glow * there; g.lineWidth = width * a.wide; g.stroke(); }
    });
    // The dot draws the arc on the way up, as whoever wants something asks first. It goes into the maze
    // and through it to the middle, where it ends. What a bot takes begins there, comes out and runs down
    // to it, as three dots one after the other. An arc never turns round while a dot is under way.
    const lap = Math.floor(Math.max(0, age) / LAP), since = age % LAP, down = lapOf(a, lap, now, shown), size = Math.max(10, 4 + 3.25 * a.wide);
    if (!awake) a.sweeps = [];
    if (!still.matches) for (let k = 0; k < a.dots; k++) {
      const gone = since - k * LAG;
      if (gone < 0) continue;
      if (!a.sweeps.length && !(stands && a.time)) [a.sweeps[0], a.time] = setOff(gone, down);
      if (!stands) a.sweeps[k] = sweepOf(a.sweeps[k] ?? a.sweeps[0], gone, down, a.time);
      const far = within((gone - (down ? a.time : 0)) / RUN), over = gone - a.time - RUN, part = over > 0 ? 1 + over / (LAP - RUN - a.time) : (gone - (down ? 0 : RUN)) / a.time;
      if (far > 0 && far < 1) {
        const t = down ? 1 - far : far, p = point(t), there = Math.max(depth(at[2]), within((t - rim) / 0.03 + 0.5));
        if (there > 0) flying.push([...p, color, a.glow * (reach < 1 && !down ? 1 : within(t * 8)) * (a.goes ? 1 : within((1 - t) * 8)) * there, size * (1 - k * 0.2), 5 - k]);
      }
      if (a.goes && awake && part >= 0 && (part <= 1 || !down)) inside.push({ glow: a.glow * awake, color, part: down ? 1 - part : part, down, sweep: a.sweeps[k] ?? a.sweeps[0], size: size * (1 - k * 0.2) });
    }
    // Without dots that run, a small arrow says which way. Where the place is behind the globe, it is
    // half way along what is to be seen, as the line turns sharply near its end. A stub is all bend, and has none.
    else if (clear > 0 && swings(at, 0.035) < 1) { const t = out + (1 - out) * (0.55 + (down ? -0.35 : 0.22) * within((at[2] + 0.1) / 0.3)); flying.push([...point(t), color, a.glow * clear * (1 - swings(at, 0.035)), 0, 0, point(t + (down ? -0.03 : 0.03))]); }
    // The name stands on the part that is to be seen.
    const from = within(out + a.slip);
    if (age >= 0) names.push([a, (more) => point(from + (1 - from) * within(0.4 + Math.max(-0.3, Math.min(0.3, (a.beside / LANE) * 0.16)) + more)), 1 - within((from - 0.85) / 0.12)]);
    const mine = own ? side(own[2]) : 0;
    if (a.road === undefined) a.road = roadOf(a.p, a.gate);
    if (a.road) { g.globalAlpha = 0.9 * a.glow; g.lineWidth = 5 * a.wide; walk(a.road, a.beside, r); }
    if (mine > 0) under.push([a, CX + own[0] * r, CY - own[1] * r, mine, color]);
    g.globalAlpha = 1;
  }
  // One dot for each bot, in the color of its first arc: the others lie under it.
  for (const [a, x, y, mine, color] of under.reverse()) {
    const all = sets.get(a.key), pulse = Math.max(...all.map((one) => one.pulse));
    g.globalAlpha = a.glow * mine; g.fillStyle = color; g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill();
    if (all[0] !== a) continue;
    if (isAddress(a.ip)) spots.push([x, y, a]);
    // A ring that comes and goes softly, for as long as the bot is stuck.
    if (!still.matches && pulse > 0) { const ring = (now % 2400) / 2400; g.globalAlpha = Math.sin(ring * Math.PI) * 0.6 * pulse * mine; g.strokeStyle = color; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 9 + ring * 34, 0, 7); g.stroke(); }
  }
  g.globalAlpha = 1;
  // The names last, over everything. What the bots are after comes first: a color alone does
  // not say it. Bots that are after the same, next to each other, share the name.
  const taken = [...[[MARK, 64, -64 - HOVER, 64], [MAZE, WIDE * 1.05, -WIDE * 0.56, WIDE * 0.45], [MAZE, WIDE * 0.8, WIDE * 0.45, WIDE * 0.72]].map(([[x, y], half, from, to]) => [x - half, y + from, x + half, y + to]), beside];
  const near = [...busy].map(([code, glow]) => [gates.get(code), turn(gates.get(code).p), glow]).filter(([, p]) => p[2] > -0.08).map(([gate, p, glow]) => [gate, CX + p[0] * r, CY - p[1] * r, p[2], glow]);
  g.fillStyle = colors.green; g.strokeStyle = colors.green; g.lineWidth = 2;
  for (const [, x, y, z, glow] of near) {
    g.globalAlpha = side(z) * (0.5 + 0.5 * glow); g.beginPath(); diamond(x, y, 5 + 7 * glow); g.fill();
    g.globalAlpha = side(z) * glow * 0.5; g.beginPath(); diamond(x, y, 20); g.stroke();
    taken.push([x - 12, y - 12, x + 12, y + 12, 1]);
  }
  g.globalAlpha = 1;
  // The maze hides a dot as it hides its line, but not at the door, where the line comes up through the gate.
  for (const below of [true, false]) {
    if (!below) maze();
    for (const [x, y, color, bright, size, core, to] of flying) {
      if (Math.hypot(x - DOOR[0], y - DOOR[1]) > 34 !== below) continue;
      g.globalAlpha = bright; g.fillStyle = color; g.beginPath();
      if (to) {
        const far = Math.hypot(to[0] - x, to[1] - y) || 1, u = ((to[0] - x) / far) * 13, v = ((to[1] - y) / far) * 13;
        g.moveTo(x + u, y + v); g.lineTo(x - u - v, y - v + u); g.lineTo(x - u + v, y - v - u); g.closePath(); g.lineWidth = 6; g.strokeStyle = colors.sea; g.stroke(); g.fill();
        continue;
      }
      g.arc(x, y, size, 0, 7); g.fill(); g.fillStyle = colors.text; g.beginPath(); g.arc(x, y, core, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
  }
  if (inside.length) wander(inside);
  g.globalAlpha = 1;
  // The mark hovers over the middle of it and does not turn. It goes up and down a little, six times
  // in one turn of the maze, and stands still where the maze does.
  const k = canvas.width / W, cell = Math.max(1, Math.round(k * 7)), left = Math.round(MARK[0] * k - cell * 8), top = (MARK[1] + HOVER * Math.sin(whirl * FULL * 6)) * k - cell * 8;
  g.setTransform(1, 0, 0, 1, 0, 0);
  // Its face is closed, or the maze would show through the eyes and the mouth.
  g.fillStyle = colors.sea;
  g.beginPath();
  for (const [x, y, w, h] of [[3, 7, 10, 3], [4, 10, 8, 4], [5, 14, 6, 1]]) g.rect(left + x * cell, top + y * cell, w * cell, h * cell);
  g.fill();
  for (const more of zoom > 1.2 ? [Math.ceil(k * 5), 0] : [0]) {
    g.fillStyle = more ? colors.sea : colors.green;
    // As one shape, so that there are no seams in it between two pixels of the screen.
    g.beginPath();
    for (const [x, y, w] of HAS.mark) g.rect(left + x * cell - more, top + y * cell - more, w * cell + 2 * more, cell + 2 * more);
    g.fill();
  }
  g.setTransform(k, 0, 0, k, 0, 0);
  g.font = "600 " + big + "px " + face;
  const words = names.map(([a, at, clear]) => { const more = { many: a.many, room: a.room, dot: colors.k[a.kind] }, w = widthOf(a.what, more); return { a, at, clear, more, boxAt: ([more, side]) => boxOf(at(more), w, side) }; });
  const seen = near.filter(([, , , z]) => z > 0.08).map(([gate, x, y, z, glow]) => { const w = widthOf(gate.name); return { gate, bright: within((z - 0.08) * 6) * glow, boxAt: (side) => boxOf([x, y], w, side) }; });
  // The names of the cities look for their room first, but only so that the others keep out of it if they can.
  const said = [], cities = [], held = words.filter(({ a }) => a.spot).map(({ a, boxAt }) => boxAt(a.spot));
  for (const { gate, boxAt } of seen) {
    const free = (taken) => [gate.best, 0, 1, 2, 3, 4].find((side) => side !== null && roomOf(boxAt(side), taken) >= 0), side = free([...taken, ...cities, ...held]) ?? free([...taken, ...cities]);
    if (side !== undefined) cities.push(boxAt(side));
    gate.best = side ?? null;
    gate.off = gate.best !== null && gate.spot !== null && gate.best !== gate.spot ? gate.off + past : 0;
  }
  // First come all those that have a place, so that none that looks for one drives them away.
  for (const keeps of [true, false]) for (const { a, at, clear, more, boxAt } of words) {
    if (Boolean(a.spot) !== keeps) continue;
    // On the left of the other arcs of its bot it is written on the left too.
    const [x, y] = at(0), left = a.left;
    a.left = a.left ? a.beside <= -2 : a.beside < -10;
    if (!clear) { a.spot = null; continue; }
    // Not one with a number, as that would then seem to be of all of them.
    const shared = a.n < 2 && said.some(([what, sx, sy]) => what === a.what && Math.hypot(sx - x, sy - y) < (keeps ? 200 : 240));
    if (shared && !keeps) continue;
    // On one that swings below the maze it is on the lower side, or it would soon have to go again.
    // Where there is no room for it at once, a little further up or down the arc. There it stays. It is
    // always next to its arc, or it would seem to belong to another one.
    const places = [0, -0.14, 0.14, -0.28, 0.28, 0.42, -0.42, 0.56].flatMap((more) => (a.low ? [2, 3, 4] : a.left ? [1, 0, 2, 3, 4] : [0, 1, 2, 3, 4]).map((side) => [more, side])), all = [...taken, ...cities];
    // It takes the room of a city only where nothing else says what this one is after, and it finds no other.
    const only = !names.some(([b]) => b !== a && b.spot && b.what === a.what);
    if (keeps) { if (shared || a.off > 120 || a.left !== left || (roomOf(boxAt(a.spot), cities) < 0 && (!only || places.some((spot) => roomOf(boxAt(spot), all) >= big)))) a.leaves = true; }
    else {
      const which = find(a, places, boxAt, only ? [all, taken] : [all], past);
      if (which < 0) continue;
      // The name of that city goes first.
      if (which && past) a.named = -LEAVE / COME;
    }
    const box = boxAt(a.spot), bright = keep(a, box, taken, past);
    if (!a.spot) continue;
    taken.push(bright ? box : [...box, 1]);
    if (bright) name(a.what, box, colors.text, bright * a.glow * clear, { ...more, right: a.spot[1] % 2 > 0 });
    if (!a.leaves && a.n < 2) said.push([a.what, x, y]);
  }
  for (const keeps of [true, false]) for (const { gate, bright, boxAt } of seen) {
    if ((gate.spot !== null) !== keeps || (!keeps && find(gate, [gate.best ?? 0, 0, 1, 2, 3, 4], boxAt, [taken], past) < 0)) continue;
    if (gate.off > 600) gate.leaves = true;
    const box = boxAt(gate.spot), there = keep(gate, box, taken, past);
    if (gate.spot === null) continue;
    taken.push(box);
    if (there) name(gate.name, box, colors.green, there * bright);
  }
  // The countries take the room that is left, the large ones first, and more of them from near.
  // One that loses its place fades there, before it looks for another. The bots' names go over it.
  const small = Math.round(big * 0.86), level = 2.6 + 1.5 * Math.log2(zoom);
  g.font = "400 " + small + "px " + face; g.textBaseline = "middle"; g.fillStyle = colors.country; g.strokeStyle = colors.sea; g.lineWidth = small / 4;
  for (const c of countries) {
    const [x1, y1, z] = turn(c.p), x = CX + x1 * r, y = CY - y1 * r;
    let there = c.from <= level && z > 0.14 && x > 0 && x < W && y > 0 && y < W;
    if (there) {
      c.wide ||= g.measureText(c.said).width;
      // On its place, or next to it where that is taken.
      there = false;
      for (const at of c.named ? [c.at] : [0, 1, 2, 3, 4]) {
        const [dx, dy] = [[0, 0], [0, -1.3], [0, 1.3], [c.wide / 2 + 14, 0], [-c.wide / 2 - 14, 0]][at], left = x + dx - c.wide / 2, middle = y + dy * small;
        const box = [left - 6, middle - small * 0.7, left + c.wide + 6, middle + small * 0.7];
        if (box[0] < 0 || box[2] > W || taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
        taken.push(box);
        [c.at, c.left, c.middle, there] = [at, dx - c.wide / 2, dy * small, true];
        break;
      }
    }
    c.named = within(c.named + ((there ? 1 : -1) * (past || 500)) / 500);
    if (!c.named) continue;
    g.globalAlpha = c.named * within((z - 0.14) * 4);
    g.strokeText(c.said, x + c.left, y + c.middle); g.fillText(c.said, x + c.left, y + c.middle);
  }
  g.globalAlpha = 1; g.textBaseline = "alphabetic";
  write();
}
// The bot whose dot is there, in the picture as it was last drawn.
function under(e) {
  const box = canvas.getBoundingClientRect(), k = W / box.width, x = (e.clientX - box.left) * k, y = (e.clientY - box.top) * k;
  const near = spots.map(([a, b, bot]) => [Math.hypot(a - x, b - y), bot]).filter(([far]) => far < 28).sort((a, b) => a[0] - b[0])[0];
  return near && near[1];
}
// ---- turned by hand ----
// It turns by itself, slowly, until somebody takes it, and again a while after they let go.
// So it does with reduced motion, which many phones ask for to save the battery: "Pause" stops it.
const REST = 8000, FLAT = 80 * RAD;
const fingers = new Map();
let tick = 0, since = -REST, before = since, moved = 0, taken = false, apart = 0;
// While the page is paused, the time on the globe stands still, also when somebody turns it.
function redraw() { if (!running()) draw(drawn || clock()); }
function turnBy(x, y) {
  spin += x / (R * zoom);
  tilt = Math.max(-FLAT, Math.min(FLAT, tilt + y / (R * zoom)));
  changed();
}
function zoomTo(to) {
  // The last bit on the way out is taken at once. On the way in, small steps add up.
  zoom = to < zoom && to < 1.02 ? 1 : Math.max(1, Math.min(NEAREST, to));
  changed();
}
function changed() {
  since = tick;
  // Not really switched off, as a button that is loses the keyboard.
  $("closer").setAttribute("aria-disabled", String(zoom >= NEAREST));
  $("farther").setAttribute("aria-disabled", String(zoom <= 1));
  canvas.style.touchAction = zoom > 1 ? "none" : "";
  const hide = zoom === 1 && Math.abs(tilt - TILT) < 0.02;
  if (hide !== $("back").hidden) {
    if (hide && document.activeElement === $("back")) canvas.focus({ preventScroll: true });
    $("back").hidden = hide;
    measure();
  }
  redraw();
}
function backAgain() { tilt = TILT; zoomTo(1); }
const between = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
canvas.addEventListener("pointerdown", (e) => {
  if (e.button) return;
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
  if (fingers.size === 1) [moved, before] = [0, since];
  if (fingers.size === 2) apart = between();
  taken = true;
  canvas.className = "held";
});
canvas.addEventListener("pointermove", (e) => {
  // The button was let go somewhere else, as in another tab.
  if (e.pointerType === "mouse" && !(e.buttons & 1)) lift(e);
  const had = fingers.get(e.pointerId);
  if (!had) { canvas.className = under(e) ? "over" : ""; return; }
  const [x, y] = [e.clientX - had[0], e.clientY - had[1]], k = canvasPixel();
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  moved += Math.abs(x) + Math.abs(y);
  if (fingers.size === 2) { const now = between(); if (apart > 0) zoomTo((zoom * now) / apart); apart = now; }
  if (fingers.size > 2 || moved < 5) return;
  // One finger that goes up or down over the whole globe scrolls the page.
  const scrolls = e.pointerType === "touch" && fingers.size === 1 && zoom === 1;
  turnBy((x * k) / fingers.size, scrolls ? 0 : (y * k) / fingers.size);
});
function lift(e) {
  if (!fingers.delete(e.pointerId)) return;
  apart = 0;
  since = tick;
  if (!fingers.size) canvas.className = "";
}
canvas.addEventListener("pointerup", lift);
// The browser took the finger to scroll the page, so nobody has taken the globe.
canvas.addEventListener("pointercancel", (e) => { lift(e); if (!fingers.size) since = before; });
// A click on a dot opens the page of the bot, but not at the end of a drag.
canvas.addEventListener("click", (e) => { const b = moved < 5 && under(e); if (b) location.href = pageOf(b); });
// The wheel belongs to the page until the globe was clicked, and again when the mouse has left
// it or there is nothing more to zoom.
canvas.addEventListener("pointerleave", (e) => { if (!fingers.size && e.pointerType === "mouse") taken = false; });
canvas.addEventListener("wheel", (e) => {
  const to = zoom * Math.exp(-Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode ? 20 : 1))) / 300);
  if (!(taken || e.ctrlKey) || (!e.ctrlKey && ((zoom === 1 && to < 1) || (zoom === NEAREST && to > NEAREST)))) return;
  e.preventDefault();
  zoomTo(to);
}, { passive: false });
canvas.addEventListener("keydown", (e) => {
  const by = 60, keys = { ArrowLeft: () => turnBy(by, 0), ArrowRight: () => turnBy(-by, 0), ArrowUp: () => turnBy(0, by), ArrowDown: () => turnBy(0, -by), "+": () => zoomTo(zoom * 1.4), "=": () => zoomTo(zoom * 1.4), "-": () => zoomTo(zoom / 1.4), 0: backAgain };
  if (e.ctrlKey || e.metaKey || e.altKey || !Object.hasOwn(keys, e.key)) return;
  e.preventDefault();
  keys[e.key]();
});
$("closer").addEventListener("click", () => zoomTo(zoom * 1.5));
$("farther").addEventListener("click", () => zoomTo(zoom / 1.5));
$("back").addEventListener("click", backAgain);

// ---- asking, only while somebody looks ----
let paused = false, over = "", busy = false, timer = 0, asked = 0, touched = Date.now(), first = true, wrong = "";
const late = [];
const idle = () => Date.now() - touched > HAS.idle * 1000;
const running = () => !paused && !over && !document.hidden && !idle();
const BEHIND = "About " + (HAS.behind < 120 ? HAS.behind + " seconds" : Math.round(HAS.behind / 60) + " minutes") + " behind";
function tell() {
  const button = $("pause");
  button.textContent = running() || document.hidden ? "Pause" : "Go on";
  button.hidden = Boolean(over);
  $("state").className = running() && !wrong ? "on" : "";
  say("state", over || (paused ? "Paused. Nothing is asked for." : idle() ? "Stopped after " + HAS.idle / 60 + " minutes without a click." : wrong || BEHIND));
}
let newest = 0;
async function ask() {
  clearTimeout(timer);
  if (busy || !running()) return tell();
  busy = true;
  asked = Date.now();
  try {
    const res = await fetch(HAS.ask + (newest ? "?after=" + newest : ""), { credentials: "same-origin", signal: AbortSignal.timeout(HAS.every * 1000), headers: { accept: "application/json" } });
    if (res.status === 401 || res.status === 403) over = "Your session has ended. Reload the page to sign in again.";
    else if (!res.ok) wrong = "The dashboard has no answer just now. Trying again.";
    else take(await res.json());
  } catch {
    wrong = "The dashboard has no answer just now. Trying again.";
  }
  busy = false;
  tell();
  if (!over) timer = setTimeout(ask, HAS.every * 1000);
}
function take(got) {
  wrong = "";
  // The quickest answer says best what time it is there, and the clock never runs backwards.
  // A larger step is a computer whose own clock was set.
  const by = Number(got.now) - Date.now();
  right = Math.max(right, by);
  if (first || Math.abs(by - ahead) > 30000) ahead = right = by;
  const fresh = got.bots.filter((b) => !known.has(b.id)).reverse();
  for (const b of fresh) {
    known.add(b.id);
    newest = Math.max(newest, b.t);
    b.to = b.t * 1000;
    b.from = b.to - b.ms;
    b.shown = b.from;
    if (!gates.has(b.gate)) b.gate = "";
    // How late a record is, for whoever wants to know: at most this long.
    if (!first) late.push(Math.round((Number(got.now) - b.to) / 1000));
  }
  for (const id of known) { if (known.size <= 2000) break; known.delete(id); }
  late.splice(0, late.length - 50);
  canvas.dataset.late = late.join(" ");
  waiting = waiting.concat(fresh).sort((a, b) => a.from - b.from);
  const now = clock(), begun = !first;
  first = false;
  step(now, begun);
  // With reduced motion it begins with the side that most of them come from.
  if (!begun && still.matches && fresh.length) {
    const [x, z] = fresh.reduce(([x, z], b) => { const p = b.at ? xyz(b.at[0], b.at[1]) : [0, 0, 0]; return [x + p[0], z + p[2]]; }, [0, 0]);
    spin = -Math.atan2(x, z);
  }
  say("n-hour", String(got.hour.n).replace(/\B(?=(\d{3})+$)/g, ","));
  say("n-ms", long(got.hour.ms));
  $("none").hidden = list.children.length > 0 || waiting.length > 0;
}
function goOn() {
  touched = Date.now();
  const since = Math.abs(Date.now() - asked);
  clearTimeout(timer);
  if (since >= HAS.every * 1000) ask();
  else timer = setTimeout(ask, HAS.every * 1000 - since);
  tell();
}
$("pause").addEventListener("click", () => { paused = running(); paused ? (clearTimeout(timer), tell()) : goOn(); });
for (const what of ["pointerdown", "keydown"]) addEventListener(what, (e) => { if (e.target === $("pause")) return; const was = idle(); touched = Date.now(); if (was) goOn(); });
// Coming back to the tab counts as a click.
document.addEventListener("visibilitychange", () => { if (document.hidden) clearTimeout(timer); else if (!paused && !over) goOn(); });

let last = 0;
function frame(t) {
  requestAnimationFrame(frame);
  tick = t;
  // Thirty pictures a second are enough, which is every second one of most screens.
  if (paused || document.hidden || t - last < 24) return;
  const past = Math.min(100, t - last);
  if (!fingers.size) spin += (past * 0.00006 * within((t - since - REST) / 3000)) / zoom;
  if (!still.matches) whirl = (whirl + Math.min(1000, t - last) / ROUND) % 1;
  ahead = Math.min(right, ahead + (t - last) / 10);
  last = t;
  // Where nothing is asked for any more, the bots stay as they were and only the globe turns.
  if (!running()) return draw(drawn || clock(), past);
  const now = clock();
  step(now, true);
  draw(now);
}
look();
// Where the time on the globe stands still, it does so here too, or bots would fade that stay as they were.
const again = () => (look(), draw(running() ? clock() : drawn || clock()));
for (const media of [matchMedia("(prefers-color-scheme: light)"), still]) media.addEventListener("change", again);
addEventListener("resize", again);
requestAnimationFrame(frame);
ask();
`;
