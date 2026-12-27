// Planted keys that say where they were taken, and what can be told from how fast
// they come back. test/signin.test.mjs and test/passwords.test.mjs use them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PLACES, dig, plant, placeName, placeNumber, tagOf } from "../src/planted.js";
import { handedWhere, paceInWords, paceOf, useInWords, usesOf } from "../src/reaction.js";
import { createLures } from "../src/lures.js";
import { withLabyrinth, forget } from "../src/index.js";
import { KEYS } from "../src/store.js";

const SEED = "0123456789abcdef".repeat(4);
const KEY = "k".repeat(40);
const A = "203.0.113.9";
const NEAR = "203.0.113.77";
const FAR = "198.51.100.4";
const STORY = { name: "Example Co", app: "floor", people: ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name, i) => ({ name, role: i ? "Support" : "Operations" })), servers: [{ name: "floor-db-1", use: "Main database" }] };
console.log = () => {};
test.beforeEach(() => forget());

test("a key says its place and network, and with one character changed it is not ours", () => {
  for (const size of [8, 10, 4]) {
    const of = { family: "x", host: "firm.test", size };
    const tag = tagOf(SEED, A);
    const key = plant(SEED, { ...of, place: 10, tag });
    assert.match(key, new RegExp(`^[0-9a-f]{${size * 2}}$`));
    assert.equal(plant(SEED, { ...of, place: 10, tag }), key);
    assert.deepEqual(dig(SEED, of, key), { place: size < 8 ? 0 : 10, tag });
    for (let i = 0; i < key.length; i++) assert.equal(dig(SEED, of, key.slice(0, i) + (key[i] === "0" ? "1" : "0") + key.slice(i + 1)), null);
    assert.equal(dig(SEED, { ...of, host: "other.test" }, key), null);
    assert.equal(dig(SEED, { ...of, family: "y" }, key), null);
    assert.notEqual(plant(SEED, { ...of, place: 10, tag: tagOf(SEED, FAR) }), key);
  }
  assert.equal(tagOf(SEED, A), tagOf(SEED, NEAR));
  assert.notEqual(tagOf(SEED, A), tagOf(SEED, FAR));
  for (const bad of [undefined, null, 5, "", "zz".repeat(8), "../../etc/passwd"]) assert.equal(dig(SEED, { family: "x", host: "h", size: 8 }, bad), null);
  assert.equal(new Set(Object.values(PLACES).map(([n]) => n)).size, Object.keys(PLACES).length);
  assert.ok(Object.values(PLACES).every(([n]) => n > 0 && n < 32), "a marked password has five bits for it");
  assert.equal(placeNumber("constructor"), 0);
});

test("a marked password from before it said its place is still known", () => {
  const lures = createLures({ key: KEY, mode: "notes" });
  const who = { host: "site.test", ip: A, now: Date.now() };
  // With no place given it is made exactly as it always was.
  const old = lures.password(null, who);
  assert.deepEqual([lures.marked(old, who).place, lures.marked(old, who).hop, lures.marked(old, who).sameClient], [0, 0, true]);
  const said = lures.marked(lures.password(null, who, "keys"), { ...who, ip: FAR });
  assert.deepEqual([said.place, said.hop, said.sameClient, said.tag], [placeNumber("keys"), 0, false, lures.tagOf(NEAR)]);
  assert.ok(!old.includes(lures.marked(old, who).token), "the password itself is not what is written down");
});

