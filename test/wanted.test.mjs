// Most wanted: who is on the list, why, who never is, and that taking one off can
// be undone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { WANTED, danger, decisionOf, drawWanted, merge, movement, noteWanted, normalizeWanted, rank, unwanted, wanted } from "../src/wanted.js";
import { applyAction, emptyRules, normalizeRules } from "../src/rules.js";
import { mayOpen, mayPress } from "../src/people.js";
import { KEYS } from "../src/store.js";

const NOW = 1798232000;
const HOUR = 3600;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const [A, B, C, D] = ["203.0.113.1", "198.51.100.2", "192.0.2.3", "2001:db8::4"];
const row = (ip, more = {}) => ({ ip, room: "", day: 20000, asn: "64500", org: "Example Net", country: "US", n: 10, ms: 1000, flags: 0, last: NOW - HOUR, ...more });
const act = (ip, more = {}) => ({ ip, kind: "env", sent: "GET||", place: 0, shown: 0, net: 0, lure: 0, n: 1, last: NOW - HOUR, ...more });
const keyed = (ip, more = {}) => act(ip, { place: 2, shown: 64500, net: 64500, ...more });
const gang = (ips, more = {}) => ({ id: 7, first: NOW - 20 * DAY, last: NOW, members: Object.fromEntries(ips.map((ip) => [ip, {}])), came: {}, ...more });

test("one used key counts more than ten thousand requests", () => {
  const list = rank({ acts: [keyed(A)], rows: [row(A), row(B, { n: 10000 })] }, NOW);
  assert.deepEqual(list.map((e) => e.ip), [A], "and being loud does not put anybody on the list");
  assert.equal(list[0].reasons[0], "Used a planted key");
  assert.deepEqual(list[0].from, ["Example Net", "US"]);
  assert.equal(rank({ acts: [act(A, { lure: 20 })], rows: [row(A)] }, NOW)[0].reasons[0], "Used a planted password");
});

test("a campaign of ten addresses is one entry", () => {
  const ips = Array.from({ length: 10 }, (_, i) => `203.0.113.${i + 1}`);
  const list = rank({ acts: ips.map((ip) => keyed(ip)), rows: ips.map((ip) => row(ip)), gangs: [gang(ips)] }, NOW);
  assert.equal(list.length, 1);
  assert.deepEqual([list[0].id, list[0].gang, list[0].addresses], ["campaign-7", 7, 10]);
  assert.equal(list[0].reasons[0], "Used a planted key", "the same key, however many used it");
});

test("a key that another address was shown, attempts, commands and days are all reasons", () => {
  const acts = [
    keyed(A, { shown: 64501 }), keyed(A, { place: 5 }), act(A, { lure: 20 }), act(A, { kind: "exploit", sent: "POST|exploit|break-in PHPUnit|x" }), act(A, { kind: "exploit", sent: "GET|exploit|break-in Vite, way out of the folder|x" }),
    act(A, { sent: "POST|shell|typed command 3 of 40|x", n: 4 }), act(A, { sent: "POST|import|try 2 of 8|x", n: 2 }), act(A, { sent: "POST|import|try 2 of 8, not an address|x", n: 9 }),
  ];
  const [one] = rank({ acts, rows: [row(A, { room: "files" }), row(A, { room: "api", day: 20001 }), row(A, { room: "website", flags: 8 })] }, NOW);
  assert.deepEqual(one.reasons, ["Used 3 planted keys, one of them shown to another address", "Sent 2 kinds of break-in attempts, such as PHPUnit", "Typed 4 commands on the old server, and put 2 addresses of its own into the import box", "A person probably looked too"]);
  assert.equal(one.danger, Math.round(30 + 16 + 13 + 3 + 2 + 5 + (Math.log10(30) * 5) / 3));
});

test("the number never passes a hundred, and fades", () => {
  const did = (last) => ({ keys: { n: 9, other: true, last }, tried: { kinds: ["a", "b", "c", "d"], last }, typed: { n: 99, last }, box: { n: 9, last }, deep: { n: 20, last }, days: 30, back: last, person: last, n: 1e7, last });
  const at = [0, 8, 15, 25].map((days) => danger(did(NOW - days * DAY), NOW).danger);
  assert.deepEqual(at, [100, 67, 33, 17]);
});

test("nothing a bot sent is part of a reason", () => {
  const [one] = rank({ acts: [act(A, { kind: "exploit", sent: "GET|exploit|break-in <b>x</b>|x" }), keyed(A)], rows: [row(A)] }, NOW);
  assert.ok(!one.reasons.join().includes("<b>"));
});

