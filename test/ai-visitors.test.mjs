// Which visitors were an AI, and how sure that is.
import test from "node:test";
import assert from "node:assert/strict";
import { aiVisitors, drawAi } from "../src/ai-visitors.js";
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
const plain = (found) => Object.fromEntries(Object.entries(found).map(([kind, names]) => [kind, Object.fromEntries(names)]));
const doc = { v: 2, at: 1, bots: [
  { name: "OpenAI crawler", kind: "Crawler", role: "crawler", ips: { [at(1)]: ["real", 1, "list", "OpenAI crawler"] } },
  { name: "Says it's ChatGPT-User", kind: "Sent by a person", role: "", ips: { [at(2)]: ["fake", 1, "", "OpenAI, asked by a person"], [at(7)]: ["fake", 1, "", "OpenAI, asked by a person"] } },
  { name: "Probably somebody using Anthropic's AI", kind: "AI agent", role: "network", ips: { [at(5)]: ["open", 1, "owner", ""] } },
] };

test("the kinds are kept apart, and each address counts once as what is surest", () => {
  const clients = [
    { ip: at(1), tool: "", ua: GPT }, { ip: at(1), tool: "", ua: BROWSER },
    { ip: at(2), tool: "", ua: ASKED },
    { ip: at(3), tool: "", ua: EXA }, { ip: at(4), tool: "", ua: REFLECTION },
    { ip: at(5), tool: "", ua: BROWSER },
    { ip: at(6), tool: "", ua: BROWSER }, { ip: at(7), tool: "", ua: ASKED }, { ip: at(8), tool: "openhack", ua: BROWSER },
    { ip: at(9), tool: "", ua: BROWSER }, { ip: at(10), tool: "nuclei-like", ua: BROWSER },
  ];
  const signs = { [at(6)]: { tool: "agent-like" }, [at(7)]: { tool: "agent-like" } };
  assert.deepEqual(plain(aiVisitors({ clients, verdicts: verdictsOf(doc), signs })), {
    proven: { "OpenAI crawler": 1 },
    likely: { "from Anthropic's own network": 1, "looks like an AI pentest agent": 2, OpenHack: 1 },
    fake: { "ChatGPT-User": 1 },
    says: { Exa: 1, "Reflection AI": 1 },
  });
});

test("a name alone proves nothing, and nobody checked is no fake", () => {
  assert.deepEqual(plain(aiVisitors({ clients: [{ ip: at(1), ua: GPT }] })), { proven: {}, likely: {}, fake: {}, says: { "OpenAI crawler": 1 } });
});

test("a hint counts when a program followed it, not a browser or a link", () => {
  const followed = [{ ip: at(1), flags: 3 }, { ip: at(2), flags: 11 }, { ip: at(3), flags: 1 }];
  assert.deepEqual(plain(aiVisitors({ followed })).likely, { "followed a written hint": 1 });
});

test("search engines and link previews are no AI, the new crawlers are", () => {
  for (const ua of ["Googlebot/2.1", "meta-externalagent/1.1", "facebookexternalhit/1.1", BROWSER, ""]) assert.equal(aiBot(ua), null, ua);
  assert.equal(aiBot("Google-Agent").role, "agent");
  assert.deepEqual([makerIn(REFLECTION).kind, makerIn(EXA).kind], ["AI crawler", "AI crawler"]);
  assert.deepEqual([knownBot(REFLECTION).name, knownBot(EXA).name, knownBot("ExaUser/1.0").name], ["Reflection AI", "Exa", "Exa, asked by a person"]);
});

test("the list says how sure each kind is, and escapes names", () => {
  const html = drawAi({ proven: new Map([["<b>x", 1234]]), likely: new Map(), says: new Map(), fake: new Map() }, { hiding: true });
  assert.match(html, /1,234/);
  assert.ok(html.includes("&lt;b&gt;x") && !html.includes("<b>x"));
  assert.match(html, /Known bots are hidden now/);
  assert.ok(!html.includes("Fakes"), "no line for fakes when there are none");
  assert.match(drawAi({ proven: new Map(), likely: new Map(), says: new Map(), fake: new Map([["Exa", 2]]) }), /Fakes, not counted/);
});

test("a quiet crawler counts even when the list of bots ends before it", () => {
  const results = answers(world({ now: 1800000000, probes: 60 }));
  results.ais = { rows: [{ ip: at(1), ua: GPT, n: 1 }] };
  const page = (from) => render({ key: "7d", range: RANGES["7d"], site: "", results: from }, { base: "/lab", verdicts: verdictsOf(doc), now: 1800000000 });
  assert.match(page(results), /OpenAI crawler 1</);
  assert.match(page({ ...results, ais: { rows: [], error: "no" } }), /data-card="ai"[^>]*><h2>AI visitors<\/h2><p class="empty">Query failed/);
  for (const ua of [GPT, ASKED, REFLECTION, EXA, "ExaUser/1.0", "ClaudeBot/1.0", "CCBot/2.0"]) assert.ok(AI_NAMES.some((name) => ua.includes(name)), ua);
});
