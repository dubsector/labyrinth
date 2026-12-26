// Gangs: who is put together and who is not, that a gang stays the same gang,
// and that the page shows nothing a scanner sent as anything but text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { findGangs, mergeGangs, normalizeGangs, noteGangs, gangs, drawGangs, nickname, gangName, GANG_LIMITS } from "../src/gangs.js";
import { emptyRules } from "../src/rules.js";
import { KEYS } from "../src/store.js";

const NOW = 1798232000;
const net = (ip, more = {}) => ({ ip, tool: "", ua: "x/1", asn: "64500", org: "Example", sig: "aaaa", stack: "bbbb", n: 3, ms: 9000, first: NOW - 7200, last: NOW - 60, ...more });
const asked = (ip, list, sig = "aaaa") => list.map((path) => ({ ip, sig, path, n: 1 }));
const LIST = ["/.env", "/a.sql", "/b.sql", "/.git/config"];
const [A, B, C, D] = ["203.0.113.1", "198.51.100.2", "192.0.2.3", "192.0.2.4"];

test("a marker used by somebody else ties the two together", () => {
  const issued = [{ ip: A, token: "t1" }, { ip: D, token: "t2" }];
  assert.deepEqual(findGangs({ used: [{ ip: B, token: "t1" }], issued }), [{ ips: [A, B], why: ["marker"] }]);
  assert.deepEqual(findGangs({ used: [{ ip: A, token: "t1" }], issued }), [], "its own is no sign");
  assert.deepEqual(findGangs({ used: [], issued: [...issued, { ip: B, token: "t1" }] }), [], "nor is being shown one");
});

test("the same program with the same list does too, and half a list does not", () => {
  const same = [...asked(A, LIST), ...asked(B, [...LIST].reverse())];
  assert.deepEqual(findGangs({ paths: same })[0].ips.sort(), [B, A].sort());
  assert.deepEqual(findGangs({ paths: [...asked(A, LIST), ...asked(B, LIST, "cccc")] }), []);
  assert.deepEqual(findGangs({ paths: [...asked(A, LIST), ...asked(B, [...LIST, "/x"])] }), []);
  assert.deepEqual(findGangs({ paths: [...asked(A, LIST.slice(1)), ...asked(B, LIST.slice(1))] }), [], "too short to mean anything");
  assert.deepEqual(findGangs({ paths: [...asked(C, LIST), ...asked(D, LIST)] }), [], "one network is not a gang");
  assert.deepEqual(findGangs({ paths: same, nets: [net(B, { ua: "Googlebot/2.1" })] }), [], "a crawler is left out");
});

test("the same hours take three networks", () => {
  assert.deepEqual(findGangs({ nets: [net(A), net(B)] }), []);
  const [gang] = findGangs({ nets: [net(A), net(B), net(C)] });
  assert.deepEqual([gang.ips.length, gang.why], [3, ["hours"]]);
  assert.deepEqual(findGangs({ nets: [net(A), net(B), net(C, { asn: "64501" })] }), []);
});

test("a gang keeps its number and name, and two that are one become the older", () => {
  const rows = (nets) => ({ nets, paths: [], used: [] });
  let doc = mergeGangs(null, [{ ips: [A, B], why: ["paths"] }, { ips: [C, "10.1.1.1"], why: ["hours"] }], rows([net(A), net(B), net(C)]), emptyRules(), NOW);
  assert.deepEqual(doc.gangs.map((g) => g.id).sort(), [1, 2]);
  const first = doc.gangs.find((g) => g.id === 1);
  assert.deepEqual([first.probes, first.ms, first.first], [6, 18000, NOW - 7200]);
  doc.gangs.find((g) => g.id === 2).name = "Night shift";
  doc = mergeGangs(doc, [{ ips: [B, C], why: ["marker"] }], rows([net(B), net(C)]), emptyRules(), NOW + 60);
  assert.deepEqual(doc.gangs.map((g) => [g.id, g.name, g.why, Object.keys(g.members).length]), [[1, "Night shift", ["marker", "paths", "hours"], 4]]);
  assert.equal(doc.next, 3);
  // Nobody is kept longer than the probes themselves.
  assert.deepEqual(mergeGangs(doc, [], rows([]), emptyRules(), NOW + 100 * 86400).gangs, []);
  for (const bad of [null, 7, "x", { gangs: 5 }, { gangs: [null, { id: -1 }, { id: 2, members: { "<b>": 5 }, why: ["x"] }] }]) assert.ok(Array.isArray(normalizeGangs(bad).gangs));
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
  const show = (form) => gangs(new Request("https://lab.test/gangs"), env, { base: "", session: { email: "o@s.test", exp: 9e9 }, token: "tok", url: new URL("https://lab.test/gangs"), form: form && new URLSearchParams(form) });
  const html = await (await show()).text();
  assert.ok(html.includes(A) && html.includes("Same program, same list of paths") && !html.includes("<img"));
  assert.equal((await show({ id: "1", name: ' <b>x</b>"' + "y".repeat(90) })).status, 303);
  assert.equal(JSON.parse(store.get(KEYS.gangs)).gangs[0].name.length, GANG_LIMITS.name);
  assert.ok(!(await (await show()).text()).includes("<b>x"));
  assert.equal((await show({ id: "99", name: "z" })).status, 400);
  assert.match(drawGangs(null, { here: "/gangs", token: "t" }), /No gangs yet/);
});