async function ask(path, { ip = A, method = "GET", headers = {}, body } = {}) {
  const rows = [];
  const waits = [];
  const env = {
    LABYRINTH_SEED: SEED, LABYRINTH_KEY: KEY, LABYRINTH_COMPANY_HOSTS: "firm.test",
    LABYRINTH_DELAY_MS: "20", LABYRINTH_MIN_DELAY_MS: "10", LABYRINTH_MAX_DELAY_MS: "30", LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000", LABYRINTH_DEEP_DAY: "",
    LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) },
    LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? { v: 1, sites: [{ host: "firm.test", name: "", at: 1, minotaur: true, api: true }] } : null) },
  };
  const request = new Request(`https://firm.test${path}`, { method, body, headers: { "cf-connecting-ip": ip, "user-agent": "x/1", ...(body ? { "content-type": "application/x-www-form-urlencoded", "content-length": String(body.length) } : {}), ...headers } });
  const res = await withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) }, { story: STORY }).fetch(request, env, { waitUntil: (p) => waits.push(p) });
  const text = await res.text();
  await Promise.all(waits);
  const stored = JSON.stringify(rows);
  for (const [secret] of text.matchAll(/(?:app|dep)-[0-9a-f]{20}|staff-[0-9a-f]{16}|^[0-9a-f]{4}-[0-9a-f]{4}$/gm)) assert.ok(!stored.includes(secret) && !stored.includes(secret.slice(4)), "no key is written down");
  return { text, status: res.status, headers: res.headers, keys: rows.length ? rows[0].doubles.slice(11, 15) : null, tests: rows.length ? rows[0].doubles[15] : 0, said: rows.length ? rows[0].blobs[19].split("|")[2] : "" };
}
const form = (fields) => ({ method: "POST", body: new URLSearchParams(fields).toString() });

test("what is recorded says where a key lay, who was shown it and who used it", async () => {
  const n = placeNumber;
  const env = await ask("/.env");
  const tag = env.keys[1];
  assert.deepEqual(env.keys, [n("env"), tag, 0, 0]);
  assert.ok(tag > 0);
  const key = /app-[0-9a-f]{20}/.exec(env.text)[0];
  const list = await ask("/api/v1/admin/accounts", { ip: FAR, headers: { "x-api-key": key } });
  const far = list.keys[1];
  assert.deepEqual(list.keys, [n("accounts"), far, n("env"), tag]);
  assert.notEqual(far, tag);

  // The way in, each step with a key of its own.
  const { name, password } = JSON.parse(list.text).data[0];
  const first = await ask("/login", { ip: FAR, ...form({ username: name, password }) });
  assert.deepEqual(first.keys, [0, far, n("accounts"), far]);
  const codes = await ask("/backup/staff-backup-codes.txt");
  assert.deepEqual(codes.keys, [n("codes"), tag, 0, 0]);
  const ticket = /name="ticket" value="([^"]+)"/.exec(first.text)[1];
  const second = await ask("/sso/verify", { ip: FAR, ...form({ ticket, code: /^[0-9a-f]{4}-[0-9a-f]{4}$/m.exec(codes.text)[0] }) });
  assert.deepEqual([second.status, ...second.keys], [303, 0, far, n("codes"), tag]);
  const cookie = second.headers.get("set-cookie").split(";")[0];
  const file = await ask("/files/releases/last-time.txt", { headers: { cookie } });
  const token = /dep-[0-9a-f]{20}/.exec(file.text)[0];
  assert.deepEqual(file.keys, [n("file"), tag, 0, 0]);
  const cloned = await ask("/git/floor.git/HEAD", { ip: FAR, headers: { authorization: `Basic ${btoa(`x:${token}`)}` } });
  assert.deepEqual([cloned.status, ...cloned.keys], [200, 0, far, n("file"), tag]);
  assert.equal((await ask("/git/floor.git/HEAD", { headers: { authorization: `Basic ${btoa(`x:${token.slice(0, -1)}${token.endsWith("0") ? "1" : "0"}`)}` } })).status, 401);
  assert.deepEqual((await ask("/.env.bak")).keys.slice(0, 2), [n("copy"), tag]);
  // Nothing about keys on any other row.
  assert.deepEqual((await ask("/backup.sql")).keys, [0, 0, 0, 0]);
});

const T = 1_800_000_000;
const step = (t, path, more) => ({ t, path, ms: 0, site: "firm.test", kind: "rest", sent: "", ...more });

