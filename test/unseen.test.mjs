// A page that leads on names two parts of the company this bot has not been to.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pointed, unseen, visited, roomOf, ROOMS, FOLLOWED_MS } from "../src/unseen.js";
import { cleanPatience, createPatience, isHeldOut } from "../src/patience.js";
import { companyDecoy } from "../src/company.js";
import { trailDecoy } from "../src/trail.js";
import { noteDecoy, LEADS } from "../src/reading.js";
import { apiDecoy } from "../src/api.js";
import { labyrinthFetch, forget } from "../src/index.js";
import { KEYS } from "../src/store.js";

const NOW = Date.UTC(2026, 11, 26, 12);
const fresh = (more) => cleanPatience({ t: 1, ...more });
const mail = { host: "mail.example.com", here: false };

test("the two it has not seen come first, then the two it has not been to for longest", () => {
  const all = { story: true, mail };
  const order = unseen("", all) + unseen(unseen("", all), all);
  assert.equal(new Set(order).size, 4);
  for (const part of unseen("am", all)) assert.ok(!"am".includes(part));
  assert.equal(unseen("asmfcdrh", all), "as");
  assert.equal(unseen("mfcdsarh", all), "mf");
  // Only what the site has.
  assert.deepEqual([...unseen("", {})].sort(), ["a", "d"]);
  assert.equal(unseen("", { here: "d" }), "a");
});

test("a page that leads on names them, and nothing else changes", () => {
  const page = companyDecoy("/intranet/people.html", NOW);
  const state = fresh({ seen: "d" });
  const { decoy, ways } = pointed(page, state, { mail, now: NOW });
  const at = [...state.shown].map((r) => ROOMS[r].at(mail));
  assert.equal(at.length, 2);
  for (const one of at) assert.ok(decoy.body.includes(`<a href="${one}">${one}</a>`));
  assert.ok(!state.shown.includes("d"));
  const cut = decoy.body.lastIndexOf("<p>");
  assert.equal(decoy.body.slice(0, cut) + decoy.body.slice(decoy.body.indexOf("\n", cut) + 1), page.body);
  assert.equal(ways, ROOMS[state.shown[0]].n + 16 * ROOMS[state.shown[1]].n);
  const doc = pointed(trailDecoy("/docs/overview.md", "a.example"), fresh(), { now: NOW }).decoy.body;
  assert.ok(doc.includes("`/swagger/`") && !doc.includes("<a "));
});

test("one nothing is known of, and one that gets everything as it is, see the page as it was", () => {
  const page = companyDecoy("/intranet/servers.html", NOW);
  assert.equal(pointed(page, null).decoy, page);
  assert.equal(pointed(page, cleanPatience({})).decoy, page);
  // The three tests for who reads stay as they are, and so does what leads nowhere.
  for (const still of [noteDecoy(LEADS.link, null), trailDecoy("/docs/glossary.md", "a.example")]) assert.equal(pointed(still, fresh(), { now: NOW }).decoy, still);
  const ask = (path) => apiDecoy(new Request(`https://a.example${path}`), new URL(`https://a.example${path}`), { secret: "a".repeat(32), now: NOW, planting: null, host: "a.example" }).decoy;
  const list = ask("/api/v1/users");
  assert.equal(pointed(list, fresh(), { now: NOW }).decoy, list);
  assert.equal(roomOf(list), "a");
});

test("going where a page pointed is noted once, and only soon after", () => {
  const state = fresh({ shown: "ac", shownAt: NOW });
  assert.equal(visited(state, "a", NOW + 60000), "a");
  assert.equal(visited(state, "a", NOW + 61000), "");
  assert.equal(visited(state, "c", NOW + FOLLOWED_MS), "");
  assert.equal(state.seen, "ac");
  const list = { kind: "rest", type: "application/json", body: "{}", leads: 0 };
  assert.equal(pointed(list, fresh({ shown: "da", shownAt: NOW }), { now: NOW + 1000 }).ways, 256 * ROOMS.a.n);
});

test("no sentence speaks to whoever reads it", () => {
  for (const { say, at } of Object.values(ROOMS)) assert.doesNotMatch(say(at(mail, { backup: "b.example.com", ci: "c.example.com" })), /\b(you|your|please|must|should|click|visit|try|run|ignore)\b/i);
});

test("where it has been is kept with the rest, also when that comes late", async () => {
  const kept = new Map();
  const cache = { match: async (url) => (kept.has(url) ? new Response(kept.get(url)) : undefined), put: async (url, res) => void kept.set(url, await res.text()) };
  const done = { plannedMs: 5000, heldMs: 5000, completed: true };
  const one = createPatience({ cache });
  const entry = one.of("192.0.2.1", "");
  visited(entry.state, "a", NOW);
  await one.note(entry, done, 60000);
  const two = createPatience({ cache });
  const later = two.of("192.0.2.1", "");
  visited(later.state, "d", NOW);
  await two.ready(later);
  assert.deepEqual([later.state.seen, later.state.sat], ["ad", 5000]);
  // An answer that taught nothing else is still written down for where it was.
  visited(later.state, "a", NOW);
  assert.ok(two.note(later, { plannedMs: 10, heldMs: 10, completed: true }, 60000));
  assert.equal(cleanPatience({ seen: "<b>", shown: 7 }).seen + cleanPatience({ shown: 7 }).shown, "");
});

test("on a whole request: the second page points on, but not for a crawler or a network left as it was", async () => {
  const sites = { v: 1, sites: [{ host: "s.test", name: "", at: 1, minotaur: true, api: true }] };
  const kv = { get: async (key) => (key === KEYS.sites ? sites : key === KEYS.pacing ? { v: 1, types: { "*": { underMs: 20, door: { under: 1 }, file: { under: 1 } } } } : null) };
  const nets = Array.from({ length: 200 }, (_, i) => `10.9.${i}.1`);
  const read = async (ip, ua) => {
    forget();
    const out = [];
    for (let i = 0; i < 2; i++) {
      const rows = [];
      const work = [];
      const env = { LABYRINTH_KV: kv, LABYRINTH_KEY: "k".repeat(40), LABYRINTH_SEED: "0123456789abcdef".repeat(4), LABYRINTH_AE: { writeDataPoint: (p) => rows.push(p) }, LABYRINTH_DELAY_MS: "20", LABYRINTH_MIN_DELAY_MS: "10", LABYRINTH_MAX_DELAY_MS: "60" };
      const res = await labyrinthFetch(new Request("https://s.test/intranet/servers.html", { headers: { "cf-connecting-ip": ip, "user-agent": ua } }), env, { waitUntil: (w) => work.push(w) });
      const body = await res.text();
      for (let k = 0; k < work.length; k++) await work[k];
      out.push([body.includes("/swagger/"), rows[0].doubles[17] > 0]);
    }
    return out;
  };
  const free = nets.find((ip) => !isHeldOut(ip));
  assert.deepEqual(await read(free, "curl/8"), [[false, false], [true, true]]);
  assert.deepEqual(await read(free, "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"), [[false, false], [false, false]]);
  assert.deepEqual(await read(nets.find(isHeldOut), "curl/8"), [[false, false], [false, false]]);
});
