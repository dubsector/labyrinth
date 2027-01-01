// The lines that Claude writes for the maze (texts.js): who gets which one, with what chance, what is learned from that, and
// whose turn it is. The lines here are made up for the tests.
import test from "node:test";
import assert from "node:assert/strict";
import { PARTS, SLOTS, WAYS, placeOf } from "../src/places.js";
import { TEXTS, chanceOfText, dayNo, freeSlots, judgeSlot, proofOf, safeText, sharesIn, sharesOf, textFor, turnsOf } from "../src/texts.js";
import { TRIALS, chanceOf, choose, codeOf, groupOf, judge, keptFor, listsFor, namer, normalizeBoard, normalizePlan, pack, pickBy, readCode, sureOf, unpack } from "../src/trials.js";

const SALT = "0123456789abcdef0123456789abcdef";
const NOW = 1798350000000;
const NOTE = placeOf("old.note");
const near = (got, want, off, what) => assert.ok(Math.abs(got - want) <= off, `${what}: ${got} is not ${want}`);
const ipOf = (i) => `10.${Math.floor(i / 256) % 256}.${i % 256}.${1 + (i % 250)}`;
const inGroup = (group, skip = 0) => {
  for (let i = 0; ; i++) if (groupOf(ipOf(i), 2) === group && skip-- === 0) return ipOf(i);
};
const lineOf = (number) => `Line number ${number} is only here for the test.`;
const entryOf = (living, leader) => ({ v: 1, list: sharesOf(living, leader).map(([number, share]) => (number ? [number, share, lineOf(number)] : [number, share])) });
const FULL = entryOf([7, 9, 12], 7);
const planOf = (now, more = {}) => normalizePlan({ salt: SALT, on: true, texts: true, now, ...more });
// Numbers between 0 and 1, the same each time.
const dice = (seed) => () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const dayOf = (i) => new Date(Date.UTC(2027, 0, 1) + i * 86400000).toISOString().slice(0, 10);

test("the leader gets what the challengers leave", () => {
  assert.deepEqual(sharesOf([7, 9, 12], 7), [[0, 0], [7, 0.8], [9, 0.1], [12, 0.1]]);
  assert.deepEqual(sharesOf([], 0), [[0, 1]]);
  assert.deepEqual(sharesOf([0, 12, 3], 0), [[0, 0.8], [3, 0.1], [12, 0.1]]);
  assert.deepEqual(sharesOf([7], 7), [[0, 0], [7, 1]]);
  assert.deepEqual(sharesIn(FULL), { 0: 0, 7: 0.8, 9: 0.1, 12: 0.1 });
  assert.equal(JSON.stringify(sharesIn(FULL, false)), '{"0":1}');
  assert.deepEqual(sharesIn(null), { 0: 1 });
});

test("the plan keeps a good entry as it is, and a damaged one gives nobody a line", () => {
  assert.deepEqual(safeText(NOTE, FULL), FULL);
  assert.deepEqual(safeText(NOTE, JSON.parse(JSON.stringify(entryOf([], 0)))), { v: 1, list: [[0, 1]] });
  for (const bad of [null, 7, [], {}, { v: 1 }, { v: 2, list: [[0, 1]] }, { v: 1, list: [] }, { v: 1, list: [[7, 1, "A line."]] }, { v: 1, list: [null] }]) assert.equal(safeText(NOTE, bad), null, JSON.stringify(bad));
  const others = (...list) => safeText(NOTE, { v: 1, list: [[0, 0.1], ...list] }).list;
  assert.deepEqual(others([7, 0.8, "A good line."], [9, 0.1, "A <b>bad</b> one."]), [[0, 1], [7, 0, "A good line."]]);
  for (const bad of ["", 7, null, "x".repeat(241), "a/b", 'a "b"', "two\nlines", "{KEY}", "caf\u00e9", "50%"]) assert.deepEqual(others([7, 0.9, bad]), [[0, 1]], String(bad));
  for (const bad of [[1.5, 0.9, "A."], [-1, 0.9, "A."], [255, 0.9, "A."], [0, 0.9, "A."], ["7", 0.9, "A."], [7, 2, "A."], [7, "0.9", "A."], [7, NaN, "A."], 7]) assert.deepEqual(others(bad), [[0, 1]], JSON.stringify(bad));
  assert.deepEqual(others([7, 0.4, "A."], [7, 0.5, "B."]), [[0, 1], [7, 0, "A."]], "a number only once");
  assert.equal(others([1, 0.3, "A."], [2, 0.3, "B."], [3, 0.3, "C."], [4, 0, "D."]).length, 4);
});

