// Campaigns: who is put together and who is not, that one stays the same one,
// and that the page shows nothing a scanner sent as anything but text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { gangBy, whoFits, gotTo, nowOf, trendOf, findGangs, findTools, reasonFor, mergeGangs, normalizeGangs, noteGangs, gangs, drawGangs, nickname, gangName, nameTesters, testersIn, GANG_LIMITS } from "../src/gangs.js";
import { namesSince } from "../src/together.js";
import { emptyRules } from "../src/rules.js";
import { KEYS } from "../src/store.js";

const NOW = 1798232000;
const net = (ip, more = {}) => ({ ip, tool: "", ua: "x/1", asn: "64500", org: "Example", sig: "aaaa", stack: "bbbb", names: "accept,user-agent", http: "HTTP/1.1", n: 3, ms: 9000, first: NOW - 7200, last: NOW - 60, ...more });
// One that shares neither a program nor a time with anybody.
let n = 0;
const alone = (ip, more = {}) => net(ip, { ua: `alone/${++n}`, first: NOW - 9000 * n - 9000, last: NOW - 9000 * n, ...more });
const asked = (ip, list, at = 0) => list.map((path, i) => ({ ip, path, kind: "env", n: 1, first: NOW - 7200 + at + i }));
const LIST = ["/.env", "/a.sql", "/b.sql", "/.git/config"];
const [A, B, C, D] = ["203.0.113.1", "198.51.100.2", "192.0.2.3", "192.0.2.4"];
const short = (found) => found.map((g) => [g.ips.slice().sort(), g.why, g.level]);
// Others asking for other things, so that a path can be common or rare.
const crowd = (paths, size = 60) => {
  const ips = Array.from({ length: size }, (_, i) => `10.${i}.0.1`);
  return { nets: ips.map((ip) => alone(ip)), paths: ips.flatMap((ip, i) => [...asked(ip, paths), { ip, path: `/only-${i}`, n: 1, first: NOW - 7000 }]) };
};

test("a marker used by somebody else is proof", () => {
  const nets = [alone(A), alone(B), alone(D)];
  const issued = [{ ip: A, token: "t1" }, { ip: D, token: "t2" }];
  assert.deepEqual(short(findGangs({ nets, used: [{ ip: B, token: "t1" }], issued })), [[[B, A], ["marker"], "confirmed"]]);
  assert.deepEqual(findGangs({ nets, used: [{ ip: A, token: "t1" }], issued }), [], "its own is no sign");
  assert.deepEqual(findGangs({ nets, used: [], issued: [...issued, { ip: B, token: "t1" }] }), [], "nor is being shown one");
  assert.deepEqual(findGangs({ nets: [alone(C), alone(D)], used: [{ ip: C, token: "t2" }], issued }), [], "nor on one network");
});

test("nearly the same list ties two together, whatever they call themselves", () => {
  const nets = [alone(A), alone(B)];
  const back = [...LIST].reverse();
  assert.ok(findGangs({ nets, paths: [...asked(A, LIST), ...asked(B, back)] })[0].why.includes("list"));
  assert.ok(findGangs({ nets, paths: [...asked(A, LIST), ...asked(B, LIST)] })[0].why.includes("order"));
  assert.deepEqual(findGangs({ nets, paths: [...asked(A, LIST.slice(1)), ...asked(B, LIST.slice(1).reverse())] }), [], "too short to mean anything");
  const world = crowd([]);
  const other = ["/1", "/2", "/3", "/4", "/5", "/6"];
  assert.deepEqual(findGangs({ nets: [...world.nets, ...nets], paths: [...world.paths, ...asked(A, [...other, "/.env"]), ...asked(B, [...LIST, "/x", "/y"])] }), [], "one path in common is not a list");
});

test("what everybody asks for counts for little, what hardly anybody does for much", () => {
  const world = crowd(["/.env", "/a.sql"]);
  const nets = [...world.nets, net(A), net(B)];
  const common = [...world.paths, ...asked(A, ["/.env", "/a.sql", "/q1", "/q2"]), ...asked(B, ["/a.sql", "/.env", "/r1", "/r2"])];
  assert.deepEqual(findGangs({ nets, paths: common }), []);
  const rare = [...world.paths, ...asked(A, ["/.env", "/q1", "/q2", "/q3", "/q4"]), ...asked(B, ["/q2", "/q1", "/r1", "/r2", "/r3"])];
  const [found] = findGangs({ nets, paths: rare });
  assert.deepEqual([found.why, found.level], [["rare", "wave", "tool"], "possible"]);
  assert.deepEqual(findGangs({ nets: [...world.nets, alone(A), alone(B)], paths: rare }), [], "never by itself");
  assert.deepEqual(findGangs({ nets: [...world.nets, net(A), net(B)], paths: world.paths }), [], "nor are the same minutes and program");
});

test("one weak tie does not chain strangers together", () => {
  // A and B are alike, C and D's neighbour are alike, and only B and C touch.
  const E = "10.200.0.9";
  const nets = [alone(A), alone(B), alone(C), alone(E)];
  const one = ["/a1", "/a2", "/a3", "/a4", "/a5", "/a6"];
  const two = ["/c1", "/c2", "/c3", "/c4", "/c5", "/c6"];
  const paths = [...asked(A, one), ...asked(B, [...one, "/m"]), ...asked(C, [...two, "/m"]), ...asked(E, two)];
  const issued = [{ ip: B, token: "t" }];
  const groups = findGangs({ nets, paths, issued, used: [{ ip: C, token: "t" }] }).map((g) => g.ips.length).sort();
  assert.ok(!groups.includes(4), String(groups));
});

test("one list shared out over a provider is one campaign", () => {
  const at = (i, more) => net(`10.${i}.0.1`, { first: NOW - 7200 + i, last: NOW - 7100 + i, ...more });
  const nets = Array.from({ length: 5 }, (_, i) => at(i));
  const paths = nets.flatMap((r, i) => asked(r.ip, [`/part-${i}`]));
  assert.deepEqual(findGangs({ nets, paths }).map((g) => [g.ips.length, g.why, g.level, g.same]), [[5, ["spread", "wave", "tool"], "likely", 5]]);
  assert.deepEqual(findGangs({ nets, paths: nets.flatMap((r) => asked(r.ip, ["/.env"])) }), [], "all asking for the same one is not that");
  assert.deepEqual(findGangs({ nets: nets.map((r, i) => ({ ...r, asn: String(64500 + i) })), paths }), [], "nor from different providers");
  assert.deepEqual(findGangs({ nets: nets.map((r, i) => ({ ...r, first: r.first - 4000 * i, last: r.last - 4000 * i })), paths }), [], "nor hours apart");
});

