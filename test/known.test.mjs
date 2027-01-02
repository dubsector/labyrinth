// Known bots: who they say they are, whether that is true, and hiding them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { knownBot, inRange, numberOf, normalizeKnown, knownAddresses, withoutKnown, noteKnown, drawKnown, KNOWN_LIMITS } from "../src/known.js";
import { KEYS } from "../src/store.js";

const NOW = Date.UTC(2026, 11, 25, 12);
const G = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const L = "Mozilla/5.0 (l9scan/2.0; +https://leakix.net)";
const O = "Mozilla/5.0 (compatible; Sogou web spider/4.0)";

test("a bot is known by what it says, and a program anybody can run is not one", () => {
  assert.equal(knownBot(G).name, "Google crawler");
  assert.equal(knownBot(L).name, "LeakIX");
  assert.equal(knownBot("Mozilla/5.0 (compatible; +https://probe.example/about)").name, "probe.example");
  assert.equal(knownBot("ExampleBot/1.0; +bot@crawl.probe.example").at[0], "probe.example");
  assert.equal(knownBot("ExampleBot/1.0 (+https://bots.shop.co.example)").at[0], "shop.co.example", "never as wide as co.example");
  assert.equal(knownBot("mybot/1.0 somebody@gmail.com"), null, "a mailbox anybody can have says nothing");
  for (const ua of ["", null, "curl/8", "nuclei", "Mozilla/5.0 zgrab/0.x", "Mozilla/5.0 (Windows NT 10.0) Chrome/131"]) assert.equal(knownBot(ua), null, String(ua));
});

test("an address is in a range or it is not", () => {
  for (const [ip, range] of [["192.0.2.9", "192.0.2.0/28"], ["192.0.2.9", "0.0.0.0/0"], ["192.0.2.9", "192.0.2.9/32"], ["2001:db8::5", "2001:db8::/64"], ["2001:db8:0:0:1::", "2001:db8::/64"]]) assert.ok(inRange(ip, range), `${ip} ${range}`);
  for (const [ip, range] of [["192.0.2.16", "192.0.2.0/28"], ["192.0.2.9", "2001:db8::/64"], ["2001:db8:0:1::", "2001:db8::/64"], ["192.0.2.9", "192.0.2.0"], ["192.0.2.9", "192.0.2.0/99"], ["x", "192.0.2.0/8"], ["192.0.2.999", "0.0.0.0/0"]]) assert.ok(!inRange(ip, range), `${ip} ${range}`);
  for (const bad of ["1::2::3", "1:2:3", "::1::", "g::1", "1:2:3:4:5:6:7:8:9"]) assert.equal(numberOf(bad), null, bad);
});

// Answers for everything the run asks, and what was asked.
async function run(rows, { names = {}, back = {}, list = ["192.0.2.0/28"], before = null, now = NOW, down = false } = {}) {
  const asked = [];
  let stored = null;
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const at = new URL(url);
    if (at.host === "api.cloudflare.com") return Response.json({ data: rows });
    asked.push(String(url));
    if (at.host === "cloudflare-dns.com") {
      if (down) return new Response("", { status: 503 });
      const name = at.searchParams.get("name");
      const found = (at.searchParams.get("type") === "PTR" ? names : back)[name];
      return Response.json({ Status: found ? 0 : 3, Answer: found ? [{ data: found }] : undefined });
    }
    return list ? Response.json({ prefixes: list.map((ipv4Prefix) => ({ ipv4Prefix })) }) : new Response("", { status: 404 });
  };
  try {
    const env = { CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_KV: { get: async (key) => (key === KEYS.known ? before : null), put: async (key, text) => (stored = JSON.parse(text)) } };
    const said = await noteKnown(env, { now });
    return { said, doc: stored && normalizeKnown(stored), asked };
  } finally {
    globalThis.fetch = real;
  }
}
const row = (ip, ua, n = 3) => ({ ip, ua, n, ms: n * 1000, last: NOW / 1000 - 60 });
const verdicts = (doc) => Object.fromEntries(doc.bots.flatMap((b) => Object.entries(b.ips).map(([ip, [v]]) => [ip, v])));

