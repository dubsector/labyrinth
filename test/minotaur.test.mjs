// Minotaur mode: off unless the owner says so, for one site at a time, and the
// fake login behind it keeps nothing and shows no form.
import { test } from "node:test";
import assert from "node:assert/strict";
import { withLabyrinth, forget } from "../src/index.js";
import { applySite, normalizeSites, wildSites } from "../src/sites-list.js";
import { KEYS } from "../src/store.js";
import { labyrinth } from "../src/trap.js";
import { faults } from "./lint.mjs";
import { pbkdf2Sync, createHmac } from "node:crypto";

const SECRET = "Zq7-my-real-password";
async function send(path, body, { host = "wild.test", ip = "203.0.113.9", headers = {}, site = 404, rules = null, sites = { v: 1, sites: [{ host: "wild.test", name: "", at: 1, minotaur: true }, { host: "tame.test", name: "", at: 1 }] } } = {}) {
  forget();
  const rows = [];
  const misses = [];
  const waits = [];
  const env = {
    LABYRINTH_DELAY_MS: "20",
    LABYRINTH_MIN_DELAY_MS: "10",
    LABYRINTH_MAX_DELAY_MS: "40",
    LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) },
    LABYRINTH_MISS_AE: { writeDataPoint: (row) => misses.push(row) },
    LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? sites : key === KEYS.rules ? rules : null) },
  };
  const request = new Request(`https://${host}${path}`, { method: "POST", body, headers: { "cf-connecting-ip": ip, "user-agent": "x/1", "content-type": "application/x-www-form-urlencoded", "content-length": String(body.length), ...headers } });
  const res = await withLabyrinth(async () => new Response("the site", { status: site })).fetch(request, env, { waitUntil: (p) => waits.push(p) });
  const text = await res.text();
  await Promise.all(waits);
  assert.ok(!JSON.stringify([rows, misses]).includes(SECRET) && !text.includes(SECRET), "nothing sent is kept or repeated");
  return { status: res.status, text, headers: res.headers, action: rows.length ? rows[0].blobs[19] : "", rows };
}
const guess = (i) => `log=admin${i}&pwd=${SECRET}`;

test("the switch is off for every site until it is turned on, and only for that one", () => {
  assert.equal(wildSites(null).size, 0);
  assert.equal(wildSites({ v: 1, sites: [{ host: "a.test", minotaur: "yes" }, { host: "b.test", minotaur: 1 }] }).size, 0);
  let { doc } = applySite(null, { do: "minotaur", host: "a.test" }, 5);
  doc = applySite(doc, { do: "save", host: "b.test", name: "B" }, 5).doc;
  assert.deepEqual([...wildSites(doc)], ["a.test"]);
  assert.deepEqual([...wildSites(applySite(doc, { do: "save", host: "a.test", name: "A" }).doc)], ["a.test"], "a new name leaves it on");
  assert.equal(wildSites(applySite(doc, { do: "calm", host: "a.test" }).doc).size, 0);
  assert.equal(normalizeSites(applySite(doc, { do: "remove", host: "a.test" }).doc).sites.length, 1);
  assert.equal(wildSites(applySite(applySite(doc, { do: "remove", host: "a.test" }).doc, { do: "save", host: "a.test" }).doc).size, 0, "removed and added again, it is off");
});

test("a login gets the site's own answer unless the site is a wild one with nothing there", async () => {
  for (const options of [{ host: "tame.test" }, { host: "unknown.test" }, { sites: null }, { site: 200 }, { headers: { referer: "https://wild.test/" } }, { headers: { "sec-fetch-mode": "navigate" } }]) {
    const got = await send("/wp-login.php", guess(1), options);
    assert.deepEqual([got.text, got.rows.length], ["the site", 0], JSON.stringify(options));
  }
  assert.equal((await send("/login", guess(1))).text, "the site", "an ordinary address is never one of them");
});

test("most passwords are wrong; one that seems right leads to a code that never works", async () => {
  let accepted = null;
  let refused = 0;
  for (let i = 0; i < 400 && !accepted; i++) {
    const got = await send("/wp-login.php", guess(i));
    assert.equal(got.status, 200);
    assert.ok(!/<form|<input|<script|href=/i.test(got.text));
    if (/mfa_required/.test(got.text)) accepted = { i, ...got };
    else refused++;
  }
  assert.ok(accepted && refused > 0, String(refused));
  assert.match(accepted.action, /^POST\|login\|login accepted/);
  assert.equal((await send("/wp-login.php", guess(accepted.i))).text, accepted.text, "the same pair always gets the same answer");

  let next = JSON.parse(accepted.text).verify;
  const seen = [];
  for (let step = 1; step <= 3; step++) {
    const got = await send(next, `code=${SECRET}`);
    seen.push([got.status, got.action]);
    assert.equal((await send(next, "code=1", { ip: "198.51.100.1" })).text, "the site", "made for one network's address only");
    next = JSON.parse(got.text).verify;
    if (step === 3) assert.equal(got.headers.get("retry-after"), "1800");
  }
  assert.equal(next, undefined);
  assert.deepEqual(seen.map(([status]) => status), [401, 401, 423]);
  assert.match(seen[2][1], /second step 3/);
  assert.equal((await send("/login/verify/0deadbeef", "code=1")).text, "the site");
});

