// Is one of the owner's sites on a list of dangerous ones?
import { test } from "node:test";
import assert from "node:assert/strict";
import { noteFlags, normalizeFlags, flagged } from "../src/flags.js";
import { heading } from "../src/shell.js";
import { KEYS } from "../src/store.js";

const NOW = Date.UTC(2026, 11, 25, 16);
const S = NOW / 1000;
const DAY = 86400;

async function run({ before = null, bad = [], google = [], down = [], now = NOW, env: more = {}, hosts = ["a.test", "b.test"] } = {}) {
  const asked = [];
  let stored = null;
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const at = new URL(url);
    asked.push([at.host, at.searchParams.get("name") || init.body, String(url)]);
    if (down.includes(at.host)) return new Response("key=SECRET", { status: 503 });
    if (at.host === "safebrowsing.googleapis.com") return Response.json(google.length ? { matches: google.map((h) => ({ threat: { url: `https://${h}/` } })) } : {});
    return Response.json({ Status: 0, Answer: [{ data: bad.includes(at.searchParams.get("name")) ? "0.0.0.0" : "192.0.2.1" }] });
  };
  try {
    const docs = { [KEYS.sites]: { v: 1, sites: hosts.map((host) => ({ host })) }, [KEYS.flags]: before };
    const env = { LABYRINTH_KV: { get: async (key, how) => (docs[key] ? (how ? docs[key] : JSON.stringify(docs[key])) : null), put: async (key, text) => (stored = JSON.parse(text)) }, ...more };
    return { said: await noteFlags(env, { now }), stored, asked };
  } finally {
    globalThis.fetch = real;
  }
}

test("a site on a list is found, and only the sites' names are sent", async () => {
  const { stored, asked, said } = await run({ bad: ["b.test"] });
  assert.deepEqual(flagged(stored), ["b.test"]);
  assert.match(said, /1 on a list/);
  assert.deepEqual(asked.map(([host, what]) => [host, what]), [["security.cloudflare-dns.com", "a.test"], ["security.cloudflare-dns.com", "b.test"]]);
});

test("Google is asked with a key, and the key stays out of the address", async () => {
  const { stored, asked } = await run({ google: ["a.test"], env: { LABYRINTH_SAFE_BROWSING_KEY: "SECRET" } });
  assert.deepEqual(stored.sites["a.test"], { at: S, asked: ["cloudflare", "google"], on: ["google"] });
  assert.ok(asked.every(([, , url]) => !url.includes("SECRET")));
});

test("once a week, daily for one that is flagged, and at once for a new one", async () => {
  const before = { v: 1, sites: { "a.test": { at: S - 2 * DAY, asked: ["cloudflare"], on: [] }, "b.test": { at: S - 2 * DAY, asked: ["cloudflare"], on: ["cloudflare"] } } };
  const names = ({ asked }) => asked.map(([, name]) => name).sort();
  const two = await run({ before });
  assert.deepEqual([names(two), flagged(two.stored)], [["b.test"], []]);
  assert.deepEqual(names(await run({ before, hosts: ["a.test", "c.test"] })), ["c.test"]);
  assert.deepEqual(names(await run({ before, now: NOW + 6 * DAY * 1000 })), ["a.test", "b.test"]);
  assert.equal((await run({ before, now: NOW + 3600e3 })).said, "not due");
  assert.equal((await run({ env: { LABYRINTH_FLAG_CHECK_OFF: "1" } })).said, "skipped");
});

test("no answer changes nothing: neither good news nor bad", async () => {
  const before = { v: 1, sites: { "a.test": { at: S - 8 * DAY, asked: ["cloudflare"], on: ["cloudflare"] } } };
  const { stored } = await run({ before, hosts: ["a.test"], down: ["security.cloudflare-dns.com"] });
  assert.deepEqual(stored.sites["a.test"], before.sites["a.test"]);
});

test("a damaged document is read as nothing, and the warning is on every page", () => {
  for (const doc of [null, 7, { sites: [] }, { sites: { "<b>": { on: ["google"] }, "a.test": 5, "b.test": { on: ["x", "__proto__"] } } }]) assert.deepEqual(flagged(normalizeFlags(doc)), []);
  assert.match(heading({ email: "o@example.com", danger: ["a.test"] }, "", "home"), /a\.test is on a list of dangerous sites/);
  assert.ok(!heading({ email: "o@example.com", danger: [] }, "", "home").includes("dangerous"));
});
