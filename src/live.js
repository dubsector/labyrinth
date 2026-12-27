// The Live page: a turning globe, and a list that says the same in words. Each request
// that was trapped is a dot where the bot's address is registered, a short line to the
// gate that caught it, which is one of Cloudflare's data centers, and an arc from there up
// to the Labyrinth mark. The mark floats above the globe, so the picture says nothing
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
      what, kind: kind < 0 ? KINDS.length - 1 : kind, trap: trapName(text(r.kind)), path: text(r.path),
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
    `<div class="round"><canvas id="globe" width="1280" height="1280" tabindex="0" role="application" aria-label="A globe. Colored arcs lead from where each bot's address is registered, through the gate that caught it, to the Labyrinth mark above. The list next to it says the same in words. The arrow keys turn it, plus and minus zoom, and 0 brings it back."></canvas>` +
    `<div class="zoom"><button type="button" class="btn" id="closer" aria-label="Zoom in" title="Zoom in">+</button><button type="button" class="btn" id="farther" aria-label="Zoom out" title="Zoom out" aria-disabled="true">&minus;</button><button type="button" class="btn" id="back" hidden>Reset</button></div></div>` +
    `<p class="note">Drag the globe to turn it, and zoom with the buttons. After a click on it, the mouse wheel zooms too. A bot has one line for each kind of thing it asks for at once. The more of them wait for an answer, the thicker the line. A bot that has left leaves a faint line, which fades away over ${LIVE.trail / 60} minutes.</p>` +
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
let ahead = 0;
const clock = () => Date.now() + ahead - HAS.behind * 1000;
const mmss = (ms) => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
const long = (ms) => { const s = Math.round(ms / 1000), m = Math.floor(s / 60), h = Math.floor(m / 60); return s < 60 ? s + "s" : m < 60 ? m + "m " + (s % 60) + "s" : h < 24 ? h + "h " + (m % 60) + "m" : Math.floor(h / 24) + "d " + (h % 24) + "h"; };