test("the same program alone is listed apart", () => {
  const nets = [A, B, C].map((ip, i) => net(ip, { first: NOW - 90000 * (i + 1), last: NOW - 90000 * (i + 1) }));
  const paths = nets.flatMap((r, i) => asked(r.ip, [`/t-${i}`]));
  assert.deepEqual(findGangs({ nets, paths }), []);
  assert.deepEqual(findTools({ nets, paths }).map((t) => [t.ua, t.addresses, t.networks, t.probes, t.ms]), [["x/1", 3, 3, 9, 27000]]);
  assert.deepEqual(findTools({ nets, paths }, new Set([A])), []);
  // One address with many user agents has no program to go by.
  assert.deepEqual(findTools({ nets: [...nets, net(A, { ua: "y/2" })], paths }), []);
});

test("thousands of rows are compared in time", () => {
  const nets = Array.from({ length: 400 }, (_, i) => net(`10.${i % 250}.${i >> 8}.1`, { first: NOW - i * 60, last: NOW - i * 50 }));
  const paths = nets.flatMap((r, i) => asked(r.ip, Array.from({ length: 7 }, (_, k) => `/p${(i * 7 + k * k) % 90}`)));
  const start = performance.now();
  findGangs({ nets, paths });
  assert.ok(performance.now() - start < 1500);
});

test("the reason is one line", () => {
  const say = (why, more = {}) => reasonFor({ why, same: 16, within: 120, ...more });
  assert.equal(say(["list", "order", "wave"]), "The same 16 paths, same order, within 2 minutes");
  assert.equal(say(["spread", "wave", "tool"], { within: 20 }), "One list of 16 paths shared out between them, within the same minute, same program");
  assert.match(say(["marker", "list"]), /^Proof: /);
  assert.equal(say(["paths"]), "The same list of paths, same program");
});

test("a gang keeps its number and name, and two that are one become the older", () => {
  const rows = (nets) => ({ nets, paths: [], used: [] });
  let doc = mergeGangs(null, [{ ips: [A, B], why: ["list"], level: "possible" }, { ips: [C, "10.1.1.1"], why: ["spread"], level: "likely" }], rows([net(A), net(B), net(C)]), emptyRules(), NOW);
  assert.deepEqual(doc.gangs.map((g) => g.id).sort(), [1, 2]);
  const first = doc.gangs.find((g) => g.id === 1);
  assert.deepEqual([first.probes, first.ms, first.first], [6, 18000, NOW - 7200]);
  doc.gangs.find((g) => g.id === 2).name = "Night shift";
  doc = mergeGangs(doc, [{ ips: [B, C], why: ["marker"], level: "confirmed" }], rows([net(B), net(C)]), emptyRules(), NOW + 60);
  assert.deepEqual(doc.gangs.map((g) => [g.id, g.name, g.why, g.level, Object.keys(g.members).length]), [[1, "Night shift", ["marker"], "confirmed", 4]]);
  assert.equal(doc.next, 3);
  // The other number leads to it, also when that one is taken in later.
  assert.deepEqual([doc.into, gangBy(doc, 2).id, gangBy(doc, 1).id, gangBy(doc, 9), gangBy(normalizeGangs(null), 0)], [{ 2: 1 }, 1, 1, null, null]);
  const chain = { v: 1, next: 5, into: { 1: 3 }, gangs: [{ id: 3, last: NOW, why: ["list"], level: "likely", members: { [A]: NOW, [B]: NOW } }, { id: 4, last: NOW, why: ["list"], level: "likely", members: { [C]: NOW, [D]: NOW, "10.1.1.1": NOW } }] };
  const later = mergeGangs(chain, [{ ips: [A, B, C, D, "10.1.1.1"], why: ["list"], level: "likely" }], rows([net(A), net(B), net(C), net(D), net("10.1.1.1")]), emptyRules(), NOW);
  assert.deepEqual([later.gangs.map((g) => g.id), later.into], [[4], { 1: 4, 3: 4 }]);
  assert.deepEqual(normalizeGangs({ ...later, into: { x: 4, 4: 4, 7: 9, 3: 4, __proto__: null } }).into, { 3: 4 });
  // One whose people scattered is part of none.
  const apart = mergeGangs(chain, [{ ips: [A, C], why: ["list"], level: "likely" }, { ips: [B, D], why: ["list"], level: "likely" }], rows([net(A), net(B), net(C), net(D)]), emptyRules(), NOW);
  assert.deepEqual(apart.gangs.map((g) => g.id).sort(), [3, 4]);
  assert.deepEqual(mergeGangs(doc, [], rows([]), emptyRules(), NOW + 100 * 86400).into, {});
  // Nobody is kept longer than the probes themselves.
  assert.deepEqual(mergeGangs(doc, [], rows([]), emptyRules(), NOW + 100 * 86400).gangs, []);
  for (const bad of [null, 7, "x", { gangs: 5 }, { gangs: [null, { id: -1 }, { id: 2, members: { "<b>": 5 }, why: ["x"] }] }]) assert.ok(Array.isArray(normalizeGangs(bad).gangs));
});

test("what the old rules found goes on only if it is found again, or was named", () => {
  const was = { v: 1, next: 4, gangs: [{ id: 1, last: NOW, why: ["paths"], members: { [A]: NOW, [B]: NOW } }, { id: 2, last: NOW, why: ["hours"], members: { [C]: NOW, "10.1.1.1": NOW } }, { id: 3, name: "Kept", last: NOW, why: ["paths"], members: { "10.2.1.1": NOW, "10.3.1.1": NOW } }] };
  const nets = [net(A), net(B)];
  const doc = mergeGangs(was, [{ ips: [A, B], why: ["list", "wave"], level: "likely", same: 4, within: 3 }], { nets, paths: [], used: [] }, emptyRules(), NOW);
  assert.deepEqual(doc.gangs.map((g) => [g.id, g.name, g.level]).sort(), [[1, "", "likely"], [3, "Kept", "likely"]]);
  // And one that left for good is taken off, once it is seen elsewhere.
  const next = mergeGangs(doc, [{ ips: [A, D], why: ["list"], level: "possible" }], { nets: [...nets, net(D)], paths: [], used: [] }, emptyRules(), NOW);
  assert.deepEqual(Object.keys(next.gangs.find((g) => g.id === 1).members).sort(), [D, A].sort());
});