test("a slot is safe in the plan, beside the ways and before its moment too", () => {
  const way = { "*": [0.5, 0.5] };
  const plan = normalizePlan(JSON.parse(JSON.stringify({
    salt: SALT, on: true, texts: true, now: { "old.lead": way, "old.note": FULL, "files.note": { "*": [1] }, "old.wait": FULL, "backup.line": { v: 9, list: [[0, 1]] } }, from: 5, was: { research: 1, now: { "old.note": entryOf([7], 7), "x.note": FULL } },
    pins: { "old.note": 7, "old.lead": 7 }, kept: { files: { a1b2c3d4e5f6: 1 }, backup: { a1b2c3d4e5f6: 0 } }, pressed: { at: 5, why: "text", key: "old.note" },
  })));
  assert.deepEqual([plan.texts, plan.now, plan.was.now, plan.pins], [true, { "old.lead": way, "old.note": FULL }, { "old.note": entryOf([7], 7) }, { "old.lead": 7 }]);
  assert.deepEqual([plan.kept, plan.pressed], [{ sent: {}, files: { a1b2c3d4e5f6: 1 }, onward: {}, front: {} }, { at: 5, why: "text", key: "old.note" }]);
  assert.deepEqual(normalizePlan(JSON.parse(JSON.stringify(plan))), plan);
  for (const texts of [1, "true", null, undefined, {}]) assert.equal(normalizePlan({ salt: SALT, texts }).texts, false);
  // The board has none.
  assert.deepEqual(normalizeBoard({ places: { "old.note": { state: "running" }, "old.lead": { state: "running" } } }).places["old.note"], undefined);
});

test("each number comes as often as its chance says, and a challenger never more often than one in ten", () => {
  const MANY = 60000;
  const name = (i) => (0x100000000000 + i * 7919).toString(16);
  const shares = sharesIn(FULL);
  for (const group of [2, 3]) {
    const seen = {};
    for (let i = 0; i < MANY; i++) {
      const [number, share, text] = textFor(FULL, group, name(i), "old.note", pickBy);
      seen[number] = (seen[number] || 0) + 1;
      if (i < 200) assert.deepEqual([share, text], [shares[number], number ? lineOf(number) : ""]);
    }
    for (const number of [0, 7, 9, 12]) near((seen[number] || 0) / MANY, chanceOfText(shares, group, number), 0.006, `group ${group}, number ${number}`);
    // Weighed by its chance each comes to all visitors of the group.
    for (const [number, many] of Object.entries(seen)) near(many / chanceOfText(shares, group, Number(number)) / MANY, 1, 0.06, `group ${group}, number ${number}, weighed`);
  }
  for (const number of [9, 12]) assert.ok(chanceOfText(shares, 3, number) <= TEXTS.each);
  for (const group of [0, 1]) for (let i = 0; i < 50; i++) assert.deepEqual(textFor(FULL, group, name(i), "old.note", pickBy), [0, 1, ""]);
  assert.deepEqual([[1, 0], [1, 7], [0, 0], [undefined, 7], [2, 8], [3, 8], [2, "constructor"]].map(([group, c]) => chanceOfText(shares, group, c)), [1, 0, null, null, 0, 0, 0]);
  // One left and another came: hardly more visitors change than have to.
  const later = entryOf([7, 12, 15], 7);
  let moved = 0;
  for (let i = 0; i < MANY; i++) if (textFor(FULL, 3, name(i), "old.note", pickBy)[0] !== textFor(later, 3, name(i), "old.note", pickBy)[0]) moved++;
  assert.ok(moved / MANY < 0.2, `${moved / MANY} changed`);
});

