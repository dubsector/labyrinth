// The experiments from one end to the other: a made-up company with made-up visitors over many weeks. The
// real handlers answer them, what those record goes into a small stand-in for Analytics Engine, the real
// hourly run makes tables and plans from it on a real SQLite, and the next visitors are served by those.
// What each visitor saw is read off the answer itself, and has to agree with everything that is written down.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { networkOf } from "../src/budget.js";
import { dashboard } from "../src/dashboard.js";
import { RESEARCH_LIB } from "../src/experiments.js";
import { EXPORT_LIB } from "../src/tables.js";
import { JOBS, OFTEN, labyrinthScheduled, withLabyrinth } from "../src/index.js";
import { whoIs } from "../src/memory.js";
import { NAMES } from "../src/onward.js";
import { PARTS, PLACES } from "../src/places.js";
import { clientOf } from "../src/record.js";
import { KEYS } from "../src/store.js";
import { groupOf, kindOf, namer, readCode } from "../src/trials.js";
import { TRAP_VERSION } from "../src/version.js";

const [HOUR, DAY] = [3600, 86400];
const at = (text) => Date.parse(text) / 1000;
const dayOf = (seconds) => new Date(seconds * 1000).toISOString().slice(0, 10);
const UPDATE = at("2027-01-10T00:00:00Z");
const SEED = "0123456789abcdef".repeat(4);
const SECRET = "k".repeat(40);
const OWNER = "owner@site.test";

// ---- time, chance and the two databases ------------------------------------------------------------------

console.log = () => {};
mock.timers.enable({ apis: ["Date"], now: UPDATE * 1000 });
const real = { set: globalThis.setTimeout };
// Nobody waits here: whoever sleeps for so long moves the clock by as much. A timer that only guards something is a
// real one, and is never due.
const isSleep = (run) => /\[native code\]/.test(String(run));
globalThis.setTimeout = (run, ms, ...more) => {
  if (!isSleep(run)) return real.set(run, ms, ...more).unref();
  mock.timers.setTime(Date.now() + ms);
  return setImmediate(run, ...more);
};
let seed = 4;
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
Math.random = random;
// The salt of the names as well, so that every run of this test is the same.
crypto.getRandomValues = (bytes) => bytes.fill(0).map(() => Math.floor(random() * 256));

