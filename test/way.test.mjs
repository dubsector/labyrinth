// Through the maze: that the modules are the ones of the wizard and the traps, that
// everybody is counted once, and that nothing a bot sent reaches the page as markup.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ROOMS, WAY, addUp, aheadIn, companiesIn, drawWay, hostsSql, lastWords, noteWay, normalizeWay, partsOf, roomFor, roomsOn, verdictOf, way } from "../src/way.js";
import { placeName } from "../src/planted.js";
import { KEYS, LIST_SIZE, addressLists } from "../src/store.js";
import { PLACES } from "../src/places.js";
import { normalizeBoard } from "../src/trials.js";

const NOW = 1798232000;
const HOUR = 3600;
const [A, B, C, D] = ["203.0.113.1", "198.51.100.2", "192.0.2.3", "2001:db8::4"];
const row = (ip, room, hoursAgo, more = {}) => ({ ip, room, sent: "GET||", bot: "curl", first: NOW - hoursAgo * HOUR, last: NOW - hoursAgo * HOUR, ms: 1000, shown: 0, ...more });

test("every module is one of the company's, by the name the wizard gives it", () => {
  const wizard = readFileSync(new URL("../src/wizard.js", import.meta.url), "utf8");
  for (const [id, { name }] of Object.entries(ROOMS)) {
    assert.match(wizard, new RegExp(`\\["${id}", "${name}"`), `the wizard has no "${id}" called "${name}"`);
  }
  const kinds = Object.values(ROOMS).flatMap((r) => r.kinds);
  assert.equal(new Set(kinds).size, kinds.length, "a kind belongs to one module");
  const places = Object.values(ROOMS).flatMap((r) => r.places || []);
  assert.equal(new Set(places).size, places.length, "and so does a planted key");
  for (const place of places) assert.ok(placeName(place), `no planted key has the number ${place}`);
});

test("an answer belongs to one module, and one visitor of several kinds is one", () => {
  assert.deepEqual([["env", 0], ["login", 0], ["login", 1], ["exploit", 0], ["constructor", 0]].map(([kind, portal]) => roomFor(kind, portal)), ["files", "signin", "portal", "", ""]);
  const kinds = [{ kind: "env", portal: 0, v: 5, ms: 10 }, { kind: "sql", portal: 0, v: 4, ms: 5 }, { kind: "queue", portal: 0, v: 2, ms: 1 }, { kind: "exploit", portal: 0, v: 9, ms: 9 }];
  assert.deepEqual(partsOf(kinds, { files: 6, portal: 0 }), [{ room: "files", v: 6, ms: 15 }, { room: "line", v: 2, ms: 1 }]);
  assert.equal(hostsSql(["a.example", "b.example"]), "(blob9 = 'a.example' OR blob9 LIKE '%.a.example' OR blob9 = 'b.example' OR blob9 LIKE '%.b.example')");
});

test("only the made-up company counts, and only the modules it has", () => {
  const doc = { v: 1, sites: [{ host: "shop.example" }, { host: "company.example", daedalus: 1, names: [{ name: "old" }, { name: "mail", gone: 1 }] }] };
  const companies = companiesIn(doc);
  assert.deepEqual(companies.map((s) => s.host), ["company.example"]);
  const on = roomsOn(companies, { "company.example": { off: ["line"], on: ["shell"] } });
  assert.ok(on.files && on.old && on.shell && on.website);
  assert.ok(!on.line, "switched off");
  assert.ok(!on.mail && !on.docs && !on.vite, "no address for it");
  const asked = (story) => roomsOn([{ host: "company.example", names: [{ name: "portal" }, { name: "old" }] }], { "company.example": story });
  assert.ok(!asked({}).vite && !asked({ on: [] }).vite && !asked({}).shell, "nobody asked for it");
  assert.ok(asked({ on: ["vite"] }).vite && !asked({ on: ["vite"], off: ["portal"] }).vite);
});