test("a visitor gets its line by the plan that holds, whatever is stored for it, and the plan is told apart by group", () => {
  const third = { "*": [1, 0, 0] };
  const plan = planOf({ "old.wait": third, "old.names": third, "old.lead": { "*": [0.5, 0.5] }, "old.note": FULL });
  const seen = new Set();
  for (let i = 0; i < 400; i++) {
    const got = choose(plan, "old", { ip: ipOf(i), now: NOW });
    const { note } = got.choice;
    assert.deepEqual([got.on.note, got.texts], [true, { note: note ? lineOf(note) : "" }]);
    if (got.group === 1) assert.equal(note, 0);
    if (got.group > 1) assert.equal(note, textFor(FULL, got.group, namer(SALT)(ipOf(i)), "old.note", pickBy)[0]);
    seen.add(`${got.group} ${note}`);
    // It is not written down, so what is stored has no say in it, nor has one that an older release put there.
    assert.equal(unpack(got.pack).choices[3], 0);
    for (const stored of [got.pack, pack(got.group, [got.choice.wait, got.choice.names, got.choice.lead, 9])]) assert.deepEqual(choose(plan, "old", { ip: ipOf(i), stored, now: NOW }), got);
    // In the record it is there as it was shown, number 0 as well.
    assert.deepEqual(readCode(Math.floor(codeOf("old", got, ["note"]))).choices, [null, null, null, note]);
  }
  assert.deepEqual([...seen].sort(), ["1 0", "2 0", "2 12", "2 7", "2 9", "3 12", "3 7", "3 9"]);
  // A way from before there were places has nothing of it.
  assert.deepEqual([choose(plan, "old", { ip: ipOf(1), stored: 2, now: NOW })].map(({ on, texts, choice }) => [on.note, texts.note, choice.note]), [[false, "", 0]]);
});

test("a part with nothing but a slot, and one beside a place that is kept", () => {
  const plan = planOf({ "backup.line": FULL, "files.beside": { "*": [0, 1] }, "files.note": FULL }, { kept: { files: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [namer(SALT)(inGroup(3, i)), 0])) } });
  const lines = new Set();
  for (let i = 0; i < 40; i++) {
    const ip = inGroup(3, i);
    const [store, file] = ["backup", "files"].map((part) => choose(plan, part, { ip, now: NOW }));
    assert.deepEqual([store.group, store.on, store.pack], [3, { line: true }, pack(3, [0])]);
    assert.equal(store.texts.line, lineOf(store.choice.line));
    assert.equal(file.choice.beside, 0);
    assert.ok(file.choice.note > 0);
    lines.add(`${store.choice.line} ${file.choice.note}`);
  }
  assert.ok(lines.size > 2, "each slot is dealt for itself");
  // At a host without the API the other place is off, and the line is there all the same.
  const { on, texts } = choose(plan, "files", { ip: inGroup(3), can: () => false, now: NOW });
  assert.deepEqual([on, texts.note.length > 0], [{ beside: false, note: true }, true]);
});

test("off, nobody gets a line, and where the slot is not in the plan it is not recorded", () => {
  const ip = inGroup(3);
  const got = (plan, more = {}) => [choose(plan, "backup", { ip, now: NOW, ...more })].map(({ choice, on, texts }) => [choice.line, on.line, texts.line])[0];
  const now = { "backup.line": entryOf([7], 7) };
  assert.deepEqual(got(planOf(now)), [7, true, lineOf(7)]);
  // The switch of the lines leaves the places in the record, as number 0.
  assert.deepEqual(got(planOf(now, { texts: false })), [0, true, ""]);
  for (const plan of [planOf(now, { on: false }), planOf({}), null, planOf({ "ci.line": FULL })]) assert.deepEqual(got(plan), [0, false, ""]);
  // Until its moment the plan before holds, but the switch holds at once.
  const was = { research: 2, now: { "backup.line": entryOf([3], 3) } };
  assert.deepEqual([got(planOf(now, { from: NOW + 1, was })), got(planOf(now, { from: NOW, was })), got(planOf(now, { from: NOW + 1, was, texts: false }))], [[3, true, lineOf(3)], [7, true, lineOf(7)], [0, true, ""]]);
  assert.deepEqual(got(planOf(now, { from: NOW + 1, was: { research: 2, now: {} } })), [0, false, ""]);
});

