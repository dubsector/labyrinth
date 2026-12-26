// Kits: one program that strangers run, told by how it connects and what it asks for.
import { test } from "node:test";
import assert from "node:assert/strict";
import { findKits, mergeKits, normalizeKits, kitName, kitsIn, kitOf, kitInWords, KITS } from "../src/kits.js";
import { mergeGangs, normalizeGangs } from "../src/gangs.js";
import { namesFor } from "../src/aims.js";
import { emptyRules, applyAction } from "../src/rules.js";

const DAY = 86400;
const NOW = 1798300000;
const LIST = ["/wp-login.php", "/wp-config.php.bak", "/xmlrpc.php", "/wp-admin/install.php", "/wp-json/wp/v2/users"];
const net = (ip, more = {}) => ({ ip, asn: `64${ip.split(".")[1]}`, stack: "s1", names: "accept,user-agent", http: "HTTP/2", vals: 7, n: 5, ua: "Mozilla/5.0", tool: "", org: "Example", first: NOW - 100, last: NOW, ms: 1000, sig: "", ...more });
const asks = (ip, list = LIST, day = 0) => list.map((path, i) => ({ ip, path, kind: "login", n: 1, first: NOW - day * DAY + i, last: NOW - day * DAY + i }));
const A = "10.1.1.1", B = "10.2.1.1", C = "10.3.1.1", D = "10.4.1.1";
const three = { nets: [net(A), net(B), net(C)], paths: [...asks(A), ...asks(B, LIST, 1), ...asks(C, LIST, 2)] };

test("three strangers with one program and one list on three days are a kit", () => {
  const [kit, ...more] = findKits(three);
  assert.equal(more.length, 0);
  assert.deepEqual([kit.ips.sort(), kit.days, kit.core.length], [[A, B, C], 3, 5]);
  const [kept] = mergeKits(null, [kit], { now: NOW }).list;
  assert.equal(kitName(kept), "Kit 1 · WordPress");
  assert.match(kitInWords(kept), /^2 other addresses, 3 networks in all, connect the same way and ask for the same list, seen on 3 days$/);
});

test("what a campaign explains is no kit, until somebody from outside has it too", () => {
  assert.equal(findKits({ ...three, gangs: [[A, B, C]] }).length, 0);
  const four = { nets: [...three.nets, net(D)], paths: [...three.paths, ...asks(D)], gangs: [[A, B, C]] };
  assert.deepEqual(findKits(four)[0].ips.sort(), [A, B, C, D]);
});

test("a signature alone is no kit, nor is a list alone, nor a single day at one provider", () => {
  const front = (path) => [A, B, C].flatMap((ip, day) => asks(ip, [path], day));
  assert.equal(findKits({ nets: three.nets, paths: front("/") }).length, 0);
  assert.equal(findKits({ nets: three.nets, paths: [...front("/"), ...front("/robots.txt")] }).length, 0);
  assert.equal(findKits({ nets: three.nets, paths: front("/config.json") }).length, 1, "one real path on several days is enough");
  assert.equal(findKits({ nets: three.nets, paths: [...asks(A), ...asks(B, ["/a", "/b", "/c"], 1), ...asks(C, ["/d", "/e", "/f"], 2)] }).length, 0);
  assert.equal(findKits({ ...three, nets: [net(A), net(B), net(C, { stack: "s2" })] }).length, 0);
  assert.equal(findKits({ ...three, nets: [net(A), net(B), net(C, { vals: 8 })] }).length, 0);
  assert.equal(findKits({ nets: [A, B, C].map((ip) => net(ip, { asn: "1" })), paths: [A, B, C].flatMap((ip) => asks(ip)) }).length, 0);
  assert.equal(findKits({ ...three, known: () => true }).length, 0);
});

test("the number stays while most of the list does, and is never used again", () => {
  let doc = mergeKits(null, findKits(three), { now: NOW });
  const others = ["10.5.1.1", "10.6.1.1", "10.7.1.1"];
  const later = NOW + 5 * DAY;
  const again = findKits({ nets: others.map((ip) => net(ip)), paths: others.flatMap((ip, day) => asks(ip, [...LIST.slice(0, 4), "/new.php"], day - 5)) });
  doc = mergeKits(doc, again, { now: later });
  assert.deepEqual([doc.list.length, doc.list[0].id, Object.keys(doc.list[0].members).length], [1, 1, 6]);
  doc = mergeKits(doc, [], { now: later + (KITS.keepDays + 3) * DAY });
  assert.deepEqual([doc.list.length, doc.next], [0, 2]);
  const other = mergeKits(doc, findKits(three), { now: NOW });
  assert.equal(other.list[0].id, 2);
});

test("two that grow into one are the older one", () => {
  const key = ["s1", "accept,user-agent", "HTTP/2"].join("|");
  const kit = (id, ip) => ({ id, key, core: LIST, members: { [ip]: NOW }, days: 1, first: NOW - 50, last: NOW });
  const doc = mergeKits({ next: 5, list: [kit(4, D), kit(2, "10.9.1.1")] }, findKits(three), { now: NOW });
  assert.deepEqual([doc.list.map((k) => k.id), Object.keys(doc.list[0].members).length], [[2], 5]);
});

test("one sign of a tool is a likeness, the same on two is its name", () => {
  const signs = (...ips) => new Map(ips.map((ip) => [ip, [{ name: "OpenHack", proof: true }]]));
  const kit = (which) => mergeKits(null, findKits(three), { now: NOW, signs: which }).list[0];
  assert.equal(kitName(kit(signs(A))), "Kit 1, looks like OpenHack");
  assert.equal(kitName(kit(signs(A, B))), "OpenHack");
  assert.equal(kitName(kit(new Map([A, B, C].map((ip) => [ip, [{ name: "Nuclei", proof: false }]])))), "Kit 1, looks like Nuclei");
});

test("it is found with the campaigns, kept with them, and changes nothing about them", () => {
  const rows = { ...three, used: [], testers: {}, signs: {}, ties: [] };
  const doc = normalizeGangs(JSON.parse(JSON.stringify(mergeGangs(null, [], rows, emptyRules(), NOW))));
  assert.deepEqual([doc.gangs.length, doc.kits.list.length], [0, 1]);
  const kits = new Map([...kitOf(doc.kits)].map(([ip, kit]) => [ip, kitName(kit)]));
  const browser = { ...net(A), ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36" };
  assert.equal(namesFor({ clients: [browser], asks: three.paths, kits }).tool(browser), "Kit 1 · WordPress");
  assert.notEqual(namesFor({ clients: [browser], asks: three.paths, kits, signs: { [A]: { tool: "openhack", why: ["names"] } } }).tool(browser), "Kit 1 · WordPress", "a proven tool comes first");
});

test("Undo takes a kit away for good, and what is stored cannot break it", () => {
  const doc = mergeKits(null, findKits(three), { now: NOW });
  const { rules } = applyAction(emptyRules(), { do: "dismiss", id: "kit:1" }, 1);
  assert.equal(kitsIn(doc, rules).length, 0);
  assert.equal(mergeKits(doc, findKits(three), { now: NOW }).list[0].id, 1, "it keeps its number, so it does not come back under another");
  for (const bad of [null, 7, { list: "x" }, { list: [null, { id: 1 }, { id: 2, core: ["/a"], members: { "<b>": 1 } }] }]) assert.equal(normalizeKits(bad).list.length, 0);
});
