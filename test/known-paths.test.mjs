// What a path is, where nobody needs to be asked: fixed kinds, and paths beside others that
// were looked up. It explains and never traps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ALIKE, answerFor, folderOf, knownPath } from "../src/known-paths.js";
import { certain, judgeBait, judgeLabel, nothingToLookUp } from "../src/decide.js";

const found = (goes, more = {}) => ({ at: 1, state: "found", goes, what: "x", who: "scanners", sure: "medium", sources: ["https://docs.example.org/a"], ...more });

test("a few kinds are known by their name", () => {
  for (const [path, goes] of [
    ["/node_modules/frob/dist/index.js", "The package frob (Node.js)"],
    ["/app/node_modules/@frob/core/index.cjs", "The package @frob/core (Node.js)"],
    ["/shop.env", "Settings file (.env)"],
    ["/a/b/mail.env.bak", "Settings file (.env)"],
    ["/wordpress/", "WordPress (its usual folder)"],
    ["/wp-json/index.php", "WordPress"],
    ["/news/comments/feed/index.php", "WordPress"],
  ]) assert.equal(knownPath(path).goes, goes, path);
  for (const path of ["/", "/favicon", "/node_modules/", "/environment", "/my.environment", "/blog/", "/index.php", "/feed/", "/wordpress/setup", "/auth/user/frob", "", undefined]) assert.equal(knownPath(path), null, String(path));
});

test("a path beside others that all belong to one product is answered by them", () => {
  const paths = { "/auth/user/one": found("Frob (online shop), admin login"), "/auth/user/two": found("Frob, login with Two") };
  assert.equal(knownPath("/auth/user/three", paths).goes, "Frob");
  assert.match(knownPath("/auth/user/three", paths).what, /as 2 paths that were looked up, and all of them belong to Frob\.$/);
  for (const [why, other] of [
    ["one is not enough", { "/auth/user/one": found("Frob") }],
    ["they disagree", { ...paths, "/auth/user/four": found("Other shop") }],
    ["ordinary programs ask for one", { ...paths, "/auth/user/four": found("Frob", { who: "both" }) }],
    ["one is a guess", { ...paths, "/auth/user/four": found("Frob", { sure: "low" }) }],
    ["one has no source", { ...paths, "/auth/user/four": found("Frob", { sources: [] }) }],
    ["nobody knows what it is", { "/auth/user/one": found(""), "/auth/user/two": found("") }],
  ]) assert.equal(knownPath("/auth/user/three", other), null, why);
  assert.equal(knownPath("/auth/user/deep/three", paths), null, "another folder");
  assert.equal(knownPath("/three", { "/one": found("Frob"), "/two": found("Frob") }), null, "the top of a site says nothing");
  assert.deepEqual([folderOf("/a/b/c"), folderOf("/a/b"), folderOf("/a")], ["/a/b/", "", ""]);
  assert.equal(ALIKE, 2);
});

test("what was found out about the path itself goes first", () => {
  const own = found("Something else");
  assert.equal(answerFor("/x.env", { "/x.env": own }), own);
  assert.equal(answerFor("/x.env", { "/x.env": { state: "steered" } }).state, "steered");
  assert.equal(answerFor("/x.env", { "/x.env": { state: "nothing" } }).rule, true);
  assert.equal(answerFor("/x", { "/x": { state: "nothing" } }).state, "nothing");
  assert.equal(answerFor("/x", {}), null);
});

test("it never traps a path by itself", () => {
  const known = knownPath("/node_modules/frob/index.cjs");
  assert.equal(certain(known), false);
  const s = { path: "/auth/user/frob", ips: 9, caught: 0, sure: 9 };
  assert.equal(judgeBait({ ...s, found: known }).clear, false);
  assert.equal(judgeBait({ ...s, found: { ...known, sources: ["https://docs.example.org/a"], sure: "high" } }).clear, true, "as an answer with a source would");
});

test("a client that looks like a plain browser is not kept waiting for a lookup", () => {
  const s = { id: "label:1", kind: "sig", ips: 9, since: 1000, family: "Claims to be a browser", name: "Browser look-alike 1" };
  assert.equal(nothingToLookUp(s), true);
  assert.equal(judgeLabel(s, { now: 1000, research: true }).clear, true);
  assert.equal(judgeLabel({ ...s, family: "Generic script" }, { now: 1000, research: true }).later, true);
});
