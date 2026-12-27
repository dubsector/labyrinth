// The page for one bot: what it asks for, what it shows, and what it refuses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bot, visitsOf, collectBot } from "../src/bot.js";
import { dashboardPages, KEYS } from "../src/store.js";

const T = Math.floor(Date.UTC(2026, 11, 25, 12) / 1000);
const TOKEN = "0123456789abcdef0123";
const EVIL = '"><script>alert(1)</script>';
const step = (t, more = {}) => ({ t, ip: "192.0.2.7", path: "/.env", kind: "env", ms: 7000, stayed: 1, site: "a.test", sent: "", lure: 0, flags: 0, token: "", ...more });
const who = (ip, more = {}) => ({ ip, tool: "", ua: "curl/8", sig: "a".repeat(16), stack: "b".repeat(16), asn: "14061", org: "DIGITALOCEAN", country: "DE", city: "Berlin", n: 3, ms: 21000, first: T, last: T + 60, ...more });

async function open(query, { docs = {}, steps = [step(T), step(T + 60)], people = [who("192.0.2.7")], fail = false, env: more = {} } = {}) {
  const asked = [];
  const outside = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (new URL(url).host !== "api.cloudflare.com") {
      outside.push(String(url));
      return Response.json({ Status: 0, Answer: [{ data: "host.example." }, { data: EVIL }] });
    }
    asked.push(init.body);
    if (fail) return new Response("no", { status: 500 });
    const data = /AS longest/.test(init.body) ? [{ n: steps.length, ms: 14000, stayed: 1, timed: 2, longest: 9000, first: T, last: T + 60 }]
      : /AS ua/.test(init.body) ? people
      : /AS stayed, blob9/.test(init.body) ? steps
      : /blob18 IN/.test(init.body) ? [{ token: TOKEN, ip: "198.51.100.9", first: T - 9 }]
      : /GROUP BY ip ORDER BY n DESC LIMIT 1000/.test(init.body) ? Array.from({ length: 11 }, (_, i) => ({ ip: `198.51.100.${i + 20}`, n: 3 }))
      : [{ path: "/.env", kind: "env", n: 2, ms: 14000 }];
    return Response.json({ data });
  };
  try {
    const env = { CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_IGNORE_IPS: "192.0.2.200", LABYRINTH_KV: { get: async (key) => docs[key] || null }, ...more };
    const url = new URL(`https://lab.test/bot${query}`);
    const res = await bot(new Request(url), env, { url, base: "", home: "/", pages: dashboardPages(""), session: { email: "o@example.com" }, token: "t" });
    return { status: res.status, html: await res.text(), asked, outside };
  } finally {
    globalThis.fetch = real;
  }
}

test("an address opens on who it is and what it did, in order", async () => {
  const { status, html, asked, outside } = await open("?ip=192.0.2.7", { steps: [step(T), step(T + 60, { lure: 20, token: TOKEN, sent: "POST|mcp|tools/call read_file|call" })] });
  assert.equal(status, 200);
  for (const part of ["DigitalOcean", "Germany", "host.example", "11 other addresses seem to run the same program", "/bot?ip=198.51.100.20", "and 8 more", "/bot?ip=198.51.100.9", "ran read_file", "Used a marked password shown to someone else"]) assert.ok(html.includes(part), part);
  assert.ok(html.indexOf(`data-t="${T}"`) < html.lastIndexOf(`data-t="${T + 60}"`));
  for (const query of asked) assert.match(query, /NOT IN \('192\.0\.2\.200', 'labyrinth-check'\)/);
  assert.equal(outside.length, 1);
  assert.equal((await open("?ip=192.0.2.7", { env: { LABYRINTH_LOOKUP_OFF: "1" } })).outside.length, 0);
});

test("nothing but an address or a gang on the list is ever asked about", async () => {
  for (const query of ["", "?ip=", "?ip=x", "?ip=1.2.3", "?ip=999.1.1.1", "?ip=192.0.2.7'%20OR%201", "?ip=1:2", "?gang=9", "?campaign=9", "?gang=x"]) {
    const { status, asked, outside } = await open(query);
    assert.deepEqual([status, asked.length, outside.length], [404, 0, 0], query);
  }
  const mine = await open("?ip=192.0.2.200");
  assert.deepEqual([mine.asked.length, mine.outside.length], [0, 0]);
  assert.match(mine.html, /one of yours/);
  assert.deepEqual((await collectBot(() => assert.fail("asked"), { ips: ["x' OR 1"], dataset: "d" })).steps, []);
});

test("what a bot sent is only ever text", async () => {
  const { html } = await open("?ip=192.0.2.7", {
    steps: [step(T, { path: EVIL, kind: EVIL, site: EVIL, sent: `POST|mcp|${EVIL}|x` }), step(T, { site: "b" })],
    people: [who("192.0.2.7", { ua: EVIL, org: EVIL, asn: EVIL, country: EVIL, city: EVIL, sig: "'x" })],
    docs: { [KEYS.known]: { bots: [{ name: EVIL, kind: EVIL, ips: { "192.0.2.7": ["fake", 1] } }] } },
  });
  assert.ok(!html.includes("<script>alert"));
  assert.match(html, /Pretends to be/);
});