test("went on and left here add up to the visitors, and a campaign is one of them", () => {
  const gangs = [{ id: 7, name: "The Test Crew", ips: [A, B] }];
  const rows = [row(A, "website", 50), row(A, "files", 40), row(B, "api", 30, { shown: 5 }), row(C, "files", 20), row(C, "code", 19), row(C, "api", 18, { sent: "GET|api|asked for a key, twice|x" })];
  const parts = [{ room: "website", v: 1, ms: 1000 }, { room: "files", v: 5, ms: 5000 }, { room: "api", v: 2, ms: 2000 }, { room: "code", v: 1, ms: 1000 }];
  const d = addUp({ parts, all: 6, shown: 2, back: 1, used: [{ ip: B, place: 5 }, { ip: A, place: 2 }, { ip: C, place: 0 }], rows, gangs, on: { files: true, line: true }, since: NOW - 60 * HOUR }, NOW);
  assert.equal(d.seen, 5, "two addresses of one campaign");
  assert.deepEqual(d.depth, [2, 1, 0]);
  assert.equal(d.used, 2, "a marked password counts too, for no module");
  const by = Object.fromEntries(d.parts.map((p) => [p.id, p]));
  assert.deepEqual([by.files.v, by.files.on], [5, 2]);
  assert.deepEqual([by.api.v, by.api.on, by.api.keys, by.files.keys], [2, 0, 1, 1]);
  assert.equal(by.line.v, 0, "one that nobody found is there too");
  assert.deepEqual(d.ways.map((w) => [w.way.join(">"), w.n, w.who]), [["files>code>api", 1, "curl"], ["files>api", 1, "The Test Crew"]]);
  assert.deepEqual(d.stops, [{ what: "API", n: 1 }, { what: "API: asked for a key", n: 1 }]);
  assert.deepEqual([d.deepest.n, d.deepest.ip], [3, C]);
  assert.equal(d.lost, 3000, "what came after the first module of each");
});

test("one that is still here has not given up", () => {
  const rows = [row(C, "files", 3), row(C, "api", 1)];
  assert.deepEqual(addUp({ rows, all: 1 }, NOW).stops, []);
});

test("what is ahead comes from the experiments, and only what won or is likely to", () => {
  const board = (entry) => normalizeBoard({ v: 1, places: { "old.wait": entry } });
  const [first, , third] = PLACES["old.wait"].choices.map((c) => c.say);
  assert.equal(aheadIn(board({ state: "won", lead: 2 }), "old"), third);
  assert.equal(aheadIn(board({ state: "running", lead: 2, sure: 0.93 }), "old"), `${third} (likely)`);
  assert.equal(aheadIn(board({ state: "won", lead: 0 }), "old"), first);
  for (const entry of [{ state: "running", lead: 2, sure: 0.89 }, { state: "running", lead: 2 }, { state: "ended", lead: 2, sure: 1 }, { state: "won", lead: 99 }, { state: "running", lead: 2, sure: 0.99, uneven: true }, null]) assert.equal(aheadIn(board(entry), "old"), "");
  for (const id of ["website", "constructor", ""]) assert.equal(aheadIn(board({ state: "won", lead: 2 }), id), "");
  assert.equal(aheadIn(null, "old"), "");
  const doc = { v: 1, at: NOW, since: NOW - 9, seen: 3, parts: [{ id: "old", v: 9, on: 2, ms: 5 }] };
  const html = drawWay(doc, { board: { v: 1, places: { "old.wait": { state: "won", lead: 2 } } } });
  assert.ok(html.includes("Ahead") && html.includes(third) && !/variant/i.test(html));
});

test("a module in a word", () => {
  const all = [{ id: "files", v: 100, on: 60, ms: 100 }, { id: "ask", v: 30, on: 5, ms: 900000 }, { id: "api", v: 40, on: 4, ms: 40 }, { id: "code", v: 40, on: 15, ms: 40 }, { id: "line", v: 4, on: 0, ms: 9e9 }, { id: "map", v: 0, on: 0, ms: 0 }];
  assert.deepEqual(all.map((p) => verdictOf(p, all)), ["Leads on", "Holds them longest", "Most leave here", "Works", "Too early to say", "Nobody has found it"]);
  assert.equal(verdictOf(all[4], all, { settled: true }), "Few arrive");
});

