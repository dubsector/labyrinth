// The page for one bot: what it asks for, what it shows, and what it refuses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bot, visitsOf, collectBot, collectEach, scoresFor } from "../src/bot.js";
import { known } from "../src/known.js";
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
  // A number that became part of this one still leads here.
  const old = await open("?campaign=2", { docs: { [KEYS.gangs]: { ...docs[KEYS.gangs], into: { 2: 4 } } }, people: [who("192.0.2.7"), who("198.51.100.7")] });
  assert.deepEqual([old.status, old.html.includes("Night owls")], [200, true]);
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
  // Nor are the backups that a page of ours lists: nobody can guess what they are called.
  const listed = ["/", "/db-2026-12-20.sql.gz", "/db-2026-12-21.sql.gz"].map((path, i) => step(at + i, { path, kind: "store", site: "backup.a.test", sent: `GET|backups|${i ? "asked for a backup" : "opened the list of backups"}|store` }));
  for (const steps of [listed, listed.slice(1), [two[0], ...listed]]) assert.match((await open("?ip=192.0.2.7", { docs, steps })).html, /held at 15 or less/);
  const guessed = ["/a.zip", "/b.zip"].map((path, i) => step(at + i, { path, kind: "store", site: "backup.a.test", sent: "GET|backups|asked for a backup that is not there|store" }));
  assert.match((await open("?ip=192.0.2.7", { docs, steps: guessed })).html, /Verified, but went looking for/);
});

// The database, as far as these pages ask it something, over a list of steps.
function recorded(steps, whoOf = {}) {
  return (query) => {
    const ips = [...query.matchAll(/index1 IN \(([^)]*)\)/g)][0][1].split(", ").map((ip) => ip.slice(1, -1));
    const most = Number(/LIMIT (\d+)(?! *\d)(?!.*LIMIT)/.exec(query)[1]);
    const mine = steps.filter((s) => ips.includes(s.ip)).sort((a, b) => b.t - a.t);
    const by = (keyOf, rowOf) => [...Map.groupBy(mine, keyOf).values()].map((rows) => ({ ...rowOf(rows), n: rows.length, ms: rows.reduce((sum, r) => sum + r.ms, 0), last: rows[0].t }));
    if (/AS ua/.test(query)) return by((s) => s.ip, ([s]) => who(s.ip, whoOf[s.ip])).slice(0, most);
    if (/blob20 AS sent/.test(query)) return mine.slice(0, most);
    if (/GROUP BY (ip, )?path, kind/.test(query)) return by((s) => `${s.ip} ${s.path} ${s.kind}`, ([s]) => ({ ip: s.ip, path: s.path, kind: s.kind, stayed: 1, longest: s.ms })).slice(0, most);
    return by((s) => (/GROUP BY ip/.test(query) ? s.ip : ""), ([s]) => ({ ip: s.ip })).slice(0, most);
  };
}

test("Known bots shows the score of the bot's own page, and says what lifted the cap", async () => {
  const now = Math.floor(Date.now() / 1000) - 600;
  const real = ["real", 1, "list", "x"];
  const docs = {
    [KEYS.known]: { v: 2, bots: [
      { name: "Examplebot crawler", role: "crawler", ips: { "192.0.2.7": real, "192.0.2.8": real, "192.0.2.9": real, "192.0.2.200": real } },
      { name: "Says it's Otherbot", given: "Otherbot", ips: { "192.0.2.10": ["fake", 1, "", "y"] } },
    ] },
    [KEYS.outside]: { v: 1, abuse: true },
    [KEYS.others]: { v: 1, ips: { "192.0.2.8": { abuse: { at: now, score: 100, reports: 90, people: 40, usage: "Data Center" } }, "192.0.2.10": { abuse: { at: now, score: 40, reports: 9, people: 4, usage: "Data Center" } } } },
  };
  const steps = [
    ...Array.from({ length: 400 }, (_, i) => step(now - i * 60, { path: `/p${i % 50}`, kind: "env" })),
    step(now, { ip: "192.0.2.8" }),
    step(now, { ip: "192.0.2.9", path: "/x", kind: "exploit", sent: "POST|exploit|break-in Example|exploit" }),
    step(now, { ip: "192.0.2.10" }), step(now - 90000, { ip: "192.0.2.10", path: "/wp-login.php", kind: "html" }),
  ];
  const answer = recorded(steps);
  const queries = [];
  const fetched = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    assert.equal(new URL(url).host, "api.cloudflare.com", "nobody else is asked");
    queries.push(init.body);
    return Response.json({ data: answer(init.body) });
  };
  try {
    const env = { CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_IGNORE_IPS: "192.0.2.200", LABYRINTH_KV: { get: async (key) => docs[key] || null } };
    const ask = async (what) => known(new Request(`https://lab.test/known?scores=${what}`), env, { session: { email: "o@example.com" }, base: "" });
    const { scores, next } = await (await ask("0")).json();
    assert.equal(queries.length, 4, "all of them in four questions");
    assert.equal(next, 0);
    assert.deepEqual(Object.keys(scores).sort(), ["192.0.2.10", "192.0.2.7", "192.0.2.8", "192.0.2.9"], "never the owner's own");
    for (const [ip, [score]] of Object.entries(scores)) {
      const url = new URL(`https://lab.test/bot?ip=${ip}&peek=1`);
      const html = await (await bot(new Request(url), env, { url, base: "", home: "/", pages: dashboardPages(""), session: { email: "o@example.com" }, token: "t" })).text();
      assert.equal(score, Number(/Score (\d+) of 100/.exec(html)[1]), ip);
    }
    assert.deepEqual([scores["192.0.2.8"], scores["192.0.2.9"][1], scores["192.0.2.10"][1]], [[15, ""], "tried a known attack", ""]);
    assert.ok(scores["192.0.2.9"][0] >= 70);
    for (const bad of ["", "-1", "x", "1.5"]) assert.equal((await ask(bad)).status, 404, bad);
    assert.deepEqual(await (await ask("9")).json(), { scores: {}, next: 0 });
    globalThis.fetch = async () => new Response("no", { status: 500 });
    assert.equal((await ask("0")).status, 502);
  } finally {
    globalThis.fetch = fetched;
  }
});

test("an answer that was cut short is asked for again", async () => {
  const ips = Array.from({ length: 40 }, (_, i) => `192.0.2.${i + 1}`);
  const steps = ips.flatMap((ip, k) => Array.from({ length: k ? 100 : 6500 }, (_, i) => step(T - i - (k ? 9000 : 0), { ip })));
  let asked = 0;
  const each = await collectEach(async (query) => (asked++, recorded(steps)(query)), { ips, dataset: "d" });
  assert.equal(each.size, 40);
  assert.deepEqual([...new Set([...each.values()].map((d) => d.steps.length))].sort((a, b) => a - b), [100, 300]);
  assert.equal(asked, 8, "once more, without the loud one");
  asked = 0;
  const many = ips.flatMap((ip) => Array.from({ length: 200 }, (_, i) => step(T - i, { ip })));
  const all = await collectEach(async (query) => (asked++, recorded(many)(query)), { ips, dataset: "d" });
  assert.deepEqual([...all.values()].map((d) => d.steps.length), ips.map(() => 200));
  assert.ok(asked <= 40, String(asked));
  assert.equal((await collectEach(() => assert.fail("asked"), { ips: ["x' OR 1"], dataset: "d" })).size, 0);
  assert.deepEqual(await scoresFor({ LABYRINTH_KV: { get: async () => null } }, []), {});
});