test("a service that says who it is is never a gang", () => {
  const leak = "Mozilla/5.0 (l9scan/2.0; +https://leakix.net)";
  const nets = [net(A, { ua: leak }), net(B, { ua: leak }), net(C, { ua: "Mozilla/5.0 (compatible; +https://probe.example)" })];
  const paths = [...asked(A, LIST), ...asked(B, LIST), ...asked(C, LIST)];
  assert.deepEqual(findGangs({ nets, paths }), []);
  // One that was taken for a gang before is let go of.
  const was = { v: 1, next: 3, gangs: [{ id: 1, last: NOW, members: { [A]: NOW, [B]: NOW } }, { id: 2, name: "Real", last: NOW, members: { [D]: NOW, "10.1.1.1": NOW } }] };
  const doc = mergeGangs(was, [], { nets, paths, used: [] }, emptyRules(), NOW);
  assert.deepEqual(doc.gangs.map((g) => g.name), ["Real"]);
  assert.equal(findGangs({ nets: [net(A, { ua: "nuclei" }), net(B, { ua: "nuclei" })], paths: [...asked(A, LIST), ...asked(B, LIST)] }).length, 1, "a program anybody can run still counts");
});

test("every gang has a nickname of its own until it is given a name", () => {
  const names = Array.from({ length: 600 }, (_, i) => nickname(i + 1));
  assert.equal(new Set(names).size, 600);
  assert.ok(names.every((name) => /^The [A-Z][A-Za-z-]+ [A-Z][A-Za-z ]+$/.test(name) && name.length <= GANG_LIMITS.name));
  assert.equal(gangName({ id: 1, name: "" }), names[0]);
  assert.equal(gangName({ id: 1, name: "Mine" }), "Mine");
});

test("a campaign that is not among the newest visitors keeps its count", async () => {
  // One visitor who looks different each time fills every row there is; the campaign came the day before.
  const LOUD = "192.0.2.200";
  const E = "192.0.2.77";
  const probes = [
    ...[A, B].flatMap((ip) => LIST.map((path, i) => ({ ip, path, sig: "aaaa", t: NOW - 90000 + i, ms: 5000 }))),
    ...Array.from({ length: GANG_LIMITS.rows + 50 }, (_, i) => ({ ip: LOUD, path: "/x", sig: `s${i}`, t: NOW - 3000 + i, ms: 1 })),
    { ip: E, path: "/y", sig: "bbbb", t: NOW - 10, ms: 1 },
  ];
  const group = (rows, key) => [...rows.reduce((m, r) => m.set(key(r), [...(m.get(key(r)) || []), r]), new Map()).values()];
  const summed = (g) => ({ ip: g[0].ip, n: g.length, ms: g.reduce((s, r) => s + r.ms, 0), day: g.filter((r) => r.t > NOW - 86400).length, both: g.filter((r) => r.t > NOW - 172800).length, first: Math.min(...g.map((r) => r.t)), last: Math.max(...g.map((r) => r.t)) });
  const answer = (body) => {
    const lists = [...body.matchAll(/index1 (NOT )?IN \(([^)]*)\)/g)].map(([, not, ips]) => ({ not: Boolean(not), ips: new Set(ips.split(", ").map((ip) => ip.slice(1, -1))) }));
    const rows = probes.filter((r) => lists.every((l) => l.ips.has(r.ip) !== l.not));
    const most = Number(/LIMIT (\d+)/.exec(body)[1]);
    if (/ AS prints/.test(body)) return group(rows, (r) => r.ip).map((g) => ({ ip: g[0].ip, prints: new Set(g.map((r) => r.sig)).size }));
    if (/ AS vals/.test(body)) return group(rows, (r) => r.ip + r.sig).map((g) => ({ ...net(g[0].ip, { sig: g[0].sig }), ...summed(g) })).sort((a, b) => b.last - a.last).slice(0, most);
    if (/ AS planted/.test(body)) return group(rows, (r) => r.ip + r.path).map((g) => ({ ...summed(g), path: g[0].path, kind: "env" }));
    if (/^SELECT index1 AS ip, sum\(_sample_interval\) AS n, sum\(double2/.test(body)) return group(rows, (r) => r.ip).map(summed);
    return [];
  };
  const store = new Map();
  const env = { CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_KV: { get: async (k, o) => (store.has(k) ? (o ? JSON.parse(store.get(k)) : store.get(k)) : null), put: async (k, v) => void store.set(k, v) } };
  const old = { id: 3, name: "", first: NOW - 86400 * 5, last: NOW - 86400 * 4, probes: 0, ms: 0, level: "likely", why: ["list"], members: { [C]: NOW - 86400 * 4, "10.77.0.1": NOW - 86400 * 4 } };
  store.set(KEYS.gangs, JSON.stringify({ v: 1, next: 4, at: NOW - 9000, gangs: [old] }));
  probes.push({ ip: C, path: "/z", sig: "cccc", t: NOW - 86400 * 4, ms: 700 });
  const real = globalThis.fetch;
  try {
    globalThis.fetch = async (url, { body }) => Response.json({ data: answer(body) });
    assert.match(await noteGangs(env, { now: NOW * 1000 }), /^2 known, 1 seen .* \(1 loud\)/);
    const doc = normalizeGangs(JSON.parse(store.get(KEYS.gangs)));
    assert.deepEqual(doc.gangs.map((g) => [Object.keys(g.members).sort(), g.probes, g.ms, g.day, g.eve]), [[[A, B].sort(), 8, 40000, 0, 8], [[C, "10.77.0.1"].sort(), 1, 700, 0, 0]]);
    assert.equal(doc.counted, true);
    // Were the count to come back empty, the last one stays.
    globalThis.fetch = async (url, { body }) => Response.json({ data: / AS (vals|n, sum)/.test(body) ? [] : answer(body) });
    await noteGangs(env, { now: NOW * 1000 });
    const again = normalizeGangs(JSON.parse(store.get(KEYS.gangs)));
    assert.deepEqual([again.gangs.map((g) => g.probes), again.counted], [[8, 1], undefined]);
  } finally {
    globalThis.fetch = real;
  }
});

