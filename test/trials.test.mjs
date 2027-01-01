// The experiments of the maze (trials.js): who gets which choice, the numbers and documents
// that carry it, and what is learned from the visitors of many made-up days.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hmac, utf8 } from "../src/hmac.js";
import { isHeldOut, PATIENCE } from "../src/patience.js";
import { PARTS, PLACES, WAYS } from "../src/places.js";
import { TRIALS, leastAt, beliefsOf, chanceOf, chancesAt, chancesOf, choose, codeOf, crowdOf, gainOf, groupOf, judge, keptFor, kindOf, listsFor, namer, normalizeBoard, normalizePlan, pack, pickBy, printOf, readCode, sharesFrom, tileOf, turnsOf, unpack, whenSure } from "../src/trials.js";

const SALT = "0123456789abcdef0123456789abcdef";
const NOW = 1798350000000;
const NETS = 20000;
// One address in each of many networks.
const ipOf = (i) => `10.${Math.floor(i / 256) % 256}.${i % 256}.${1 + (i % 250)}`;
const near = (got, want, off, what) => assert.ok(Math.abs(got - want) <= off, `${what}: ${got} is not ${want}`);
const planOf = (now, more = {}) => normalizePlan({ salt: SALT, on: true, now, ...more });
const EVEN = { "*": [0.5, 0.5] };
const THIRDS = { "*": [0.3334, 0.3333, 0.3333] };
// An address of each group, by a plan with 2 in 10 for research.
const inGroup = (group, skip = 0) => {
  for (let i = 0; ; i++) if (groupOf(ipOf(i), 2) === group && skip-- === 0) return ipOf(i);
};

test("the groups are 10, 20 and 70 in 100, and the first is who the waiting leaves alone", () => {
  assert.equal(TRIALS.asItWas, PATIENCE.holdout);
  const seen = [0, 0, 0, 0];
  for (let i = 0; i < NETS; i++) {
    const group = groupOf(ipOf(i), 2);
    seen[group]++;
    assert.equal(group === 1, isHeldOut(ipOf(i)));
    // A larger research group only takes from the learned one.
    const more = groupOf(ipOf(i), 3);
    assert.ok(more === group || (group === 3 && more === 2), `${group} ${more}`);
    if (group !== 1) assert.equal(groupOf(ipOf(i), 0), 3);
  }
  [0, 0.1, 0.2, 0.7].forEach((share, group) => near(seen[group] / NETS, share, 0.01, `group ${group}`));
});

test("a visitor is a network, and its name gives no address away", () => {
  const name = namer(SALT);
  assert.equal(name("192.0.2.7"), Buffer.from(hmac(SALT, utf8("visitor|192.0.2"))).toString("hex").slice(0, 12));
  assert.equal(name("192.0.2.7"), name("192.0.2.200"));
  assert.notEqual(name("192.0.2.7"), name("192.0.3.7"));
  assert.equal(name("2001:db8:abcd:12::1"), name("2001:db8:abcd:ffff:1:2:3:4"));
  assert.notEqual(namer("f".repeat(32))("192.0.2.7"), name("192.0.2.7"));
  // More of them than are remembered, and the salt changed in between.
  const all = new Set(Array.from({ length: 3000 }, (_, i) => namer(SALT)(ipOf(i))));
  assert.equal(all.size, 3000);
  assert.equal(namer(SALT)("192.0.2.7"), name("192.0.2.7"));
});

test("the same visitor gets the same choice, and two places have nothing to do with each other", () => {
  const plan = planOf({ "old.wait": THIRDS, "old.names": THIRDS, "old.lead": EVEN });
  const both = Array.from({ length: 3 }, () => [0, 0, 0]);
  let n = 0;
  for (let i = 0; i < NETS; i++) {
    const got = choose(plan, "old", { ip: ipOf(i), now: NOW });
    if (i % 50 === 0) assert.deepEqual(choose(plan, "old", { ip: ipOf(i).replace(/\d+$/, "254"), now: NOW + 9e8 }), got);
    if (got.group === 1) {
      assert.deepEqual(got.choice, { wait: 0, names: 0, lead: 0, note: 0 });
      continue;
    }
    n++;
    both[got.choice.wait][got.choice.names]++;
  }
  for (const row of both) for (const cell of row) near(cell / n, 1 / 9, 0.01, "a pair");
});

test("a choice comes as often as its share says, and when shares move few visitors change", () => {
  const name = namer(SALT);
  const before = [0.5, 0.3, 0.2];
  // One grows, the others give up as much each for what they had.
  const after = [0.6, 0.24, 0.16];
  const seen = [0, 0, 0];
  let changed = 0;
  for (let i = 0; i < NETS; i++) {
    const c = pickBy(before, name(ipOf(i)), "old.wait");
    seen[c]++;
    const then = pickBy(after, name(ipOf(i)), "old.wait");
    if (then !== c) {
      changed++;
      assert.equal(then, 0, "only to the one that grew");
    }
  }
  seen.forEach((many, c) => near(many / NETS, before[c], 0.012, `choice ${c}`));
  near(changed / NETS, 0.1, 0.012, "changed");
  for (let i = 0; i < 500; i++) assert.equal(pickBy([0, 0.4, 0], name(ipOf(i)), "old.wait"), 1);
  assert.equal(pickBy([0, 0], "a1b2c3d4e5f6", "old.lead"), 0);
});

test("research gets every choice in use alike, the learned group none with a share of 0, and a kind of bot its own", () => {
  const plan = planOf({ "old.wait": { "*": [0.7, 0, 0.3], Nmap: [0, 1, 0] }, "sent.wait": { "*": [0, 1], Nmap: [1, 0] } });
  const seen = { 2: [0, 0, 0], 3: [0, 0, 0] };
  for (let i = 0; i < NETS; i++) {
    const { group, choice } = choose(plan, "old", { ip: ipOf(i), bot: "zgrab", now: NOW });
    if (group > 1) seen[group][choice.wait]++;
    if (i > 2000) continue;
    const nmap = choose(plan, "old", { ip: ipOf(i), bot: "Nmap", now: NOW });
    if (group === 2) assert.equal(nmap.choice.wait, choice.wait);
    if (group === 3) {
      assert.equal(nmap.choice.wait, 1);
      // A part without a row only has lists for everybody.
      assert.equal(choose(plan, "sent", { ip: ipOf(i), bot: "Nmap", now: NOW }).choice.wait, 1);
    }
  }
  const all = (group) => seen[group].reduce((a, b) => a + b);
  seen[2].forEach((many) => near(many / all(2), 1 / 3, 0.025, "research"));
  assert.equal(seen[3][1], 0);
  near(seen[3][0] / all(3), 0.7, 0.012, "learned");
  // A kind of bot with a name that every object has goes by the list for everybody.
  for (const bot of ["constructor", "__proto__", "", undefined]) assert.ok(choose(plan, "old", { ip: inGroup(3), bot, now: NOW }).choice.wait !== 1);
});

test("a list shorter than the catalogue: research gets only what is in use, and a longer one is a matter for the plan", () => {
  const plan = planOf({ "old.wait": EVEN });
  for (let i = 0; i < 3000; i++) assert.ok(choose(plan, "old", { ip: ipOf(i), now: NOW }).choice.wait < 2);
  assert.equal(chanceOf(plan, "old.wait", "", 2), 0);
});

test("the chance is how often it really happens", () => {
  const plan = planOf({ "old.wait": { "*": [0.6, 0.3, 0.1], Nmap: [0.2, 0.2, 0.6] } });
  near(chanceOf(plan, "old.wait", "zgrab", 0), (2 / 3 + 7 * 0.6) / 9, 1e-12, "as written down");
  for (const [bot, list] of [["zgrab", "*"], ["Nmap", "Nmap"]]) {
    const seen = [0, 0, 0];
    let n = 0;
    for (let i = 0; i < NETS; i++) {
      const { group, choice } = choose(plan, "old", { ip: ipOf(i), bot, now: NOW });
      if (group === 1) continue;
      n++;
      seen[choice.wait]++;
    }
    const chances = [0, 1, 2].map((c) => chanceOf(plan, "old.wait", bot, c));
    near(chances.reduce((a, b) => a + b), 1, 1e-9, list);
    seen.forEach((many, c) => near(many / n, chances[c], 0.015, `${bot} ${c}`));
  }
  // Put back, it is choice 0 for the learned group alone. Turned off, it is for everybody.
  const back = planOf({ "old.wait": THIRDS }, { pins: { "old.wait": 1800942000 } });
  near(chanceOf(back, "old.wait", "", 0), (2 / 3 + 7) / 9, 1e-9, "put back");
  near(chanceOf(back, "old.wait", "", 1), 2 / 27, 1e-9, "put back");
  assert.deepEqual([0, 1].map((c) => chanceOf({ on: false, research: 2, now: { "old.wait": EVEN } }, "old.wait", "", c)), [1, 0]);
  assert.equal(chanceOf(back, "old.lead", "", 0), null);
  assert.equal(chanceOf(back, "no.place", "", 0), null);
  // A row of the plans, which has no pins of its own.
  assert.equal(chanceOf({ on: true, research: 0, now: { "map.lead": { "*": [1, 0] } } }, "map.lead", "Nmap", 0), 1);
});

test("without a plan, before the part is in it, and turned off, it is choice 0 for whoever is new and nobody counts", () => {
  const zeros = { wait: 0, names: 0, lead: 0, note: 0 };
  // The slot is only recorded where it is in the plan.
  const on = { wait: true, names: true, lead: true, note: false };
  const texts = { note: "" };
  const ready = normalizePlan({ salt: SALT, on: true });
  const off = planOf({ "old.wait": { "*": [0, 0, 1] } }, { on: false });
  const starts = planOf({ "old.wait": { "*": [0, 0, 1] } }, { from: NOW + 1, was: { research: 2, now: {} } });
  for (const plan of [null, ready, off, starts, planOf({ "map.wait": EVEN })]) {
    for (let i = 0; i < 50; i++) assert.deepEqual(choose(plan, "old", { ip: ipOf(i), now: NOW }), { group: 0, choice: zeros, on, texts, old: null, pack: 2 ** 40 });
    // Whoever has something written down keeps it, also where the plan was lost. Turned off, that is how it was for all,
    // and is written down, as it is what they saw last.
    const stored = pack(3, [2, 1, 1]);
    const holds = { group: 3, choice: { wait: 2, names: 1, lead: 1, note: 0 }, on, texts, old: null, pack: stored };
    assert.deepEqual(choose(plan, "old", { ip: ipOf(1), stored, now: NOW }), plan === off ? { group: 0, choice: zeros, on, texts, old: null, pack: pack(3, [0, 0, 0]) } : holds);
  }
  assert.equal(choose(starts, "old", { ip: inGroup(3), now: NOW + 1 }).choice.wait, 2);
  assert.deepEqual(choose(starts, "nothing", { ip: ipOf(1), now: NOW }), { group: 0, choice: {}, on: {}, texts: {}, old: null, pack: 2 ** 40 });
  // Somebody without an address cannot be told from anybody else.
  for (const ip of ["", null, undefined]) assert.deepEqual(choose(planOf({ "old.wait": { "*": [0, 0, 1] } }), "old", { ip, now: NOW }).choice, zeros);
});