const db = new DatabaseSync(":memory:");
const wrap = (text, values = []) => {
  const all = async () => ({ results: db.prepare(text).all(...values).map((r) => ({ ...r })), meta: {} });
  return { bind: (...more) => wrap(text, more), all, first: async () => db.prepare(text).get(...values) || null, run: async () => ({ results: [], meta: { changes: Number(db.prepare(text).run(...values).changes) } }), now: () => db.prepare(text).all(...values) };
};
const D1 = {
  prepare: (text) => wrap(text),
  async batch(list) {
    db.exec("BEGIN");
    try {
      const out = list.map((one) => ({ results: one.now(), meta: {} }));
      db.exec("COMMIT");
      return out;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  },
};
const rowsOf = (text, ...values) => db.prepare(text).all(...values).map((r) => ({ ...r }));

const engine = new DatabaseSync(":memory:");
const [BLOBS, DOUBLES] = ["blob", "double"].map((name) => Array.from({ length: 20 }, (_, i) => `${name}${i + 1}`));
engine.exec(`CREATE TABLE labyrinth (timestamp INTEGER, index1 TEXT, _sample_interval INTEGER, ${BLOBS.map((b) => `${b} TEXT`).join(", ")}, ${DOUBLES.map((d) => `${d} REAL`).join(", ")}); CREATE INDEX t ON labyrinth (timestamp)`);
engine.function("toUnixTimestamp", { deterministic: true }, (t) => t);
engine.function("startsWith", { deterministic: true }, (a, b) => (String(a).startsWith(b) ? 1 : 0));
const PUT = engine.prepare(`INSERT INTO labyrinth VALUES (?, ?, 1, ${[...BLOBS, ...DOUBLES].map(() => "?").join(", ")})`);
const record = (t, ip, blobs, doubles) => PUT.run(Math.floor(t), ip, ...BLOBS.map((_, i) => String(blobs[i] ?? "")), ...DOUBLES.map((_, i) => Number(doubles[i]) || 0));

globalThis.fetch = async (url, init) => {
  if (String(url).endsWith("/openid-configuration")) return Response.json({ issuer: "https://id.test", authorization_endpoint: "https://id.test/authorize", token_endpoint: "https://id.test/token", jwks_uri: "https://id.test/jwks" });
  if (/analytics_engine\/sql$/.test(String(url))) return Response.json({ data: engine.prepare(String(init.body).replace(/ FORMAT JSON$/, "")).all().map((r) => ({ ...r })) });
  throw new Error(`nobody asks ${url}`);
};

// ---- the company, its visitors and its owner --------------------------------------------------------------

const names = ["api", "staging", "docs", "backup", "ci", "old", "portal"].map((name) => ({ name, at: 1 }));
const store = new Map([
  [KEYS.sites, JSON.stringify({ v: 1, sites: [{ host: "firm.test", name: "", at: 1, minotaur: true, api: true, daedalus: 1, names }] })],
  [KEYS.settings, JSON.stringify({ v: 1, ready: true })],
]);
const KV = {
  get: async (key, how) => (store.has(key) ? (how && (how.type || how) === "json" ? JSON.parse(store.get(key)) : store.get(key)) : null),
  put: async (key, value) => void store.set(key, String(value)),
  delete: async (key) => void store.delete(key),
};
const doc = (key) => JSON.parse(store.get(key) || "null");
const STORY = {
  name: "Example Co", app: "floor", on: ["onward"],
  people: ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name, i) => ({ name, role: i ? "Support" : "Operations" })),
  servers: [{ name: "floor-db-1", use: "Main database" }, { name: "floor-web-1", use: "Website" }],
};
const worker = withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) }, { story: STORY });
let last = null;
const SITE = {
  LABYRINTH_SEED: SEED, LABYRINTH_KEY: SECRET, LABYRINTH_COMPANY_HOSTS: "firm.test", LABYRINTH_DB: D1, LABYRINTH_KV: KV, LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000", LABYRINTH_DEEP_DAY: "100000",
  LABYRINTH_AE: { writeDataPoint: ({ blobs, doubles, indexes }) => (record(Date.now() / 1000, indexes[0], blobs, doubles), (last = { t: Math.floor(Date.now() / 1000), blobs, doubles })) },
};
const LAB = {
  LABYRINTH_ROLE: "dashboard", LABYRINTH_DASHBOARD_HOST: "lab.test", LABYRINTH_DASHBOARD_PATH: "/", LABYRINTH_DATASET: "labyrinth", CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_DB: D1, LABYRINTH_KV: KV,
  OIDC_ISSUER: "https://id.test", OIDC_CLIENT_ID: "c", OIDC_CLIENT_SECRET: "s", LABYRINTH_COOKIE_SECRET: SECRET, LABYRINTH_ALLOWED_EMAILS: OWNER,
};
const seconds = () => Date.now() / 1000;
const setClock = (t) => t > seconds() && mock.timers.setTime(Math.round(t * 1000));

const requestOf = (url, ip, ua) => new Request(url, { headers: { "cf-connecting-ip": ip, "user-agent": ua } });
// One request of a bot that gives up after so many seconds.
async function ask(url, { ip, ua, patience = Infinity }) {
  const waits = [];
  const began = seconds();
  last = null;
  const res = await worker.fetch(requestOf(url, ip, ua), SITE, { waitUntil: (p) => waits.push(p) });
  const pieces = [];
  let whole = true;
  if (res.body) {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      pieces.push(value);
      if (seconds() - began <= patience) continue;
      whole = false;
      await reader.cancel();
      break;
    }
  }
  for (let i = 0; i < waits.length; i++) await waits[i];
  return { status: res.status, to: res.headers.get("location") || "", text: Buffer.concat(pieces).toString(), first: pieces.length ? Buffer.from(pieces[0]).toString() : "", whole, row: last };
}

const b64 = (s) => createHmac("sha256", SECRET).update(s).digest("base64url");
function lab(path, form = null) {
  const exp = Math.floor(seconds()) + 3600;
  const payload = Buffer.from(JSON.stringify({ email: OWNER, at: Date.now(), exp })).toString("base64url");
  const headers = { cookie: `labyrinth_session=${payload}.${b64(payload)}`, "cf-connecting-ip": "203.0.113.7" };
  if (!form) return dashboard(new Request(`https://lab.test${path}`, { headers }), LAB);
  const body = new URLSearchParams({ token: b64(`form.${OWNER}.${exp}`), ...form }).toString();
  return dashboard(new Request(`https://lab.test${path}`, { method: "POST", body, headers: { ...headers, origin: "https://lab.test", "content-type": "application/x-www-form-urlencoded", "content-length": String(body.length) } }), LAB);
}

