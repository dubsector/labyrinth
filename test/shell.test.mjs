// Text on a page of the dashboard: what it may do, and what is left of characters that nobody sees.
import { test } from "node:test";
import assert from "node:assert/strict";
import { esc, escField } from "../src/shell.js";

test("characters that turn the text around or hide in it are not shown", () => {
  const hidden = ["\u200b", "\u200e", "\u200f", "\u202a", "\u202e", "\u2066", "\u2069", "\ufeff"];
  for (const c of hidden) assert.equal(esc(`good${c}bot`), "goodbot", c.codePointAt(0).toString(16));
  // One between two signs does not hide them from the escaping.
  assert.equal(esc("<\u200b&\u202e\""), "&lt;&amp;&quot;");
  // Letters of other languages, and a sign made of several, stay whole.
  for (const text of ["\u05e9\u05dc\u05d5\u05dd", "caf\u00e9", "\ud83d\udc69\u200d\ud83d\udcbb"]) assert.equal(esc(text), text);
  assert.deepEqual([esc(null), esc(undefined), esc(0)], ["", "", "0"]);
});

test("a field that is sent back keeps them, and is escaped all the same", () => {
  assert.equal(escField("a\u200bb<'\">&"), "a\u200bb&lt;&#39;&quot;&gt;&amp;");
});