test("the run reads, stores and says what it did; the page names a gang", async () => {
  const store = new Map();
  const env = { CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_KV: { get: async (k, o) => (store.has(k) ? (o && o.type === "json" ? JSON.parse(store.get(k)) : store.get(k)) : null), put: async (k, v) => void store.set(k, v) } };
  const real = globalThis.fetch;
  const evil = '"><img src=x>';
  let quiet = true;
  globalThis.fetch = async (url, { body }) => Response.json({ data: quiet ? [] : / AS path/.test(body) ? [...asked(A, [...LIST, evil]), ...asked(B, [...LIST, evil])] : / AS tool/.test(body) ? [net(A, { ua: evil, org: evil }), net(B)] : [] });
  try {
    assert.equal(await noteGangs(env, { now: NOW * 1000 }), "none yet");
    assert.equal(store.size, 0);
    quiet = false;
    assert.match(await noteGangs(env, { now: NOW * 1000 }), /^1 known, 1 seen/);
  } finally {
    globalThis.fetch = real;
  }
  const show = (form) => gangs(new Request("https://lab.test/campaigns"), env, { base: "", session: { email: "o@s.test", exp: 9e9 }, token: "tok", url: new URL("https://lab.test/campaigns"), form: form && new URLSearchParams(form) });
  const html = await (await show()).text();
  assert.ok(html.includes(A) && /The same 5 paths/.test(html) && html.includes("Likely") && !html.includes("<img"));
  assert.equal((await show({ id: "1", name: ' <b>x</b>"' + "y".repeat(90) })).status, 303);
  assert.equal(JSON.parse(store.get(KEYS.gangs)).gangs[0].name.length, GANG_LIMITS.name);
  assert.ok(!(await (await show()).text()).includes("<b>x"));
  assert.equal((await show({ id: "99", name: "z" })).status, 400);
  assert.match(await (await show()).text(), /<label>New name <input name="name"/);
  // Its own nickname is no name, and naming one leaves an old one an old one.
  const doc = JSON.parse(store.get(KEYS.gangs));
  doc.gangs.push({ id: 7, last: NOW, why: ["paths"], members: { "10.8.1.1": NOW, "10.9.1.1": NOW } });
  store.set(KEYS.gangs, JSON.stringify(doc));
  assert.equal((await show({ id: "1", name: nickname(1) })).status, 303);
  const [one, old] = JSON.parse(store.get(KEYS.gangs)).gangs;
  assert.deepEqual([one.name, one.level, old.id, old.level], ["", "likely", 7, undefined]);
  assert.equal((await show({ id: "7", name: "Mine" })).status, 303);
  assert.equal(JSON.parse(store.get(KEYS.gangs)).gangs[1].name, "Mine");
  assert.match(drawGangs(null, { here: "/gangs", token: "t" }), /No campaigns yet/);
});