// ---- what can be seen in an answer --------------------------------------------------------------------------

const KEY = /app-[0-9a-f]{20}/g;
// How long each file takes as it always was: what somebody of group 1 got, a dozen times, as no two waits are quite the same.
const usual = new Map();
const nearest = (part, path, ms) => {
  const values = PLACES[`${part}.wait`].choices.map(({ value }) => value);
  const by = values.map((value) => Math.abs(Math.log(ms / ((usual.get(path) * value) / values[0]))));
  return by.indexOf(Math.min(...by));
};
const endOf = (text, marks) => {
  const end = Math.max(...marks.flatMap((mark) => [...text.matchAll(mark)].map((m) => m.index + m[0].length)), 0);
  const line = text.indexOf("\n", end);
  return line >= 0 && line - end <= 200 ? line + 1 : end;
};
const LINKS = [/https:\/\/(?:backup|ci)\.firm\.test/g, /invoices\.csv|floor\.git/g];
// The choices that show, by the place's id, read off the answer as a visitor could.
function shownIn(part, path, got) {
  const { text, to, row } = got;
  const planned = row.doubles[3];
  if (part === "sent") return { wait: planned > 2500 ? 1 : 0 };
  if (part === "files") return { beside: /^API_URL=https:\/\/firm\.test\/api\/v1$/m.test(text) ? 1 : /^VAULT_PATH=\/mcp$/m.test(text) ? 0 : null };
  if (part === "onward") return { door: to.startsWith("/login?") ? 1 : 0 };
  const out = { wait: nearest(part, path, planned) };
  if (!got.whole) return out;
  if (path.endsWith("info.php")) out.names = KEY.test(text) ? 0 : LINKS[0].test(text) ? 1 : 2;
  for (const one of [KEY, ...LINKS]) one.lastIndex = 0;
  // In info.php almost nothing follows the last planted line, so what comes first is not tried there.
  const marks = path.endsWith(".map") ? [KEY] : null;
  if (marks) out.lead = got.first.length === endOf(text, marks) ? 1 : 0;
  return out;
}

// ---- the weeks --------------------------------------------------------------------------------------------------

const netIp = (i, d = 7) => `10.${20 + Math.floor(i / 250)}.${i % 250}.${d}`;
const TOOLS = ["Mozilla/5.0 (compatible; Nmap Scripting Engine; https://nmap.org/book/nse.html)", "Mozilla/5.0 (compatible; Nmap Scripting Engine; https://nmap.org/book/nse.html)", "python-requests/2.32.3", "curl/8.5.0"];
const people = []; //   { ip, ua, patience, last }
const seen = new Map(); //  part|network: { t, shows, late }: what was seen last
const days = new Map(); //  day|part|network: what the table has to hold
const plans = []; //        { t, trials }: every plan there was, as it lay in the store
const said = []; //         what the hourly run said, a line for each
const pins = new Map(); //  key: since when it is put back
let offAt = Infinity; //    since when the owner has it off
const late = []; //         who came for the first time between a plan and the moment from which it holds
let away = "";
const tried = { back: 0, studied: 0 }; // how often a place that was put back showed the way it was, and another one to research
let checked = 0;

const notePlan = () => {
  const { trials } = doc(KEYS.maze) || {};
  if (JSON.stringify(trials) !== JSON.stringify(plans.length ? plans.at(-1).trials : undefined)) plans.push({ t: seconds(), trials });
};
// What the lists say at a moment, worked out from the plan as it lay there and not by the code that serves.
function inForce(t) {
  const plan = plans.findLast((one) => one.t <= t);
  if (!plan || !plan.trials) return null;
  const { trials } = plan;
  return { on: trials.on, pins: trials.pins, ...(trials.was && t * 1000 < trials.from ? trials.was : { research: trials.research, now: trials.now }) };
}

