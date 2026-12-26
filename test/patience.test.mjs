// How long one bot will wait: found while it is here, kept until it is back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createPatience, cleanPatience, noteAnswer, waitFor, probeFor, isHeldOut, PATIENCE } from "../src/patience.js";
import { limitsFrom, limitsOf } from "../src/returning.js";
import { labyrinthFetch, forget } from "../src/index.js";
import { KEYS } from "../src/store.js";
import { defaultPolicy, pace } from "../src/pacing.js";
import { frontPage } from "../src/parts.js";
import { companyDecoy } from "../src/company.js";
import { trailDecoy } from "../src/trail.js";
import { apiDecoy } from "../src/api.js";
import { simulate, average, LAG_MS } from "./sim.mjs";

const MAX = 60000;
const fresh = () => cleanPatience({});
// One bot with a time limit asks for files, one after the other.
function visit(state, limitMs, count, start = 6000) {
  const got = [];
  for (let i = 0; i < count; i++) {
    const plannedMs = probeFor(state, MAX) || waitFor(state, { start, maxMs: MAX });
    const completed = plannedMs <= limitMs;
    noteAnswer(state, { plannedMs, heldMs: completed ? plannedMs : Math.min(plannedMs, limitMs + LAG_MS), completed }, MAX);
    got.push([plannedMs, completed]);
  }
  return got;
}

test("a bot that keeps reading is kept longer each time, up to the longest", () => {
  assert.deepEqual(visit(fresh(), Infinity, 6).map(([ms]) => ms), [6000, 12000, 24000, 48000, 60000, 60000]);
});

test("one hang-up, and the next answers end just before it", () => {
  for (const limit of [5000, 7000, 10000, 15000, 30000]) {
    const state = fresh();
    const got = visit(state, limit, 40, 4000);
    const first = got.findIndex(([, stayed]) => !stayed);
    assert.ok(first >= 0 && got[first + 1][1], `${limit}: the next one is read to the end`);
    assert.ok(got[first + 1][0] > limit * 0.75, `${limit}: and is not cut far too short (${got[first + 1][0]})`);
    assert.equal(state.agreed, 2);
    const later = got.slice(first + 6);
    assert.ok(later.filter(([, stayed]) => !stayed).length <= later.length / 8 + 1, `${limit}: only the odd try goes past it`);
  }
});

test("a limit that was no limit is dropped again, and one that grew is followed", () => {
  const state = fresh();
  noteAnswer(state, { plannedMs: 20000, heldMs: 9000, completed: false }, MAX);
  assert.ok(state.limit && state.level < 9000);
  visit(state, Infinity, 12);
  assert.deepEqual([state.limit, state.level], [0, MAX]);
});

test("a peek says nothing, and many at once count as one", () => {
  const state = fresh();
  assert.equal(noteAnswer(state, { plannedMs: 6000, heldMs: 1200, completed: false }, MAX), false);
  assert.deepEqual(state, fresh());
  for (let i = 0; i < 20; i++) noteAnswer(state, { plannedMs: 6000, heldMs: 6000, completed: true }, MAX);
  assert.equal(state.level, 12000);
});

test("a door never takes longer than what was sat through, and long means long until the first hang-up", () => {
  const state = fresh();
  noteAnswer(state, { plannedMs: 10000, heldMs: 10000, completed: true }, MAX);
  assert.equal(waitFor(state, { start: 6000, maxMs: MAX, door: true }), 10000);
  assert.equal(waitFor(state, { start: 6000, maxMs: MAX }), 20000);
  assert.equal(waitFor(state, { start: 6000, maxMs: MAX, bold: true }), MAX);
  noteAnswer(state, { plannedMs: MAX, heldMs: 16000, completed: false }, MAX);
  assert.ok(waitFor(state, { start: 6000, maxMs: MAX, bold: true }) < 15000);
});

test("nothing kept elsewhere can stall or break it", () => {
  for (const doc of [null, 7, "x"]) assert.equal(cleanPatience(doc), null);
  assert.deepEqual(cleanPatience({ level: "x", limit: -4, agreed: 99, n: Infinity, sat: 1e99, __proto__: { a: 1 } }), { level: 0, sat: 3600000, limit: 0, agreed: 2, n: 0 });
  assert.equal(waitFor(cleanPatience({ level: 1e12 }), { start: 1, maxMs: MAX }), MAX);
});