test("the movement since last week", () => {
  const week = Math.floor(NOW / WEEK);
  assert.equal(movement("a", 1, [{ week, ids: ["a"] }], NOW), null, "no week before this one");
  const weeks = [{ week, ids: [] }, { week: week - 1, ids: ["b", "a", "c"] }, { week: week - 2, ids: ["d"] }];
  assert.deepEqual(["a", "b", "c", "d", "e"].map((id, i) => movement(id, i + 1, weeks, NOW).word), ["Up 1", "Down 1", "Same", "Back", "New"]);
});

test("who leaves the list is told with the reason, for a week", () => {
  const entry = (ip, last = NOW) => ({ id: ip, ip, from: ["", ""], danger: 20, reasons: ["x"], ms: 1, last });
  const before = merge(null, [entry(A), entry(B, NOW - 9 * DAY), entry(C)], NOW - HOUR);
  const after = merge(before, [entry(C)], NOW, ({ ip }) => (ip === A ? "Turned out to be a known service" : ""));
  assert.deepEqual(after.gone.map((e) => [e.ip, e.was, e.why]), [[A, 1, "Turned out to be a known service"], [B, 2, "Not seen for 9 days"]]);
  assert.deepEqual(merge(after, [entry(C), entry(A)], NOW + HOUR).gone.map((e) => e.ip), [B], "until it is back");
  assert.deepEqual(merge(after, [entry(C)], NOW + 8 * DAY).gone, []);
  assert.deepEqual(after.weeks.map((w) => w.ids), [[C]]);
});

test("not wanted is kept, shown, and can be undone", () => {
  let rules = emptyRules();
  for (const id of [A, D, "campaign-7"]) rules = applyAction(rules, { do: "dismiss", id: decisionOf(id) }, NOW * 1000).rules;
  rules = normalizeRules(JSON.parse(JSON.stringify(rules)));
  assert.deepEqual(unwanted(rules).map((u) => u.gang || u.ip).sort(), [7, A, D].map(String).sort().map((v) => (v === "7" ? 7 : v)));
  const back = applyAction(rules, { do: "restore", id: decisionOf(A) }, NOW * 1000);
  assert.ok(!back.error);
  assert.equal(unwanted(back.rules).length, 2);
  assert.ok(applyAction(back.rules, { do: "restore", id: decisionOf(A) }, NOW * 1000).error);
  const other = applyAction(emptyRules(), { do: "dismiss", id: "path:abc" }, NOW * 1000).rules;
  assert.ok(applyAction(other, { do: "restore", id: "path:abc" }, NOW * 1000).error, "only for this list");
});

test("who may do what", () => {
  assert.ok(mayOpen("viewer", "wanted") && mayOpen("viewer", "way"));
  assert.ok(mayPress("owner", "wanted", "unwant"));
  assert.ok(!mayPress("viewer", "wanted", "unwant") && !mayPress("analyst", "wanted", "unwant"));
});