test("the chance of a line is that within the visitor's own group", () => {
  const plan = planOf({ "old.note": FULL });
  const row = { on: true, research: 2, now: { "old.note": sharesIn(FULL) } };
  for (const one of [plan, row]) {
    assert.deepEqual([0, 7, 9, 12, 15].map((c) => chanceOf(one, "old.note", "Nmap", c, 2)), [0.25, 0.25, 0.25, 0.25, 0]);
    assert.deepEqual([0, 7, 9, 12, 15].map((c) => chanceOf(one, "old.note", "Nmap", c, 3)), [0, 0.8, 0.1, 0.1, 0]);
    assert.deepEqual([0, 7].map((c) => chanceOf(one, "old.note", "Nmap", c, 1)), [1, 0]);
    assert.equal(chanceOf(one, "old.note", "Nmap", 7), null, "without a group");
    assert.equal(chanceOf(one, "ci.line", "Nmap", 0, 3), null);
  }
  for (const off of [planOf({ "old.note": FULL }, { texts: false }), { on: true, research: 2, now: { "old.note": { 0: 1 } } }, { ...row, on: false }]) for (const group of [2, 3]) assert.deepEqual([0, 7].map((c) => chanceOf(off, "old.note", "", c, group)), [1, 0]);
  // A way written by hand does not look at the group.
  const way = { on: true, research: 2, now: { "old.lead": { "*": [0.7, 0.3] } } };
  assert.equal(chanceOf(way, "old.lead", "", 1, 3), chanceOf(way, "old.lead", "", 1));
});

test("the work on the ways never meets a slot", () => {
  const plan = planOf({ "files.beside": { "*": [0, 1] }, "files.note": FULL, "backup.line": FULL });
  const visitors = Array.from({ length: 50 }, (_, i) => ({ part: i % 2 ? "files" : "backup", visitor: namer(SALT)(ipOf(i)), group: 3, choice: 0, research: 2 }));
  const kept = keptFor(plan, visitors);
  assert.deepEqual([Object.keys(kept), Object.keys(kept.files).length], [["sent", "files", "onward", "front"], 25]);
  assert.ok(!WAYS.some(({ slot, part }) => slot || ["api", "backup", "ci"].includes(part)));
  // A way goes through its verdicts as before.
  const { entry } = judge(null, { place: "old.lead", day: dayOf(0), next: dayOf(1), count: 2, sums: [], perDay: 50 });
  assert.deepEqual(listsFor("old.lead", entry, { count: 2 }), { "*": [0.5, 0.5] });
  assert.equal(Object.keys(PARTS).length, 19);
});

// ---- verdicts --------------------------------------------------------------------------------

// The rows of so many days: each day `n` visitors for each number and group, who stay so many seconds, as unevenly as bots do.
const rowsOf = (days, each) =>
  Array.from({ length: days }, (_, i) => dayOf(i)).flatMap((day) =>
    each.map(([grp, c, n, seconds, p]) => ({ day, grp, c, n, f1: n / p, f2: n / p ** 2, fx: (n * seconds * 1000) / p, fxx: ((n * (seconds * 1000) ** 2) / p) * 2, whole: n * seconds * 1000 }))
  );
const FROM = { 7: dayOf(0), 9: dayOf(0), 12: dayOf(0) };
const verdicts = (days, seconds, more = {}, n = 4) => judgeSlot(rowsOf(days, [[3, 7, 4 * n, 15, 0.8], [2, 7, n, 15, 0.25], ...Object.entries(seconds).flatMap(([c, s]) => [[2, Number(c), n, s, 0.25], [3, Number(c), n, s, 0.1]])]), { last: dayOf(days - 1), lead: 7, from: FROM, ...more }, sureOf);

test("a line that holds longer takes the lead, a worse one leaves, and too few visitors decide nothing", () => {
  const [better, worse] = verdicts(12, { 9: 40, 12: 5 });
  assert.deepEqual([better.number, better.what, better.n, better.nLead, better.days, worse.number, worse.what], [9, "lead", 96, 240, 12, 12, "out"]);
  assert.ok(better.sure >= TEXTS.win && worse.sure <= TEXTS.out);
  // Under 30 on one side.
  assert.deepEqual(verdicts(3, { 9: 60, 12: 1 }), []);
  // Neither clearly better nor worse.
  assert.deepEqual(verdicts(12, { 9: 16, 12: 16 }), []);
  assert.deepEqual(judgeSlot([], { last: dayOf(3), lead: 7, from: FROM }, sureOf), []);
});

test("only one takes the lead in a day, the surest, and the other is asked again tomorrow", () => {
  assert.deepEqual(verdicts(12, { 9: 23, 12: 26 }).map(({ number, what }) => [number, what]), [[12, "lead"]]);
});