test("a row from before keeps its way until it is gone, unless the owner turned it off", () => {
  const plan = planOf({ "old.wait": { "*": [0, 0, 1] }, "old.names": THIRDS, "old.lead": EVEN });
  for (const its of [plan, null, normalizePlan({ salt: SALT, on: true })]) {
    for (const stored of [0, 1, 2]) assert.deepEqual(choose(its, "old", { ip: inGroup(3), stored, now: NOW }), { group: 0, choice: { wait: 0, names: 0, lead: 0, note: 0 }, on: { wait: false, names: false, lead: false, note: false }, texts: { note: "" }, old: stored, pack: stored });
  }
  const { old, choice, pack: kept } = choose({ ...plan, on: false }, "old", { ip: inGroup(3), stored: 2, now: NOW });
  assert.deepEqual([old, choice.wait, kept], [null, 0, pack(0, [0, 0, 0])]);
});

test("what is in a visitor's row holds, whatever the lists say by then", () => {
  const plan = planOf({ "old.wait": { "*": [1, 0, 0] }, "old.names": { "*": [1, 0, 0] }, "old.lead": { "*": [1, 0] } });
  const stored = pack(3, [2, 1, 1]);
  assert.deepEqual(choose(plan, "old", { ip: inGroup(1), stored, now: NOW }), { group: 3, choice: { wait: 2, names: 1, lead: 1, note: 0 }, on: { wait: true, names: true, lead: true, note: false }, texts: { note: "" }, old: null, pack: stored });
  // A choice of a later version, after going back to this one.
  const later = pack(2, [9, 1, 0]);
  const got = choose(plan, "old", { ip: inGroup(2), stored: later, now: NOW });
  assert.deepEqual([got.group, got.choice.wait, got.pack], [2, 0, pack(2, [0, 1, 0])]);
  // What is written with the first row is what the visitor got.
  const first = choose(planOf({ "old.wait": THIRDS, "old.lead": EVEN }), "old", { ip: inGroup(3), now: NOW });
  assert.deepEqual(unpack(first.pack), { group: 3, choices: [first.choice.wait, 0, first.choice.lead, 0], old: null });
});

test("a place that was put back is choice 0 at once, also with a row, and research ignores that", () => {
  const now = { "old.wait": { "*": [0, 0, 1] }, "old.lead": { "*": [0, 1] } };
  // Its time is long over: only the daily step ends it.
  const plan = planOf(now, { pins: { "old.wait": 5 } });
  const learned = inGroup(3);
  assert.deepEqual(choose(planOf(now), "old", { ip: learned, now: NOW }).choice, { wait: 2, names: 0, lead: 1, note: 0 });
  assert.deepEqual(choose(plan, "old", { ip: learned, now: NOW }).choice, { wait: 0, names: 0, lead: 1, note: 0 });
  const stored = pack(3, [2, 0, 1]);
  const got = choose(plan, "old", { ip: learned, stored, now: NOW });
  // It is written down, so once the time for that is over it does not change a second time.
  assert.deepEqual([got.choice.wait, got.choice.lead, got.on.wait, got.pack], [0, 1, true, pack(3, [0, 0, 1])]);
  assert.equal(choose(planOf(now), "old", { ip: learned, stored: got.pack, now: NOW }).choice.wait, 0);
  assert.equal(choose(plan, "old", { ip: inGroup(2), stored: pack(2, [2, 0, 1]), now: NOW }).choice.wait, 2);
  for (let i = 0; i < 30; i++) assert.deepEqual(choose(plan, "old", { ip: inGroup(2, i), now: NOW }), choose(planOf(now), "old", { ip: inGroup(2, i), now: NOW }));
});

test("until its moment the plan before holds, with its lists and its research group", () => {
  const was = { research: 0, now: { "sent.wait": { "*": [1, 0] } } };
  const plan = planOf({ "sent.wait": { "*": [0, 1] } }, { research: 3, from: NOW, was });
  for (let i = 0; i < 300; i++) {
    const before = choose(plan, "sent", { ip: ipOf(i), now: NOW - 1 });
    const after = choose(plan, "sent", { ip: ipOf(i), now: NOW });
    assert.deepEqual([before.choice.wait, before.group === 2], [0, false]);
    assert.equal(after.group, groupOf(ipOf(i), 3));
    if (after.group === 3) assert.equal(after.choice.wait, 1);
  }
});

test("whoever is named in the plan keeps the choice it saw, before and after the change", () => {
  const ips = [inGroup(1), inGroup(2), inGroup(3)];
  const kept = { files: Object.fromEntries(ips.map((ip) => [namer(SALT)(ip), 0])) };
  const plan = planOf({ "files.beside": { "*": [0, 1] } }, { kept, from: NOW, was: { research: 2, now: { "files.beside": { "*": [0, 1] } } } });
  for (const now of [NOW - 1, NOW]) {
    for (const ip of ips) assert.equal(choose(plan, "files", { ip, now }).choice.beside, 0);
    assert.equal(choose(plan, "files", { ip: inGroup(3, 1), now }).choice.beside, 1);
  }
  // Group 1 has everything as it was, whatever the plan says.
  const wrong = planOf({ "files.beside": EVEN }, { kept: { files: { [namer(SALT)(ips[0])]: 1 } } });
  assert.equal(choose(wrong, "files", { ip: ips[0], now: NOW }).choice.beside, 0);
});

test("a place is off at a host that lacks what it needs, and one that is not in the plan is not recorded", () => {
  const plan = planOf({ "old.wait": { "*": [0, 0, 1] }, "old.names": { "*": [0, 0, 1] } });
  const at = (...there) => choose(plan, "old", { ip: inGroup(3), can: (need) => there.includes(need), now: NOW });
  for (const there of [[], ["api"], ["api", "backup"], ["backup", "line"], ["api", "backup", "ci"]]) assert.deepEqual([at(...there).choice.names, at(...there).on.names, at(...there).choice.wait], [0, false, 2], String(there));
  for (const there of [["api", "backup", "line"], ["api", "ci", "code"]]) assert.deepEqual([at(...there).choice.names, at(...there).on.names], [2, true], String(there));
  // What cannot be seen at this host is written down all the same, as the visitor may see it at another one.
  assert.deepEqual([at("api").on.lead, unpack(at("api").pack).choices], [false, [2, 2, 0, 0]]);
});

test("the stored number goes there and back", () => {
  for (const group of [0, 1, 2, 3]) {
    for (const choices of [[0, 0, 0, 0], [254, 254, 254, 254], [1, 0, 254, 3], [0, 0, 0, 1]]) {
      const number = pack(group, choices);
      assert.ok(Number.isSafeInteger(number) && number >= 2 ** 40 && number < 2 ** 43);
      assert.deepEqual(unpack(number), { group, choices, old: null });
    }
  }
  assert.equal(pack(3, [2, 1]), 2 ** 40 + 3 * 2 ** 41 + 2 + 256);
  for (const number of [0, 1, 3, 2 ** 40 - 1]) assert.deepEqual(unpack(number), { group: 0, choices: [0, 0, 0, 0], old: number });
  for (const bad of [-1, NaN, 1.5, Infinity, 2 ** 45, "7", undefined]) assert.equal(unpack(bad).old, 0, String(bad));
  assert.equal(pack(9, [-1, 999, NaN, 1.5]), 2 ** 40);
});

test("the recorded number goes there and back, beside the page tests", () => {
  for (const part of Object.keys(PARTS)) {
    const ids = PARTS[part].places.map(({ id }) => id);
    for (const group of [0, 1, 2, 3]) {
      const given = { group, choice: Object.fromEntries(ids.map((id, i) => [id, 254 - i])), on: Object.fromEntries(ids.map((id) => [id, true])) };
      const code = codeOf(part, given, ids);
      for (const tests of [0, 3]) {
        const double = tests + 4 * code;
        assert.ok(Number.isSafeInteger(double) && double < 2 ** 43 && (double & 3) === tests);
        assert.deepEqual(readCode(Math.floor(double / 4)), { group, part, choices: [0, 1, 2, 3].map((i) => (i < ids.length ? 254 - i : null)) });
      }
    }
  }
  const given = { group: 3, choice: { wait: 2, names: 1, lead: 0 }, on: { wait: true, names: false, lead: true } };
  assert.equal(codeOf("old", given, ["wait"]), 3 + 4 * (2 + 32 * 3));
  assert.deepEqual(readCode(codeOf("old", given, ["wait", "names", "lead", "other"])).choices, [2, null, 0, null]);
  // An answer that showed nothing is still one of its part and group.
  assert.deepEqual(readCode(codeOf("old", given)), { group: 3, part: "old", choices: [null, null, null, null] });
  // What choose() gives goes in as it is.
  const got = choose(planOf({ "map.wait": EVEN }), "map", { ip: inGroup(3), now: NOW });
  assert.deepEqual(readCode(codeOf("map", got, ["wait", "lead"])), { group: 3, part: "map", choices: [got.choice.wait, null, null, null] });
  assert.equal(codeOf("nothing", given, ["wait"]), 0);
  for (const bad of [0, -4, 1.5, NaN, 2 ** 40, 3, 4 * 31, "9", null]) assert.equal(readCode(bad), null, String(bad));
});

test("the first page of a name goes into one row with the line that it shows, and both come back", () => {
  for (const [part, id] of [["api", "notice"], ["backup", "line"], ["ci", "line"]]) {
    for (const group of [0, 1, 2, 3]) {
      for (const [line, wait] of [[0, 0], [7, 1], [254, 254]]) {
        const given = { group, choice: { [id]: line }, on: { [id]: true } };
        const code = codeOf(part, given, [id], { group, choice: { wait } });
        assert.ok(Number.isSafeInteger(3 + 4 * code) && code < 2 ** 39);
        assert.deepEqual(readCode(code), { group, part, choices: [line, null, null, null], first: { group, part: "front", choices: [wait, null, null, null] } });
        // Without it the number is what it always was.
        assert.deepEqual(readCode(codeOf(part, given, [id])), { group, part, choices: [line, null, null, null] });
        assert.equal(codeOf(part, given, [id], null), group + 4 * (PARTS[part].no + 32 * (line + 1)));
      }
    }
  }
  // A part with places of its own has no room for it.
  const old = { group: 3, choice: { wait: 1, note: 4 }, on: {} };
  assert.equal(codeOf("old", old, ["wait", "note"], { group: 3, choice: { wait: 1 } }), codeOf("old", old, ["wait", "note"]));
  assert.deepEqual(readCode(codeOf("old", old, ["wait", "note"])).choices, [1, null, null, 4]);
  assert.deepEqual(readCode(codeOf("front", { group: 2, choice: { wait: 1 } }, ["wait"])), { group: 2, part: "front", choices: [1, null, null, null] });
});

