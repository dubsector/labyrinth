// How long one bot will wait: found while it is here, kept until it is back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createPatience, cleanPatience, firstFor, shownFor, noteAnswer, waitFor, capFor, probeFor, roomFor, isHeldOut, PATIENCE } from "../src/patience.js";
import { mannerOf } from "../src/manner.js";
import { limitsFrom, limitsOf, groupLimits, groupsOf } from "../src/returning.js";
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

test("one that leaves at once is no limit, but the next one starts low, and three in a row get no long wait", () => {
  const state = fresh();
  const leave = () => noteAnswer(state, { plannedMs: MAX, heldMs: 1200, completed: false }, MAX);
  const long = () => waitFor(state, { start: 6000, maxMs: MAX, bold: true });
  assert.equal(long(), MAX);
  leave();
  assert.deepEqual([state.limit, long()], [0, PATIENCE.floorMs]);
  // Read to the end: it doubles from there.
  noteAnswer(state, { plannedMs: 2000, heldMs: 2000, completed: true }, MAX);
  assert.equal(long(), 4000);
  for (let i = 0; i < 3; i++) leave();
  for (const how of [{ bold: true }, { door: true }, { lead: true }, {}]) assert.equal(waitFor(state, { start: 6000, maxMs: MAX, ...how }), PATIENCE.floorMs);
  assert.equal(capFor(state, 7000), PATIENCE.floorMs);
  noteAnswer(state, { plannedMs: 2000, heldMs: 2000, completed: true }, MAX);
  assert.equal(long(), 4000);
});

test("many at once count as one", () => {
  const state = fresh();
  for (let i = 0; i < 20; i++) noteAnswer(state, { plannedMs: 6000, heldMs: 6000, completed: true }, MAX);
  assert.equal(state.level, 12000);
});

test("pages that lead on take a third longer with each one read, and stop under a limit", () => {
  const state = fresh();
  const next = () => waitFor(state, { start: 1000, maxMs: MAX, lead: true });
  const read = () => noteAnswer(state, { plannedMs: next(), heldMs: next(), completed: true, lead: true }, MAX);
  const got = [];
  for (let i = 0; i < 20; i++) {
    got.push(next());
    read();
  }
  got.slice(1).forEach((ms, i) => assert.ok(ms === MAX || Math.abs(ms / got[i] - 1.33) < 0.01, String(got)));
  assert.ok(got[11] > 20000 && got[4] < 4000 && got[19] === MAX, String(got));
  // A hang-up at 10 s: just under it for two pages, then once past it.
  noteAnswer(state, { plannedMs: MAX, heldMs: 10000, completed: false, lead: true }, MAX);
  assert.equal(next(), 8300);
  read();
  assert.equal(next(), 8300);
  read();
  assert.equal(next(), 8300);
  read();
  assert.ok(next() > 10000);
  // The same limit again: it waits for longer before it tries.
  noteAnswer(state, { plannedMs: next(), heldMs: 10200, completed: false, lead: true }, MAX);
  for (let i = 0; i < 9; i++, read()) assert.ok(next() < 10000, String(i));
  assert.ok(next() > 10000);
});

test("after a hang-up at 9 s every kind of answer ends before it, also the steady one", () => {
  const state = fresh();
  noteAnswer(state, { plannedMs: 60000, heldMs: 9000, completed: false }, MAX);
  for (const how of [{ bold: true }, { door: true }, {}]) assert.ok(waitFor(state, { start: 40000, maxMs: MAX, ...how }) <= 8100);
  assert.ok(capFor(state, 12000) <= 8100);
  assert.equal(capFor(state, 4000), 4000);
  const patient = { wait: (how) => waitFor(state, how), cap: (ms) => capFor(state, ms), probe: () => 0 };
  const steady = { ...defaultPolicy({ baseMs: 12000 }), types: { "*": { underMs: 7000, door: { steady: 1 }, file: { steady: 1 } } } };
  for (const kind of ["door", "file"]) {
    const ask = { type: "x", ip: "192.0.2.7", kind, steps: 0 };
    assert.ok(pace(steady, { ...ask, patient }).delayMs <= 8100);
    assert.equal(pace(steady, { ...ask, patient: "" }).delayMs, 12000, "not for the ones kept to compare with");
  }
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
  assert.deepEqual(cleanPatience({ level: "x", limit: -4, agreed: 99, n: Infinity, sat: 1e99, __proto__: { a: 1 } }), { level: 0, sat: 3600000, limit: 0, agreed: 2, n: 0, door: 0, rest: 0, quick: 0, low: 0, borrowed: 0, t: 0, seen: "", shown: "", shownAt: 0 });
  assert.equal(waitFor(cleanPatience({ level: 1e12 }), { start: 1, maxMs: MAX }), MAX);
});