const isBetween = (t) => ((plan) => Boolean(plan && plan.trials && t * 1000 < plan.trials.from))(plans.findLast((one) => one.t <= t));
// Whether everybody gets that place as it was. After an "Off" the parts can come back an hour apart.
const asItWas = (t, key) => ((force) => !force || !force.on || !Object.hasOwn(force.now, key))(inForce(t));
const isOff = (t, key) => t >= offAt && asItWas(t, key);

const PATHS = { "/phpinfo.php": "sent", "old/info.php": "old", "old/logs/error.log": "old", "/.env": "files", "/portal/app.js.map": "map" };
const urlOf = (path) => (path.startsWith("old/") ? `https://old.firm.test${path.slice(3)}` : `https://firm.test${path}`);
async function look(who, path) {
  const part = PATHS[path] || "onward";
  const ip = who.ip;
  const url = urlOf(path);
  const began = seconds();
  const got = await ask(url, who);
  const what = `${dayOf(seconds())} ${ip} ${path}`;
  assert.ok(got.row && got.status < 400, what);
  const { t } = got.row;
  const code = readCode(Math.floor(got.row.doubles[15] / 4));
  assert.ok(code, what);
  assert.equal(code.part, part, what);
  const shows = shownIn(part, path, got);
  const network = networkOf(ip);
  const key = `${part}|${network}`;
  const its = PARTS[part].places;
  // What is written down is what was there to see.
  if (!who.old || part !== "old") for (const [id, c] of Object.entries(shows)) {
    const place = PLACES[`${part}.${id}`];
    assert.equal(code.choices[place.at], c, `${what} ${id}`);
    checked++;
  }
  const lone = groupOf(ip, 0) === 1;
  // In the minutes between an "On" and the moment from which its plan holds, whoever has a row goes on with that already.
  const kept = !lone && PARTS[part].row && (inForce(began) || {}).on && seen.get(key);
  if (!(who.old && part === "old")) for (const [id, c] of Object.entries(shows)) if (lone || asItWas(began, `${part}.${id}`)) assert.ok(c === 0 || (kept && c === kept.shows[id]), `${what} ${id} is as it was`);
  if (!(who.old && part === "old")) for (const [id, c] of Object.entries(shows)) if (began >= pins.get(`${part}.${id}`)) {
    if (code.group !== 2) assert.equal(c, 0, `${what} ${id} is put back`);
    tried[c ? "studied" : "back"]++;
  }
  // The database goes by the same kind of bot as what is recorded, or the chances would be those of another one.
  if (PARTS[part].row) {
    const kept = db.prepare("SELECT bot FROM maze_visits WHERE who = ? AND part = ?").get(whoIs(SEED, "firm.test", ip), part);
    assert.equal(kindOf(kept.bot), kindOf(got.row.blobs[9]), what);
  }
  if (lone && code.group) assert.equal(code.group, 1, what);
  // Nobody sees two versions within 30 days, but for what the owner turned off or put back.
  const before = seen.get(key);
  if (before && t - before.t < 30 * DAY) for (const [id, c] of Object.entries(shows)) {
    if (before.shows[id] === undefined) continue;
    const turned = pins.has(`${part}.${id}`) && before.t < pins.get(`${part}.${id}`);
    // A row in the database keeps its choice while everything is off, and has it again afterwards.
    const [now, then] = [t, before.t].map((when) => isOff(when, `${part}.${id}`));
    const off = now ? !then : PARTS[part].row && then;
    if (turned || off || c === before.shows[id]) continue;
    // A part without a row can only keep what the plan knew of when it was made. The plan of the experiments accepts that.
    assert.ok(before.late, `${what} ${id}: another one than on ${dayOf(before.t)}`);
    late.push(key);
  }
  seen.set(key, { t, shows: { ...(before && before.shows), ...shows }, late: !PARTS[part].row && ((before && before.late) || (isBetween(t) && (!before || isOff(t, `${part}.${its[0].id}`)))) });

  for (const one of [part, "maze"]) {
    const line = `${dayOf(t)}|${one}|${network}`;
    if (!days.has(line)) days.set(line, { t, n: 0, ms: 0, group: code.group, choices: its.map(() => null), kind: got.row.blobs[9], mixed: 0 });
    const sums = days.get(line);
    sums.n++;
    sums.ms += Math.max(1, Math.round(got.row.doubles[1]));
    if (late.at(-1) === key && seen.get(key).t === t) sums.mixed ||= days.get(`${dayOf(t)}|${part}|${network}`).n > 1 ? 1 : 0;
    if (one === part) code.choices.forEach((c, i) => i < its.length && (sums.choices[i] ??= c));
  }
  return got;
}
// What a bot asks for, the same each time it comes. One that gives up asks for no more.
const HABITS = [["/phpinfo.php", "old/info.php", "old/logs/error.log"], ["/phpinfo.php", "old/info.php", "old/info.php"], ["/.env", "onward"], ["/portal/app.js.map", "/.env"], ["/phpinfo.php", "old/info.php", "onward"]];
async function session(who) {
  who.last = seconds();
  for (const path of HABITS[who.likes]) if (!(await look(who, path === "onward" ? away : path)).whole) break;
}

