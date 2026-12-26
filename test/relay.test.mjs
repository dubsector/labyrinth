import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.js";
import { hashOf, freshKey } from "../src/relay.js";
import { applySite, normalizeSites } from "../src/sites-list.js";
import { checkFor } from "../src/check.js";
import { sites, nginxFor, caddyFor } from "../src/sites.js";
import { KEYS } from "../src/store.js";

const SECRET = "c".repeat(40);
const KEY = freshKey();

// A Worker of its own for each test, so that no list of sites is held over.
async function setup(change = (doc) => doc) {
  const { doc } = applySite(null, { do: "key", host: "own.test", key: await hashOf(KEY) }, 5);
  const store = new Map([[KEYS.sites, JSON.stringify(change(doc))]]);
  const hits = [], misses = [], waits = [];
  const env = {
    LABYRINTH_ROLE: "dashboard", LABYRINTH_DASHBOARD_HOST: "lab.test", LABYRINTH_DASHBOARD_PATH: "/", LABYRINTH_COOKIE_SECRET: SECRET,
    LABYRINTH_DELAY_MS: "20", LABYRINTH_MIN_DELAY_MS: "10", LABYRINTH_MAX_DELAY_MS: "30", LABYRINTH_IGNORE_IPS: "192.0.2.77",
    LABYRINTH_AE: { writeDataPoint: (p) => hits.push(p) }, LABYRINTH_MISS_AE: { writeDataPoint: (p) => misses.push(p) },
    LABYRINTH_KV: { get: async (k, o) => (store.has(k) ? (o && o.type === "json" ? JSON.parse(store.get(k)) : store.get(k)) : null), put: async (k, v) => void store.set(k, v) },
  };
  const ask = async (path, { key = KEY, ip = "203.0.113.5", method = "GET", headers = {} } = {}) => {
    const request = new Request(`https://lab.test${path}`, { method, headers: { "user-agent": "curl/8", "cf-connecting-ip": "198.51.100.1", ...(key ? { "x-labyrinth-key": key } : {}), ...(ip ? { "x-labyrinth-ip": ip } : {}), ...headers } });
    const res = await worker.fetch(request, env, { waitUntil: (p) => waits.push(p) });
    const text = await res.text();
    await Promise.all(waits);
    return { res, text };
  };
  return { env, store, hits, misses, ask };
}

test("a site's web server hands a probe over and gets a decoy, recorded as the visitor's", async () => {
  const { ask, hits, misses } = await setup();
  const { res, text } = await ask("/relay/deep/.env?x=1", { headers: { cookie: "session=1", "x-forwarded-for": "9.9.9.9" } });
  assert.equal(res.status, 200);
  assert.match(text, /APP_ENV=production/);
  assert.deepEqual([hits[0].blobs[0], hits[0].blobs[8], hits[0].indexes[0]], ["/deep/.env", "own.test", "203.0.113.5"]);
  assert.ok(!/cookie|labyrinth|forwarded/.test(hits[0].blobs[13]), "only the visitor's own headers are named, and no cookie");
  const other = await ask("/relay/nothing-here");
  assert.equal(other.res.status, 404);
  assert.deepEqual([misses[0].blobs[0], misses[0].blobs[7]], ["/nothing-here", "own.test"]);
  // Another method is never trapped, and the owner is never counted.
  assert.equal((await ask("/relay/.env", { method: "POST" })).res.status, 404);
  await ask("/relay/.env", { ip: "192.0.2.77" });
  assert.equal(hits.length, 1);
});

test("without a working key the address is nothing special", async () => {
  for (const [change, key] of [
    [undefined, null],
    [undefined, freshKey()],
    [undefined, "x"],
    [(doc) => applySite(doc, { do: "pause", host: "own.test" }).doc, KEY],
    [(doc) => applySite(doc, { do: "dropkey", host: "own.test" }).doc, KEY],
    [(doc) => applySite(doc, { do: "remove", host: "own.test" }).doc, KEY],
  ]) {
    const { ask, hits } = await setup(change);
    assert.equal((await ask("/relay/about", { key })).res.status, 404);
    // Bait under it is the dashboard host's own, from whoever really asked.
    await ask("/relay/.env", { key });
    assert.deepEqual([hits[0].blobs[8], hits[0].indexes[0]], ["lab.test", "198.51.100.1"]);
  }
  const { ask } = await setup((doc) => applySite(applySite(doc, { do: "pause", host: "own.test" }).doc, { do: "resume", host: "own.test" }).doc);
  assert.equal((await ask("/relay/.env")).res.status, 200);
});

test("an address that is not one is not believed", async () => {
  for (const [given, stored] of [["2001:DB8::1", "2001:db8::1"], ["::ffff:203.0.113.9", "203.0.113.9"], ["1.2.3.4, 5.6.7.8", "unknown"], ["x' OR 1", "unknown"], [null, "unknown"]]) {
    const { ask, hits } = await setup();
    await ask("/relay/.env", { ip: given });
    assert.equal(hits[0].indexes[0], stored, String(given));
  }
});

test("the connection check works through the site as well", async () => {
  const { ask, hits } = await setup();
  const { path, id } = await checkFor(SECRET, "own.test");
  const { res, text } = await ask(`/relay${path}`, { headers: { origin: "https://lab.test" } });
  assert.deepEqual([res.status, JSON.parse(text).labyrinth, JSON.parse(text).status], [200, true, 404]);
  assert.equal(res.headers.get("access-control-allow-origin"), "https://lab.test");
  assert.equal(hits[0].blobs[11], id);
});

test("a key is shown once, stored only as a hash, and can be replaced", async () => {
  const { env, store } = await setup();
  const real = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ data: [] });
  try {
    const show = async (form) => (await sites(new Request("https://lab.test/sites"), env, { base: "", session: { email: "o@s.test", exp: 9e9 }, token: "tok", url: new URL("https://lab.test/sites"), form: form && new Map(Object.entries(form)) })).text();
    const before = normalizeSites(JSON.parse(store.get(KEYS.sites))).sites[0].key;
    const html = await show({ do: "key", host: "https://own.test/" });
    const key = /X-Labyrinth-Key ([0-9a-f]{48});/.exec(html)[1];
    const saved = store.get(KEYS.sites);
    assert.ok(!saved.includes(key));
    const now = normalizeSites(JSON.parse(saved)).sites[0].key;
    assert.ok(now === (await hashOf(key)) && now !== before);
    const again = await show();
    assert.ok(!again.includes(key) && !again.includes(now), "neither the key nor its hash is shown again");
    assert.match(again, /<table id="keys"/);
    assert.match(await show({ do: "key", host: "no" }), /does not look like/);
  } finally {
    globalThis.fetch = real;
  }
});

test("the settings to paste hold the key and the right address, and nothing that drops the fallback", () => {
  const nginx = nginxFor(KEY, "lab.test");
  for (const part of [`X-Labyrinth-Key ${KEY};`, "proxy_pass https://lab.test;", "X-Labyrinth-IP $remote_addr;", 'Cookie "";', 'Authorization "";', "proxy_buffering off;", "proxy_intercept_errors on;", "=404 @notfound;", "try_files /404.html =404;"]) assert.ok(nginx.includes(part), part);
  const caddy = caddyFor(KEY, "lab.test");
  for (const part of [`X-Labyrinth-Key ${KEY}`, "https://lab.test", "-Cookie", "-Authorization", "flush_interval -1"]) assert.ok(caddy.includes(part), part);
});