test("a fingerprint is of what a choice is", () => {
  for (const { part, id, choices } of Object.values(PLACES)) for (let c = 0; c < choices.length; c++) assert.match(printOf(part, id, c), /^[0-9a-f]{16}$/);
  for (const [part, id, c] of [["old", "wait", 9], ["old", "nothing", 0], ["constructor", "x", 0], ["old", "wait", "length"]]) assert.equal(printOf(part, id, c), "");
});

test("a damaged plan becomes a safe one, or none", () => {
  for (const bad of [null, undefined, 7, "x", [], {}, { salt: "short" }, { salt: SALT.toUpperCase() }, { salt: 7 }]) assert.equal(normalizePlan(bad), null);
  const empty = { v: 1, salt: SALT, on: false, texts: false, asOf: "", research: 2, now: {}, from: 0, was: null, pins: {}, kept: { sent: {}, files: {}, onward: {}, front: {} }, want: { on: false, research: 2 }, pressed: null };
  assert.deepEqual(normalizePlan({ salt: SALT }), empty);
  for (const asOf of ["2026-02-30", "2026-13-01", "9999-99-99", "2027-02-29", "2026-00-10", "2026-04-31"]) assert.equal(normalizePlan({ salt: SALT, asOf }).asOf, "", asOf);
  for (const asOf of ["2028-02-29", "2026-12-31", "2026-04-30"]) assert.equal(normalizePlan({ salt: SALT, asOf }).asOf, asOf);
  assert.deepEqual(normalizePlan({ salt: SALT, pressed: { at: 5, why: "back", key: "old.wait", more: 1 } }).pressed, { at: 5, why: "back", key: "old.wait" });
  for (const pressed of [7, [], { at: 0, why: "back" }, { at: 5, why: "daily" }]) assert.equal(normalizePlan({ salt: SALT, pressed }).pressed, null);
  assert.deepEqual(normalizePlan({ salt: SALT, on: "yes", asOf: "now", research: 9, now: [1], from: -1, was: 7, pins: [], kept: 3, want: { on: 1, research: 2.5 } }), empty);
  const damaged = JSON.parse(`{ "salt": "${SALT}", "on": true, "research": 3, "from": 5,
    "now": { "__proto__": { "*": [1, 0] }, "no.place": { "*": [1, 0] }, "old.wait": { "*": [1, 1, 1, 1, 9], "Nmap": [0.2, 0.3, 0.5], "short": [0.5, 0.5], "none": [0, null, 1], "__proto__": [0, 0, 1] },
      "old.names": { "Nmap": [1, 0, 0] }, "old.lead": { "*": [0.5, "x"] }, "map.lead": { "*": [0, 0, 1] }, "map.wait": { "*": [-1, 2] }, "vite.wait": { "*": [] }, "sent.wait": { "*": [0.5, 0.5], "Nmap": [1, 0] } },
    "was": { "research": -1, "now": { "sent.wait": { "*": [1, 0] }, "x": 1 } },
    "pins": { "old.wait": 7, "old.lead": "7", "x": 7, "__proto__": 7 },
    "kept": { "files": { "a1b2c3d4e5f6": 1, "a1b2c3d4e5f7": 5, "xyz": 0, "__proto__": 0 }, "old": { "a1b2c3d4e5f6": 1 } } }`);
  const plan = normalizePlan(damaged);
  const third = 1 / 3;
  assert.deepEqual(plan, {
    v: 1, salt: SALT, on: true, texts: false, asOf: "", research: 3, from: 5,
    now: { "old.wait": { "*": [third, third, third], Nmap: [0.2, 0.3, 0.5] }, "map.lead": { "*": [1, 0] }, "sent.wait": { "*": [0.5, 0.5] } },
    was: { research: 2, now: { "sent.wait": { "*": [1, 0] } } }, pins: { "old.wait": 7 }, kept: { sent: {}, files: { a1b2c3d4e5f6: 1 }, onward: {}, front: {} }, want: { on: true, research: 3 }, pressed: null,
  });
  assert.deepEqual(normalizePlan(JSON.parse(JSON.stringify(plan))), plan, "and stays as it is");
  // No more than so many visitors and kinds of bots.
  const many = Object.fromEntries(Array.from({ length: TRIALS.kept + 9 }, (_, i) => [i.toString(16).padStart(12, "0"), i % 2]));
  const bots = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`bot ${i}`, [0.5, 0.5]]));
  const large = normalizePlan({ salt: SALT, kept: { sent: many, files: many, onward: many, front: many }, now: { "old.lead": { "*": [1, 0], ...bots } } });
  // So many for each part: a busy one takes no room from the others.
  assert.deepEqual(Object.values(large.kept).map((one) => Object.keys(one).length), [TRIALS.kept, TRIALS.kept, TRIALS.kept, TRIALS.kept]);
  assert.equal(Object.keys(large.now["old.lead"]).length, TRIALS.kinds + 1);
});

test("a damaged board becomes a safe one, or none", () => {
  for (const bad of [null, undefined, 7, "x", []]) assert.equal(normalizeBoard(bad), null);
  assert.deepEqual(normalizeBoard({}), { v: 1, salt: "", at: 0, day: "", sums: "", places: {}, tiles: { mix: null, was: null, running: 0, won: 0, dropped: 0, visitors: 0 } });
  const entry = {
    state: "won", ending: "", since: "2026-12-29", held: 4, looks: 3, lead: 2, sure: 0.997, low: [0, 0, 1], lost: 0, dropped: [1], wonDay: "2027-01-19", confirmed: null, from: null, uneven: false, perDay: 98.5, cv: 2.4, visitors: 812,
    next: { "*": [0, 0, 1], Nmap: [0, 0, 1] }, gain: { from: -0.05, to: 0.6 }, choices: [{ n: 300, whole: 41000.5, each: 8100, onward: 0.34, share: 0 }, { n: 212, whole: 1, each: 1, onward: 0, share: 0 }, { n: 300, whole: 2, each: 2, onward: 1, share: 1 }],
  };
  const good = { v: 1, salt: SALT, at: 1798350000, day: "2027-01-20", sums: "2027-01-20", places: { "old.wait": entry }, tiles: { mix: { n: 400, from: -0.1, to: 0.3 }, was: null, running: 5, won: 1, dropped: 1, visitors: 9000 } };
  assert.deepEqual(normalizeBoard(JSON.parse(JSON.stringify(good))), good);
  const odd = normalizeBoard({ places: { "old.wait": { state: "running", lead: 7, sure: 2, low: [1, "x", -1, 4], lost: -1, dropped: [1, 1, 9, "0"], wonDay: "<b>", from: "<b>", gain: { from: 1 }, choices: [null, { n: -1, onward: 3, share: NaN }], next: { "*": "x" } }, "old.lead": { state: "<script>" }, "no.place": entry }, tiles: { mix: { n: 1, from: "0", to: 1 }, won: -1 } });
  assert.deepEqual(Object.keys(odd.places), ["old.wait"]);
  const none = { n: 0, whole: 0, each: 0, onward: 0, share: 0 };
  assert.deepEqual(odd.places["old.wait"], { state: "running", ending: "", since: "", held: 0, looks: 0, lead: null, sure: null, low: [1, 0, 0], lost: 0, dropped: [1], wonDay: null, confirmed: null, from: null, uneven: false, perDay: 0, cv: null, visitors: 0, next: null, gain: null, choices: [none, none] });
  assert.deepEqual([odd.tiles.mix, odd.tiles.won], [null, 0]);
});

// ---- scores and verdicts ----------------------------------------------------------------------

const dayOf = (i) => new Date(Date.UTC(2027, 0, 1) + i * 86400000).toISOString().slice(0, 10);
const COLUMNS = ["n", "f1", "f2", "fx", "fxx", "gn", "g1", "g2", "gx", "gxx", "rn", "r1", "r2", "nets"];
const SINCE = COLUMNS.slice(5);
// The sums of n visitors who stayed so many seconds each on average, as unevenly as bots do, all weighing the same.
const seen = (n, seconds, more = {}) => {
  const x = n * seconds * 1000;
  const xx = x * seconds * 1000 * (1 + 2.4 ** 2);
  return { n, f1: n, f2: n, fx: x, fxx: xx, gn: n, g1: n, g2: n, gx: x, gxx: xx, rn: n, r1: x, r2: xx, nets: 100, ...more };
};
const running = (place, more = {}) => ({ ...judge(null, { place, day: dayOf(-1), next: dayOf(0), count: PLACES[place].choices.length, sums: [], perDay: 50 }).entry, ...more });
// One more day of a place: `after` days of it are over.
const next = (before, place, after, sums, more = {}) => judge(before, { place, day: dayOf(after - 1), next: dayOf(after), count: sums.length, sums, perDay: 50, ...more });
const whats = (events) => events.map(({ what }) => what);

function dice(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296 || 1e-12;
  };
}
// How long one visitor stays: most for 3 to 30 seconds, a few for minutes.
function stay(u, longer, stayers) {
  if (u() < stayers) return Math.min(TRIALS.capMs, longer * (30000 - 330000 * Math.log(u())));
  const v = u();
  let answers = 1;
  while (u() < 0.35) answers++;
  return longer * (v < 0.38 ? 3000 : v < 0.65 ? 8000 : v < 0.87 ? 15000 : 30000) * answers * (0.9 + 0.2 * u());
}
// A place over many days, picked by the lists that come out of its own sums. `longer`: by how much each choice holds
// them longer. `each` gets what stands at the end of a day. With `verdicts: false` it only ever learns.
function live({ place, seed, perDay, days = TRIALS.endDays, longer = [], stayers = () => 0.08, verdicts = true, each = () => false }) {
  const u = dice(seed);
  const sums = PLACES[place].choices.map(() => Object.fromEntries(COLUMNS.map((name) => [name, 0])));
  const count = sums.length;
  const fade = 0.5 ** (1 / TRIALS.half);
  let entry = running(place);
  let lists = listsFor(place, entry, { count });
  const events = [];
  for (let d = 0; d < days; d++) {
    const plan = planOf({ [place]: lists });
    const weights = sums.map((_, c) => 1 / chanceOf(plan, place, "", c));
    for (const one of sums) for (const [name, by] of [["f1", fade], ["fx", fade], ["fxx", fade], ["f2", fade ** 2]]) one[name] *= by;
    const mean = perDay * 0.9 * (d % 7 < 5 ? 1.15 : 0.625);
    const many = Math.round(mean + Math.sqrt(-2 * mean * Math.log(u())) * Math.cos(2 * Math.PI * u()));
    for (let i = 0; i < many; i++) {
      const research = u() < 2 / 9;
      let c = research ? Math.floor(u() * count) : 0;
      if (!research) for (let left = u(); c < count - 1 && (left -= lists["*"][c]) >= 0; ) c++;
      const [x, g, one] = [stay(u, longer[c] || 1, stayers(d)), weights[c], sums[c]];
      one.n++, one.gn++;
      one.f1 += g, one.f2 += g * g, one.fx += g * x, one.fxx += g * x * x;
      one.g1 += g, one.g2 += g * g, one.gx += g * x, one.gxx += g * x * x;
      if (research) one.rn++, one.nets++, (one.r1 += x), (one.r2 += x * x);
    }
    if (verdicts) {
      const got = next(entry, place, d + 1, sums, { perDay });
      if (got.entry.since !== entry.since || got.entry.wonDay !== entry.wonDay) for (const one of sums) for (const name of SINCE) one[name] = 0;
      entry = got.entry;
      events.push(...got.events);
    }
    lists = listsFor(place, entry, { count, chances: chancesAt(place, entry.dropped, sums) });
    if (each({ d, list: lists["*"], entry, sums, weights })) break;
  }
  return { entry, events };
}

