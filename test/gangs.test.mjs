// Campaigns: who is put together and who is not, that one stays the same one,
// and that the page shows nothing a scanner sent as anything but text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { findGangs, findTools, reasonFor, mergeGangs, normalizeGangs, noteGangs, gangs, drawGangs, nickname, gangName, nameTesters, testersIn, GANG_LIMITS } from "../src/gangs.js";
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