test("it is remembered in the cache, by a name that gives no address away", async () => {
  const kept = new Map();
  const cache = { match: async (url) => (kept.has(url) ? new Response(kept.get(url)) : undefined), put: async (url, res) => void kept.set(url, await res.text()) };
  const work = [];
  const one = createPatience({ cache });
  const entry = one.of("198.51.100.7", "s1", { later: (w) => work.push(w) });
  await one.note(entry, { plannedMs: 20000, heldMs: 11200, completed: false }, MAX);
  assert.equal(kept.size, 1);
  assert.ok(![...kept.keys()].some((url) => url.includes("198.51")));
  // Another isolate, another address of the same network.
  const two = createPatience({ cache });
  const later = two.of("198.51.100.200", "s1", { later: (w) => work.push(w) });
  assert.equal(later.state.limit, 0);
  await Promise.all(work);
  assert.equal(later.state.limit, 11200);
  // Another tool on that network is another bot.
  assert.equal(two.of("198.51.100.200", "s2", { later: (w) => work.push(w) }).state.limit, 0);
  // A cache that fails is no cache.
  const broken = createPatience({ cache: { match: async () => { throw new Error("no"); }, put: async () => { throw new Error("no"); } } });
  await broken.note(broken.of("192.0.2.1", "", { later: (w) => work.push(w) }), { plannedMs: 9000, heldMs: 9000, completed: true }, MAX);
  await Promise.all(work);
});

test("memory stays bounded", () => {
  const all = createPatience();
  for (let i = 0; i < PATIENCE.most + 50; i++) all.of(`10.${i >> 8}.${i & 255}.1`, "");
  const first = all.of("10.0.0.1", "");
  noteAnswer(first.state, { plannedMs: 9000, heldMs: 9000, completed: true }, MAX);
  assert.equal(all.of("10.0.0.9", "", { now: first.at + PATIENCE.forMs + 1 }).state.level, 0);
});

test("the hourly run finds the networks that always give up at the same point", () => {
  const rows = [
    { ip: "203.0.113.4", quits: 3, least: 10900, most: 11400 },
    { ip: "203.0.113.5", quits: 1, least: 11200, most: 11200 },
    { ip: "198.51.100.1", quits: 5, least: 4000, most: 30000 },
    { ip: "192.0.2.1", quits: 1, least: 9000, most: 9000 },
    { ip: "192.0.3.1", quits: 0, least: 1000000000, most: 0 },
  ];
  const limits = limitsFrom(rows);
  assert.deepEqual(limits, { "203.0.113": 10500 });
  assert.deepEqual([...limitsOf({ limits })], [["203.0.113", 10500]]);
  for (const doc of [null, { limits: [] }, { limits: { "<b>": 9000, "1.2.3": "x", "1.2.4": 1, "1.2.5": 1e12 } }]) assert.equal(limitsOf(doc).size, 0);
  const state = createPatience().of("203.0.113.9", "", { limitOf: (n) => limitsOf({ limits }).get(n) }).state;
  assert.ok(waitFor(state, { start: 40000, maxMs: MAX }) < 9500);
});

test("the trap goes by it, and one network in ten stays as it was", async () => {
  const kv = { get: async (key) => (key === KEYS.pacing ? { v: 1, types: { "*": { underMs: 40, door: { under: 1 }, file: { under: 1 } } } } : null) };
  const run = async (ip, times) => {
    forget();
    const out = [];
    for (let i = 0; i < times; i++) {
      const rows = [];
      const work = [];
      const env = { LABYRINTH_KV: kv, LABYRINTH_AE: { writeDataPoint: (p) => rows.push(p) }, LABYRINTH_DELAY_MS: "40", LABYRINTH_MIN_DELAY_MS: "10", LABYRINTH_MAX_DELAY_MS: "200" };
      const res = await labyrinthFetch(new Request("https://s.test/.env", { headers: { "cf-connecting-ip": ip, "user-agent": "curl/8" } }), env, { waitUntil: (w) => work.push(w) });
      await res.arrayBuffer();
      for (let k = 0; k < work.length; k++) await work[k];
      out.push([rows[0].blobs[10], Math.round(rows[0].doubles[3])]);
    }
    return out;
  };
  const nets = Array.from({ length: 200 }, (_, i) => `10.9.${i}.1`);
  const share = nets.filter(isHeldOut).length / nets.length;
  assert.ok(share > 0.04 && share < 0.18, String(share));
  assert.deepEqual(await run(nets.find((ip) => !isHeldOut(ip)), 4), [["under:under:a", 40], ["under:under:a", 80], ["under:under:a", 160], ["under:under:a", 200]]);
  assert.deepEqual(await run(nets.find(isHeldOut), 3), Array(3).fill(["under:under:b", 40]));
});