test("what is believed of a choice: its mean, and how far that may be off", () => {
  const [a, b] = beliefsOf([seen(100, 20), seen(400, 20)]);
  near(a.mean, 20000, 1e-6, "mean");
  near(a.error, 20000 * 2.4 / 10, 1e-6, "of 100");
  near(b.error, a.error / 2, 1e-6, "of four times as many");
  assert.deepEqual([a.n, b.n], [100, 400]);
  // Visitors that weigh more than others are worth fewer.
  near(beliefsOf([seen(100, 20, { f2: 400 }), seen(400, 20)])[0].error, a.error * 2, 1e-6, "uneven weights");
  // A choice where all happened to stay alike is no steadier than the others, and never more than a quarter of its mean.
  const flat = seen(50, 20, { fxx: 50 * 20000 ** 2 });
  near(beliefsOf([flat, seen(50, 20)])[0].error, (20000 * 2.4) / Math.sqrt(100), 1e-6, "with the others");
  near(beliefsOf([flat, flat])[0].error, 5000 / Math.sqrt(50), 1e-6, "all alike");
  // Nobody saw it: anything may be true.
  const none = seen(0, 0);
  assert.deepEqual(beliefsOf([seen(100, 20), none])[1], { n: 0, mean: 20000, error: 20000 });
  assert.deepEqual(beliefsOf([none, none]), [{ n: 0, mean: 0, error: 1000 }, { n: 0, mean: 0, error: 1000 }]);
  // One kind of bot is pulled towards all of them with the weight of 30 visitors.
  const all = beliefsOf([seen(1000, 20), seen(1000, 40)]);
  const [kind, unseen] = beliefsOf([seen(30, 60), none], all);
  near(kind.mean, 40000, 1e-6, "halfway");
  near(kind.error, (60000 * 2.4) / Math.sqrt(60), 1e-6, "with 30 more");
  near(unseen.mean, 40000, 1e-6, "only what is known of all");
});

test("how likely each choice is the best", () => {
  const believed = (...list) => list.map((one) => one && { n: 100, mean: one[0], error: one[1] });
  near(chancesOf(believed([10, 3], [16, 4]))[1], 0.8849303, 1e-6, "two");
  assert.deepEqual(chancesOf(believed([5, 1], [5, 1])).map((p) => Math.round(p * 1e6) / 1e6), [0.5, 0.5]);
  for (const p of chancesOf(believed([5, 1], [5, 1], [5, 1], [5, 1]))) near(p, 0.25, 1e-9, "four alike");
  assert.deepEqual(chancesOf(believed([1, 1], null)), [1, 0]);
  assert.deepEqual(chancesOf(believed(null, null)), [0, 0]);
  const [first, gone, last] = chancesOf(believed([10, 3], null, [16, 4]));
  near(last, 0.8849303, 1e-6, "without the one that was dropped");
  assert.equal(gone, 0);
  near(first + last, 1, 1e-12, "together");
  // Against drawing half a million times, also where one is known far better than the others.
  const u = dice(7);
  const normal = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
  for (const list of [[[10, 1], [11, 2], [9, 3]], [[10, 0.5], [10.5, 4], [12, 1]], [[20, 5], [30, 6], [25, 5], [10, 9]]]) {
    const wins = list.map(() => 0);
    for (let i = 0; i < 200000; i++) {
      const drawn = list.map(([mean, error]) => mean + error * normal());
      wins[drawn.indexOf(Math.max(...drawn))]++;
    }
    const fine = chancesOf(believed(...list));
    const coarse = chancesOf(believed(...list), { coarse: true });
    near(fine.reduce((a, b) => a + b), 1, 1e-12, "together");
    fine.forEach((p, c) => near(p, wins[c] / 200000, 0.004, "fine"));
    coarse.forEach((p, c) => near(p, fine[c], 0.005, "coarse"));
  }
  // Too few of one that is still alive: nothing can be said.
  assert.equal(chancesAt("old.wait", [], [seen(100, 20), seen(29, 20), seen(100, 20)]), null);
  assert.equal(chancesAt("old.wait", [1], [seen(100, 20), seen(29, 20), seen(100, 20)])[1], 0);
});

test("shares keep to their limits, and make 1", () => {
  const all = (n) => Array(n).fill(true);
  assert.deepEqual(sharesFrom(null, all(2)), [0.5, 0.5]);
  assert.deepEqual(sharesFrom(null, all(3)), [0.3334, 0.3333, 0.3333]);
  assert.deepEqual(sharesFrom([0.99, 0.01], all(2)), [0.7, 0.3]);
  assert.deepEqual(sharesFrom([1, 0, 0], all(3)), [0.7, 0.15, 0.15]);
  assert.deepEqual(sharesFrom([0.65, 0.34, 0.01], all(3)), [0.605, 0.295, 0.1]);
  assert.deepEqual(sharesFrom([0.2, 0, 0.8], [true, false, true]), [0.3, 0, 0.7]);
  assert.deepEqual(sharesFrom(null, [false, true, false]), [0, 1, 0]);
  assert.deepEqual(sharesFrom(null, [false, false]), [1, 0]);
  assert.deepEqual(sharesFrom([NaN, NaN], all(2)), [0.5, 0.5]);
  const u = dice(3);
  for (let i = 0; i < 3000; i++) {
    const n = 2 + Math.floor(u() * 14);
    const drawn = Array.from({ length: n }, () => u() ** 6);
    const alive = drawn.map((_, c) => c < 2 || u() < 0.8);
    const sum = drawn.reduce((a, b, c) => a + (alive[c] ? b : 0), 0);
    const list = sharesFrom(drawn.map((p, c) => (alive[c] ? p / sum : 0)), alive);
    const living = alive.filter(Boolean).length;
    assert.equal(list.reduce((a, b) => a + Math.round(b * 1e4), 0), 10000);
    list.forEach((share, c) => assert.ok(alive[c] ? share >= Math.min(0.1, 1 / living) - 1e-4 && share <= 0.7 : share === 0, `${list}`));
  }
});

test("a choice that is twice as good gets more and more, and never all while nothing is decided", () => {
  for (const perDay of [100, 20]) {
    for (const [place, longer, least] of [["old.lead", [1, 2], 0.3], ["old.wait", [1, 1, 2], 0.1]]) {
      const best = longer.length - 1;
      const share = { 1: 0, 3: 0, 7: 0, 14: 0 };
      for (let seed = 1; seed <= 20; seed++) {
        live({ place, seed: seed * 101, perDay, days: 14, longer, verdicts: false, each: ({ d, list }) => {
          assert.ok(Math.max(...list) <= TRIALS.best && Math.min(...list) >= least, `${list}`);
          if (d + 1 in share) share[d + 1] += list[best] / 20;
        } });
      }
      // With 100 a day it has as much as it may get within days, and with 20 it takes the two weeks.
      const says = `${place} ${perDay} ${JSON.stringify(share)}`;
      if (perDay === 100) assert.ok(share[3] > share[1] && Math.min(share[3], share[7], share[14]) > 0.65, says);
      else assert.ok(share[7] > share[3] && share[14] > share[7] && share[14] > 0.5, says);
    }
  }
});

test("where there is no difference, hardly any winner is named, also when a crowd that stays longer comes", () => {
  const crowd = (d) => (d < 20 ? 0.05 : 0.3);
  for (const place of ["old.lead", "old.wait"]) {
    for (const [stayers, most] of [[undefined, 15], [crowd, 20]]) {
      const many = { won: 0, dropped: 0, uneven: 0 };
      for (let seed = 1; seed <= 300; seed++) {
        const { events } = live({ place, seed: seed * 7919 + 13, perDay: 100, ...(stayers && { stayers }), each: ({ entry }) => entry.state === "won" });
        for (const what of Object.keys(many)) if (whats(events).includes(what)) many[what]++;
      }
      assert.ok(many.won <= most, `${place}: ${many.won} won`);
      assert.ok(many.dropped <= 20, `${place}: ${many.dropped} dropped`);
      assert.ok(many.uneven <= 10, `${place}: ${many.uneven} uneven`);
    }
  }
});

test("what is twice as good is found, about when the page says", () => {
  for (const [place, longer] of [["old.lead", [1, 2]], ["old.wait", [1, 1, 2]]]) {
    const won = [];
    for (let seed = 1; seed <= 60; seed++) {
      live({ place, seed: seed * 31, perDay: 100, longer, each: ({ d, entry }) => entry.state === "won" && won.push([d + 1, entry.lead]) });
    }
    assert.ok(won.length >= 57 && won.filter(([, lead]) => lead === longer.length - 1).length >= 57, `${place}: ${won.length}`);
    const middle = won.map(([day]) => day).sort((a, b) => a - b)[30];
    assert.ok(middle <= 7 * whenSure({ perDay: 100, count: longer.length }).twice, `${place}: day ${middle}`);
  }
});

test("one visitor of half an hour changes no leader and makes no winner", () => {
  for (let seed = 1; seed <= 20; seed++) {
    live({ place: "old.lead", seed: seed * 17, perDay: 100, days: 28, longer: [1, 2], verdicts: false, each: ({ d, sums, weights }) => {
      if (d !== 27) return;
      const sure = chancesAt("old.lead", [], sums);
      // It counts for ten minutes, as much as there can be of one.
      const [g, x] = [weights[0], TRIALS.capMs];
      const more = [{ ...sums[0], n: sums[0].n + 1, f1: sums[0].f1 + g, f2: sums[0].f2 + g * g, fx: sums[0].fx + g * x, fxx: sums[0].fxx + g * x * x }, sums[1]];
      assert.ok(sure[1] > 0.5 && chancesAt("old.lead", [], more)[1] > 0.5, `${sure}`);
    } });
  }
  const x = TRIALS.capMs;
  const calm = seen(60, 15);
  const one = { ...calm, gn: 61, g1: 61, g2: 61, gx: calm.gx + x, gxx: calm.gxx + x * x };
  assert.deepEqual(next(running("old.lead"), "old.lead", 7, [calm, one]).events, []);
});

