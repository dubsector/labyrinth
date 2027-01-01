// What the maze may try (places.js): numbers that stand in stored rows and in the research
// data, so nothing in it may ever change.
import test from "node:test";
import assert from "node:assert/strict";
import { ASK_WAYS } from "../src/ask.js";
import { ASSIST_WAYS } from "../src/assist.js";
import { CIRCLE_WAYS } from "../src/circle.js";
import { CLOUD_WAYS } from "../src/cloud.js";
import { SHELL_WAYS } from "../src/command-line.js";
import { fileDecoy } from "../src/decoys.js";
import { IMPORT_WAYS } from "../src/fetch-box.js";
import { LINE_WAYS } from "../src/line.js";
import { OLD_WAYS } from "../src/old.js";
import { PARTS, PLACES, ROWLESS, SLOTS, WAYS, placeOf, valueOf } from "../src/places.js";
import { createLures } from "../src/lures.js";
import { MAP_WAYS } from "../src/portal-map.js";
import { RENEW_WAYS } from "../src/renew.js";
import { TEXTS } from "../src/texts.js";
import { TRIALS, printOf } from "../src/trials.js";
import { VITE_WAYS } from "../src/vite.js";
import { ROOMS } from "../src/way.js";

// A line here is never edited and never taken out. A new choice is a new one.
const FROZEN = {
  "sent.wait": ["83270888095957b6", "e9bf1ffc583c43b6"],
  "old.wait": ["79a577b2eb5a1a5e", "16bd44a23bd58a08", "89c8eab5aef3e25a"],
  "old.names": ["a302dd4fd4f9f077", "ff78f9f7c64c9c5c", "5c0da0487f4813c5"],
  "old.lead": ["55e646508bcdfdda", "6db2a72417967dbf"],
  "old.note": ["6f2bdf3b408744fe"],
  "files.beside": ["319bbe0297009602", "4445a05775f26428"],
  "files.note": ["6f2bdf3b408744fe"],
  "onward.door": ["6302dae355eb0d46", "f72b1ec70815def8"],
  "map.wait": ["f544250f23e48a51", "5cc3f0407f1cd21f"],
  "map.lead": ["55e646508bcdfdda", "6db2a72417967dbf"],
  "vite.wait": ["f544250f23e48a51", "89c8eab5aef3e25a"],
  "vite.lead": ["55e646508bcdfdda", "6db2a72417967dbf"],
  "line.way": ["15e1b6c94b2d8ebf", "038546a8a1baa1fa", "a3251289e9fab5b7", "d3d6934d6c046f61"],
  "ask.way": ["298bed2b53015b9d", "8e200d97d3d51d52", "5c9bc9d35e2b9e35"],
  "shell.way": ["d2f7db9728c94c67", "0a78c8b5ef64b365", "45c18587dd7b9c1c"],
  "cloud.way": ["35fddbe30ed78e33", "ee09564ce1b047d9", "c19e6c2b3c4273c4"],
  "circle.way": ["267bcbd8fcbdf6e6", "321dfd52bed21830", "43498de35912304c"],
  "renew.way": ["2f67998c89212d36", "7576108608f775eb", "b82c0a78090058be"],
  "import.way": ["1c028f08347d2cd4", "8a71bdeb77ad7710", "fccf468f6796b625"],
  "assist.way": ["83458494154671b9", "4a9bb73e053200bc", "fba7b8177d2547e1"],
  "api.notice": ["6f2bdf3b408744fe"],
  "backup.line": ["6f2bdf3b408744fe"],
  "ci.line": ["6f2bdf3b408744fe"],
  "front.wait": ["c97a42e398532b19", "5bfde1b0b16165dd"],
  "blog.wait": ["eb18b13cf1606c03", "79a577b2eb5a1a5e"],
};

test("no choice was changed, renumbered or taken out", () => {
  const now = Object.fromEntries(Object.values(PLACES).map(({ key, part, id, choices }) => [key, choices.map((_, c) => printOf(part, id, c))]));
  assert.deepEqual(now, FROZEN);
  for (const [key, prints] of Object.entries(now)) assert.equal(new Set(prints).size, prints.length, key);
});