test("nothing a bot sent reaches the page as markup", () => {
  assert.equal(lastWords("api", "GET|api|<script>alert(1)</script>|x"), "API");
  assert.equal(lastWords("shell", "GET|shell|typed command 1 of 40: ls|x"), "Command line: first command");
  assert.equal(lastWords("shell", "GET|shell|typed command 9 of 40|x"), "Command line: after some commands");
  const bad = "<img src=x onerror=alert(1)>";
  const html = drawWay({ v: 1, at: NOW, since: NOW - 9, seen: 3, depth: [1, 1, 1], deepest: { n: 2, at: NOW, gang: 3, name: bad }, stops: [{ what: bad, n: 1 }], ways: [{ way: ["files", bad], n: 1, ms: 1, who: bad }], parts: [{ id: bad, v: 1 }, { id: "constructor", v: 1 }] }, { bot: "/bot" });
  assert.ok(!html.includes("<img"));
  assert.ok(!html.includes("constructor"));
  for (const doc of [null, 5, "x", [], { v: 2 }, { v: 1, parts: "x", ways: { length: 3 }, depth: null }]) assert.match(drawWay(doc), /Nothing yet/);
});

const envWith = (stored) => ({
  LABYRINTH_DATASET: "labyrinth", CF_ACCOUNT_ID: "a".repeat(32), LABYRINTH_AE_TOKEN: "t",
  LABYRINTH_KV: { get: async (key, how) => { const v = stored.get(key); return v === undefined ? null : how ? JSON.parse(v) : v; }, put: async (key, value) => void stored.set(key, value) },
});
test("without a made-up company nothing is asked, and a count that fails is left out", async () => {
  const real = globalThis.fetch;
  const log = console.log;
  let asked = 0;
  globalThis.fetch = async (url, { body }) => {
    asked++;
    assert.match(body, /blob9 = 'company\.example'/);
    // The database refuses what is nested too deep: "recursion limit exceeded".
    let [deep, most] = [0, 0];
    for (const c of body) most = Math.max(most, (deep += c === "(" ? 1 : c === ")" ? -1 : 0));
    assert.ok(most <= 4, body);
    if (/b - a >=/.test(body)) return new Response("no", { status: 422 });
    if (/AS sent/.test(body)) return Response.json({ data: [{ ...row(C, "", 20), kind: "env" }, { ...row(C, "", 18), kind: "rest" }] });
    if (/AS kinds/.test(body)) return Response.json({ data: [{ ip: C, kinds: 2 }, { ip: D, kinds: 1 }, { ip: "x' OR 1", kinds: 5 }] });
    if (/AS place/.test(body)) return Response.json({ data: [] });
    return Response.json({ data: [{ kind: "env", portal: 0, v: 2, ms: 9, first: NOW - 90000 }] });
  };
  console.log = () => {};
  try {
    assert.equal(await noteWay(envWith(new Map()), { now: NOW * 1000 }), "no company");
    assert.equal(asked, 0);
    const stored = new Map([[KEYS.sites, JSON.stringify({ v: 1, sites: [{ host: "company.example", daedalus: 1 }] })]]);
    await noteWay(envWith(stored), { now: NOW * 1000 });
    assert.ok(asked <= 12, `${asked} questions`);
    const doc = JSON.parse(stored.get(KEYS.way));
    assert.deepEqual([doc.seen, doc.back, doc.depth[0]], [2, null, 1]);
    assert.ok(!drawWay(doc).includes("Came back another day"));
    assert.equal(normalizeWay(doc).seen, 2);
    const response = await way(null, envWith(stored), { session: { email: "a@example.com", role: "viewer" }, base: "", token: "t" });
    assert.equal(response.status, 200);
    assert.match(await response.text(), /aria-current="page">Maze</);
  } finally {
    globalThis.fetch = real;
    console.log = log;
  }
});
test("who was sent on by a redirect, and who came by it, is one line, and only where names do that", async () => {
  const real = globalThis.fetch;
  const log = console.log;
  const asked = [];
  globalThis.fetch = async (url, { body }) => {
    if (/AS leaving/.test(body)) asked.push(body);
    return Response.json({ data: /AS leaving/.test(body) ? [{ leaving: "1", v: "40" }, { leaving: "0", v: "26" }] : [{ kind: "env", portal: 0, v: 90, ms: 9, first: NOW - 90000 }] });
  };
  console.log = () => {};
  try {
    for (const on of [[], ["onward"]]) {
      const stored = new Map([[KEYS.sites, JSON.stringify({ v: 1, sites: [{ host: "company.example", daedalus: 1 }] })], ["labyrinth/company/company.example", JSON.stringify({ story: { on } })]]);
      await noteWay(envWith(stored), { now: NOW * 1000 });
      const doc = JSON.parse(stored.get(KEYS.way));
      assert.deepEqual([asked.length, doc.onward], on.length ? [1, { sent: 40, came: 26 }] : [0, undefined]);
      assert.equal(drawWay(doc).includes("Followed a redirect, of 40 addresses sent on"), on.length > 0);
    }
    assert.match(asked[0], /blob2 = 'onward' OR blob20 LIKE '%by a redirect from \/%'/);
  } finally {
    globalThis.fetch = real;
    console.log = log;
  }
});
// The database refuses a query of more than 10,000 characters.
test("many visitors are asked for in several queries, none too long, and the latest rows of all are kept", async () => {
  const real = globalThis.fetch;
  const log = console.log;
  const many = Array.from({ length: WAY.visitors }, (_, i) => `2001:db8:${(4096 + i).toString(16)}:aaaa:bbbb:cccc:dddd:eeee`);
  const lists = [];
  globalThis.fetch = async (url, { body }) => {
    if (body.length > 10000) return new Response("SQL was excessively long", { status: 422 });
    if (/AS sent/.test(body)) {
      const ips = [...body.matchAll(/'(2001:[0-9a-f:]+)'/g)].map((m) => m[1]);
      lists.push(ips);
      return Response.json({ data: ips.flatMap((ip) => ["env", "rest"].map((kind) => ({ ip, kind, sent: "", bot: "", first: NOW - 90, last: NOW - 60 + many.indexOf(ip) / 10, ms: 1, shown: 0 }))) });
    }
    if (/AS kinds/.test(body)) return Response.json({ data: many.map((ip) => ({ ip, kinds: 2 })) });
    return Response.json({ data: [] });
  };
  console.log = () => {};
  try {
    const stored = new Map([[KEYS.sites, JSON.stringify({ v: 1, sites: [{ host: "company.example", daedalus: 1 }] })]]);
    const said = await noteWay(envWith(stored), { now: NOW * 1000 });
    assert.ok(lists.length > 1);
    assert.deepEqual(lists.flat().sort(), [...many].sort());
    assert.equal(said, `${WAY.visitors} visitors, ${WAY.visitors} went on to a second module, from ${2 * WAY.visitors} rows`);
  } finally {
    globalThis.fetch = real;
    console.log = log;
  }
});
test("lists of addresses fit, hold each one once, and none makes no list", () => {
  const ips = Array.from({ length: 2000 }, (_, i) => `10.0.${i >> 8}.${i & 255}`);
  const lists = addressLists(ips);
  assert.ok(lists.every((list) => list.length <= LIST_SIZE));
  assert.deepEqual(lists.join(", ").split(", "), ips.map((ip) => `'${ip}'`));
  assert.deepEqual(addressLists([]), []);
});
test("it looks at two weeks", () => assert.equal(WAY.days, 14));