test("on made-up bots it holds tools that give up on a site for longer", () => {
  const world = () => ({ X: { volume: 12, mix: [[0.5, "quitter", { timeoutMs: 5000, maxErrors: 3 }], [0.3, "quitter", { timeoutMs: 10000, maxErrors: 3 }], [0.2, "patient", { count: 6 }]] } });
  const of = (patient) => average([1, 2, 3].map((seed) => simulate({ world, days: 12, seed, patient })), 0, 12);
  const [now, before] = [of(true), of(false)];
  assert.ok(now > before * 1.2, `${now.toFixed(0)} s against ${before.toFixed(0)} s`);
});

test("no question to the database mixes a column with a plain number in an if()", async () => {
  const { readdir, readFile } = await import("node:fs/promises");
  const src = new URL("../src/", import.meta.url);
  for (const file of await readdir(src)) {
    const text = await readFile(new URL(file, src), "utf8");
    // One plain number and one column, either way round: refused, and only seen in the log.
    assert.doesNotMatch(text, /[\s(`]if\([^`;\n]*?, (?:\d+|\$\{cap\}), (?:ms|double\d+)\)/, file);
    assert.doesNotMatch(text, /[\s(`]if\([^`;\n]*?, (?:ms|double\d+), (?:\d+|\$\{cap\})\)/, file);
  }
});

test("a page that leads on is quick at first and slower with every step, and never past what a bot takes", () => {
  const policy = { ...defaultPolicy(), maxMs: 180000 };
  const type = "x";
  const walk = (limitMs) => {
    const state = fresh();
    const patient = { wait: (how) => waitFor(state, how), probe: () => 0 };
    return Array.from({ length: 16 }, (_, steps) => {
      const { delayMs, tag } = pace(policy, { type, ip: "192.0.2.7", kind: "lead", steps, patient });
      assert.equal(tag, "lead:a");
      const completed = delayMs <= limitMs;
      noteAnswer(state, { plannedMs: delayMs, heldMs: completed ? delayMs : limitMs + LAG_MS, completed }, policy.maxMs);
      return delayMs;
    });
  };
  const patient = walk(Infinity);
  assert.ok(patient[0] <= 2000);
  patient.slice(1).forEach((ms, i) => assert.ok(ms > patient[i] || ms === policy.maxMs, String(patient)));
  assert.ok(patient[15] > 60000);
  // One with a limit hangs up once, and gets the rest.
  assert.equal(walk(10000).filter((ms) => ms > 10000).length, 1);
  // One that is left as it was gets it like a file, as before.
  for (let i = 0; i < 40; i++) {
    const ask = { type, ip: `192.0.2.${i}`, steps: 0, patient: "" };
    assert.deepEqual(pace(policy, { ...ask, kind: "lead" }), pace(policy, { ...ask, kind: "file" }));
  }
});

test("what leads on says so, and what does not is a file", () => {
  const leads = (decoy) => decoy.leads;
  assert.equal(leads(frontPage("api")), 0);
  assert.equal(leads(frontPage("docs")), 0);
  assert.equal(leads(frontPage("intranet")), 0);
  assert.equal(leads(companyDecoy("/intranet/people.html")), true);
  assert.equal(leads(companyDecoy("/intranet/tickets/page-3.html")), 2);
  assert.equal(leads(trailDecoy("/claude.md", "a.example")), 0);
  assert.equal(leads(trailDecoy("/docs/overview.md", "a.example")), true);
  assert.equal(leads(trailDecoy("/docs/glossary.md", "a.example")), undefined);
  const api = (path) => apiDecoy(new Request(`https://a.example${path}`), new URL(`https://a.example${path}`), { secret: "a".repeat(32), now: Date.now(), planting: null, host: "a.example" }).decoy;
  assert.equal(leads(api("/swagger.json")), 0);
  assert.equal(leads(api("/api/v1/users")), 0);
  assert.equal(leads(api("/api/v1/users?page=4")), 3);
  assert.equal(leads(api("/api/v1/users/7")), undefined);
});

test("an answer worth waiting for is held as long as allowed, until the bot shows how long it stays", () => {
  const policy = { ...defaultPolicy(), maxMs: 180000 };
  const ask = { type: "x", ip: "192.0.2.7", kind: "file", steps: 0 };
  const state = fresh();
  const patient = { wait: (how) => waitFor(state, how), probe: () => 0 };
  assert.deepEqual(pace(policy, { ...ask, long: true, patient }), { delayMs: 180000, tag: "deep:a" });
  noteAnswer(state, { plannedMs: 180000, heldMs: 30000, completed: false }, policy.maxMs);
  const next = pace(policy, { ...ask, long: true, patient }).delayMs;
  assert.ok(next < 30000 && next > 15000, String(next));
  assert.deepEqual(pace(policy, { ...ask, long: true, patient: "" }), pace(policy, { ...ask, patient: "" }), "one that is left as it was, to compare with");
  assert.ok(pace(policy, { ...ask, long: true, reader: true }).delayMs <= 8000);
});
