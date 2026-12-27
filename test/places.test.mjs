// What the maze may try (places.js): numbers that stand in stored rows and in the research
// data, so nothing in it may ever change.
import test from "node:test";
import assert from "node:assert/strict";
import { ASK_WAYS } from "../src/ask.js";
import { ASSIST_WAYS } from "../src/assist.js";
import { CIRCLE_WAYS } from "../src/circle.js";
import { CLOUD_WAYS } from "../src/cloud.js";
import { SHELL_WAYS } from "../src/command-line.js";
import { IMPORT_WAYS } from "../src/fetch-box.js";
import { LINE_WAYS } from "../src/line.js";
import { OLD_WAYS } from "../src/old.js";
import { PARTS, PLACES, placeOf, valueOf } from "../src/places.js";
import { MAP_WAYS } from "../src/portal-map.js";
import { RENEW_WAYS } from "../src/renew.js";
import { TRIALS, printOf } from "../src/trials.js";
import { VITE_WAYS } from "../src/vite.js";

// A line here is never edited and never taken out. A new choice is a new one.
const FROZEN = {
  "sent.wait": ["83270888095957b6", "e9bf1ffc583c43b6"],
  "old.wait": ["79a577b2eb5a1a5e", "16bd44a23bd58a08", "89c8eab5aef3e25a"],
  "old.names": ["a302dd4fd4f9f077", "ff78f9f7c64c9c5c", "5c0da0487f4813c5"],
  "old.lead": ["55e646508bcdfdda", "6db2a72417967dbf"],
  "files.beside": ["319bbe0297009602", "4445a05775f26428"],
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
    // The plan names a visitor of such a part with one number only.
    if (!row) assert.equal(places.length, 1, part);
    for (const { id, choices, needs } of places) {
      assert.ok(choices.length >= 2 && choices.length <= 254, `${part} ${id}`);
      assert.ok(!choices[0].gone && Array.isArray(needs), `${part} ${id}`);
      // The check for an even split of the research visitors has a limit for so many choices.
      assert.ok(TRIALS.uneven[choices.length] > 0, `${part} ${id}`);
      assert.equal(new Set(choices.map(({ value }) => JSON.stringify(value))).size, choices.length, `${part} ${id}`);
      for (const one of choices) assert.match(one.since, /^\d+\.\d+\.\d+$/);
    }
  }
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
  assert.deepEqual(Object.keys(PLACES).slice(0, 6), ["sent.wait", "old.wait", "old.names", "old.lead", "files.beside", "onward.door"]);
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
