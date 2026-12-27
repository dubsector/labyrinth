// The sentences of the maze's modules: several of each, and the installation picks one.
import test from "node:test";
import assert from "node:assert/strict";
import { ASK_TEXTS } from "../src/ask.js";
import { CIRCLE_TEXTS } from "../src/circle.js";
import { LINE_TEXTS, NEARLY, inLine } from "../src/line.js";
import { RENEW_TEXTS } from "../src/renew.js";
import { PAGE_SIZES, perPage, wording } from "../src/wording.js";
import { PLAIN, enter } from "../src/world.js";

const TABLES = { ask: ASK_TEXTS, circle: CIRCLE_TEXTS, line: LINE_TEXTS, renew: RENEW_TEXTS };
const put = (sentence) => [...sentence.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);

test("all sentences of a row have the same things put in, and are plain text", () => {
  for (const [about, rows] of Object.entries(TABLES)) {
    for (const [id, list] of Object.entries(rows)) {
      assert.ok(list.length >= 4 && new Set(list).size === list.length, `${about} ${id}`);
      for (const one of list) {
        assert.deepEqual([...new Set(put(one))].sort(), [...new Set(put(list[0]))].sort(), one);
        assert.doesNotMatch(one, /[<>&\\]|labyrinth|minotaur|daedalus|\u2014/i, one);
        assert.ok(one.length < 150, one);
      }
    }
  }
});

test("a company keeps its wording, and another has another", () => {
  const all = (salt) => {
    enter({ ...PLAIN, salt });
    return Object.entries(TABLES).flatMap(([about, rows]) => Object.keys(rows).map((id) => wording(rows, about)(id, new Proxy({}, { get: (_, name) => String(name) }))));
  };
  const one = all(12345);
  assert.deepEqual(all(12345), one);
  for (const other of [1, 2, 99999, 4000000000]) {
    const same = all(other).filter((s, i) => s === one[i]).length;
    assert.ok(same < one.length * 0.45, `${same} of ${one.length} are the same`);
  }
  assert.ok(one.every((s) => !/[{}]/.test(s) && !s.includes("undefined")));
  // Each wording and each size is somebody's.
  const sizes = new Set();
  const seen = new Set();
  for (let salt = 1; salt < 400; salt++) {
    enter({ ...PLAIN, salt });
    sizes.add(perPage());
    seen.add(wording(LINE_TEXTS, "line")("full", { n: 1 }));
  }
  assert.deepEqual([[...sizes].sort(), seen.size], [[...PAGE_SIZES].sort(), LINE_TEXTS.full.length]);
  enter(PLAIN);
});

test("the line begins somewhere else in each company", () => {
  const starts = new Set();
  const done = new Set();
  for (let salt = 1; salt < 60; salt++) {
    enter({ ...PLAIN, salt });
    const visit = (row) => ({ now: 1798340000 + (row ? row.state.step * 31 : 0), who: "a", variant: 0, row, over: false, closed: false, next: null });
    let row = null;
    for (let i = 0; i <= 18; i++) {
      const at = visit(row);
      const said = inLine(at, { secret: "s", id: row ? row.state.id : 0 });
      if (!i) starts.add(said.place);
      if (said.progress) {
        done.add(said.progress);
        assert.ok(said.say.includes(String(said.progress)), said.say);
      }
      assert.ok(said.progress || said.place > 0, `${salt} ${i}`);
      row = { state: at.next, at: at.now };
    }
  }
  assert.ok(starts.size > 6 && done.size === NEARLY.length, `${[...starts]} ${[...done]}`);
  enter(PLAIN);
});