test("a gang shows its addresses, and an address its gang", async () => {
  const docs = { [KEYS.gangs]: { next: 5, gangs: [{ id: 4, name: "Night owls", first: T, last: T, probes: 6, ms: 1, why: ["paths"], members: { "192.0.2.7": T, "198.51.100.7": T } }] } };
  const gang = await open("?gang=4", { docs, people: [who("192.0.2.7"), who("198.51.100.7")] });
  assert.equal(gang.status, 200);
  assert.match(gang.asked[0], /index1 IN \('192\.0\.2\.7', '198\.51\.100\.7'\)/);
  assert.equal(gang.outside.length, 0);
  for (const part of ["Night owls", "Its addresses", "/bot?ip=198.51.100.7"]) assert.ok(gang.html.includes(part), part);
  assert.match((await open("?ip=192.0.2.7", { docs })).html, /\/bot\?campaign=4">Night owls/);
});

test("half an hour of nothing starts a new visit, and no answer is said plainly", async () => {
  assert.deepEqual(visitsOf([step(T + 9000), step(T + 1800), step(T)]).map((v) => v.map((s) => s.t - T)), [[9000], [0, 1800]]);
  assert.deepEqual(visitsOf([]), []);
  const { status, html } = await open("?ip=192.0.2.7", { fail: true });
  assert.equal(status, 502);
  assert.match(html, /could not be read/);
});

test("the preview over an address has the page's own score, who it is and the first reason", async () => {
  const docs = { [KEYS.outside]: { v: 1, abuse: true }, [KEYS.others]: { v: 1, ips: { "192.0.2.7": { abuse: { at: T, score: 100, reports: 90, people: 40, usage: "Data Center" } } } } };
  const said = { docs, people: [who("192.0.2.7", { org: EVIL, asn: "64500" })] };
  const [small, whole] = [await open("?ip=192.0.2.7&peek=1", said), await open("?ip=192.0.2.7", said)];
  const number = ({ html }) => /Score (\d+) of 100/.exec(html)[1];
  assert.equal(small.status, 200);
  assert.equal(number(small), number(whole));
  for (const part of ["Known attacker", "in Germany", "Reported 90 times"]) assert.ok(small.html.includes(part), part);
  assert.ok(!small.html.includes("<script") && !small.html.includes("<html") && small.html.length < 1500);
  assert.deepEqual([small.outside.length, small.asked.length], [0, 4]);
});

test("the preview says so when there is nothing, and never shows the owner's own address", async () => {
  for (const [query, more, status] of [["?ip=192.0.2.200&peek=1", {}, 404], ["?ip=<b>&peek=1", {}, 404], ["?ip=192.0.2.7&peek=1", { fail: true }, 502], ["?ip=192.0.2.7&peek=1", { steps: [], people: [] }, 404]]) {
    const got = await open(query, more);
    assert.equal(got.status, status, query);
    assert.ok(got.html.length < 40 && !got.html.includes("<"));
  }
});

test("opening a login page is not trying to log in", async () => {
  // A search engine that followed a link to the sign-in of the made-up company was scored as an attacker.
  const docs = { [KEYS.known]: { bots: [{ name: "Examplebot", kind: "Search engine", ips: { "192.0.2.7": ["real", 1, "owner"] } }] } };
  const at = Math.floor(Date.now() / 1000) - 60;
  const see = async (sent) => (await open("?ip=192.0.2.7", { docs, steps: [step(at, { path: "/login", kind: "login", sent })] })).html;
  const read = await see("GET|signin|opened the staff sign-in|login");
  assert.ok(!read.includes("Tried to log in at a fake login"));
  assert.match(read, /its score is held at 15 or less/);
  assert.match(await see("POST|signin|sign-in failed|login"), /Tried to log in at a fake login/);
});

test("a crawler that followed our own links did not go looking for anything", async () => {
  const docs = { [KEYS.known]: { v: 2, bots: [{ name: "Examplebot crawler", role: "crawler", ips: { "192.0.2.7": ["real", 1, "list", "x"] } }] } };
  const at = Math.floor(Date.now() / 1000) - 600;
  const two = [step(at + 5, { path: "/.env" }), step(at + 6, { path: "/backup.sql", kind: "sql" })];
  assert.match((await open("?ip=192.0.2.7", { docs, steps: two })).html, /Verified, but went looking for/);
  assert.match((await open("?ip=192.0.2.7", { docs, steps: two })).html, /class="level".*?<span class="badge sure"[^>]*>Verified</s, "how dangerous it is now is said again");
  for (const steps of [[step(at, { path: "/", kind: "front" }), ...two], two.map((s) => ({ ...s, lure: 3 })), [two[0], two[0]]]) assert.match((await open("?ip=192.0.2.7", { docs, steps })).html, /held at 15 or less/);
  // Nor is the door it was sent on to by a redirect (onward.js) a second thing it asked for.
  const door = (sent) => [step(at, { path: "/backups", kind: "onward", sent: "GET|onward|sent on from /backups to the backups|onward" }), step(at + 2, { path: "/", kind: "store", site: "backup.a.test", sent })];
  assert.match((await open("?ip=192.0.2.7", { docs, steps: door("GET|backups|opened the list of backups, by a redirect from /backups|store") })).html, /held at 15 or less/);
  assert.match((await open("?ip=192.0.2.7", { docs, steps: door("GET|backups|opened the list of backups|store") })).html, /Verified, but went looking for/);
});
