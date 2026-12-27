// The score: the examples the owner agreed to, the rules that keep it fair, and
// that a score which leaves the dashboard owes nothing to anybody else.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { score, sharedBy } from "../src/score.js";

const NOW = 1798250000;
const t = NOW - 60;
const DAY = 86400;
const HOSTING = "Data Center/Web Hosting/Transit";
const after = (...whats) => whats.map((what) => ({ what, last: t }));
const rate = ({ known = null, gang = null, tor = false, drop = false, abuse = null, shodan = null, network = "Example", ...seen }) =>
  score({ seen: { total: 1, last: t, days: 1, after: [], marked: 0, markedOther: false, attack: 0, login: 0, followed: 0, person: 0, browser: 0, ...seen }, known, gang, tor, drop, abuse, shodan, network }, NOW);
const abuse = (n, usage = HOSTING, people = 9) => ({ at: t, score: n, reports: people * 2, people, usage });
const shodan = (tags = [], vulns = 0) => ({ at: t, ports: [22], tags, vulns });

test("the examples come out as they were agreed", () => {
  const rows = [
    ["a real research scanner", { known: { name: "X", verdict: "real" }, after: after("Passwords and keys"), abuse: abuse(30), shodan: shodan(["scanner"]) }, 15, "known"],
    ["one request from a home", { after: after("WordPress") }, 20, "unknown"],
    ["a Tor exit, two requests", { total: 2, after: after("Admin logins"), tor: true, abuse: abuse(100) }, 57, "medium"],
    ["a false search engine", { known: { name: "X", verdict: "fake" }, after: after("Source code") }, 72, "high"],
    ["a hacked router", { total: 60, days: 2, after: after("AI tools and models"), browser: t, abuse: abuse(60, "Fixed Line ISP"), shodan: shodan([], 2) }, 79, "high"],
    ["a new attacker nobody reported", { total: 5, after: after("Passwords and keys"), marked: t, abuse: abuse(0), shodan: shodan() }, 90, "critical"],
    ["the one in the picture", { total: 44, after: after("Passwords and keys"), browser: t, abuse: abuse(100), shodan: shodan(["pqc"]) }, 96, "critical"],
    ["a clear attacker", { total: 250, after: after("Passwords and keys"), attack: t, marked: t, gang: { why: ["paths"] }, abuse: abuse(100) }, 100, "critical"],
  ];
  for (const [name, evidence, n, level] of rows) {
    const got = rate(evidence);
    assert.deepEqual([got.score, got.level], [n, level], name);
  }
  assert.equal(rate(rows[6][1]).open, 56);
});

test("a number from others never reaches the score that may leave", () => {
  const mine = { total: 44, after: after("Passwords and keys"), browser: t, tor: true };
  const open = rate(mine).open;
  for (const more of [{ abuse: abuse(100) }, { abuse: abuse(100, "Mobile ISP") }, { shodan: shodan(["malware", "vpn"], 9) }, { drop: true }]) assert.equal(rate({ ...mine, ...more }).open, open);
});

test("it is fair", () => {
  // Shared addresses, few reporters.
  assert.deepEqual([sharedBy({ tor: true }), sharedBy({ shodan: shodan(["vpn"]) }), sharedBy({ abuse: abuse(1, "Mobile ISP") }), sharedBy({ network: "Some VPN Ltd" }), sharedBy({ abuse: abuse(1) })], [0.4, 0.4, 0.6, 0.4, 1]);
  assert.ok(rate({ abuse: abuse(100, HOSTING, 2) }).score < rate({ abuse: abuse(100, HOSTING, 3) }).score);
  // A real known bot is held low, until it does what no honest one would.
  const real = { known: { name: "X", verdict: "real" }, after: after("Passwords and keys"), total: 300 };
  assert.deepEqual([rate(real).score, rate(real).held], [15, true]);
  for (const what of ["marked", "attack", "login"]) assert.ok(rate({ ...real, [what]: t }).score > 50, what);
  // What was seen fades, and a clean answer takes nothing away.
  const old = (days) => rate({ after: [{ what: "Passwords and keys", last: NOW - days * DAY }], last: NOW - days * DAY }).score;
  assert.deepEqual([old(1), old(20), old(40)], [35, 18, 0]);
  assert.equal(rate({ after: after("WordPress"), abuse: abuse(0), shodan: shodan() }).score, 20);
  // "Unknown" is for too little to say.
  assert.equal(rate({ total: 5, after: after("WordPress"), abuse: abuse(0) }).level, "low");
  assert.equal(rate({ total: 5, after: after("WordPress") }).level, "unknown");
  assert.equal(rate({}).score, 0);
  for (const { score: n } of [rate({ total: 1e9, days: 90, after: after("constructor", "__proto__", "Other"), attack: t, marked: t, login: t, person: t, drop: true, abuse: abuse(100) })]) assert.ok(n <= 100);
});

test("only the bot page reads it, and the campaigns the part that is Labyrinth's own: it decides nothing", async () => {
  const src = new URL("../src/", import.meta.url);
  const users = [];
  for (const file of await readdir(src)) if (/from "\.\/score\.js"/.test(await readFile(new URL(file, src), "utf8"))) users.push(file);
  assert.deepEqual(users.sort(), ["bot.js", "gangs.js", "others.js", "share.js"]);
  // What others say about an address is not kept with a campaign.
  const kept = await readFile(new URL("gangs.js", src), "utf8");
  assert.match(kept, /tor: null, drop: null, abuse: null, shodan: null/);
  assert.match(kept, /now\n  \)\.open;/);
});

test("only a crawler is held low, and not when it goes looking for secrets by itself", () => {
  const known = (role) => ({ name: "X", verdict: "real", role });
  const had = { total: 300, after: after("Passwords and keys") };
  assert.deepEqual(["crawler", "asked", "agent", "link", "network"].map((role) => rate({ ...had, known: known(role) }).held), [true, false, false, false, false]);
  const secret = (...paths) => paths.map((path) => ({ path, what: "Passwords and keys", last: t }));
  assert.equal(rate({ ...had, known: known("crawler"), secrets: secret("/.env") }).held, true, "one may be an old link");
  const caught = rate({ ...had, known: known("crawler"), secrets: secret("/.env", "/.aws/credentials"), abuse: abuse(90) });
  assert.ok(!caught.held && caught.score > 80);
  assert.ok(caught.reasons.some((r) => r.text === "Verified, but went looking for passwords and keys"));
  // Being reported alone changes nothing.
  assert.equal(rate({ ...had, known: known("crawler"), abuse: abuse(100) }).score, 15);
});