test("after 28 days it is over one way or the other", () => {
  const whats = (list) => list.map(({ number, what, sure }) => [number, what, sure === null]);
  assert.deepEqual(whats(verdicts(27, { 9: 15, 12: 0 }, {}, 0.5)), []);
  assert.deepEqual(whats(verdicts(28, { 9: 15, 12: 15 }, {}, 0.5)), [[9, "end", true], [12, "end", true]], "too few visitors");
  assert.deepEqual(whats(verdicts(28, { 9: 15.2 })), [[9, "end", false], [12, "end", true]], "no difference");
  // Likely enough for the last day, but not for one before it.
  const [[early], [late]] = [27, 28].map((days) => judgeSlot(rowsOf(days, [[3, 7, 16, 15, 0.8], [3, 9, 3, 18.5, 0.1]]), { last: dayOf(days - 1), lead: 7, from: { 7: "", 9: dayOf(0) } }, sureOf)).map((list) => [list[0] || null]);
  assert.equal(early, null);
  assert.deepEqual([late.what, late.sure > TEXTS.end && late.sure < TEXTS.win], ["lead", true]);
});

test("only whole days count on which both were given", () => {
  const days = (more) => verdicts(12, { 9: 40 }, more).find(({ number }) => number === 9);
  assert.deepEqual([days({ from: { 7: dayOf(0), 9: dayOf(2) } }), days({ from: { 7: dayOf(4), 9: dayOf(2) } })].map(({ days: many, n, nLead }) => [many, n, nLead]), [[10, 80, 200], [8, 64, 160]]);
  assert.deepEqual([days({ off: [dayOf(3), dayOf(5), dayOf(40)] })].map(({ days: many, n }) => [many, n]), [[10, 80]]);
  // The last day that is written down, and a line that begins tomorrow.
  assert.equal(days({ last: dayOf(9) }).n, 80);
  assert.equal(days({ from: { 7: dayOf(0), 9: dayOf(12) } }), undefined);
  assert.equal(days({ from: { 7: dayOf(0), 9: "" } }), undefined);
  // No line leads: what is not said about number 0 is no hindrance.
  assert.equal(judgeSlot(rowsOf(12, [[3, 0, 16, 15, 0.8], [3, 9, 8, 45, 0.1]]), { last: dayOf(11), lead: 0, from: { 9: dayOf(0) } }, sureOf)[0].what, "lead");
  assert.deepEqual([dayNo("2028-03-01") - dayNo("2028-02-28"), dayNo("2027-01-01") - dayNo("2026-12-31")], [2, 1]);
});

test("an equal line rarely takes the lead, although the learned group stays longer because of other places", () => {
  const LOOKS = 600;
  const often = (longer) => {
    let leads = 0;
    for (let seed = 1; seed <= LOOKS; seed++) {
      const u = dice(seed * 7919);
      const rows = [];
      for (let i = 0; i < 1000; i++) {
        const grp = u() < 2 / 9 ? 2 : 3;
        const c = grp === 2 ? [0, 7, 9, 12][Math.floor(u() * 4)] : [7, 7, 7, 7, 7, 7, 7, 7, 9, 12][Math.floor(u() * 10)];
        const p = chanceOfText(sharesIn(FULL), grp, c);
        const x = Math.min(TEXTS.capMs, -15000 * Math.log(u()) * (grp === 3 ? 1.3 : 1) * (c === 9 ? longer : 1));
        if (c === 7 || c === 9) rows.push({ day: dayOf(0), grp, c, n: 1, f1: 1 / p, f2: 1 / p ** 2, fx: x / p, fxx: (x * x) / p });
      }
      if (judgeSlot(rows, { last: dayOf(0), lead: 7, from: { 7: dayOf(0), 9: dayOf(0) } }, sureOf).some(({ what }) => what === "lead")) leads++;
    }
    return leads / LOOKS;
  };
  const [same, better] = [often(1), often(2)];
  assert.ok(same < 0.05, `${same} of those that make no difference`);
  assert.ok(better > 0.8, `${better} of those that hold twice as long`);
});