// ---- the bots ----
const gates = new Map(HAS.gates.split("|").map((one) => { const [lat, lon, name] = one.slice(3).split(","); return [one.slice(0, 3), { name, p: xyz(Number(lat), Number(lon)) }]; }));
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
// along it all the while. One that asks again within STAY is still there. The more requests of
// its kind are stuck, the thicker it is, and from two on their number stands next to its name.
const arcs = new Map();
// The records are to the second, so what overlaps by less than BOTH may be one after the other.
const LEAST = 2500, STAY = 4000, FADE = 5000, BOTH = 1500;
let made = 0;
function fly(b, now, fresh) {
  const from = Math.max(b.from, fresh ? now : 0), until = Math.max(b.to, from + LEAST) + STAY, key = b.ip + " " + b.gate;
  if (until <= now || !(b.at || b.gate)) return;
  const mine = [...arcs.values()].filter((a) => a.key === key), ask = { from, to: b.to, until, what: b.what, kind: b.kind };
  const arcOf = ({ what, kind }) => {
    let a = mine.find((a) => a.kind === kind);
    if (!a) {
      a = { id: ++made, key, ip: b.ip, gate: b.gate, p: b.at && xyz(b.at[0], b.at[1]), from, until: 0, held: 0, what, kind, asks: [], asked: new Map(), glow: 1, pulse: 0, named: 0, n: 1, since: now, many: 0, room: 0, wide: 1, beside: null, left: false, seen: false, more: 0 };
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
const W = 1280, CX = W / 2, CY = W * 0.56, R = W * 0.36, MARK = [CX, W * 0.075], TILT = 18 * RAD, NEAREST = 12;
let spots = [], beside = [W, 0, W, 0], drawn = 0, spin = 0.4, tilt = TILT, zoom = 1, CT = Math.cos(tilt), ST = Math.sin(tilt), sin = 0, cos = 1, colors = {}, big = 24, face = "monospace";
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
// The colors as they are in this theme, and letters as large as those next to it.
function look() {
  const probe = add("i", "", "", document.body);
  const of = (name) => { probe.style.color = "var(" + name + ")"; return getComputedStyle(probe).color; };
  colors = { land: of("--land"), sea: of("--sea"), rim: of("--shore"), border: of("--border"), country: of("--country"), green: of("--green"), text: of("--text"), k: HAS.names.map((_, i) => of("--k" + i)) };
  probe.remove();
  face = getComputedStyle(document.body).fontFamily || face;
  const wide = canvas.clientWidth || 680;
  big = Math.max(24, (13 * W) / wide);
  for (const c of countries) c.wide = 0;
  measure();
  const size = Math.round(Math.min(W, wide * Math.min(2, window.devicePixelRatio || 1)));
  if (canvas.width !== size) canvas.width = canvas.height = size;
}
// A name next to a point, on whichever side there is room, or nowhere. It keeps its side for
// as long as it can, so that it does not jump about while the globe turns.
const sides = new Map();
let written = [];
function write() {
  g.font = "600 " + big + "px " + face; g.lineJoin = "round"; g.lineWidth = big / 4; g.strokeStyle = colors.sea;
  for (const [said, x, y, color, bright, dot] of written) {
    if (dot) { g.globalAlpha = bright; for (const [fill, size] of [[colors.sea, 0.34], [dot, 0.24]]) { g.fillStyle = fill; g.beginPath(); g.arc(x - big * 0.5, y - big * 0.34, big * size, 0, 7); g.fill(); } }
    g.globalAlpha = bright; g.strokeText(said, x, y); g.fillStyle = color; g.fillText(said, x, y);
  }
  g.globalAlpha = 1;
  written = [];
}
// With { many, room } a number comes after it, which has so much of its room as yet, and with
// { dot } one in the color of its arc before it.
function name(said, x, y, color, taken, bright, key, close, { many = 0, room = 0, first = 0, dot = "" } = {}) {
  g.font = "600 " + big + "px " + face;
  const before = dot ? big : 0, wide = before + g.measureText(said).width, count = " \u00d7" + many, w = wide + (room > 0 ? room * g.measureText(count).width : 0), off = big * 0.8, had = sides.get(key) ?? first;
  const places = [[x + off, y - off * 1.4], [x - off - w, y - off * 1.4], [x + off, y + off * 0.4], [x - off - w, y + off * 0.4], ...[1.2, 3, 5].map((far) => [x - w / 2, y + off * far])];
  for (const side of [had, 0, 1, 2, 3, 4, 5, 6].slice(0, close ? 6 : 8)) {
    const [left, top] = places[side], box = [left - 4, top - 2, left + w + 4, top + big + 2];
    if (box[0] < 0 || box[2] > W || box[1] < 0 || box[3] > W || taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
    taken.push(box);
    if (sides.size > 200) sides.clear();
    sides.set(key, side);
    written.push([said, left + before, top + big * 0.8, color, bright, dot]);
    if (room > 0) written.push([count, left + wide, top + big * 0.8, color, bright * room]);
    return true;
  }
  return false;
}
// The way from a place on the globe up to the mark. Those of one bot part from each other on
// the way and meet again at both ends.
function wayFrom(at, beside, r) {
  const px = CX + at[0] * r, py = CY - at[1] * r, out = 1.25 + 0.25 * Math.max(0, at[1]);
  const [ux, uy] = [MARK[0] - px, MARK[1] + 50 - py], far = Math.hypot(ux, uy) || 1, aside = [(-uy / far) * beside * 2, (ux / far) * beside * 2];
  const cx = CX + at[0] * r * out * 1.15 + aside[0], cy = Math.min(CY - at[1] * r * out, MARK[1] + 190) - 120 + aside[1];
  return (t) => { const u = 1 - t; return [u * u * px + 2 * u * t * cx + t * t * MARK[0], u * u * py + 2 * u * t * cy + t * t * (MARK[1] + 50)]; };
}
// Draws what goes up from a place on the globe. Where that place is behind the globe, the
// globe hides the part of the line that crosses it, and only that: so a line comes round the
// edge bit by bit and does not turn up at once.
const depth = (z) => within((z + 0.2) / 0.2);
function around(z, r, line) {
  const d = depth(z);
  if (d >= 1) return line(1);
  for (const outside of [true, false]) {
    if (!outside && !d) break;
    g.save(); g.beginPath();
    if (outside) g.rect(0, 0, W, W);
    g.arc(CX, CY, r, 0, 7); g.clip("evenodd");
    line(outside ? 1 : d);
    g.restore();
  }
}
const reachOf = ([x, y], r) => Math.hypot(x - CX, y - CY) / r;
// How far up such a line it comes out from behind the globe, 0 for one that is all in front.
function comesOut(point, z, r) {
  const d = depth(z);
  if (d >= 1) return 0;
  let had = reachOf(point(1), r);
  if (had < 1) return 1 - d;
  for (let k = 23; k >= 0; k--) {
    const far = reachOf(point(k / 24), r);
    if (far < 1) return ((k + (1 - far) / (had - far)) / 24) * (1 - d);
    had = far;
  }
  return 0;
}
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
// Whatever comes or goes does so little by little, by the time since the last picture.
function draw(now, past = within((now - drawn) / 1000) * 1000) {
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
  // The mark is where all of it ends, above the globe, and does not turn.
  g.fillStyle = colors.green;
  for (const [x, y, w] of HAS.mark) g.fillRect(MARK[0] - 41 + x * 5.12, MARK[1] - 41 + y * 5.12, w * 5.12 + 0.5, 5.6);
  const shown = onGlobe();
  spots = [];
  // All the gates, small and quiet. One that holds a bot is larger, and has its name.
  const busy = new Map();
  for (const a of shown) {
    a.glow = within(a.glow + (now < a.until ? past / 400 : -past / FADE));
    a.pulse = within(a.pulse + (now < a.held ? past : -past) / 600);
    if (a.gate) busy.set(a.gate, Math.max(a.glow, busy.get(a.gate) || 0));
  }
  g.beginPath();
  for (const [code, gate] of gates) { const [x, y, z] = turn(gate.p); if (z > 0 && !busy.has(code)) diamond(CX + x * r, CY - y * r, 5 * within(z * 8)); }
  g.globalAlpha = 0.5; g.fillStyle = colors.green; g.fill(); g.globalAlpha = 1;
  const flying = [], names = [], sets = arrange(shown, now, past), under = [];
  // The trails lie under all that is there now.
  fadeTrails(now, past);
  for (const t of trails.values()) {
    const own = t.p && turn(t.p), at = t.gate ? turn(gates.get(t.gate).p) : own, mine = own ? side(own[2]) * t.glow : 0;
    // At its best still thinner than the line of a bot that is there.
    g.strokeStyle = g.fillStyle = colors.k[t.kind]; g.lineCap = "round";
    const bright = 0.6 * t.glow ** 0.7, point = wayFrom(at, t.beside, r);
    g.lineWidth = 1 + 3.4 * t.glow;
    around(at[2], r, (there) => {
      g.beginPath(); g.moveTo(...point(0));
      for (let k = 1; k <= 24; k++) g.lineTo(...point(k / 24));
      g.globalAlpha = bright * there; g.stroke();
    });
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
    const reach = still.matches ? 1 : within(age / 1300);
    const point = wayFrom(at, a.beside, r);
    g.lineCap = "round"; g.lineJoin = "round"; g.strokeStyle = color;
    if (reach > 0) around(at[2], r, (there) => {
      g.beginPath(); g.moveTo(...point(0));
      for (let k = 1; k <= 25; k++) g.lineTo(...point((reach * k) / 25));
      for (const [width, alpha] of [[22, 0.1], [12, 0.16], [6.5, 0.95]]) { g.globalAlpha = alpha * a.glow * there; g.lineWidth = width * a.wide; g.stroke(); }
    });
    const out = comesOut(point, at[2], r), clear = 1 - within((out - 0.8) / 0.15);
    // The dot draws the arc, and then runs along it again and again. It comes and goes softly at both ends.
    const run = (Math.max(0, age) % 1900) / 1300;
    if (!still.matches && run < 1) {
      const p = point(run), there = Math.max(depth(at[2]), within((reachOf(p, r) - 0.98) / 0.04));
      if (there > 0) flying.push([...p, color, a.glow * within(Math.min(reach < 1 ? 1 : run * 8, (1 - run) * 8)) * there, Math.max(10, 4 + 3.25 * a.wide)]);
    }
    // The name stands on the part that is to be seen.
    names.push([a, (more) => point(out + (1 - out) * (0.45 + Math.max(-0.22, Math.min(0.22, (a.beside / LANE) * 0.1)) + more)), clear]);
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
  const taken = [[MARK[0] - 46, MARK[1] - 46, MARK[0] + 46, MARK[1] + 46], beside];
  const near = [...busy].map(([code, glow]) => [gates.get(code).name, turn(gates.get(code).p), glow]).filter(([, p]) => p[2] > -0.08).map(([said, p, glow]) => [said, CX + p[0] * r, CY - p[1] * r, p[2], glow]);
  g.fillStyle = colors.green; g.strokeStyle = colors.green; g.lineWidth = 2;
  for (const [, x, y, z, glow] of near) {
    g.globalAlpha = side(z) * (0.5 + 0.5 * glow); g.beginPath(); diamond(x, y, 5 + 7 * glow); g.fill();
    g.globalAlpha = side(z) * glow * 0.5; g.beginPath(); diamond(x, y, 20); g.stroke();
    taken.push([x - 12, y - 12, x + 12, y + 12]);
  }
  g.globalAlpha = 1;
  for (const [x, y, color, bright, size] of flying) { g.globalAlpha = bright; g.fillStyle = color; g.beginPath(); g.arc(x, y, size, 0, 7); g.fill(); g.fillStyle = colors.text; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); }
  g.globalAlpha = 1;
  const said = [];
  for (const [a, at, clear] of names) {
    const [x, y] = at(0);
    // Not one with a number, as that would then seem to be of all of them.
    const shared = a.n < 2 && said.some(([what, sx, sy]) => what === a.what && Math.hypot(sx - x, sy - y) < 220);
    a.named = within(a.named + ((shared ? -1 : 1) * (past || 500)) / 500);
    // On the left of the other arcs of its bot it is written on the left too.
    if (a.left ? a.beside > -2 : a.beside < -10) { a.left = !a.left; a.named = 0; a.seen = false; sides.delete(a.id); }
    if (!a.named || !clear) continue;
    // Where there is no room for it, a little further up or down the arc. There it stays.
    const more = (a.seen ? [a.more] : [0, -0.14, 0.14]).find((more) => name(a.what, ...at(more), colors.text, taken, a.named * a.glow * clear, a.id, false, { many: a.many, room: a.room, first: a.left ? 1 : 0, dot: colors.k[a.kind] }));
    [a.seen, a.more] = [more !== undefined, more];
    if (!a.seen) a.named = 0;
    else if (!shared && a.n < 2) said.push([a.what, x, y]);
  }
  for (const [city, x, y, z, glow] of near) if (z > 0.08) name(city, x, y, colors.green, taken, within((z - 0.08) * 6) * glow, city, true);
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
  ahead = first || Math.abs(by - ahead) > 30000 ? by : Math.max(ahead, by);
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
  last = t;
  // Where nothing is asked for any more, the bots stay as they were and only the globe turns.
  if (!running()) return draw(drawn || clock(), past);
  const now = clock();
  step(now, true);
  draw(now);
}
look();
for (const media of [matchMedia("(prefers-color-scheme: light)"), still]) media.addEventListener("change", () => (look(), draw(clock())));
addEventListener("resize", () => (look(), draw(clock())));
requestAnimationFrame(frame);
ask();
`;