test("won only on whole weeks, with enough visitors, and from 99.5 of 100", () => {
  const clear = [seen(400, 20), seen(400, 60)];
  const start = running("old.lead");
  for (let after = 1; after < 7; after++) {
    const { entry, events } = next(start, "old.lead", after, clear);
    assert.deepEqual([entry.state, entry.lead, entry.looks, events.length], ["running", 1, 0, 0]);
    assert.ok(entry.sure > 0.999);
  }
  const { entry, events } = next(start, "old.lead", 7, clear, { others: { "old.wait": running("old.wait"), "old.lead": start, "map.wait": { ...start, state: "won" } } });
  assert.deepEqual([entry.state, entry.lead, entry.wonDay, entry.looks, entry.since], ["won", 1, dayOf(6), 1, dayOf(0)]);
  assert.deepEqual(events, [{ place: "old.lead", what: "won", choice: 1, numbers: { sure: 1, visitors: 800, running: 2 } }]);
  assert.deepEqual(listsFor("old.lead", entry, { count: 2, chances: [0.9, 0.1], kinds: { Nmap: [0.9, 0.1] }, crowds: ["Nmap"] }), { "*": [0, 1] });
  // A week whose last day was missed is judged the day after, and the next one on time.
  const late = next(start, "old.lead", 8, [seen(400, 20), seen(400, 20)]).entry;
  assert.equal(late.looks, 1);
  assert.equal(next(late, "old.lead", 9, clear).entry.state, "running");
  assert.equal(next(late, "old.lead", 14, clear).entry.state, "won");
  assert.equal(next(start, "old.lead", 7, [seen(49, 20), seen(400, 90)]).entry.state, "running", "49 visitors");
  const near99 = next(start, "old.lead", 7, [seen(400, 20), seen(400, 29.7)]).entry;
  assert.ok(near99.state === "running" && near99.sure > 0.98 && near99.sure < 0.995, `${near99.sure}`);
  // Under 30 visitors nobody leads yet.
  assert.deepEqual([next(start, "old.lead", 7, [seen(29, 20), seen(400, 60)]).entry].map(({ lead, sure }) => [lead, sure]), [[null, null]]);
});

test("at a door a longer wait does not win by its own seconds while fewer go on from it", () => {
  const start = running("front.wait");
  // So many visitors of each choice, and how many of 100 of them went on.
  const at = (n, was, now) => next(start, "front.wait", 7, [seen(n, 2, { gz: (n * was) / 100 }), seen(n, 5, { gz: (n * now) / 100 })]);
  for (const [was, now] of [[0, 0], [8, 8], [8, 9]]) {
    const { entry, events } = at(400, was, now);
    assert.deepEqual([entry.state, entry.lead, whats(events)], ["won", 1, ["won"]], `${was} and ${now}`);
    assert.deepEqual([events[0].numbers.was, events[0].numbers.now], [was / 100, now / 100]);
  }
  // A little fewer: nothing is decided yet. Surely fewer: it ends, and all get it as it was.
  const less = at(400, 8, 6.5);
  assert.deepEqual([less.entry.state, less.entry.lead, less.events], ["running", 1, []]);
  const lost = at(400, 8, 3);
  assert.deepEqual([lost.entry.state, lost.entry.ending, whats(lost.events), lost.events[0].numbers.ending], ["ended", "fewer", ["ended"], "fewer"]);
  assert.ok(lost.events[0].numbers.sure >= TRIALS.doorSure);
  assert.deepEqual(listsFor("front.wait", lost.entry, { count: 2 }), { "*": [1, 0] });
  assert.equal(normalizeBoard({ places: { "front.wait": lost.entry } }).places["front.wait"].ending, "fewer");
  // With so few visitors nobody can see whether fewer go on.
  assert.equal(at(TRIALS.doorLeast - 1, 0, 0).entry.state, "running");
  assert.equal(at(TRIALS.doorLeast, 0, 0).entry.state, "won");
  // Where the way it was is ahead there is nothing to ask, and no other place asks for it.
  assert.equal(next(start, "front.wait", 7, [seen(400, 5, { gz: 0 }), seen(400, 2, { gz: 40 })]).entry.state, "won");
  const other = next(running("old.lead"), "old.lead", 7, [seen(400, 20, { gz: 40 }), seen(400, 60, { gz: 0 })]);
  assert.deepEqual([other.entry.state, Object.hasOwn(other.events[0].numbers, "was")], ["won", false]);
});

test("a choice is dropped at the second look running, two always stay, and research goes on seeing it", () => {
  const poor = [seen(500, 40), seen(500, 40), seen(500, 12)];
  let { entry, events } = next(running("old.wait"), "old.wait", 7, poor);
  assert.deepEqual([entry.low, entry.dropped, events], [[0, 0, 1], [], []]);
  // In between it did better.
  assert.deepEqual(next(entry, "old.wait", 14, [seen(500, 40), seen(500, 40), seen(500, 38)]).entry.low, [0, 0, 0]);
  assert.equal(next(entry, "old.wait", 8, poor).entry.low[2], 1, "not between the looks");
  ({ entry, events } = next(entry, "old.wait", 14, poor));
  assert.deepEqual([entry.dropped, whats(events), events[0].choice, entry.state], [[2], ["dropped"], 2, "running"]);
  assert.deepEqual(next(running("old.wait", { low: [0, 0, 1] }), "old.wait", 7, [poor[0], poor[1], seen(59, 1)]).entry.dropped, [], "59 visitors");
  // Two that are as poor at once: the fourth choice of the waiting line has to go, then nobody else.
  const four = running("line.way", { low: [1, 1, 1, 0] });
  const last = next(four, "line.way", 7, [seen(500, 11), seen(500, 10), seen(500, 12), seen(500, 40)]);
  assert.equal(last.entry.state, "won", "a winner comes before that");
  const two = next(running("line.way", { low: [1, 1, 0, 0] }), "line.way", 7, [seen(500, 11), seen(500, 10), seen(500, 40), seen(500, 40)]);
  assert.deepEqual([two.entry.dropped, two.entry.state], [[1, 0], "running"]);
  assert.deepEqual(next({ ...two.entry, low: [2, 2, 2, 0] }, "line.way", 14, [seen(500, 11), seen(500, 10), seen(500, 40), seen(500, 41)]).entry.dropped, [1, 0]);

  const lists = listsFor("old.wait", entry, { count: 3, chances: chancesAt("old.wait", entry.dropped, poor) });
  assert.deepEqual(lists, { "*": [0.5, 0.5, 0] });
  const plan = planOf({ "old.wait": lists });
  const many = { 2: [0, 0, 0], 3: [0, 0, 0] };
  for (let i = 0; i < 6000; i++) {
    const { group, choice } = choose(plan, "old", { ip: ipOf(i), now: NOW });
    if (group > 1) many[group][choice.wait]++;
  }
  assert.equal(many[3][2], 0);
  for (const n of many[2]) near(n / many[2].reduce((a, b) => a + b), 1 / 3, 0.05, "research");
});

test("too few visitors start nothing, and only what was confirmed elsewhere is taken over", () => {
  const few = { perDay: 4.9 };
  const none = [seen(0, 0), seen(0, 0)];
  const winner = { ...running("map.lead"), state: "won", lead: 1, wonDay: dayOf(0), confirmed: dayOf(28) };
  const ask = (before, others, more = few) => judge(before, { place: "old.lead", day: dayOf(30), next: dayOf(31), count: 2, sums: none, others, ...more });
  const quiet = ask(null, {});
  assert.deepEqual([quiet.entry.state, quiet.entry.since, quiet.events], ["quiet", "", []]);
  assert.deepEqual(listsFor("old.lead", quiet.entry, { count: 2 }), { "*": [1, 0] });
  assert.equal(ask(quiet.entry, { "map.lead": { ...winner, confirmed: null } }).entry.state, "quiet");
  assert.equal(ask(quiet.entry, { "map.wait": winner }).entry.state, "quiet", "not alike");
  assert.equal(ask(quiet.entry, { "map.lead": { ...winner, state: "running" } }).entry.state, "quiet");
  const taken = ask(quiet.entry, { "map.lead": winner });
  assert.deepEqual([taken.entry.state, taken.entry.lead, taken.entry.from], ["taken", 1, "map.lead"]);
  assert.deepEqual(taken.events, [{ place: "old.lead", what: "taken", choice: 1, numbers: { from: "map.lead" } }]);
  assert.deepEqual(listsFor("old.lead", taken.entry, { count: 2 }), { "*": [0, 1] });
  // Said once, and over when the other place is open again.
  assert.deepEqual(ask(taken.entry, { "map.lead": winner }).events, []);
  assert.equal(ask(taken.entry, {}).entry.state, "quiet");
  // With enough visitors it finds out for itself.
  const own = ask(taken.entry, { "map.lead": winner }, { perDay: 5 });
  assert.deepEqual([own.entry.state, own.entry.since, own.entry.from, whats(own.events)], ["running", dayOf(31), null, ["started"]]);
  // One that runs goes on when fewer come.
  assert.equal(next(running("old.lead"), "old.lead", 10, [seen(40, 20), seen(40, 20)], few).entry.state, "running");
});

test("quiet parts run one place after the other, busy ones all at once", () => {
  const facts = { day: dayOf(0), next: dayOf(1), count: 2, sums: [seen(0, 0), seen(0, 0)], perDay: 50 };
  const first = judge(null, { ...facts, place: "map.wait" }).entry;
  const second = judge(null, { ...facts, place: "map.lead", others: { "map.wait": first } });
  assert.deepEqual([first.state, second.entry.state, second.events], ["running", "waiting", []]);
  assert.deepEqual(listsFor("map.lead", second.entry, { count: 2 }), { "*": [1, 0] });
  for (const state of ["won", "ended", "quiet"]) assert.equal(judge(second.entry, { ...facts, place: "map.lead", others: { "map.wait": { ...first, state } } }).entry.state, "running", state);
  assert.equal(judge(null, { ...facts, place: "map.lead", others: { "vite.wait": first } }).entry.state, "running", "another part");
  assert.equal(judge(null, { ...facts, place: "old.lead", others: { "old.wait": first } }).entry.state, "running");
  // One that has to run again waits for the one that runs by then.
  const lost = { ...first, state: "won", lead: 1, wonDay: dayOf(6) };
  const again = next(lost, "map.wait", 35, [seen(300, 40), seen(300, 20)], { others: { "map.lead": { ...first } } });
  assert.deepEqual([again.entry.state, whats(again.events)], ["waiting", ["unconfirmed"]]);
});