const SLOT = JOBS.findIndex(([name]) => name === "maze") * 180;
async function hourly(t) {
  setClock(t);
  const had = console.log;
  console.log = (...parts) => /^maze/.test(String(parts[1])) && said.push(parts.slice(1).join(" "));
  try {
    await labyrinthScheduled({ cron: OFTEN, scheduledTime: Math.round(t) * 1000 }, LAB, { waitUntil() {} });
  } finally {
    console.log = had;
  }
  notePlan();
}
let next = 0;
// So many days with so many new visitors each, and some who come back.
async function live(count, { each = 34, again = 8 } = {}) {
  const from = Math.ceil(seconds() / DAY - 0.5) * DAY;
  for (let hour = 0; hour < count * 24; hour++) {
    const start = from + hour * HOUR;
    await hourly(start + SLOT);
    const many = Math.floor(((hour % 24) + 1) * ((each + again) / 24)) - Math.floor((hour % 24) * ((each + again) / 24));
    for (let k = 0; k < many; k++) {
      setClock(start + SLOT + 60 + (k * (HOUR - SLOT - 120)) / many);
      let who = null;
      if (random() < again / (each + again)) {
        const back = people.filter((one) => seconds() - one.last < 29 * DAY);
        who = back[Math.floor(random() * back.length)];
      }
      if (!who) people.push((who = { ip: netIp(next++), ua: TOOLS[Math.floor(random() * TOOLS.length)], patience: random() < 0.15 ? 9 : Infinity, likes: Math.floor(random() * HABITS.length) }));
      await session(who);
    }
  }
}

// Every line of the table is one that a visitor of that day makes, with what it was there to see, and with the chance
// of the plan that held when it came.
function tablesHold() {
  const { salt } = doc(KEYS.maze).trials;
  const name = namer(salt);
  const lines = new Map(rowsOf("SELECT * FROM experiment_visitors WHERE day >= ?", dayOf(UPDATE)).map((r) => [`${r.day}|${r.part}|${r.visitor}`, r]));
  const until = rowsOf("SELECT max(day) AS day FROM experiment_visitors")[0].day;
  const sums = {};
  let count = 0;
  for (const [key, its] of days) {
    const [day, part, network] = key.split("|");
    if (day > until) continue;
    const r = lines.get(`${day}|${part}|${name(`${network}.7`)}`);
    assert.ok(r, `${key} is written down`);
    count++;
    assert.deepEqual([r.requests, r.ms, r.at, r.version, r.kind_first, r.mixed], [its.n, its.ms, its.t, TRAP_VERSION, kindOf(its.kind), its.mixed], key);
    if (part === "maze") continue;
    assert.equal(r.grp, its.group, key);
    PARTS[part].places.forEach(({ id }, i) => {
      const [c, p] = [r[`c${i + 1}`], r[`p${i + 1}`]];
      assert.equal(c, its.choices[i] ?? null, `${key} ${id}`);
      if (c === null || !r.grp) return assert.equal(p, null, `${key} ${id}`);
      if (r.grp === 1) return assert.deepEqual([c, p], [0, 1], `${key} ${id}`);
      const { research, now, pins: held } = inForce(r.at);
      const place = `${part}.${id}`;
      // Before the first plan after an "On" holds. Those have been here before, so they count for nothing.
      if (!now[place]) return assert.equal(r.fresh, 0, `${key} ${id}`);
      const list = now[place][r.kind_first] || now[place]["*"];
      const share = held[place] ? (c ? 0 : 1) : list[c];
      const chance = (research / list.length + (9 - research) * share) / 9;
      assert.ok(Math.abs(p - chance) < 1e-6, `${key} ${id}: ${p} and not ${chance}`);
      // Who was here before has what it got then.
      if (!r.fresh) return;
      const all = (sums[place] ||= { n: 0, by: list.map(() => 0) });
      all.n++;
      all.by[c] += 1 / p;
    });
  }
  assert.equal(count, lines.size, "and nobody else is");
  // Weighed by its chance each way comes out as if everybody had got it, or no comparison would be fair.
  for (const [place, { n, by }] of Object.entries(sums)) if (n > 400) for (const x of by) assert.ok(Math.abs(x / n - 1) < 0.4, `${place}: ${by.map((one) => (one / n).toFixed(2))}`);
}