test("the page says who is active, how far they got, and which kit they run", async () => {
  const kits = { next: 3, list: [
    { id: 1, key: "a", tool: "", like: "a Go program", core: ["/.env", "/.env.bak"], members: { "10.1.1.1": NOW, "10.4.1.1": NOW }, days: 3, first: NOW - 9 * 86400, last: NOW },
    { id: 2, key: "b", tool: "", like: "", core: ["/.git/config"], members: { "10.5.1.1": NOW, "10.6.1.1": NOW }, days: 2, first: NOW - 9 * 86400, last: NOW },
  ] };
  const members = { "10.1.1.1": NOW - 7200, "10.2.1.1": NOW - 7200 };
  const doc = { gangs: [
    { id: 1, first: NOW - 20 * 86400, last: NOW - 7200, why: ["list"], level: "likely", paths: ["/.env"], members, got: "key", sent: true, day: 84, eve: 46, came: { "10.1.1.1": NOW - 20 * 86400, "10.2.1.1": NOW - 86400 } },
    { id: 2, first: NOW - 9 * 86400, last: NOW - 3 * 86400 - 60, why: ["list"], level: "likely", paths: [], members: { "10.7.1.1": NOW, "10.8.1.1": NOW } },
  ], kits };
  const draw = (one, more = {}) => drawGangs(one, { here: "/gangs", token: "t", bot: "/bot", now: NOW, ...more });
  const html = draw(doc, { may: { payloads: true, feed: true } });
  assert.match(html, />1 of 2</);
  assert.match(html, /Active now<\/td>/);
  assert.match(html, /Quiet for 3 days<\/td>/);
  assert.match(html, /Used a planted key/);
  assert.match(html, /84 up from 46/);
  assert.match(html, /1 of 2 were not seen before this week/);
  assert.match(html, /<a href="#kit-1">Kit 1, looks like a Go program<\/a>/);
  assert.match(html, /<details id="kit-1">[\s\S]*?<td class="wide">The /);
  assert.match(html, /<details id="kit-2">[\s\S]*?None, only strangers/);
  assert.match(html, /payloads\?campaign=1"/);
  assert.match(html, /feed\?what=block&amp;campaign=2"/);
  // Not for one who may not open those pages, and no kits: no card for them.
  assert.ok(!/payloads\?campaign|what=block/.test(draw(doc)));
  assert.ok(!/<h2>Kits<\/h2>[\s\S]*id="kits"/.test(draw({ ...doc, kits: null })));
  // One undone on the Learning page is no kit.
  assert.ok(!draw(doc, { rules: { ...emptyRules(), dismissed: ["kit:1"] } }).includes("kit-1"));
  // From before those were stored: empty cells, nothing made up.
  const old = draw({ gangs: [{ id: 3, first: NOW - 9 * 86400, last: NOW, why: ["list"], level: "likely", members }] });
  assert.ok(!/undefined|NaN|New addresses/.test(old));
  assert.equal(nowOf({ last: NOW - 30 * 86400 }, NOW), "Gone quiet");
  assert.deepEqual([[10, 10], [100, 95], [3, 9], [0, 0]].map(([day, eve]) => trendOf({ day, eve, first: 1, last: NOW })), ["about the same", "about the same", "down from 9", ""]);
});

test("how far a campaign got is the furthest of all it did", () => {
  const row = (more) => ({ path: "/.env", kind: "env", ...more });
  assert.equal(gotTo([row()], []), "asked");
  assert.equal(gotTo([row({ stayed: 1 })], []), "read");
  assert.equal(gotTo([row({ stayed: 1 })], [{ lure: 12 }]), "folder");
  assert.equal(gotTo([1, 2, 3, 4, 5].map((n) => row({ path: "/api/" + n, kind: "rest" })), [{ lure: 12 }]), "took");
  assert.equal(gotTo([row({ kind: "exploit" })], []), "tried");
  assert.equal(gotTo([row({ planted: 7 })], []), "key");
  assert.equal(gotTo([row({ login: 1 })], [{ lure: 20 }]), "key");
  assert.equal(gotTo([row({ signed: 1 }), row({ planted: 7 })], []), "signed");
  assert.equal(gotTo([row({ signed: 1 }), row({ typed: 1 })], []), "typed");
  // What the run stores of it.
  const net = (ip, more) => ({ ip, n: 5, ms: 10, first: NOW - 100, last: NOW, tool: "", ua: "x", ...more });
  const found = [{ ips: ["10.1.1.1", "10.2.1.1"], why: ["list"], level: "likely" }];
  const [g] = mergeGangs(null, found, { nets: [net("10.1.1.1", { day: 4, both: 6 }), net("10.2.1.1", { day: 1, both: 1 })], paths: [{ ip: "10.1.1.1", n: 1, ...row({ typed: 1, payload: 3 }) }], used: [] }, emptyRules(), NOW).gangs;
  assert.deepEqual([g.got, g.sent, g.day, g.eve, g.came], ["typed", true, 5, 2, { "10.1.1.1": NOW - 100, "10.2.1.1": NOW - 100 }]);
  assert.deepEqual(normalizeGangs(JSON.parse(JSON.stringify({ gangs: [g] }))).gangs[0].came, g.came);
});

// Everybody asks for the first three, and nobody but A and B for the rare one.
const COMMON = ["/.env", "/.git/config", "/config.json"];
const step = (ip, list, at, site = "shop.test", gap = 20) => list.map((path, i) => ({ ip, site, path, at: at + i * gap }));
let common = null;
const rush = (more = {}) => {
  const world = (common ||= crowd(COMMON));
  const { asn = ["1", "1"], lists = [COMMON, COMMON], times = [[0], [30]], sites = ["shop.test"], ...rest } = more;
  const nets = [A, B].map((ip, i) => alone(ip, { asn: asn[i], first: NOW - 90000 - i * 50000, last: NOW - 80000 - i * 5000 }));
  const rows = [A, B].flatMap((ip, i) => times[i].flatMap((at, k) => step(ip, lists[i], NOW - 90000 + at, sites[k] || sites[0], 20 + i * 9)));
  return { nets: [...world.nets.map((r) => ({ ...r, asn: "9" })), ...nets], paths: [...world.paths, ...rows.map((r) => ({ ip: r.ip, path: r.path, n: 1, first: r.at }))], steps: rows, ...rest };
};
const both = (found) => short(found).filter(([ips]) => ips.includes(A) && ips.includes(B));

test("the same things in the same minutes need one thing more", () => {
  const [one] = both(findGangs(rush()));
  assert.deepEqual([one[1].slice(0, 2), one[2]], [["together", "provider"], "possible"]);
  assert.deepEqual(both(findGangs(rush({ asn: ["1", "2"] }))), [], "what everybody asks for, from two providers");
  assert.deepEqual(both(findGangs(rush({ times: [[0], [300]] }))), [], "minutes apart");
  assert.deepEqual(both(findGangs(rush({ lists: [COMMON, COMMON.slice(0, 2)] }))), [], "two paths are too few");
  assert.deepEqual(both(findGangs(rush({ lists: [[...COMMON, "/a1", "/a2", "/a3"], [...COMMON, "/b1", "/b2", "/b3"]] }))), [], "and so is half a list");
  const rare = [...COMMON.slice(0, 2), "/odd-one"];
  assert.equal(both(findGangs(rush({ asn: ["1", "2"], lists: [rare, rare] })))[0][2], "likely");
});

test("being together a second time, or in step, is a sign by itself", () => {
  const asn = ["1", "2"];
  for (const more of [{ times: [[0, 7300], [30, 7330]] }, { times: [[0, 7300], [30, 7330]], sites: ["shop.test", "blog.test"] }]) {
    const ties = [];
    const found = findGangs({ ...rush({ asn, ...more }), ties });
    assert.equal(both(found)[0][2], "likely");
    assert.equal(ties[0].times, 2);
    assert.match(reasonFor(found.find((g) => g.ips.includes(A))), /^3 of the same paths, typically \d+ seconds apart, seen together twice/);
  }
  const inStep = rush({ asn });
  inStep.steps = [...step(A, COMMON, NOW - 90000), ...step(B, COMMON, NOW - 89950)];
  assert.equal(both(findGangs(inStep))[0][2], "likely");
  // Everything at once is always in step.
  inStep.steps = [...step(A, COMMON, NOW - 90000, "shop.test", 1), ...step(B, COMMON, NOW - 89950, "shop.test", 1)];
  assert.deepEqual(both(findGangs(inStep)), []);
});

test("four that were all together are likely, and rotating names do not hide them", () => {
  const ips = ["203.0.113.1", "198.51.100.2", "192.0.2.3", "10.250.0.4"];
  const nets = ips.map((ip) => alone(ip, { asn: "7" }));
  const steps = ips.flatMap((ip, i) => step(ip, COMMON, NOW - 5000 + i * 15));
  const found = findGangs({ nets, steps, paths: steps.map((r) => ({ ip: r.ip, path: r.path, first: r.at })) });
  assert.deepEqual([found.length, found[0].ips.length, found[0].level], [1, 4, "likely"]);
  const known = nets.map((r) => ({ ...r, ua: "Mozilla/5.0 (compatible; Googlebot/2.1)" }));
  assert.deepEqual(findGangs({ nets: known, steps, paths: [] }), [], "a known service is in none");
});

test("on a name that is new, being there with the same provider is not enough", () => {
  const at = (minutes) => new Map([["shop.test", NOW - 90000 - minutes * 60]]);
  assert.deepEqual(both(findGangs(rush({ since: at(20) }))), []);
  assert.equal(both(findGangs(rush({ since: at(61) }))).length, 1);
  const rare = [...COMMON.slice(0, 2), "/odd-one"];
  assert.equal(both(findGangs(rush({ since: at(20), lists: [rare, rare] }))).length, 1, "two things are");
  const names = namesSince({ v: 1, sites: [{ host: "firm.test", at: 5000, minotaur: true, api: true, names: [{ name: "api", at: 9000 }] }] });
  assert.deepEqual([...names], [["firm.test", 5], ["api.firm.test", 9]]);
});

test("one that came on two days is on a wave with one that came on the second", () => {
  const list = ["/q1", "/q2", "/q3", "/q4"];
  const nets = [alone(A, { first: NOW - 86400, last: NOW - 100 }), alone(B, { first: NOW - 300, last: NOW - 90 })];
  const steps = [...step(A, ["/x"], NOW - 86400), ...step(A, list, NOW - 300), ...step(B, list, NOW - 290)];
  assert.ok(findGangs({ nets, steps, paths: [...asked(A, list), ...asked(B, list)] })[0].why.includes("wave"));
});

test("a campaign found by who was together stays when those two days are over", () => {
  const first = rush();
  const ties = [];
  const doc = mergeGangs(null, findGangs({ ...first, ties }), { nets: first.nets, paths: first.paths, used: [], ties }, emptyRules(), NOW);
  const stored = normalizeGangs(JSON.parse(JSON.stringify(doc)));
  assert.deepEqual(stored.gangs[0].met, { paths: 3, apart: 39, times: 1 });
  assert.ok(stored.ties.some((t) => t.ok));
  const later = { ...first, steps: [], held: stored.ties };
  assert.equal(both(findGangs(later)).length, 1);
  // The same meeting seen again by the next run is not a second one.
  const again = [];
  findGangs({ ...first, held: stored.ties, ties: again });
  assert.equal(again.find((t) => t.ok).times, 1);
  assert.deepEqual(normalizeGangs(mergeGangs(stored, [], { nets: [], paths: [], used: [], ties: stored.ties }, emptyRules(), NOW + 15 * 86400)).ties, [], "and it is forgotten in the end");
  assert.deepEqual(normalizeGangs({ ties: [{ pair: "<b>|x", at: 1 }, null, { pair: `${A}|${B}`, at: "x" }] }).ties, []);
});

test("two that test for a trap with the same kind of name are one, from any address", () => {
  const seen = testersIn([{ ip: A, path: "/.hg/reconx-0a1b2c3d4e5f" }, { ip: B, path: "/RECONX-ffffffffffff.php" }, { ip: C, path: "/zzcanary-0123456789abcdef.sql" }, { ip: D, path: "/zzcanary-0123.sql" }, { ip: "10.1.1.1", path: "/reconx-tools" }, { ip: "10.1.1.2", path: "/my-reconx-0a1b2c3d4e5f" }, { ip: "'; DROP", path: "/reconx-0a1b2c3d4e5f" }]);
  assert.deepEqual(seen, { [A]: "reconx", [B]: "reconx", [C]: "zzcanary" });
  const strangers = [alone(A, { asn: "1" }), alone(B, { asn: "2" })];
  assert.deepEqual(findGangs({ nets: strangers, testers: seen }), [], "many use the same scanner");
  const nets = [alone(A), alone(B), alone(C), alone(D)];
  const found = findGangs({ nets, testers: seen });
  assert.deepEqual(short(found), [[[B, A], ["provider", "test"], "likely"]]);
  assert.equal(findGangs({ nets: [net(A), net(B)], testers: seen })[0].level, "likely", "with one more sign");
  const doc = normalizeGangs(JSON.parse(JSON.stringify(mergeGangs(null, found, { nets, paths: [], used: [], testers: seen }, emptyRules(), NOW))));
  assert.equal(gangName(doc.gangs[0]), "The reconx scanners");
  assert.equal(reasonFor(doc.gangs[0]), "Same provider, the same kind of test name, reconx- and random digits");
  assert.equal(gangName({ ...doc.gangs[0], name: "Mine" }), "Mine");
  // Each of them is called that wherever nothing else says which tool it is.
  const rows = [{ ip: A, tool: "" }, { ip: C, tool: "" }, { ip: B, tool: "artex" }, { ip: D, tool: "" }];
  nameTesters(rows, doc);
  assert.deepEqual(rows.map((r) => r.tool), ["reconx", "zzcanary", "artex", ""]);
  nameTesters(rows, null);
  assert.deepEqual(normalizeGangs({ testers: { [A]: "<b>", x: "reconx" }, gangs: [{ id: 1, mark: "<b>" }] }).testers, {});
});

test("only a password that was sent raises the score of a campaign, not a login page that was opened", () => {
  const nets = [net(A), net(B)];
  const of = (login) => {
    const paths = [A, B].flatMap((ip) => asked(ip, LIST).map((r) => ({ ...r, kind: "login", login })));
    return mergeGangs({}, findGangs({ nets, paths }), { nets, paths, used: [] }, emptyRules(), NOW).gangs[0].score;
  };
  assert.ok(of(1) > of(0), `${of(1)} ${of(0)}`);
});

test("neighbors at work in the same minutes are one, strangers beside each other are not", () => {
  const many = (name, size = 12) => Array.from({ length: size }, (_, i) => `/${name}-${i}`);
  const paths = (...of) => of.flatMap(([ip, name, size]) => asked(ip, many(name, size)));
  const at = (ip, first, more = {}) => alone(ip, { first, last: first + 200, ...more });
  const same = { ua: "same/1" };
  const start = NOW - 7200;
  const found = (one, two, asks = paths([C, "c"], [D, "d"])) => short(findGangs({ nets: [one, two], paths: asks }));
  assert.deepEqual(found(at(C, start), at(D, start + 60)), [[[C, D], ["network", "wave"], "possible"]], "within two minutes, with any program");
  assert.deepEqual(found(at(C, start), at(D, start + 600)), [], "ten minutes apart they can be strangers");
  assert.deepEqual(found(at(C, start, same), at(D, start + 3000, same)), [[[C, D], ["network", "tool"], "likely"]], "with the same program an hour will do");
  assert.deepEqual(found(at(C, start, same), at(D, start + 4000, same)), [], "and no longer than that");
  assert.deepEqual(found(at(C, start), at(D, start + 60), paths([C, "c"], [D, "d", 9])), [], "one that asked for little is no sign");
  assert.deepEqual(found(at(A, start), at(B, start + 60), paths([A, "c"], [B, "d"])), [], "nor is the same minute on two networks");
});

test("neighbors stay a campaign, and keep the name it was given", () => {
  const nets = [net(C), net(D)];
  const paths = [C, D].flatMap((ip) => asked(ip, Array.from({ length: 12 }, (_, i) => `/${ip}-${i}`)));
  const found = findGangs({ nets, paths });
  const doc = mergeGangs(null, found, { nets, paths, used: [] }, emptyRules(), NOW);
  assert.equal(doc.gangs.length, 1);
  doc.gangs[0].name = "Ours";
  const next = mergeGangs(doc, findGangs({ nets, paths }), { nets, paths, used: [] }, emptyRules(), NOW + 3600).gangs;
  assert.deepEqual(next.map((g) => [g.id, g.name, Object.keys(g.members).sort()]), [[doc.gangs[0].id, "Ours", [C, D]]]);
  assert.match(reasonFor(next[0]), /neighbors on one network/i);
});

test("one whose paths were not looked at has not left its campaign", () => {
  const nets = [alone(A), alone(B), alone(C)];
  const paths = [A, B, C].flatMap((ip) => asked(ip, LIST));
  const doc = mergeGangs(null, findGangs({ nets, paths }), { nets, paths, used: [] }, emptyRules(), NOW);
  assert.equal(Object.keys(doc.gangs[0].members).length, 3);
  const fewer = paths.filter((r) => r.ip !== C);
  const after = (looked) => Object.keys(mergeGangs(doc, findGangs({ nets, paths: fewer }), { nets, paths: fewer, used: [], looked }, emptyRules(), NOW + 60).gangs[0].members).sort();
  assert.deepEqual(after(new Set([A, B])), [B, C, A].sort());
  assert.deepEqual(after(new Set([A, B, C])), [B, A].sort(), "one that was looked at has");
});

test("the newest are looked at first, as many as fit", () => {
  assert.deepEqual(whoFits([A, B, C, D], new Map([[A, 25], [B, 25], [C, 25], [D, 25]]), 80), [], "no single one gets more than a quarter");
  const [E, F] = ["10.0.0.5", "10.0.0.6"];
  assert.deepEqual(whoFits([A, B, C, D, E, F], new Map([[A, 20], [B, 20], [C, 15], [D, 20], [E, 20], [F, 5]]), 80), [A, B, C, D, F]);
  assert.deepEqual(whoFits([A, B, C], new Map([[A, 5], [B, 90], [C, 3]]), 100), [A, C], "one that is too long is passed over");
  assert.deepEqual(whoFits([A, B], new Map(), 10), [A, B], "without the counts all are asked for");
});

test("neighbors are not swallowed by the campaign one of them went to", () => {
  const nets = [alone(A), alone(C), alone(D), alone("192.0.2.5")];
  const members = { [C]: NOW, [D]: NOW, "192.0.2.5": NOW };
  const old = { v: 1, next: 3, gangs: [{ id: 1, name: "Next door", members, why: ["network"], level: "likely", first: 1, last: NOW }, { id: 2, name: "", members: { [A]: NOW, [B]: NOW }, why: ["list"], level: "possible", first: 1, last: NOW }] };
  const after = mergeGangs(old, [{ ips: [A, B, C], why: ["list"], level: "likely" }], { nets, paths: [], used: [], looked: new Set() }, emptyRules(), NOW).gangs;
  assert.deepEqual(after.map((g) => [g.id, g.name, Object.keys(g.members).length]).sort(), [[1, "Next door", 2], [2, "", 3]]);
});

test("neighbors with one list stay one campaign, also with some hours between them", () => {
  const world = crowd([]);
  const E = "192.0.2.5";
  const many = Array.from({ length: 12 }, (_, i) => `/shared-${i}`);
  const at = (ip, first) => net(ip, { first, last: first + 200 });
  const nets = [...world.nets, at(C, NOW - 9000), at(D, NOW - 8940), at(E, NOW - 1800)];
  const [found, ...more] = findGangs({ nets, paths: [...world.paths, ...[C, D, E].flatMap((ip) => asked(ip, many))] });
  assert.deepEqual([found.ips.slice().sort(), found.why.includes("network"), found.level, more.length], [[C, D, E], true, "likely", 0]);
});

test("a neighbor with nothing else in common pushes nobody out of a campaign", () => {
  const world = crowd([]);
  const many = (name) => Array.from({ length: 12 }, (_, i) => `/${name}-${i}`);
  const nets = [...world.nets, net(C), net(D, { first: NOW - 7150 }), alone(A)];
  const paths = [...world.paths, ...asked(C, many("ours")), ...asked(A, many("ours").reverse()), ...asked(D, many("other"))];
  assert.ok(findGangs({ nets, paths }).some((g) => g.ips.includes(C) && g.ips.includes(A)));
});

test("on a day that draws everybody, a later visit in the same minutes ties no strangers", () => {
  const nets = [alone(C, { first: NOW - 80000, last: NOW - 60 }), alone(D, { first: NOW - 50000, last: NOW - 60 })];
  const paths = [C, D].flatMap((ip) => asked(ip, Array.from({ length: 12 }, (_, i) => `/${ip}-${i}`)));
  const steps = [C, D].flatMap((ip) => Array.from({ length: 3 }, (_, i) => ({ ip, site: "one.example", path: `/${ip}-${i}`, minute: Math.floor((NOW - 7200) / 60), at: NOW - 7200 + i })));
  assert.deepEqual(findGangs({ nets, paths, steps }), []);
});

test("neighbors are still one when the first day of one of them is no longer read", () => {
  const nets = [alone(C, { first: NOW - 5000, last: NOW }), alone(D, { first: NOW - 90000, last: NOW })];
  const paths = [C, D].flatMap((ip) => asked(ip, Array.from({ length: 12 }, (_, i) => `/${ip}-${i}`)));
  assert.deepEqual(findGangs({ nets, paths }), []);
  assert.equal(findGangs({ nets, paths, came: new Map([[C, NOW - 90060], [D, NOW - 90000]]) }).length, 1);
});

test("many neighbors do not make it slow", () => {
  const ips = Array.from({ length: 250 }, (_, i) => `2001:db8:1:${i.toString(16)}::1`);
  const nets = ips.map((ip, i) => net(ip, { first: NOW - 7200 + i, last: NOW - 60 }));
  const paths = ips.flatMap((ip, i) => asked(ip, Array.from({ length: 10 }, (_, k) => `/p-${(i * 7 + k * (1 + (i % 3))) % 30}`)));
  const start = performance.now();
  findGangs({ nets, paths });
  assert.ok(performance.now() - start < 1500, `${Math.round(performance.now() - start)} ms`);
});

// Machines that each have a share of one list, and come back in waves with new addresses.
const crew = ({ waves = 4, shares = 4, asn = "64500", block = "192.0.2", names = "share", from = 10, start = NOW - 86000, gap = 14400, ua = "crew/1" } = {}) => {
  const nets = [];
  const paths = [];
  for (let w = 0; w < waves; w++) for (let s = 0; s < shares; s++) {
    const ip = `${block}.${from + w * 10 + s}`;
    const first = start + w * gap + s * 5;
    nets.push(net(ip, { asn, ua, first, last: first + 150 }));
    paths.push(...Array.from({ length: 14 }, (_, i) => ({ ip, path: `/${names}-${s}-${i}`, kind: "env", n: 1, first: first + i })));
  }
  return { nets, paths, ips: nets.map((r) => r.ip).sort() };
};
const all = (...of) => findGangs({ nets: of.flatMap((c) => c.nets), paths: of.flatMap((c) => c.paths) });

test("a crew that shares its list out and comes back with new addresses is one campaign", () => {
  const world = crowd([]);
  for (const [waves, shares] of [[2, 4], [3, 3], [4, 4], [5, 4], [3, 6]]) {
    const one = crew({ waves, shares });
    const found = all(world, one);
    assert.deepEqual(found.map((g) => g.ips.slice().sort()), [one.ips], `${waves} waves of ${shares}`);
  }
  const [g] = all(world, crew());
  assert.deepEqual([g.level, g.same, g.why.includes("network"), g.why.includes("spread"), g.why.includes("list")], ["likely", 56, true, true, false]);
  assert.match(reasonFor(g), /one list of 56 paths shared out between them/);
});

test("a crew that moved to another network of its provider is still that crew", () => {
  const world = crowd([]);
  const [first, second] = [crew({ waves: 3 }), crew({ waves: 1, block: "198.51.100", start: NOW - 20000 })];
  assert.deepEqual(all(world, first, second).map((g) => g.ips.length), [16]);
});

test("two crews at one provider with lists of their own stay two", () => {
  const world = crowd([]);
  const found = all(world, crew(), crew({ names: "other", block: "198.51.100" }));
  assert.deepEqual(found.map((g) => g.ips.length), [16, 16]);
  // On one network too, when they do not come at the same time.
  const beside = all(world, crew(), crew({ names: "other", from: 110, start: NOW - 86000 + 7200 }));
  assert.deepEqual(beside.map((g) => g.ips.length), [16, 16]);
});

test("one address that two crews have in common does not make them one", () => {
  const world = crowd([]);
  const [one, two] = [crew({ waves: 3 }), crew({ waves: 3, names: "other", block: "198.51.100" })];
  one.paths.push(...two.paths.filter((r) => r.ip === two.nets[0].ip).map((r) => ({ ...r, ip: one.nets[0].ip })));
  assert.ok(all(world, one, two).every((g) => !(one.ips.slice(1).some((ip) => g.ips.includes(ip)) && two.ips.slice(1).some((ip) => g.ips.includes(ip)))));
});

test("one request without a user agent does not make it another program", () => {
  const paths = [...asked(C, Array.from({ length: 12 }, (_, i) => `/c-${i}`)), ...asked(D, Array.from({ length: 12 }, (_, i) => `/d-${i}`))];
  const blank = net(D, { n: 1, ua: "", names: "", first: NOW - 5000, last: NOW - 4990 });
  const many = net(D, { n: 30, first: NOW - 5000 });
  for (const nets of [[net(C), many, blank], [blank, net(C), many]]) assert.deepEqual(short(findGangs({ nets, paths })).map(([ips, why]) => [ips, why]), [[[C, D], ["network", "tool"]]]);
  // One that mostly comes without any is a program of its own.
  assert.deepEqual(short(findGangs({ nets: [net(C), net(D, { n: 1, first: NOW - 5000 }), { ...blank, n: 30 }], paths })), []);
});

test("a crew whose program connects in two ways is still that crew", () => {
  const world = crowd([]);
  const one = crew();
  const odd = one.nets.filter((_, i) => i % 3 === 0).map((r) => ({ ...r, http: "HTTP/2 TLSv1.3", first: r.first + 1 }));
  const last = one.nets.map((r, i) => (i < 12 ? r : { ...r, http: "HTTP/2 TLSv1.3" }));
  for (const nets of [[...one.nets, ...odd], [...odd, ...one.nets], last]) assert.deepEqual(findGangs({ nets: [...world.nets, ...nets], paths: [...world.paths, ...one.paths] }).map((g) => g.ips.length), [16]);
});

test("strangers at one provider who use the same popular list are no crew", () => {
  const popular = Array.from({ length: 30 }, (_, i) => `/popular-${i}`);
  // Half of everybody asks for these, so having them says little.
  const world = crowd(popular.slice(0, 20));
  for (const [uas, most] of [[["a/1", "b/1", "c/1", "d/1"], 4], [["a/1"], 6]]) {
    const some = Array.from({ length: 6 }, (_, i) => `192.0.${i + 2}.7`);
    const nets = some.map((ip, i) => net(ip, { ua: uas[i % uas.length], first: NOW - 280000 + i * 30000, last: NOW - 279000 + i * 30000 }));
    const paths = some.flatMap((ip, i) => asked(ip, popular.filter((_, k) => (k * 7 + i * 5) % 30 < 20), i * 30000 - 280000));
    const found = findGangs({ nets: [...world.nets, ...nets], paths: [...world.paths, ...paths] });
    assert.ok(found.every((g) => g.ips.filter((ip) => some.includes(ip)).length <= most), `${uas.length} programs: ${found.map((g) => g.ips.length)}`);
  }
});

test("two who split the same list the same way with programs of their own stay apart", () => {
  const world = crowd([]);
  const found = all(world, crew(), crew({ ua: "other/9", block: "198.51.100", start: NOW - 6 * 86400 }));
  assert.ok(found.every((g) => g.ips.length <= 8), JSON.stringify(found.map((g) => g.ips.length)));
});

test("proof holds for the whole crew, however few of them gave it", () => {
  const world = crowd([]);
  const one = crew();
  const found = findGangs({ nets: [...world.nets, ...one.nets], paths: [...world.paths, ...one.paths], issued: [{ ip: one.nets[0].ip, token: "t" }], used: [{ ip: one.nets[4].ip, token: "t" }] });
  assert.deepEqual(found.map((g) => [g.ips.length, g.level, g.why.includes("marker"), g.why.includes("wave")]), [[16, "confirmed", true, false]]);
});

test("many crews do not make it slow", () => {
  const crews = Array.from({ length: 24 }, (_, i) => crew({ block: `10.200.${i}`, names: `list-${i % 6}`, start: NOW - 86000 + i * 60 }));
  const start = performance.now();
  all(...crews);
  assert.ok(performance.now() - start < 1500, `${Math.round(performance.now() - start)} ms`);
});