test("three places run at a time, and those with the most visitors", () => {
  const all = Object.fromEntries(WAYS.map(({ key }) => [key, 0]));
  const from = (rates) => [...turnsOf({}, { ...all, ...rates }, dayOf(10))].sort();
  assert.deepEqual(from({}), [], "nobody comes");
  assert.deepEqual(from({ "files.beside": 20, "front.wait": 19, "map.wait": 7, "sent.wait": 6 }), ["files.beside", "front.wait", "map.wait"]);
  assert.deepEqual(from({ "files.beside": 20, "sent.wait": 4.9 }), ["files.beside"]);
  assert.deepEqual(from({ "map.wait": 9, "map.lead": 9, "files.beside": 5 }), ["files.beside", "map.wait"], "one after the other in a quiet part");

  // More run than may. What each of them really counted decides, and not how many come to its part.
  const runs = (place, visitors, since = dayOf(0)) => running(place, { visitors, since });
  const had = { "files.beside": runs("files.beside", 150), "front.wait": runs("front.wait", 90), "map.wait": runs("map.wait", 50), "old.wait": runs("old.wait", 20), "sent.wait": runs("sent.wait", 2, dayOf(10)) };
  const rates = { ...all, "files.beside": 21, "front.wait": 20, "map.wait": 7, "old.wait": 15, "old.names": 15, "sent.wait": 16 };
  const turns = turnsOf(had, rates, dayOf(10));
  assert.deepEqual([...turns].sort(), ["files.beside", "front.wait", "map.wait"]);
  // Nothing takes the place of one that runs, and there is room once it is over.
  const settled = { ...had, "old.wait": { ...had["old.wait"], state: "paused" }, "sent.wait": { ...had["sent.wait"], state: "waiting", since: "" } };
  assert.deepEqual([...turnsOf(settled, { ...rates, "sent.wait": 99 }, dayOf(11))].sort(), [...turns].sort());
  const over = { ...settled, "files.beside": { ...had["files.beside"], state: "won", lead: 1, wonDay: dayOf(10) } };
  assert.deepEqual([...turnsOf(over, rates, dayOf(11))].sort(), ["front.wait", "map.wait", "sent.wait"]);
  // A paused one that too few came to stays paused, and the next thing in its part waits for it.
  const paused = { "map.wait": { ...had["map.wait"], visitors: 12, state: "paused" } };
  assert.deepEqual([...turnsOf(paused, { ...all, "map.wait": 7, "map.lead": 7 }, dayOf(10))], []);
});

test("a paused place keeps what it counted, is in no plan, and goes on where it was", () => {
  const sums = [seen(40, 20), seen(40, 20)];
  const before = running("old.lead", { visitors: 80, looks: 1, lead: 1, sure: 0.8 });
  const paused = next(before, "old.lead", 10, sums, { turn: false });
  assert.deepEqual([paused.entry.state, whats(paused.events), listsFor("old.lead", paused.entry, { count: 2 })], ["paused", ["paused"], null]);
  const still = next(paused.entry, "old.lead", 15, sums, { turn: false, passed: 5 });
  assert.deepEqual([still.entry.state, still.entry.held, still.events], ["paused", 5, []]);
  assert.equal(normalizeBoard({ v: 1, places: { "old.lead": still.entry } }).places["old.lead"].state, "paused");
  const on = next(still.entry, "old.lead", 16, sums);
  assert.deepEqual([on.entry.state, on.entry.held, whats(on.events)], ["running", 6, ["resumed"]]);
  for (const name of ["since", "looks", "lead", "sure", "visitors"]) assert.deepEqual(on.entry[name], before[name], name);
  // The days it was paused bring neither a look nor the end nearer.
  assert.equal(next({ ...on.entry, held: 100 }, "old.lead", 105, sums).entry.state, "running");
  // A new one that may not run yet waits.
  assert.equal(next(null, "old.lead", 10, sums, { turn: false }).entry.state, "waiting");
});

test("a start says what was in force that day", () => {
  const [{ what, choice, numbers }] = judge(null, { place: "old.wait", day: dayOf(0), next: dayOf(1), count: 3, sums: [], perDay: 5 }).events;
  assert.deepEqual([what, choice, numbers.since, numbers.count, numbers.won, numbers.capMs], ["started", null, dayOf(1), 3, 0.995, 600000]);
  assert.equal(numbers.prints, [0, 1, 2].map((c) => printOf("old", "wait", c)).join(", "));
  for (const value of Object.values(numbers)) assert.ok(["number", "string"].includes(typeof value));
});

test("a winner is checked again after 28 days, and later on", () => {
  const won = running("old.lead", { state: "won", lead: 1, sure: 0.997, wonDay: dayOf(6), looks: 1 });
  const [good, bad, middling] = [[seen(200, 20), seen(900, 50)], [seen(200, 20), seen(900, 19)], [seen(200, 20), seen(900, 21)]];
  // Nobody new yet: as sure as it was. Then by those who came after.
  assert.equal(next(won, "old.lead", 8, [seen(3, 20), seen(20, 20)]).entry.sure, 0.997);
  const early = next(won, "old.lead", 21, bad);
  assert.deepEqual([early.entry.state, early.entry.lead, early.events, early.entry.sure < 0.5], ["won", 1, [], true]);
  const sure = next(won, "old.lead", 35, good);
  assert.deepEqual([sure.entry.state, sure.entry.confirmed, sure.entry.since, whats(sure.events)], ["won", dayOf(34), dayOf(0), ["confirmed"]]);
  // Too few came to say so: it stays open.
  const few = next(won, "old.lead", 35, [seen(20, 20), seen(900, 50)]);
  assert.deepEqual([few.entry.state, few.entry.confirmed, few.events], ["won", null, []]);
  const off = next(won, "old.lead", 35, bad);
  assert.deepEqual([off.entry.state, off.entry.since, off.entry.looks, off.entry.wonDay, off.entry.lead, whats(off.events)], ["running", dayOf(35), 0, null, null, ["unconfirmed", "started"]]);
  // Confirmed, but it does not last: two looks running.
  const less = next(sure.entry, "old.lead", 42, middling).entry;
  assert.ok(less.sure > 0.5 && less.sure < TRIALS.confirm && less.lost === 0, "less sure than it was, but nothing else is ahead");
  let { entry } = next(sure.entry, "old.lead", 42, bad);
  assert.deepEqual([entry.state, entry.lost], ["won", 1]);
  assert.equal(next(entry, "old.lead", 49, good).entry.lost, 0);
  assert.equal(next(entry, "old.lead", 45, bad).entry.lost, 1);
  const open = next(entry, "old.lead", 49, bad);
  assert.deepEqual([open.entry.state, open.entry.confirmed, whats(open.events)], ["running", null, ["open", "started"]]);
});

test("a winner that is ahead but not sure enough yet is looked at again each week", () => {
  const won = running("old.lead", { state: "won", lead: 1, sure: 0.997, wonDay: dayOf(6), looks: 1 });
  const middling = [seen(200, 20), seen(900, 21)];
  let { entry, events } = next(won, "old.lead", 35, middling);
  assert.ok(entry.sure > 0.5 && entry.sure < 0.8, `${entry.sure}`);
  assert.deepEqual([entry.state, entry.lead, entry.confirmed, entry.looks, events], ["won", 1, null, 5, []]);
  assert.equal(next(entry, "old.lead", 38, [seen(200, 20), seen(900, 50)]).entry.confirmed, null, "not between the looks");
  // Also long after the 90 days.
  ({ entry, events } = next({ ...entry, looks: 16 }, "old.lead", 119, middling));
  assert.deepEqual([entry.state, events], ["won", []]);
  assert.deepEqual(whats(next(entry, "old.lead", 126, [seen(200, 20), seen(900, 50)]).events), ["confirmed"]);
  assert.deepEqual(whats(next(entry, "old.lead", 126, [seen(200, 20), seen(900, 19)]).events), ["unconfirmed", "started"]);
});

test("a winner is checked by the research visitors alone", () => {
  const won = running("old.lead", { state: "won", lead: 1, sure: 0.997, wonDay: dayOf(6), looks: 1 });
  const confirmed = { ...won, confirmed: dayOf(34), looks: 5 };
  // What both groups say together in `all`, and what research says.
  const both = (all, research) => all.map((one, c) => ({ ...one, rn: research[c].n, r1: research[c].fx, r2: research[c].fxx }));
  const [good, bad] = [[seen(200, 20), seen(900, 50)], [seen(200, 20), seen(900, 12)]];
  const alike = both(good, [seen(150, 20), seen(150, 20.5)]);
  const { entry, events } = next(won, "old.lead", 35, alike);
  assert.deepEqual([entry.state, entry.confirmed, events], ["won", null, []], "the learned group stays longer, whatever it gets");
  assert.ok(entry.sure > 0.5 && entry.sure < 0.6, `${entry.sure}`);
  const yes = next(won, "old.lead", 35, both(bad, [seen(150, 20), seen(160, 50)]));
  assert.deepEqual([yes.entry.confirmed, yes.events[0].numbers.visitors], [dayOf(34), 310], "it counts whom it goes by");
  assert.deepEqual(whats(next(won, "old.lead", 35, both(good, [seen(150, 20), seen(150, 12)])).events), ["unconfirmed", "started"]);
  assert.equal(next(confirmed, "old.lead", 42, both(bad, [seen(150, 20), seen(150, 50)])).entry.lost, 0);
  assert.equal(next(confirmed, "old.lead", 42, both(good, [seen(150, 20), seen(150, 12)])).entry.lost, 1);
  // Under 30 for a way, or without a research group, nothing is decided, however long it takes.
  for (const research of [[seen(29, 20), seen(150, 50)], [seen(29, 20), seen(150, 5)], [seen(0, 0), seen(0, 0)]]) {
    for (const before of [won, confirmed]) for (const after of [35, 42, 364]) assert.deepEqual([next(before, "old.lead", after, both(good, research))].map((got) => [got.entry.state, got.entry.confirmed, got.entry.sure, got.entry.lost, got.events]), [["won", before.confirmed, 0.997, 0, []]]);
  }
  // A place that still runs goes by both groups, as before.
  assert.equal(next(running("old.lead"), "old.lead", 7, alike).entry.state, "won");
});

test("a winner that makes no difference gets no credit for what other places do", () => {
  const RUNS = 400;
  // 100 a day for 28 days, and the learned group stays by so much longer because of other places.
  const often = (longer, head) => {
    let confirmed = 0;
    for (let seed = 1; seed <= RUNS; seed++) {
      const u = dice(seed * 97);
      const sums = [0, 1].map(() => Object.fromEntries(COLUMNS.map((name) => [name, 0])));
      for (let i = 0; i < 28 * 90; i++) {
        const research = u() < 2 / 9;
        const c = research && u() < 0.5 ? 0 : 1;
        const [x, g, one] = [stay(u, (c ? longer : 1) * (research ? 1 : 1 + head), 0.08), c ? 9 / 8 : 9, sums[c]];
        one.gn++, (one.g1 += g), (one.g2 += g * g), (one.gx += g * x), (one.gxx += g * x * x);
        if (research) one.rn++, one.nets++, (one.r1 += x), (one.r2 += x * x);
      }
      const won = running("old.lead", { state: "won", lead: 1, sure: 0.997, wonDay: dayOf(6), looks: 1 });
      if (next(won, "old.lead", 35, sums).entry.confirmed) confirmed++;
    }
    return confirmed / RUNS;
  };
  const [alike, twice] = [often(1, 0.3), often(2, 0)];
  assert.ok(alike < 0.18, `${alike} of those that make no difference`);
  // Twice as long before the limit of ten minutes, so in what is measured it is less than that.
  assert.ok(twice > 0.85, `${twice} of those that are twice as good`);
});

