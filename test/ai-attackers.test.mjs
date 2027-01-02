// Which attackers were probably an AI, and how sure that is.
import test from "node:test";
import assert from "node:assert/strict";
import { aiAttackers, drawAi, suspectsSql } from "../src/ai-attackers.js";
import { AI_NAMES, aiBot, makerIn } from "../src/makers.js";
import { knownBot, verdictsOf } from "../src/known.js";
import { render, RANGES } from "../src/report.js";
import { answers, world } from "../tools/fixtures.mjs";

const GPT = "Mozilla/5.0 (compatible; GPTBot/1.4; +https://openai.com/gptbot)";
const ASKED = "Mozilla/5.0 (compatible; ChatGPT-User/1.0; +https://openai.com/bot)";
const REFLECTION = "Mozilla/5.0 (compatible; Reflectionbot/1.0; +https://reflection.ai/bot) Chrome/151.0.0.0";
const EXA = "Mozilla/5.0 (compatible; ExaSearchBot/1.0; +https://crawler.exa.ai/)";
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/151.0.0.0";
const at = (n) => `192.0.2.${n}`;
const row = (n, more = {}) => ({ ip: at(n), tool: "", ua: BROWSER, org: "Example Net", n: 10, found: 0, tried: 0, password: 0, hint: 0, ...more });
const doc = { v: 2, at: 1, bots: [
  { name: "OpenAI crawler", kind: "Crawler", role: "crawler", ips: { [at(1)]: ["real", 1, "list", "OpenAI crawler"], [at(2)]: ["real", 1, "list", "OpenAI crawler"] } },
  { name: "Says it's ChatGPT-User", kind: "Sent by a person", role: "", ips: { [at(3)]: ["fake", 1, "", "OpenAI, asked by a person"] } },
  { name: "Probably somebody using Anthropic's AI", kind: "AI agent", role: "network", ips: { [at(5)]: ["open", 1, "owner", ""] } },
] };
const verdicts = verdictsOf(doc);
const agent = { tool: "agent-like", why: ["agent"], act: "routes", programs: ["a real browser"], prints: 47 };
const ips = (what, proven) => what.found.filter((a) => a.proven === proven).map((a) => a.ip);

test("only who attacked and shows a sign of AI counts", () => {
  const what = aiAttackers({ verdicts, signs: { [at(6)]: agent, [at(7)]: agent }, rows: [
    row(1, { ua: GPT, found: 1 }), //                 a real crawler that only read
    row(2, { ua: GPT, found: 1, tried: 1 }), //       a real one that attacked
    row(3, { ua: ASKED, found: 1 }), //               a fake
    row(4, { ua: EXA, found: 1 }), //                 a name nobody checked
    row(5, { found: 1 }), //                          from an AI company's network
    row(6, { found: 1, password: 1 }), //             works like an agent
    row(7, {}), //                                    the same, but took nothing
    row(8, { tool: "artex", tried: 1 }),
    row(9, { found: 1 }), //                          an ordinary attacker
    row(10, { found: 1, hint: 1 }), //                understood a sentence
    row(11, { hint: 1 }),
  ] });
  assert.deepEqual(ips(what, true), [at(10)]);
  assert.deepEqual(ips(what, false), [at(6), at(2), at(8), at(5)], "the worst first");
  assert.deepEqual(what.named, { fake: 1, open: 1 });
  assert.match(what.found.find((a) => a.ip === at(6)).why[0], /47 different programs/);
  assert.match(what.found.find((a) => a.ip === at(2)).why[0], /really is OpenAI crawler/);
});

test("several programs from one address are one attacker", () => {
  const { found } = aiAttackers({ signs: { [at(6)]: agent }, rows: [row(6, { n: 3, tried: 1 }), row(6, { n: 4, ua: GPT, password: 1 })] });
  assert.deepEqual([found.length, found[0].n, found[0].did], [1, 7, ["used a planted password", "tried to break in"]]);
});

test("the question names only addresses, and stays short enough", () => {
  const signs = Object.fromEntries([["1') OR ('1'='1", agent], ...Array.from({ length: 300 }, (_, i) => [`2001:db8:1111:2222:3333:4444:5555:${(i + 4096).toString(16)}`, agent])]);
  const sql = suspectsSql({ from: "FROM labyrinth WHERE timestamp > NOW() - INTERVAL '7' DAY", signs, verdicts });
  assert.ok(!sql.includes("'1'='1"));
  assert.ok(!/double\d+ IN/.test(sql), "Analytics Engine refuses whole numbers in a list for a double");
  assert.ok(sql.length < 9000, String(sql.length));
  assert.ok(suspectsSql({ from: "FROM x WHERE 1", verdicts }).includes(`index1 IN ('${at(5)}')`));
});

test("the box says why, links each address, and escapes what came from outside", () => {
  const what = aiAttackers({ verdicts, signs: { [at(6)]: agent }, rows: [row(6, { org: "<b>x", password: 1, n: 1719 }), row(3, { ua: ASKED, found: 1 }), row(4, { ua: EXA, found: 1 })] });
  const html = drawAi(what, (ip) => `<a href="/bot?ip=${ip}">${ip}</a>`);
  assert.ok(html.includes("&lt;b&gt;x") && !html.includes("<b>x"));
  assert.match(html, /<a href="\/bot\?ip=192\.0\.2\.6">/);
  assert.match(html, /Used a planted password\. Looked like 47 different programs within an hour, and read the description/);
  assert.match(html, /1,719 requests/);
  assert.match(html, /Not counted: 2 attackers only gave the name of an AI bot\./);
  assert.ok(!drawAi({ found: [], named: { fake: 0, open: 0 } }, String).includes("Not counted"));
});

test("the page shows it, and says so when the question failed", () => {
  const results = answers(world({ now: 1800000000, probes: 60 }));
  const page = (ais) => render({ key: "7d", range: RANGES["7d"], site: "", results: { ...results, ais } }, { base: "/lab", botPage: "/lab/bot", signs: { [at(6)]: agent }, now: 1800000000 });
  assert.match(page({ rows: [row(6, { found: 1 })] }), /<h2>AI attackers<\/h2>.*href="\/lab\/bot\?ip=192\.0\.2\.6"/s);
  assert.match(page({ rows: [], error: "no" }), /<h2>AI attackers<\/h2><p class="empty">Query failed/);
});

test("search engines and link previews are no AI, the company crawlers are", () => {
  for (const ua of ["Googlebot/2.1", "meta-externalagent/1.1", "facebookexternalhit/1.1", BROWSER, ""]) assert.equal(aiBot(ua), null, ua);
  assert.equal(aiBot("Google-Agent").role, "agent");
  assert.deepEqual([makerIn(REFLECTION).kind, makerIn(EXA).kind], ["AI crawler", "AI crawler"]);
  assert.deepEqual([knownBot(REFLECTION).name, knownBot(EXA).name, knownBot("ExaUser/1.0").name], ["Reflection AI", "Exa", "Exa, asked by a person"]);
  for (const ua of [GPT, ASKED, REFLECTION, EXA, "ExaUser/1.0", "ClaudeBot/1.0", "CCBot/2.0"]) assert.ok(AI_NAMES.some((name) => ua.includes(name)), ua);
});