test("each part and each place fits into the stored numbers", () => {
  const numbers = Object.values(PARTS).map(({ no }) => no);
  assert.deepEqual(numbers, numbers.map((_, i) => i + 1), "never used twice");
  assert.ok(numbers.length < 32);
  for (const [part, { name, busy, row, places }] of Object.entries(PARTS)) {
    assert.match(part, /^[a-z]{2,8}$/);
    assert.ok(name && typeof busy === "boolean" && typeof row === "boolean", part);
    assert.ok(places.length >= 1 && places.length <= 4, part);
    assert.equal(new Set(places.map(({ id }) => id)).size, places.length, part);
    // The plan names a visitor of such a part with one number only, and that is one of its first place.
    if (!row) assert.ok(places.filter(({ slot }) => !slot).length < 2 && places.slice(1).every(({ slot }) => slot), part);
    for (const { id, choices, needs, slot } of places) {
      if (slot) continue;
      assert.ok(choices.length >= 2 && choices.length <= 254, `${part} ${id}`);
      assert.ok(!choices[0].gone && Array.isArray(needs), `${part} ${id}`);
      // The check for an even split of the research visitors has a limit for so many choices.
      assert.ok(TRIALS.uneven[choices.length] > 0, `${part} ${id}`);
      assert.equal(new Set(choices.map(({ value }) => JSON.stringify(value))).size, choices.length, `${part} ${id}`);
      for (const one of choices) assert.match(one.since, /^\d+\.\d+\.\d+$/);
    }
  }
});