test("days on which everybody got it as it was count for no look and for no end", () => {
  const clear = [seen(400, 20), seen(400, 60)];
  let entry = running("old.lead");
  // From the third to the twelfth day it was put back, and on the day after that nobody could add it up.
  for (let after = 1; after <= 12; after++) if (after !== 11) entry = next(entry, "old.lead", after, clear, { pinned: after > 2, passed: after === 12 ? 2 : 1 }).entry;
  assert.deepEqual([entry.held, entry.state, entry.looks], [10, "running", 0]);
  assert.equal(next(entry, "old.lead", 16, clear).entry.state, "running", "6 days of its own");
  assert.equal(next(entry, "old.lead", 17, clear).entry.state, "won");
  const alike = [seen(3000, 20), seen(3000, 20.5)];
  assert.deepEqual([99, 100].map((after) => next({ ...entry, looks: 12 }, "old.lead", after, alike).entry.state), ["running", "ended"]);
  // What starts again begins with none of them.
  assert.equal(next({ ...entry, since: "" }, "old.lead", 20, clear).entry.held, 0);
});

test("where choices are gone nothing is won by the only one that is left", () => {
  const { choices } = PLACES["old.wait"];
  const poor = [seen(500, 40), seen(500, 12), seen(500, 38)];
  try {
    choices[1].gone = true;
    choices[2].gone = true;
    const alone = next(running("old.wait"), "old.wait", 7, poor);
    assert.deepEqual([alone.entry.state, alone.events], ["running", []]);
    assert.equal(next(running("old.wait", { looks: 12 }), "old.wait", 90, poor).entry.ending, "unclear");
    // One was dropped before another one went: it is needed again.
    delete choices[1].gone;
    const again = next(running("old.wait", { dropped: [1] }), "old.wait", 7, poor);
    assert.deepEqual([again.entry.dropped, again.entry.since, whats(again.events)], [[], dayOf(7), ["started"]]);
    assert.deepEqual(next(running("old.wait"), "old.wait", 6, poor).events, []);
  } finally {
    for (const one of choices) delete one.gone;
  }
});

test("a list that is longer than the catalogue does no harm", () => {
  // As after going back to an older version, with the plan of the newer one.
  const plan = { on: true, research: 2, now: { "old.lead": { "*": [0.5, 0.3, 0.2] } } };
  assert.equal(chanceOf(plan, "old.lead", "", 1), (1 + 7 * 0.3) / 9);
  assert.equal(chanceOf(plan, "old.lead", "", 2), (7 * 0.2) / 9);
});

test("after 90 days it ends, and only what was shown to be the same is called that", () => {
  const start = running("old.lead", { looks: 12 });
  const alike = [seen(3000, 20), seen(3000, 20.5)];
  assert.equal(next(start, "old.lead", 89, alike).entry.state, "running");
  const same = next(start, "old.lead", 90, alike);
  assert.deepEqual([same.entry.state, same.entry.ending, whats(same.events)], ["ended", "same", ["ended"]]);
  assert.ok(same.events[0].numbers.from < 0 && same.events[0].numbers.to < 0.25, JSON.stringify(same.events));
  assert.deepEqual(listsFor("old.lead", same.entry, { count: 2, chances: [0.2, 0.8] }), { "*": [1, 0] });
  for (const sums of [[seen(300, 20), seen(300, 20)], [seen(3000, 20), seen(3000, 24)], [seen(10, 20), seen(3000, 20)], [seen(0, 0), seen(0, 0)]]) {
    assert.deepEqual([next(start, "old.lead", 90, sums)].map(({ entry, events }) => [entry.ending, events.length]), [["unclear", 1]]);
  }
  const over = next(same.entry, "old.lead", 98, [seen(400, 20), seen(400, 90)]);
  assert.deepEqual([over.entry.state, over.events], ["ended", []]);
});

test("without an even split of research there is no verdict", () => {
  const clear = (a, b) => [seen(400, 20, { nets: a }), seen(400, 60, { nets: b })];
  const start = running("old.lead");
  const { entry, events } = next(start, "old.lead", 7, clear(140, 80));
  assert.deepEqual([entry.state, entry.uneven, whats(events), events[0].numbers.networks], ["running", true, ["uneven"], "140, 80"]);
  assert.deepEqual(next(entry, "old.lead", 14, clear(140, 80)).events, [], "said once");
  assert.deepEqual([next(entry, "old.lead", 14, clear(120, 100)).entry].map((one) => [one.state, one.uneven]), [["won", false]]);
  assert.equal(next(start, "old.lead", 7, clear(5, 0)).entry.state, "won", "too few to tell");
  const won = running("old.lead", { state: "won", lead: 1, wonDay: dayOf(6), looks: 1 });
  assert.equal(next(won, "old.lead", 35, clear(140, 80)).entry.confirmed, null);
  assert.equal(next({ ...start, looks: 12 }, "old.lead", 90, clear(140, 80)).entry.ending, "unclear");
});

test("one more choice starts a place again, and a pin leaves it as it is", () => {
  const three = [seen(400, 20), seen(400, 60), seen(0, 0)];
  const old = running("old.wait", { low: [0, 0], dropped: [], looks: 5, sure: 0.8, lead: 1 });
  for (const before of [old, { ...old, state: "won", wonDay: dayOf(6) }, { ...old, state: "ended", ending: "same" }]) {
    const { entry, events } = next(before, "old.wait", 40, three);
    assert.deepEqual([entry.state, entry.since, entry.looks, entry.low, entry.lead, entry.ending, whats(events)], ["running", dayOf(40), 0, [0, 0, 0], null, "", ["started"]]);
  }
  // A winner is not given up for a choice that hardly anybody would see.
  assert.equal(next({ ...old, state: "won", wonDay: dayOf(6) }, "old.wait", 40, three, { perDay: 2 }).entry.state, "won");
  assert.deepEqual(next(old, "old.wait", 40, three, { pinned: true }), { entry: { ...old, held: 1 }, events: [] });
  assert.deepEqual(next(null, "old.wait", 40, three, { pinned: true }).entry.state, "waiting");
  // An entry without what it hangs on starts again.
  for (const damaged of [{ since: "" }, { state: "won", wonDay: null }, { state: "won", wonDay: dayOf(6), lead: null }]) assert.equal(next(running("old.lead", damaged), "old.lead", 40, three.slice(0, 2)).entry.state, "running");
});

test("days are counted right over months and leap years", () => {
  for (const [since, day] of [["2027-12-29", "2028-01-04"], ["2028-02-26", "2028-03-03"], ["2027-02-23", "2027-03-01"], ["2028-12-31", "2029-01-06"]]) {
    const before = running("old.lead", { since });
    const facts = { place: "old.lead", next: day, count: 2, sums: [seen(400, 20), seen(400, 60)], perDay: 50 };
    assert.equal(judge(before, { ...facts, day }).entry.state, "won", day);
    assert.equal(judge({ ...before, looks: 1 }, { ...facts, day }).entry.state, "running", day);
  }
});

test("each kind of bot has shares of its own, and a new crowd is halfway back to even for that day", () => {
  const entry = running("old.wait");
  const chances = [1, 0, 0];
  const kinds = { Nmap: [0, 1, 0], curl: null, "*": [0, 0, 1] };
  assert.deepEqual(listsFor("old.wait", entry, { count: 3, chances, kinds }), { "*": [0.7, 0.15, 0.15], Nmap: [0.15, 0.7, 0.15] });
  const crowd = listsFor("old.wait", entry, { count: 3, chances, kinds, crowds: ["Nmap", "zgrab"] });
  assert.deepEqual(crowd["*"], [0.7, 0.15, 0.15]);
  near(crowd.Nmap[1], (0.7 + 1 / 3) / 2, 1e-4, "of its own");
  near(crowd.zgrab[0], (0.7 + 1 / 3) / 2, 1e-4, "from all");
  assert.deepEqual(listsFor("old.wait", { ...entry, dropped: [1] }, { count: 3, chances: [1, 0, 0], crowds: ["zgrab"] }).zgrab, [0.6, 0, 0.4]);
  assert.deepEqual(listsFor("sent.wait", running("sent.wait"), { count: 2, chances: [0.9, 0.1], kinds: { Nmap: [0, 1] } }), { "*": [0.7, 0.3] });
  assert.deepEqual(listsFor("sent.wait", running("sent.wait"), { count: 2, chances: [0.9, 0.1], crowds: ["zgrab"] }), { "*": [0.6, 0.4] });
  // As many as the plan holds, the crowd among them.
  const many = listsFor("old.wait", entry, { count: 3, chances, kinds: Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`bot ${i}`, [0, 1, 0]])), crowds: ["zgrab"] });
  assert.equal(Object.keys(many).length, TRIALS.kinds + 1);
  assert.ok(many.zgrab);
  assert.deepEqual(normalizePlan({ salt: SALT, now: { "old.wait": many } }).now["old.wait"], many);
});

test("a kind of bot that comes all at once is a new crowd, and only that day", () => {
  const row = (part, kind, n, kit = 0) => ({ part, kind, kit, n });
  const before = [row("old", "Nmap", 900), row("old", "curl", 50), row("old", "zgrab", 200), row("map", "Nmap", 40)];
  const yesterday = [row("old", "Nmap", 30), row("old", "curl", 40), row("old", "zgrab", 30), row("map", "curl", 19), row("vite", "curl", 90)];
  assert.deepEqual(crowdOf(yesterday, before), [{ part: "old", kind: "curl", kit: 0, n: 40, share: 0.4, was: 0.0435 }]);
  // The next day it is in the days before.
  assert.deepEqual(crowdOf(yesterday, [...before, ...yesterday.map((one) => ({ ...one, n: one.n * 3 }))]), []);
  // One kit under several names counts for the kind that most of them had.
  const kits = [row("old", "Nmap", 60), row("old", "curl", 15, 7), row("old", "zgrab", 20, 7), row("old", "Nmap", 5, 7)];
  assert.deepEqual(crowdOf(kits, before), [{ part: "old", kind: "zgrab", kit: 7, n: 40, share: 0.4, was: 0 }]);
  assert.deepEqual(crowdOf([], before), []);
  assert.deepEqual(crowdOf(yesterday, []), []);
});

test("a kind of bot is scored by the name it was picked by", () => {
  for (const name of ["Nmap", "Go-http-client/1.1", "python (requests)"]) assert.equal(kindOf(name), name);
  for (const odd of ["", null, undefined, 7, "<b>", "=1+1", "a\"b", " x", "caf\u00e9"]) assert.equal(kindOf(odd), "Unknown", String(odd));
  const long = `a${"b".repeat(80)}`;
  assert.equal(kindOf(long).length, 60);
  const plan = planOf({ "old.wait": { "*": [1, 0, 0], [kindOf(long)]: [0, 1, 0], Unknown: [0, 0, 1] } });
  for (const [bot, c] of [[long, 1], ["<b>", 2], ["curl", 0]]) {
    assert.equal(choose(plan, "old", { ip: inGroup(3), bot, now: NOW }).choice.wait, c);
    near(chanceOf(plan, "old.wait", kindOf(bot), c), (2 / 3 + 7) / 9, 1e-9, bot);
  }
});