test("what leads is only proved by research visitors, against no line, at a look a week", () => {
  const rows = rowsOf(14, [[2, 0, 6, 10, 0.25], [2, 7, 6, 25, 0.25], [3, 7, 90, 2, 0.8]]);
  const proof = (last, more = {}, all = rows) => proofOf(all, { last: dayOf(last), lead: 7, led: dayOf(0), ...more }, sureOf);
  assert.deepEqual([proof(13)].map(({ proved, n, nNone }) => [proved, n, nNone]), [[true, 84, 84]]);
  assert.deepEqual([proof(6).n, proof(6, {}, rowsOf(7, [[2, 0, 4, 10, 0.25], [2, 7, 4, 25, 0.25]]))], [42, { proved: false, sure: null, n: 28, nNone: 28 }]);
  for (const last of [0, 5, 7, 12]) assert.equal(proof(last), null);
  for (const more of [{ lead: 0 }, { led: "" }, { led: dayOf(20) }]) assert.equal(proof(13, more), null);
  // From the day on which it took the lead.
  assert.equal(proof(13, { led: dayOf(7) }).n, 42);
  assert.equal(proof(13, {}, rowsOf(14, [[2, 0, 6, 15, 0.25], [2, 7, 6, 15, 0.25]])).proved, false);
});

// ---- turns --------------------------------------------------------------------------------------

test("the slot whose last line is the oldest is next, and one that is full, new, quiet or paused waits", () => {
  const busy = Object.fromEntries(SLOTS.map(({ key }, i) => [key, 20 + i]));
  const rowOf = (key, day, choice, state = "out", more = {}) => ({ day: dayOf(day), part: placeOf(key).part, place: placeOf(key).id, slot: 1, choice, state, ...more });
  const on = (rows, perDay = busy) => freeSlots(rows, perDay, dayOf(40));
  const how = (key, rows, perDay = busy) => (({ why, wait, last, living }) => [why, wait, last, living])(turnsOf(rows, perDay, dayOf(40)).find((one) => one.key === key));
  // Of those without any line the busiest comes first.
  assert.deepEqual(on([]), ["ci.line", "backup.line", "api.notice", "files.note", "old.note"]);
  assert.deepEqual(on([rowOf("ci.line", 20, 1), rowOf("backup.line", 10, 1), rowOf("api.notice", 30, 1)]), ["files.note", "old.note", "backup.line", "ci.line", "api.notice"]);
  assert.deepEqual([how("ci.line", [rowOf("ci.line", 36, 1, "in")]), how("ci.line", [rowOf("ci.line", 35, 1, "in")])], [["early", 1, dayOf(36), 2], ["", 0, dayOf(35), 2]]);
  assert.deepEqual([how("old.note", [], { "old.note": 9.9 }), how("old.note", [], { "old.note": 10 }), how("old.note", [], {})].map(([why]) => why), ["quiet", "", "quiet"]);
  // Three with the leader, be that a line or none.
  const two = [rowOf("old.note", 10, 1, "in"), rowOf("old.note", 20, 2, "ready")];
  assert.deepEqual(how("old.note", two), ["full", 0, dayOf(20), 3]);
  assert.deepEqual(how("old.note", [{ ...two[0], state: "lead" }, two[1]]), ["", 0, dayOf(20), 2]);
  assert.deepEqual(how("old.note", [...two, rowOf("old.note", 5, 3, "lead")])[0], "full");
  // Three drafts in a row that did not pass. One that broke off is no draft, and one that passed ends the row.
  const drafts = (...states) => states.map((state, i) => rowOf("old.note", 38 - i, null, state));
  assert.deepEqual([how("old.note", drafts("failed", "declined", "failed")), how("old.note", drafts("failed", "failed")), how("old.note", drafts("failed", "broken", "declined", "asked", "failed"))].map(([why, wait]) => [why, wait]), [["paused", 12], ["", 0], ["paused", 12]]);
  assert.equal(how("old.note", [...drafts("failed", "failed"), rowOf("old.note", 30, 4), rowOf("old.note", 29, null, "failed")])[0], "");
  assert.equal(how("old.note", drafts("failed", "failed", "failed").map((r, i) => ({ ...r, day: dayOf(26 - i) })))[0], "", "the pause is over");
  assert.deepEqual([how("old.note", [rowOf("old.note", 5, 254)])[0], how("old.note", [rowOf("old.note", 5, 253)])[0]], ["over", ""]);
  // Lines for other surroundings are gone, and their numbers with them.
  assert.deepEqual(how("old.note", [rowOf("old.note", 39, 254, "lead", { slot: 2 })]), ["", 0, "", 1]);
  assert.ok(TEXTS.windowDays === TRIALS.windowDays);
});