// The page says of a place what the tables hold, and the files for research are the tables.
const lib = new Function(`${EXPORT_LIB}${RESEARCH_LIB}; return { researchRows, researchText };`)();
// The page without what stands between two tags of a kind, such as its styles and its scripts.
const cut = (html, tag) => html.split(`<${tag}`).map((piece, i) => (i ? piece.split(`</${tag}>`).slice(1).join("") : piece)).join("");
const wordsOf = (html) => cut(cut(html, "style"), "script").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
async function pageShows() {
  const html = await (await lab("/learn/experiments")).text();
  assert.doesNotMatch(html, /\b10\.2\d\.\d+/, "no address of a visitor");
  const text = wordsOf(html);
  const { places } = doc(KEYS.trials);
  for (const [key, place] of Object.entries(PLACES)) {
    const { part, id, at: i, name, choices } = place;
    const { state, since } = places[key];
    // Before a place has won only those from its first whole day on are counted.
    let [{ n }] = rowsOf(`SELECT count(*) AS n FROM experiment_visitors WHERE part = ? AND fresh = 1 AND grp > 1 AND c${i + 1} IS NOT NULL AND day >= ?`, part, state === "won" ? "" : since || "-");
    // One that waits its turn has not begun to count.
    if (state === "waiting") n = 0;
    assert.ok(text.includes(`${PARTS[part].name} ${name} ${choices.length} ${n} `), `${key} (${id}): ${n} visitors`);
  }
  return text;
}
async function filesShow() {
  const { salt } = doc(KEYS.maze).trials;
  const last = Number(dayOf(seconds()).slice(5, 7));
  for (const [what, table] of [["experiment-visitors", "experiment_visitors"], ["experiment-plans", "experiment_plans"], ["experiment-log", "experiment_log"]]) {
    let count = 0;
    for (let month = 0; month <= last; month++) {
      const when = month ? `2027-0${month}` : "2026-12";
      const text = await lib.researchText((page) => lab(`/export?what=${what}&month=${when}&page=${page}`), () => {});
      const [names, ...lines] = lib.researchRows(text);
      count += lines.length;
      assert.ok(!text.includes(salt) && !/\b10\.\d+\.\d+\.\d/.test(text) && !text.includes("firm.test"), `no address in ${what}`);
      if (what !== "experiment-visitors" || month !== 1) continue;
      const held = rowsOf("SELECT * FROM experiment_visitors WHERE day LIKE '2027-01-%' ORDER BY day, part, visitor");
      lines.forEach((line, i) => ["day", "visitor", "part", "c1", "p1", "ms"].forEach((name) => assert.equal(line[names.indexOf(name)], held[i][name], `${what} ${name}`)));
    }
    assert.equal(count, rowsOf(`SELECT count(*) AS n FROM ${table}`)[0].n, what);
  }
  // Nor is there one in any table of the experiments, or in what the hourly run said.
  for (const table of ["visitors", "days", "plans", "log", "choices", "steps"]) assert.doesNotMatch(JSON.stringify(rowsOf(`SELECT * FROM experiment_${table}`)), new RegExp(`\\b10\\.\\d+\\.\\d+\\.\\d|firm\\.test|${salt}|${SEED}`), table);
}