test("nobody of the last 30 days gets another choice, whatever the plan does", () => {
  const u = dice(99);
  const ips = Array.from({ length: 2000 }, (_, i) => ipOf(i * 7));
  const name = namer(SALT);
  const parts = { sent: "sent.wait", files: "files.beside", onward: "onward.door" };
  const hour = 3600000;
  // Without the size of the research group by which each was picked, far more have to be named, and there is only room for so many.
  for (const [sized, many] of [[true, 60], [false, 25]]) {
    const last = new Map();
    let plan = planOf({});
    let largest = 0;
    let checked = 0;
    const visit = (i, now, onlyKnown = false) => {
      for (const [part, key] of Object.entries(parts)) {
        const id = `${part}|${i}`;
        const had = last.get(id);
        const known = had && now - had.now < 30 * 24 * hour;
        if (onlyKnown && !known) continue;
        const { group, choice } = choose(plan, part, { ip: ips[i], now });
        const c = Object.values(choice)[0];
        const pinned = Object.hasOwn(plan.pins, key) && group !== 2;
        if (known && !pinned) {
          assert.equal(c, had.choice, `${part}, group ${group}, ${(now - had.now) / hour} hours later`);
          checked++;
        }
        last.set(id, { part, visitor: name(ips[i]), group, choice: c, now, research: (now < plan.from ? plan.was : plan).research });
      }
    };
    for (let day = 0; day < 45; day++) {
      const at = NOW + day * 24 * hour;
      for (let i = 0; i < many; i++) visit(Math.floor(u() * ips.length), at + Math.floor(u() * 12 * hour));
      // The daily step: other lists each day, a smaller and later a larger research group, a place put back from day 20 to 33.
      const step = at + 13 * hour;
      const now = Object.fromEntries(Object.values(parts).map((key) => [key, { "*": sharesFrom([u(), u()].map((one, _, two) => one / (two[0] + two[1])), [true, true]) }]));
      const ends = day === 33;
      const was = { research: plan.research, now: ends ? { ...plan.now, "sent.wait": { "*": [1, 0] } } : plan.now };
      const pins = ends ? {} : plan.pins;
      const research = day < 12 ? 2 : day < 30 ? 1 : 3;
      const visitors = [...last.values()].filter((one) => step - one.now < 30 * 24 * hour).sort((a, b) => b.now - a.now).map(({ now: _, research: r, ...one }) => (sized ? { ...one, research: r } : one));
      const made = planOf(now, { research, from: step + TRIALS.settleMs, was, pins });
      const kept = keptFor(made, visitors);
      largest = Math.max(largest, Object.values(kept).reduce((sum, one) => sum + Object.keys(one).length, 0));
      plan = normalizePlan(JSON.parse(JSON.stringify({ ...made, kept })));
      if (day === 20) plan = { ...plan, pins: { "sent.wait": 1 } };
      for (let i = 0; i < 30; i++) visit(Math.floor(u() * ips.length), step + 1000 * i, true);
      for (let i = 0; i < 30; i++) visit(Math.floor(u() * ips.length), step + TRIALS.settleMs + 1000 * i);
    }
    assert.ok(checked > 3000, `${checked}`);
    assert.ok(largest < TRIALS.kept, `${largest} kept`);
  }
});

test("only those are named in the plan whose choice would move, the newest first", () => {
  const visitors = Array.from({ length: 3000 }, (_, i) => ({ part: "files", visitor: namer(SALT)(ipOf(i)), group: groupOf(ipOf(i), 2), choice: 0, research: 2 }));
  const before = { research: 2, now: {} };
  const kept = keptFor(planOf({ "files.beside": EVEN }, { was: before }), visitors);
  for (const { visitor, group } of visitors) if (group === 1) assert.ok(!Object.hasOwn(kept.files, visitor));
  near(Object.keys(kept.files).length, 0.45 * 3000, 80, "half of all but group 1");
  assert.deepEqual([kept.sent, kept.onward], [{}, {}]);
  // So many for each part, so that a busy one leaves nobody of another out.
  const both = keptFor(planOf({ "files.beside": { "*": [0, 1] }, "sent.wait": { "*": [0, 1] } }, { was: before }), [...visitors, ...visitors.slice(0, 90).map((one) => ({ ...one, part: "sent" }))]);
  assert.ok(Object.keys(both.sent).length > 50 && Object.keys(both.files).length === TRIALS.kept);
  const all = keptFor(planOf({ "files.beside": { "*": [0, 1] } }, { was: before }), visitors);
  assert.equal(Object.keys(all.files).length, TRIALS.kept);
  const learned = visitors.filter(({ group }) => group === 3);
  assert.ok(Object.hasOwn(all.files, learned[0].visitor) && !Object.hasOwn(all.files, learned.at(-1).visitor));
  // Parts with a row, and a second row of the same visitor, are left out.
  assert.deepEqual(keptFor(planOf({ "old.wait": THIRDS }), [{ part: "old", visitor: "a1b2c3d4e5f6", group: 3, choice: 2 }]), { sent: {}, files: {}, onward: {}, front: {} });
  const twice = [1, 0].map((choice) => ({ part: "files", visitor: learned[0].visitor, group: 3, choice, research: 2 }));
  assert.deepEqual(keptFor(planOf({ "files.beside": { "*": [0, 1] } }), twice).files, {});
  // Turned on again after an "Off": until then it is choice 0 for all.
  assert.deepEqual(keptFor(planOf({ "files.beside": { "*": [0, 1] } }, { was: before }), twice).files, { [learned[0].visitor]: 1 });
});

test("no gain on the day of the verdict, and none without enough visitors on each side", () => {
  const none = seen(0, 0);
  assert.equal(gainOf([none, none], 1), null);
  assert.equal(gainOf([seen(29, 20), seen(300, 40)], 1), null);
  const { from, to } = gainOf([seen(300, 20), seen(300, 40)], 1);
  assert.ok(from > 0.4 && from < 1 && to > 1 && to < 2.2, `${from} ${to}`);
  // The third choice against the first only, and the first against all others.
  assert.deepEqual(gainOf([seen(300, 20), seen(300, 500), seen(300, 40)], 2), { from, to });
  assert.deepEqual(gainOf([seen(300, 40), seen(100, 20), seen(200, 20)], 0), { from, to });
  assert.equal(gainOf([seen(50, 0), seen(50, 0)], 1), null);
});

test("the first tile says nothing under 300 visitors, and gives its range", () => {
  const group = (grp, n, seconds) => ({ grp, n, x: n * seconds * 1000, xx: n * (seconds * 1000) ** 2 * (1 + 2.5 ** 2) });
  assert.deepEqual(tileOf([]), { mix: null, was: null });
  assert.deepEqual(tileOf([group(1, 299, 20), group(2, 299, 20), group(3, 2000, 20)]), { mix: null, was: null });
  const { mix, was } = tileOf([group(1, 300, 20), group(2, 600, 20), group(3, 2100, 40)]);
  assert.deepEqual([mix.n, was.n], [600, 300]);
  assert.ok(mix.from > 0.5 && mix.from < 1 && mix.to > 1 && was.from < mix.from && was.to > mix.to, JSON.stringify([mix, was]));
  const flat = tileOf([group(2, 300, 20), group(3, 1050, 20)]).mix;
  assert.ok(flat.from < 0 && flat.to > 0, "no clear gain yet");
  near(flat.to, 0.28, 0.05, "300 visitors");
  near(tileOf([group(2, 2400, 20), group(3, 8400, 20)]).mix.to, 0.1, 0.01, "2,400 visitors");
});

test("when to expect an answer", () => {
  assert.deepEqual(whenSure({ perDay: 100, count: 2 }), { third: 6, twice: 2 });
  assert.deepEqual(whenSure({ perDay: 100, count: 3 }), { third: 10, twice: 2 });
  assert.deepEqual(whenSure({ perDay: 20, count: 2 }), { third: null, twice: 6 });
  assert.deepEqual(whenSure({ perDay: 0, count: 2 }), { third: null, twice: null });
  // Steadier visitors are quicker.
  assert.deepEqual(whenSure({ perDay: 20, cv: 1.25, count: 2 }), { third: 7, twice: 2 });
  assert.deepEqual([3, 4].map((count) => whenSure({ perDay: 200, count }).third), [5, 7]);
  // Where the times are very even, the least number of visitors decides.
  assert.deepEqual(whenSure({ perDay: 20, cv: 0.4, count: 2 }).twice, 2);
  assert.ok(whenSure({ perDay: 20, cv: 0.4, count: 2, least: leastAt({ door: true }) }).twice >= 3);
  assert.equal(whenSure({ perDay: 5, cv: 0.4, count: 2, least: 200 }).twice, 13);
});

test("the same days give the same verdicts, and what is handed in is not changed", () => {
  const run = () => {
    const days = [];
    const { entry, events } = live({ place: "old.wait", seed: 5, perDay: 60, longer: [1, 1.2, 0.5], each: ({ list, entry: one }) => void days.push([list, one]) });
    return JSON.stringify([days, entry, events]);
  };
  assert.equal(run(), run());
  const freeze = (value) => (value && typeof value === "object" ? (Object.values(value).forEach(freeze), Object.freeze(value)) : value);
  const sums = freeze([seen(500, 40), seen(500, 40), seen(500, 12)]);
  const before = freeze(running("old.wait", { low: [0, 0, 1] }));
  const { entry } = next(before, "old.wait", 7, sums, { others: freeze({ "old.wait": before }) });
  assert.deepEqual(entry.dropped, [2]);
  // And what comes out goes through the board as it is.
  for (const one of [entry, running("old.lead"), next(running("old.lead"), "old.lead", 7, [seen(400, 20), seen(400, 60)]).entry]) {
    const place = one.low.length === 3 ? "old.wait" : "old.lead";
    assert.deepEqual(normalizeBoard({ places: { [place]: one } }).places[place], one);
  }
});

test("nothing here asks for the time, throws dice or reads anything", () => {
  for (const file of ["trials.js", "places.js", "texts.js"]) {
    const code = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(code, /Date|Math\.random|\bfetch\b|LABYRINTH_|Intl|crypto/, file);
  }
  const imports = (file) => [...readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8").matchAll(/^import .* from "(.+)";$/gm)].map((m) => m[1]);
  assert.deepEqual(imports("trials.js"), ["./budget.js", "./hmac.js", "./pacing.js", "./places.js", "./texts.js"]);
  assert.deepEqual(imports("texts.js"), ["./places.js"]);
  assert.doesNotMatch(readFileSync(new URL("../src/places.js", import.meta.url), "utf8"), /^import /m);
});