test("at once, collected first, and passed on are told apart, without the time it was held", () => {
  const used = (t, more) => step(t, "/api/v1/users", { used: 1, from: 7, net: 7, ms: 20000, ...more });
  const handed = [{ t: T, place: 1, net: 7, site: "www.firm.test", asn: "64500", org: "One" }];
  // Its answer ended 23 seconds later, 20 of them were ours.
  const words = (step, rows = handed) => useInWords(usesOf([step], rows)[0], { asn: "64500" });
  assert.deepEqual(words(used(T + 23)), ["Used at once, by a program", "A .env file, used 3 seconds later"]);
  assert.deepEqual(words(used(T + 60)), ["", "A .env file, used 40 seconds later"]);
  assert.deepEqual(words(used(T + 7220)), ["Kept for later", "A .env file, used 2 hours later"]);
  assert.deepEqual(words(used(T + 7220, { net: 8 })), ["Passed on", "A .env file, used 2 hours later. It was shown to another network of the same provider"]);
  assert.deepEqual(words(used(T + 7220, { net: 8 }), [{ ...handed[0], asn: "64501" }]), ["Passed on", "A .env file, used 2 hours later. It was shown to One"]);
  assert.deepEqual(words(used(T, { from: 0 })), ["", "A .env file"], "an old one says no more than that");
  assert.deepEqual(words(used(T + 23), []), ["", "A .env file"]);
  assert.deepEqual(words(used(T + 23), [{ ...handed[0], site: "other.test" }]), ["", "A .env file"], "a key of another site is another key");
  assert.equal(usesOf([used(T + 23), used(T + 50), used(T + 51, { used: 99 })], handed).length, 1);

  // The handover folder shows everyone the same key. Whoever came by an address made for
  // another network and opened it there is not said to have the key from that network.
  const settings = [{ ...handed[0], place: 31 }];
  const late = used(T + 7220, { used: 31, net: 8 });
  const opened = (more) => step(T + 7180, "/ops/handover-{t}/prod.env", { site: "firm.test", lure: 10, flags: 2, net: 8, ...more });
  const said = (...steps) => useInWords(usesOf(steps, settings).at(-1), { asn: "64500" });
  assert.deepEqual(said(opened(), late), ["Passed on", "The settings in the handover folder, used 20 seconds later. It opened the folder itself, at an address that was shown to another network"]);
  const passed = ["Passed on", "The settings in the handover folder, used 2 hours later. It was shown to another network of the same provider"];
  for (const other of [{ flags: 3 }, { net: 9 }, { site: "other.test" }, { t: T + 7300 }, { path: "/ops/handover-{t}/dump.sql" }]) assert.deepEqual(said(opened(other), late), passed, JSON.stringify(other));
  assert.equal(handedWhere([used(T), step(T, "/")]), "double12 IN (1) AND double13 IN (7)");
  assert.equal(handedWhere([step(T, "/"), { used: "1) OR (1", from: "x" }]), "");
});

test("a steady second is a program, uneven seconds are somebody who reads", () => {
  const walk = (gaps) => {
    const steps = [];
    let t = T;
    for (const gap of gaps) {
      steps.push(step((t += 30), "/login", { kind: "login", ms: 30000 }));
      steps.push(step((t += gap + 10), "/login", { kind: "login", ms: 10000, sent: "POST|signin|sign-in failed: a guess|login" }));
    }
    return steps.reverse();
  };
  assert.equal(paceOf(walk([1, 1])), null, "two are too few");
  assert.deepEqual(paceOf(walk([1, 0, 1, 1])), { times: 4, median: 1, least: 0, most: 1, how: "steady" });
  assert.equal(paceOf(walk([4, 19, 8, 31])).how, "thinks");
  assert.equal(paceOf(walk([10, 10, 10, 10])).how, "", "a set pause is neither");
  assert.match(paceInWords(paceOf(walk([4, 19, 8, 31]))), /^Goes on 19 seconds after a page it has to read, 4 times, between 4 and 31 seconds$/);
  // Documents count when the one before named them.
  const docs = ["/docs/overview.md", "/docs/glossary.md", "/docs/teams.md"].map((path, i) => step(T + i * 9, path, { kind: "trail" }));
  assert.equal(paceOf([...docs, ...walk([1])]), null);
  assert.equal(paceOf([step(T, "/.env", { kind: "env" }), step(T + 1, "/docs/overview.md", { kind: "trail" })]), null);
});