test("a slot has no line in the catalogue, and says what a line has to be", () => {
  assert.deepEqual(SLOTS.map(({ key, at, row }) => [key, at, row]), [["old.note", 3, true], ["files.note", 1, false], ["api.notice", 0, false], ["backup.line", 0, false], ["ci.line", 0, false]]);
  for (const { key, part, id, needs, choices, slot, busy, like } of SLOTS) {
    assert.deepEqual([choices, needs, like, busy], [[{ since: "0.49.0", say: "no line", value: "" }], [], "", true], key);
    assert.equal(valueOf(part, id, 7), "", key);
    assert.deepEqual(Object.keys(slot), ["v", "least", "most", "sentences", "what", "around"], key);
    assert.ok(Number.isInteger(slot.v) && slot.v > 0 && slot.least >= 40 && slot.least < slot.most && slot.most <= TEXTS.most && [1, 2].includes(slot.sentences), key);
    for (const text of [slot.what, slot.around]) assert.match(text, /^[A-Za-z0-9 .,:;()'"/-]{40,600}$/, key);
    // Who went on to another module is worked out by these names.
    assert.ok(Object.hasOwn(ROOMS, part), key);
  }
  assert.deepEqual([...WAYS, ...SLOTS].map(({ key }) => key).sort(), Object.keys(PLACES).sort());
  assert.ok(WAYS.every(({ slot }) => slot === null));
  assert.deepEqual(ROWLESS, ["sent", "files", "onward", "front"]);
});

test("a part with nothing but lines leaves its fourth place to the first page of a name", () => {
  const lines = Object.entries(PARTS).filter(([, { places }]) => places.every(({ slot }) => slot));
  assert.deepEqual(lines.map(([part]) => part), ["api", "backup", "ci"]);
  for (const [part, { places }] of lines) assert.ok(places.length < 4, `${part}: trials.js writes the wait of its first page there`);
  assert.deepEqual([valueOf("front", "wait", 0), valueOf("front", "wait", 1), PARTS.front.places[0].choices[1].since], [0, 2500, "0.50.0"]);
});

test("what the writer is told of a file is what stands in one", () => {
  const { around } = placeOf("files.note").slot;
  const now = Date.parse("2026-12-27T12:00:00Z");
  const remark = "The older half of these was never moved.";
  const read = (path, stage) => {
    const lures = createLures({ key: "k".repeat(40), mode: "full", stageOf: () => stage });
    return fileDecoy(path, (kind, name) => lures.dress({ host: "firm.test", ip: "203.0.113.9", now, kind, name, beside: "api", remark })).body;
  };
  for (const [stage, comment] of [[1, /^# Not rotated yet:$/], [2, /^# Changed on (\S+), the old value was found in use:$/]]) {
    const lines = read("/.env", stage).split("\n");
    const at = lines.indexOf(`# ${remark}`);
    const [, day] = /^# Rotated (\S+)\. This copy holds placeholders only; the live values are kept in /.exec(lines[0]);
    assert.ok(Date.parse(day) > now - 14 * 86400000 && Date.parse(day) <= now, day);
    assert.match(lines[at - 3], comment);
    if (stage > 1) assert.equal(comment.exec(lines[at - 3])[1], day);
    assert.match(lines[at - 2], /^APP_ADMIN_PASSWORD=/);
    assert.match(lines[at - 1], /^API_URL=/);
    assert.ok(lines[at + 1].startsWith(`# Written by the deploy job on ${day} at `), lines[at + 1]);
  }
  assert.match(around, /^Above it, in a file of the kind \.env: a comment that the values were changed on \(a date of the last two weeks\), that this copy has placeholders only and that the live ones are in another file; a comment that the next value was not changed yet, or for some that it was changed on that date; the password of an administrator; an address or a path\. Right below it: a comment that the deploy job wrote the file on \(the same date\)/);
  const names = Object.keys(JSON.parse(read("/credentials.json", 1)));
  assert.deepEqual(names.slice(names.indexOf("note") - 2, names.indexOf("note") + 1), ["admin_password", "api_url", "note"]);
  assert.ok(names.length > names.indexOf("note") + 1 && !names.slice(names.indexOf("note")).some((name) => /app|database/.test(name)), "no name of an application or a database below it");
});

test("choice 0 is the way it was, and the quiet parts have the lists of their modules", () => {
  const values = (key) => placeOf(key).choices.map(({ value }) => value);
  const LISTS = { line: LINE_WAYS, ask: ASK_WAYS, shell: SHELL_WAYS, cloud: CLOUD_WAYS, circle: CIRCLE_WAYS, renew: RENEW_WAYS, import: IMPORT_WAYS, assist: ASSIST_WAYS };
  for (const [part, list] of Object.entries(LISTS)) assert.deepEqual(values(`${part}.way`), list, part);
  assert.deepEqual(values("old.wait"), OLD_WAYS.map(({ holdMs }) => holdMs));
  assert.equal(valueOf("map", "wait", 0), MAP_WAYS[0].holdMs);
  assert.equal(valueOf("vite", "wait", 0), VITE_WAYS[0].holdMs);
  assert.deepEqual([valueOf("sent", "wait", 0), valueOf("old", "names", 0), valueOf("old", "lead", 0), valueOf("files", "beside", 0), valueOf("onward", "door", 0)], [0, 0, false, "vault", "own"]);
  assert.deepEqual([valueOf("sent", "wait", 1), valueOf("map", "wait", 1), valueOf("vite", "wait", 1), valueOf("vite", "lead", 1), valueOf("files", "beside", 1), valueOf("onward", "door", 1)], [5000, 10000, 16000, true, "api", "signin"]);
});

test("a number there is no choice for is choice 0", () => {
  for (const choice of [-1, 3, 1.5, NaN, undefined, null, "length", "__proto__"]) assert.equal(valueOf("old", "wait", choice), 8000, String(choice));
  for (const [part, id] of [["old", "nothing"], ["nothing", "wait"], ["__proto__", "x"], ["", ""]]) assert.equal(valueOf(part, id, 0), undefined);
  assert.equal(placeOf("constructor"), null);
});

test("each place is there by its key, with where it stands", () => {
  assert.deepEqual(WAYS.slice(0, 6).map(({ key }) => key), ["sent.wait", "old.wait", "old.names", "old.lead", "files.beside", "onward.door"]);
  assert.deepEqual(Object.values(PLACES).filter(({ like }) => like).map(({ key, like }) => [key, like]), [["old.lead", "lead"], ["map.lead", "lead"], ["vite.lead", "lead"]]);
  const { part, id, at, row, busy, name } = placeOf("old.lead");
  assert.deepEqual({ part, id, at, row, busy, name }, { part: "old", id: "lead", at: 2, row: true, busy: true, name: "What comes first" });
});

test("what the owner reads is in plain words", () => {
  const texts = [...Object.values(PARTS).map(({ name }) => name), ...Object.values(PLACES).flatMap(({ name, choices }) => [name, ...choices.map(({ say }) => say)])];
  for (const text of texts) {
    assert.match(text, /^[A-Za-z0-9][A-Za-z0-9 .,-]{3,79}$/, text);
    assert.doesNotMatch(text, /\b(variants?|arms?|samples?|redirects? to|holdMs|null|payload|header|endpoint|token)\b|\bms\b|labyrinth|minotaur|daedalus/i, text);
  }
});