test("it is remembered in the cache, by a name that gives no address away", async () => {
  const kept = new Map();
  const cache = { match: async (url) => (kept.has(url) ? new Response(kept.get(url)) : undefined), put: async (url, res) => void kept.set(url, await res.text()) };
  const one = createPatience({ cache });
  const entry = one.of("198.51.100.7", "s1");
  await one.note(entry, { plannedMs: 20000, heldMs: 11200, completed: false }, MAX);
  assert.equal(kept.size, 2);
  assert.ok(![...kept.keys()].some((url) => url.includes("198.51")));
  // Another copy of the Worker, another address of the same network: known
  // before its first answer is timed.
  const two = createPatience({ cache });
  const later = two.of("198.51.100.200", "s1");
  assert.equal(later.state.limit, 0);
  assert.ok((await two.ready(later)) >= 0);
  assert.equal(later.state.limit, 11200);
  assert.equal(two.ready(later), null, "and not asked again at once");
  // Another program there goes by the network, until it shows its own.
  const other = two.of("198.51.100.200", "s2");
  await two.ready(other);
  assert.deepEqual([other.state.limit, other.state.borrowed], [11200, 1]);
  await two.note(other, { plannedMs: 9500, heldMs: 5000, completed: false }, MAX);
  assert.deepEqual([other.state.limit, other.state.borrowed, other.state.agreed], [5000, 0, 1]);
  // The lowest of a network is what the next one gets, and the first keeps its own.
  assert.equal(two.of("198.51.100.200", "s3").state.limit, 5000);
  assert.equal(later.state.limit, 11200);
  // What another copy found since is taken over.
  const third = createPatience({ cache }).of("198.51.100.7", "s1");
  await createPatience({ cache }).note(third, { plannedMs: 9000, heldMs: 4000, completed: false }, MAX);
  await two.ready(later, { now: Date.now() + PATIENCE.againMs });
  assert.equal(later.state.limit, 4000);
});

test("a cache that is slow or broken holds nobody up", async () => {
  const slow = createPatience({ cache: { match: () => new Promise((resolve) => setTimeout(() => resolve(new Response(JSON.stringify({ limit: 9000, level: 7300, agreed: 1, t: 5 }))), 600)), put: async () => {} } });
  const entry = slow.of("192.0.2.1", "");
  const work = [];
  const from = Date.now();
  await slow.ready(entry, { later: (w) => work.push(w) });
  assert.ok(Date.now() - from < 400);
  assert.equal(entry.state.limit, 0);
  await Promise.all(work);
  assert.equal(entry.state.limit, 9000, "it counts from the next one on");
  const broken = createPatience({ cache: { match: async () => { throw new Error("no"); }, put: async () => { throw new Error("no"); } } });
  const one = broken.of("192.0.2.1", "");
  await broken.ready(one);
  await broken.note(one, { plannedMs: 9000, heldMs: 9000, completed: true }, MAX);
  assert.equal(one.state.sat, 9000);
});

test("a network of a campaign starts from where the others in it give up", () => {
  const limits = { "10.0.1": 11000, "10.0.2": 12000, "10.0.3": 30000 };
  const groups = groupLimits([["10.0.1.5", "10.0.2.5", "10.0.3.5", "10.0.4.5", "10.0.4.6"], ["10.0.1.5", "10.0.2.5", "10.0.9.5"]], limits);
  assert.deepEqual(groups, { "10.0.4": 12000 });
  const { state } = createPatience().of("10.0.4.77", "", { groupOf: (n) => groupsOf({ groups }).get(n) });
  assert.equal(waitFor(state, { start: 4000, maxMs: MAX, bold: true }), 10300);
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
      const [way, took, meant] = [rows[0].blobs[10], Math.round(rows[0].doubles[3]), [40, 80, 160, 200][out.length]];
      assert.ok(took >= meant * 0.69 && took <= Math.min(200, meant * 1.31), `${took} for ${meant}`);
      out.push(way);
    }
    return out;
  };
  const nets = Array.from({ length: 200 }, (_, i) => `10.9.${i}.1`);
  const share = nets.filter(isHeldOut).length / nets.length;
  assert.ok(share > 0.04 && share < 0.18, String(share));
  assert.deepEqual(await run(nets.find((ip) => !isHeldOut(ip)), 4), Array(4).fill("under:under:a"));
  assert.deepEqual(await run(nets.find(isHeldOut), 1), ["under:under:b"]);
});