test("many weeks of a made-up company, from the update to a confirmed winner, and then off and on again", async () => {
  // Before the update: what a site with the version before recorded, and what was remembered of its visitors.
  await ask("https://old.firm.test/", { ip: "10.9.9.9", ua: "x/1" });
  db.exec("DELETE FROM maze_visits");
  engine.exec("DELETE FROM labyrinth");
  for (let d = 31; d >= 1; d--) {
    for (let i = 0; i < 6; i++) {
      const who = { ip: netIp(next++), ua: TOOLS[i % TOOLS.length], patience: Infinity, likes: i % HABITS.length, last: UPDATE - d * DAY + i * 3 * HOUR, old: i % 2 === 0 };
      people.push(who);
      const network = networkOf(who.ip);
      for (const [part, kind, shown] of [["sent", "old", 0], ["files", "env", 1], ["onward", "onward", 0]]) {
        record(who.last, who.ip, ["/x", kind, "", who.ua, "64500", "", "US", "", "firm.test", "Nmap", "", "", "s1", "", "", "0.45.0"], [0, 900, 1, 900, 0, 0, 0, 0, 0, 0, 0, shown]);
        seen.set(`${part}|${network}`, { t: who.last, shows: { [PARTS[part].places[0].id]: 0 } });
      }
      const { headerNames, transport } = clientOf(requestOf("https://old.firm.test/", who.ip, who.ua));
      if (who.old) db.prepare("INSERT INTO maze_visits VALUES (?, 'old', 'Nmap', ?, ?, 1, 0, ?, 1, '{}')").run(whoIs(SEED, "firm.test", who.ip, { headerNames, transport }), i % 3, who.last, Math.floor(who.last / DAY));
    }
  }
  // How long it all takes for one that is left as it was, and a name that sends on to a door of its own.
  let alone = 0;
  while (groupOf(`10.8.${alone}.7`, 0) !== 1) alone++;
  for (const name of Object.keys(NAMES)) {
    const got = await ask(`https://firm.test${name}`, { ip: `10.8.${alone}.7`, ua: "x/1" });
    if (!away && got.status === 302 && !got.to.startsWith("/login") && got.row) away = name;
  }
  assert.ok(away);
  for (const path of ["old/info.php", "old/logs/error.log", "/portal/app.js.map"]) {
    let ms = 0;
    for (let i = 0; i < 12; i++) ms += (await ask(urlOf(path), { ip: `10.8.${alone}.7`, ua: "x/1" })).row.doubles[3];
    usual.set(path, ms / 12);
  }
  engine.exec("DELETE FROM labyrinth WHERE index1 LIKE '10.8.%'");

  await live(41);
  const wins = rowsOf("SELECT part, place, choice FROM experiment_log WHERE what = 'won'").map((one) => `${one.part}.${one.place} ${one.choice}`);
  assert.ok(wins.includes("old.wait 2") && wins.includes("sent.wait 1"), "patient bots stay longest where the answers take longest");
  for (const key of ["old.wait", "sent.wait"]) assert.equal(inForce(seconds()).now[key]["*"].at(-1), 1, `${key}: all but the two smaller groups get the winner`);
  tablesHold();
  assert.match(await pageShows(), /about 16 seconds Won 99\.\d%/);

  // What the owner presses. Put back: only the research group still gets every way.
  const pressed = async (form, note) => {
    setClock(seconds() + 60);
    const res = await lab("/learn/experiments", form);
    assert.equal(res.status, 303);
    const text = await (await lab(res.headers.get("location"))).text();
    notePlan();
    assert.ok(text.includes(note), note);
  };
  pins.set("old.wait", seconds() + 60);
  await pressed({ do: "putback", place: "old.wait" }, "Put back for 30 days.");
  await live(2);
  assert.ok(tried.back > 20 && tried.studied > 3, "both came in those days");
  offAt = seconds() + 60;
  await pressed({ do: "switch", on: "0" }, "The experiments are off.");
  await live(1);
  assert.equal(asItWas(seconds(), "files.beside"), true);
  await pressed({ do: "switch", on: "1" }, "It starts with the next daily step.");
  assert.equal(asItWas(seconds(), "files.beside"), true, "until then everybody still gets it as it was");
  await live(3);
  assert.equal(asItWas(seconds(), "files.beside"), false);
  const { pins: held, on } = doc(KEYS.maze).trials;
  assert.deepEqual([Object.keys(held), on], [["old.wait"], true], "what was put back stays that way");

  tablesHold();
  await pageShows();
  await filesShow();
  assert.ok(said.length > 1000);
  assert.doesNotMatch(said.join(), /failed|10\.2\d\.|skipped/);
  // More than a handful of them would be no accident.
  assert.ok(late.length <= 5, `${late.length} saw another way, as they came between a plan and its beginning`);
  assert.ok(checked > 6500, `${checked} choices were looked at`);
});