const envWith = (stored, more = {}) => ({
  LABYRINTH_DATASET: "labyrinth", CF_ACCOUNT_ID: "a".repeat(32), LABYRINTH_AE_TOKEN: "t", ...more,
  LABYRINTH_KV: { get: async (key, how) => { const v = stored.get(key); return v === undefined ? null : how ? JSON.parse(v) : v; }, put: async (key, value) => void stored.set(key, value) },
});
test("a verified crawler, one that was taken off and the owner are never on it", async () => {
  const real = globalThis.fetch;
  let asked = [];
  const ips = [A, B, C, D, "203.0.113.9"];
  globalThis.fetch = async (url, { body }) => (asked.push(body), assert.ok(!/if\([^()]*if\([^()]*if\(/.test(body)), Response.json({ data: /AS lure/.test(body) ? ips.map((ip) => keyed(ip)) : / AS kinds/.test(body) ? ips.map((ip) => ({ ip, kinds: 1, n: 1 })) : ips.map((ip) => row(ip)) }));
  const known = { v: 1, bots: [{ id: "googlebot", name: "Googlebot", role: "search", ips: { [A]: ["real", "", 1, NOW] } }] };
  const stored = new Map([[KEYS.known, JSON.stringify(known)], [KEYS.rules, JSON.stringify(applyAction(emptyRules(), { do: "dismiss", id: decisionOf(B) }, 1).rules)]]);
  try {
    await noteWanted(envWith(stored, { LABYRINTH_IGNORE_IPS: "203.0.113.9" }), { now: NOW * 1000 });
  } finally {
    globalThis.fetch = real;
  }
  const doc = normalizeWanted(JSON.parse(stored.get(KEYS.wanted)));
  const on = doc.list.map((e) => e.ip).sort();
  assert.ok(!on.includes(B) && !on.includes("203.0.113.9") && on.includes(C) && on.includes(D), on.join());
  assert.ok(!on.includes(A), "the verified one");
  assert.equal(asked.length, 3);
});

test("one that became part of another says which, and one that was passed says that", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async (url, { body }) => Response.json({ data: /AS lure/.test(body) ? [keyed(A), keyed(B)] : / AS kinds/.test(body) ? [] : [row(A), row(B)] });
  const members = { [A]: NOW, [B]: NOW };
  const gangs = { v: 1, next: 9, into: { 5: 7 }, gangs: [{ id: 7, name: "Night owls", level: "likely", why: ["list"], members, first: 1, last: NOW }, { id: 8, name: "Quiet ones", level: "likely", why: ["list"], members: { [C]: NOW, "10.1.1.1": NOW }, first: 1, last: NOW }] };
  const was = (id) => ({ id: `campaign-${id}`, gang: id, name: `Old ${id}`, addresses: 2, danger: 30, reasons: [], ms: 5, last: NOW - HOUR });
  const stored = new Map([[KEYS.gangs, JSON.stringify(gangs)], [KEYS.wanted, JSON.stringify({ v: 1, at: NOW - HOUR, list: [was(5), was(8), was(6), { id: A, ip: A, from: [], danger: 20, reasons: [], ms: 5, last: NOW }], weeks: [], gone: [] })]]);
  try {
    await noteWanted(envWith(stored), { now: NOW * 1000 });
  } finally {
    globalThis.fetch = real;
  }
  const doc = normalizeWanted(JSON.parse(stored.get(KEYS.wanted)));
  assert.deepEqual(doc.list.map((e) => e.id), ["campaign-7"]);
  assert.deepEqual(doc.gone.map((e) => [e.id, e.why]), [["campaign-5", "Is part of Night owls now"], ["campaign-8", "Others passed it"], ["campaign-6", "Others passed it"], [A, "Is part of Night owls now"]]);
});

test("the page: a short list, no buttons for those who may not, nothing as markup", async () => {
  const bad = '"><img src=x onerror=alert(1)>';
  const doc = { v: 1, at: NOW, list: [{ id: "campaign-3", gang: 3, name: bad, addresses: 2, danger: 60, reasons: [bad], ms: 5, last: NOW - HOUR }, { id: A, ip: A, from: [bad, bad], danger: 900, reasons: [], ms: 5, last: NOW }, { id: bad, ip: bad }], weeks: "x", gone: [{ id: B, ip: B, was: 3, at: NOW, why: bad }] };
  const owner = drawWanted(doc, { here: "/w", token: "t", bot: "/bot", may: { feed: true, unwant: true }, now: NOW });
  assert.ok(!owner.includes("<img"));
  assert.match(owner, /Not wanted/);
  assert.match(owner, /feed\?what=block&amp;campaign=3/);
  const viewer = drawWanted(doc, { here: "/w", token: "t", bot: "/bot", now: NOW });
  assert.ok(!/<form|feed\?/.test(viewer));
  assert.ok(!drawWanted(doc, { here: "/w", token: "t", off: new Set([decisionOf(A)]), now: NOW }).includes(A));
  for (const nothing of [null, 5, [], { v: 1, list: 3 }]) assert.match(drawWanted(nothing, { here: "/w", token: "t", now: NOW }), /Nobody yet/);
  const stored = new Map([[KEYS.wanted, JSON.stringify(doc)]]);
  const ctx = { session: { email: "a@example.com", role: "owner" }, base: "", token: "t" };
  const pressed = await wanted(null, envWith(stored), { ...ctx, form: new URLSearchParams({ do: "unwant", id: A }) });
  assert.deepEqual([pressed.status, pressed.headers.get("location")], [303, "/campaigns/wanted"]);
  assert.ok(!(await (await wanted(null, envWith(stored), ctx)).text()).includes(A));
  assert.equal((await wanted(null, envWith(stored), { ...ctx, form: new URLSearchParams({ do: "unwant", id: "../x" }) })).status, 400);
  assert.equal(WANTED.shown, 10);
  // The points have no "of 100". The threat score is the one on the entry's own page.
  const gangs = { v: 1, next: 4, gangs: [{ id: 3, name: "x", level: "confirmed", why: ["tool"], members: { [B]: NOW, [C]: NOW }, first: 1, last: NOW, score: 87 }] };
  const both = drawWanted(doc, { here: "/w", token: "t", bot: "/bot", gangs, now: NOW });
  assert.match(both, /<dt>Points<\/dt><dd>60<\/dd><dt>Threat score<\/dt><dd>87 of 100, the highest among its addresses/);
  assert.match(both, /<td class="num" data-v="87">87<\/td>/);
  assert.equal(both.split(`data-score="/bot?ip=${A}"`).length, 3, "in the card and in the table");
  assert.ok(!/Danger<|danger number/.test(both));
  assert.match(viewer, /<dt>Threat score<\/dt><dd>–<\/dd>/, "a campaign that is gone has none");
  const answer = await wanted(null, envWith(new Map([[KEYS.wanted, JSON.stringify(doc)]])), ctx);
  assert.match(answer.headers.get("content-security-policy"), /connect-src 'self'/, "the page may ask for the scores");
});