test("the real one, the one that pretends, and the one nobody can tell", async () => {
  const { doc } = await run([row("192.0.2.3", G, 9), row("198.51.100.7", G), row("203.0.113.5", L), row("203.0.113.6", L), row("203.0.113.8", O)], {
    names: { "5.113.0.203.in-addr.arpa": "a1.scan.leakix.org.", "6.113.0.203.in-addr.arpa": "a2.scan.leakix.org.", "7.100.51.198.in-addr.arpa": "crawl.googlebot.com.evil.example." },
    // The second one gave itself a name whose owner does not confirm it.
    back: { "a1.scan.leakix.org": "203.0.113.5", "a2.scan.leakix.org": "192.0.2.200" },
  });
  assert.deepEqual(verdicts(doc), { "192.0.2.3": "real", "198.51.100.7": "fake", "203.0.113.5": "real", "203.0.113.6": "open", "203.0.113.8": "open" });
  assert.equal(doc.bots[0].name, "Google crawler");
  const clause = withoutKnown(doc);
  assert.ok(clause.startsWith(" AND index1 NOT IN (") && !clause.includes("198.51.100.7") && clause.includes("'203.0.113.5'"), "a fake is not hidden");
  const html = drawKnown(doc);
  assert.match(html, /Google crawler.*?>Verified</s);
  assert.match(html, /Says it&#39;s Googlebot.*?>Fake</s);
  assert.ok(!/Capped at|Not capped/.test(html), "the score itself, never a word that may not be true");
  assert.match(drawKnown(doc, "/bot"), /data-score="0">\.\.\.<.*?data-bot="0"><span data-ip="192\.0\.2\.3">/s);
});

test("no answer proves nothing, and what was found out is not asked again", async () => {
  const quiet = await run([row("198.51.100.7", G)], { down: true });
  assert.deepEqual(verdicts(quiet.doc), { "198.51.100.7": "" });
  assert.deepEqual(verdicts((await run([row("198.51.100.7", G)], { list: null })).doc), { "198.51.100.7": "open" }, "a list that is gone makes nobody a fake");
  const first = await run([row("192.0.2.3", G)]);
  const again = await run([row("192.0.2.3", G)], { before: first.doc, now: NOW + 3 * 3600000 });
  assert.deepEqual([again.asked.length, verdicts(again.doc)["192.0.2.3"]], [0, "real"]);
  assert.equal((await run([], { before: first.doc, now: NOW + 3600000 })).said, "not due");
});

test("one run never asks for more than the free plan allows", async () => {
  const uas = [G, L, "bingbot/2.0", "Applebot/0.1", "GPTBot/1.2", "ClaudeBot/1.0", "AhrefsBot/7.0"];
  const { asked } = await run(uas.flatMap((ua, i) => Array.from({ length: 30 }, (_, j) => row(`198.51.${100 + i}.${j + 1}`, ua))));
  assert.ok(asked.length <= KNOWN_LIMITS.questions + KNOWN_LIMITS.lists, String(asked.length));
});

test("one with dozens of addresses does not keep the others waiting", async () => {
  const many = Array.from({ length: 40 }, (_, i) => row(`203.0.113.${i + 1}`, L, 100));
  const rows = [...many, row("192.0.2.3", G), row("198.51.100.7", G), row("198.51.100.8", "ExampleBot/1.0 (+https://bots.probe.example)")];
  const names = Object.fromEntries(many.map((r) => [`${r.ip.split(".").reverse().join(".")}.in-addr.arpa`, `a${r.ip.split(".")[3]}.scan.leakix.org`]));
  const back = Object.fromEntries(many.map((r) => [`a${r.ip.split(".")[3]}.scan.leakix.org`, r.ip]));
  let { doc } = await run(rows, { names, back });
  const first = verdicts(doc);
  assert.deepEqual([first["192.0.2.3"], first["198.51.100.7"], first["198.51.100.8"]], ["real", "fake", "open"]);
  const done = () => Object.values(verdicts(doc)).filter(Boolean).length;
  let runs = 1;
  for (let had = done(); done() < rows.length; had = done(), runs++) {
    doc = (await run(rows, { names, back, before: doc, now: NOW + runs * 3600000 })).doc;
    assert.ok(done() > had, "every run gets further, and loses nothing");
  }
  assert.ok(runs <= 6, String(runs));
});

test("one that only gives a link is not shown as being checked", () => {
  const at = (role) => drawKnown({ v: 2, at: 1, bots: [{ name: "probe.example", kind: "x", role, ips: { "192.0.2.1": ["", 0, "", "probe.example"] } }] });
  assert.match(at("link"), />Not verified</);
  assert.doesNotMatch(at("link"), /Being checked/);
  assert.match(at("crawler"), />Being checked</);
});

test("a stored list that was tampered with is made safe", () => {
  const doc = { bots: [null, 5, { name: "<b>x</b>", kind: "<i>", about: "<script>", probes: "z", ips: { "1' OR '1": ["real", 1], "192.0.2.1": ["odd", 1], "192.0.2.2": 7 } }] };
  assert.deepEqual(knownAddresses(doc), ["192.0.2.1", "192.0.2.2"]);
  assert.ok(!/<script|<b>x|<i>/i.test(drawKnown(doc)));
  for (const bad of [null, 7, "x", { bots: 5 }]) assert.equal(withoutKnown(bad), "");
});

// Cloudflare's database takes max() and min() of numbers only, and refuses the whole question.
test("no question asks for the largest or smallest of a text", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const src = new URL("../src/", import.meta.url);
  for (const file of readdirSync(src).filter((name) => name.endsWith(".js"))) assert.doesNotMatch(readFileSync(new URL(file, src), "utf8"), /\b(max|min)\((blob|index)\d/, file);
});

test("the types are plain words, and a borrowed name is of the type it claims", () => {
  const kinds = (names) => {
    const html = drawKnown({ v: 2, at: 1, bots: names.map((name) => ({ name, kind: "Crawls by itself", role: "crawler", ips: { "192.0.2.1": ["open", 1, "", name] } })) });
    return [...html.matchAll(/<tr[^>]*>\s*<td[^>]*><details><summary>[^<]*<\/summary><\/details><\/td>\s*(?:<td[^>]*>.*?<\/td>\s*){2}<td[^>]*>([^<]*)</g)].map((m) => m[1]);
  };
  assert.deepEqual(kinds(["Google crawler", "OpenAI, asked by a person", "LeakIX", "probe.example", "Probably somebody using Anthropic's AI", "Says it's Googlebot", "Says it's LeakIX", "Says it's from probe.example"]), ["Crawler", "Sent by a person", "Scanner", "Unknown", "AI agent", "Crawler", "Scanner", "Unknown"]);
  const html = drawKnown({ v: 2, at: 1, bots: [{ name: "probe.example", kind: "x", role: "link", ips: { "192.0.2.1": ["open", 1, "", "x"] } }] });
  assert.ok(html.includes("Calls itself") && html.includes("Type") && !html.includes("Here to") && !html.includes("Name it gives"));
});

test("every service that has a name of its own is a known bot with a domain to check it by", async () => {
  const { SERVICES, serviceFor } = await import("../src/classify.js");
  const { knownBot } = await import("../src/known.js");
  const agents = { "Palo Alto Xpanse": "Expanse, a Palo Alto Networks company", InternetMeasurement: "InternetMeasurement/1.0", Odin: "getodin.com", "Recorded Future": "Mozilla/5.0 (compatible; RecordedFuture Global Inventory Crawler)" };
  for (const name of SERVICES) {
    const ua = agents[name] || name;
    assert.equal(serviceFor(ua), name, ua);
    const bot = knownBot(ua);
    assert.equal(bot.name, name);
    assert.ok(bot.at.length && bot.at.every((d) => d.includes(".")), name);
  }
});

// Analytics Engine refuses the whole query then (SQL 422), and nothing here would notice.
test("no query has a column on one side of an if() and a plain number on the other", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const mixed = /\bif\([^`"]*?, (double\d+, \d+|\d+, double\d+)\)/;
  assert.match("if(double10 < 2, double20, 0) AS payload", mixed);
  assert.doesNotMatch("if(double10 < 2, double20, double20 * 0) AS payload", mixed);
  const src = new URL("../src/", import.meta.url);
  for (const file of readdirSync(src).filter((name) => name.endsWith(".js"))) assert.doesNotMatch(readFileSync(new URL(file, src), "utf8"), mixed, file);
});