test("a first page is only ever made longer, and never longer than a bot is known to wait", () => {
  const of = (state, ms) => { const its = firstFor({ ...fresh(), ...state }, 2500, ms); return its && [its.delayMs, its.most]; };
  assert.deepEqual(of({}, 1500), [2500, 3000], "nothing is known of it");
  assert.equal(of({ door: 9000 }, 9000), null, "one that read many pages is held for longer already");
  assert.equal(of({ door: 2400 }, 2400), null, "with what manner.js adds it can take longer than 3 seconds as it is");
  // It left early, once or often, also where its limit is known.
  for (const state of [{ quick: 1, low: 1, level: 2000 }, { quick: 3, low: 1, level: 2000 }, { low: 1, level: 2600 }, { low: 1, limit: 3300, agreed: 1 }]) assert.equal(of(state, 1500), null);
  // Its limit is known.
  assert.deepEqual(of({ limit: 9000, agreed: 1 }, 1500), [2500, 3000]);
  assert.equal(of({ limit: 3000, agreed: 1 }, 1500), null);
  assert.deepEqual(of({ limit: 3500, agreed: 2 }, 1000), [1800, 2000]);
});

test("whatever a bot did before, a first page is not shorter with the longer wait, and no try past its limit", () => {
  let seed = 3;
  const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  const manner = mannerOf("5".repeat(64), "docs.firm.test");
  let longer = 0;
  for (let i = 0; i < 20000; i++) {
    const state = fresh();
    for (let n = Math.floor(random() * 8); n > 0; n--) {
      const plannedMs = 800 + random() * 9000;
      const leaves = random() < 0.4;
      noteAnswer(state, { plannedMs, heldMs: leaves ? plannedMs * random() : plannedMs, completed: !leaves, lead: random() < 0.6 }, MAX, 1000);
    }
    const ms = waitFor(state, { start: 800 + random() * 1200, maxMs: MAX, lead: true });
    const room = roomFor(state, ms, { longest: MAX });
    const first = firstFor(state, 2500, ms);
    if (!first) continue;
    const luck = random();
    const [was, now] = [manner.time(ms, "/", { ...room, random: () => luck }), manner.time(first.delayMs, "/", { ...room, most: first.most, random: () => luck })];
    const says = `${ms} became ${first.delayMs}, ${was} became ${now}, ${JSON.stringify(state)}`;
    assert.ok(now >= was && now <= Math.max(3000, was) && now <= room.most, says);
    assert.ok(!state.low && !state.quick, says);
    if (now > was) longer++;
  }
  assert.ok(longer > 2000, String(longer));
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
    return Array.from({ length: 24 }, (_, steps) => {
      const { delayMs, tag } = pace(policy, { type, ip: "192.0.2.7", kind: "lead", steps, patient });
      assert.equal(tag, "lead:a");
      const completed = delayMs <= limitMs;
      noteAnswer(state, { plannedMs: delayMs, heldMs: completed ? delayMs : limitMs + LAG_MS, completed, lead: true }, policy.maxMs);
      return delayMs;
    });
  };
  const patient = walk(Infinity);
  assert.ok(patient[0] <= 2000);
  patient.slice(1).forEach((ms, i) => assert.ok(ms > patient[i] || ms === policy.maxMs, String(patient)));
  assert.ok(patient[15] > 40000);
  // One with a limit hangs up once, and gets the rest.
  assert.equal(walk(10000).slice(0, 12).filter((ms) => ms > 10000).length, 1);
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

test("what a bot has shown that it waits is what it sat through, under its limit, and nothing for one that left at once", () => {
  const state = (more) => ({ ...fresh(), ...more });
  assert.equal(shownFor(null), 0);
  assert.equal(shownFor(fresh()), 0);
  assert.equal(shownFor(state({ sat: 24000 })), 24000);
  assert.equal(shownFor(state({ sat: 170000 })), PATIENCE.shownMs);
  assert.ok(shownFor(state({ sat: 24000, limit: 15000, agreed: 1 })) < 15000);
  assert.equal(shownFor(state({ limit: 15000, agreed: 1, borrowed: 1 })), 0, "what others do says nothing of it");
  assert.equal(shownFor(state({ sat: 24000, quick: 1 })), 0);
  assert.equal(shownFor(state({ sat: 24000, low: 1 })), 0);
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