test("the locked zip is only on a wild site, is a proper zip, and no password opens it", async () => {
  const get = async (path, wild) => {
    let kind;
    const res = labyrinth(new Request(`https://s.test${path}`, { headers: { "cf-connecting-ip": "203.0.113.9" } }), { delayMs: 1, maxMs: 5, wild, onHit: (h) => (kind = h.kind) });
    return { kind, bytes: Buffer.from(await res.arrayBuffer()) };
  };
  assert.ok(!(await get("/admin/backup/", false)).bytes.toString().includes("vault-export.zip"));
  const row = /href="vault-export\.zip">.* (\d+)\r/.exec((await get("/admin/backup/", true)).bytes.toString());
  assert.equal((await get("/admin/backup/vault-export.zip", false)).kind, "zip");
  const { kind, bytes } = await get("/admin/backup/vault-export.zip", true);
  assert.deepEqual([kind, bytes.length], ["locked", Number(row[1])]);
  assert.ok(bytes.length < 4096);
  assert.deepEqual((await get("/admin/backup/vault-export.zip", true)).bytes, bytes, "the same every time");

  // Read the way an unzip reads it: from the end, to the directory, to the file.
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  assert.equal(end + 22 + bytes.readUInt16LE(end + 20), bytes.length);
  const dir = bytes.readUInt32LE(end + 16);
  assert.equal(dir + bytes.readUInt32LE(end + 12), end);
  assert.equal(bytes.readUInt32LE(dir), 0x02014b50);
  assert.deepEqual(bytes.subarray(4, 30), bytes.subarray(dir + 6, dir + 32), "both say the same");
  assert.deepEqual([bytes.readUInt16LE(6) & 1, bytes.readUInt16LE(8)], [1, 99]);
  const at = 30 + bytes.readUInt16LE(26) + bytes.readUInt16LE(28);
  const data = bytes.subarray(at, at + bytes.readUInt32LE(18));
  assert.equal(at + data.length, dir);
  assert.equal(data.length, bytes.readUInt32LE(22) + 28);
  const cipher = data.subarray(18, -10);
  for (const word of ["", "changeme", "password", "ops", "vault", "vault-export", "admin", "123456", "secret", "passphrase", "labyrinth", "minotaur"]) {
    const keys = pbkdf2Sync(word, data.subarray(0, 16), 1000, 66, "sha1");
    assert.notDeepEqual(createHmac("sha1", keys.subarray(32, 64)).update(cipher).digest().subarray(0, 10), data.subarray(-10), word);
  }
});

test("the made-up company is only on a wild site, and its links never lead out or to nothing", async () => {
  const now = Date.UTC(2026, 11, 25, 12);
  const get = async (path, wild = true) => {
    let hit = null;
    const res = labyrinth(new Request(`https://s.test${path}`, { headers: { "cf-connecting-ip": "203.0.113.9" } }), { delayMs: 1, maxMs: 5, wild, now, onHit: (h) => (hit = h) });
    return res && { kind: hit.kind, type: res.headers.get("content-type"), status: res.status, headers: res.headers, bytes: Buffer.from(await res.arrayBuffer()) };
  };
  for (const path of ["/intranet", "/intranet/", "/intranet/tickets/7000.html"]) assert.equal(await get(path, false), null, path);
  assert.ok(!(await get("/admin/", false)).bytes.toString().includes("intranet"));
  assert.ok((await get("/admin/")).bytes.toString().includes('href="intranet/"'));
  for (const path of ["/intranet/x.html", "/intranet/tickets/99999.html", "/intranet/tickets/0.html", "/intranet/tickets/007.html", "/intranet/tickets/page-0.html", "/my-intranet/"]) assert.equal(await get(path), null, path);

  const seen = new Set();
  const next = ["/intranet", "/admin/intranet/", "/intranet/tickets/1.html", "/intranet/tickets/page-100.html"];
  while (next.length && seen.size < 1500) {
    const path = next.shift();
    if (seen.has(path)) continue;
    seen.add(path);
    const got = await get(path);
    assert.ok(got, `${path} is there`);
    assert.equal(got.kind, "company");
    assert.match(got.headers.get("content-security-policy"), /sandbox/);
    const text = got.bytes.toString();
    assert.deepEqual(faults(got), [], path);
    assert.ok(!/<form|<input|<script|\{[spt]\}|undefined|NaN/.test(text), path);
    for (const [, href] of text.matchAll(/href="([^"]*)"/g)) {
      const to = new URL(href, `https://s.test${path}`);
      assert.equal(to.host, "s.test");
      assert.match(to.pathname, /^\/(admin\/)?intranet\//);
      next.push(to.pathname);
    }
  }
  assert.ok(seen.size >= 1500, "it goes on and on");
  assert.deepEqual((await get("/intranet/tickets/7000.html")).bytes, (await get("/intranet/tickets/7000.html")).bytes);
});

test("an answer is recorded by how it sounds, and by nothing when learning is off", async () => {
  const voices = new Set();
  for (let i = 0; i < 30; i++) {
    const { rows } = await send("/wp-login.php", guess(i), { ip: `203.0.113.${i + 1}` });
    assert.match(rows[0].blobs[10], /^say:(wordy|plain|eager):[ab]$/);
    voices.add(rows[0].blobs[10]);
  }
  assert.equal(voices.size, 3);
  const off = await send("/wp-login.php", guess(1), { rules: { v: 1, labels: [], bait: [], dismissed: [], paused: { pacing: true, learning: false } } });
  assert.deepEqual([off.status, off.rows[0].blobs[10]], [200, ""]);
});

test("Minotaur mode for a domain counts for its www address, and for no other", async () => {
  assert.notEqual((await send("/wp-login.php", guess(1), { host: "www.wild.test" })).text, "the site");
  for (const host of ["sub.wild.test", "www.tame.test"]) assert.equal((await send("/wp-login.php", guess(1), { host })).text, "the site", host);
});
