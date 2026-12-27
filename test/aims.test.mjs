// What a disguised bot is called, how far it got, and what is new this week.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BROWSER, DRIVEN, SCRIPT, STEPS, aimOf, browserIn, dressOf, namesFor, reachOf, stepOf, wornIn } from "../src/aims.js";
import { attackIn, noteNews, noteSeen, normalizeNews, normalizeSeen, shapeOf } from "../src/news.js";
import { BY_TRAP } from "../src/classify.js";
import { TRAPS, collect, render } from "../src/report.js";
import { score } from "../src/score.js";
import { drawBot, factsToShare } from "../src/bot.js";
import { KEYS } from "../src/store.js";
import { answers, runner, world } from "../tools/fixtures.mjs";

const NOW = Date.UTC(2026, 11, 26, 13);
const S = NOW / 1000;
const DAY = 86400;
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const FULL = "accept,accept-encoding,accept-language,sec-ch-ua,sec-fetch-dest,sec-fetch-mode,sec-fetch-site,user-agent";
const TLS = "HTTP/2 TLSv1.3";
const ip = "192.0.2.7";
const asks = (rows) => rows.map(([path, kind, n = 1]) => ({ ip, path, kind, n }));
const client = (more = {}) => ({ ip, tool: "", ua: CHROME, sig: "", stack: "", n: 1, ...more });
const who = (more = {}) => ({ ...client(), headers: "accept,host,user-agent", transport: TLS, asn: "64500", org: "Example Hosting", country: "US", city: "", first: S - 60, last: S, ...more });
const step = (more = {}) => ({ t: S - 30, ip, path: "/.env", kind: "env", ms: 12000, stayed: 1, site: "shop.example", sent: "", lure: 0, flags: 0, token: "", ...more });
const data = ({ did, steps = [step()], people = [who()] }) => ({ who: people, did, steps, totals: { n: did.reduce((n, r) => n + r.n, 0), ms: 1000, first: S - 60, last: S }, origins: [], twins: [] });

test("one fake secret read to the end is a find, however few it asked for", () => {
  const did = [{ path: "/.env", kind: "env", stayed: 1, longest: 12000, n: 1 }];
  const { step: name, why } = reachOf({ did, steps: [step()] });
  assert.equal(name, "Read a fake secret");
  assert.equal(why.path, "/.env");
  assert.equal(stepOf({ paths: 1, found: 1 }), "Read a fake secret");
  assert.equal(stepOf({ paths: 1 }), "Asked for one file");
  assert.equal(stepOf({ paths: 2 }), "Asked for several");
  assert.equal(stepOf({ paths: 9, found: 1, pages: 5 }), "Took fake data");
  assert.equal(stepOf({ paths: 9, pages: 4 }), "Asked for several");
  assert.equal(stepOf({ paths: 9, pages: 9, used: 1 }), "Used planted bait");
  assert.equal(stepOf({ paths: 1, used: 1, tried: 1 }), "Used planted bait", "a break-in is no step of its own");
  const html = drawBot(data({ did }), { ip });
  assert.match(html, /<b>Read a fake secret<\/b>: waited for all of <code>\/\.env<\/code>, 12s\..*T1552\.001/s);
});

test("a browser's name with three headers, and mostly after keys", () => {
  const rows = asks([["/.env", "env", 14], ["/wp-login.php", "html", 2]]);
  const names = namesFor({ clients: [client({ ...wornIn("accept,host,user-agent", TLS) })], asks: rows });
  assert.equal(names.tool(client()), "Secrets hunter");
  assert.equal(names.dress(ip), SCRIPT);
  const html = drawBot(data({ did: rows.map((r) => ({ ...r, stayed: 0, longest: 0 })) }), { ip });
  assert.match(html, /<b>Secrets hunter<\/b>: 14 of 16 asks were for passwords and keys\./);
  assert.match(html, /Script dressed as a browser \(says Chrome 131, sent 3 headers\)/);
});

test("the same name with all of its headers, walking the fake intranet", () => {
  const rows = asks(Array.from({ length: 20 }, (_, i) => [`/intranet/page-${i}`, "company"]));
  const names = namesFor({ clients: [client({ ...wornIn(FULL, TLS) })], asks: rows });
  assert.equal(names.tool(client()), "Site walker");
  assert.equal(names.dress(ip), DRIVEN);
  const model = data({ did: rows.map((r) => ({ ...r, stayed: 1, longest: 900 })), steps: [step({ path: "/intranet/page-1", kind: "company" })], people: [who({ headers: FULL })] });
  const html = drawBot(model, { ip });
  assert.match(html, /<b>Took fake data<\/b>: went through 20 different pages/);
  assert.match(html, /Real browser, driven by a program \(says Chrome 131, sent 8 headers\)/);
  // None of what tells the trap apart goes on a shared page.
  const shared = factsToShare(model, { ip });
  assert.equal(shared.reach, null);
  assert.equal(shared.aim, null);
  assert.ok(!JSON.stringify(shared.panel.rated).includes("fake"));
});

test("two asks are too little, and many kinds of things are a sweep", () => {
  assert.equal(aimOf([["WordPress", 2]]).name, "Passing by");
  assert.equal(aimOf([["WordPress", 3], ["Source code", 3], ["Other", 1]]).name, "Wide sweep");
  assert.equal(aimOf([["Other", 9]]).name, "Wide sweep");
  assert.equal(aimOf([["Fake company", 2], ["Mail server", 2]]).name, "Site walker", "one walk over two kinds of pages");
  assert.equal(aimOf([["constructor", 9]]).name, "Wide sweep");
  for (const what of Object.values(BY_TRAP)) if (what) assert.notEqual(aimOf([[what, 5]]).name, "Wide sweep", `${what} needs a name in HUNTERS`);
});

test("where headers prove nothing, nothing is said", () => {
  const old = CHROME.replace("131", "60");
  assert.equal(dressOf({ ua: old, ...wornIn("accept,accept-language,host,user-agent", TLS) }), "", "a browser from before those headers");
  assert.equal(dressOf({ ua: CHROME, ...wornIn("accept,accept-language,host,user-agent", "HTTP/1.1") }), "", "not sent without encryption");
  assert.equal(dressOf({ ua: old, ...wornIn("accept,host,user-agent", "HTTP/1.1") }), SCRIPT, "every browser names its languages");
  assert.equal(dressOf({ ua: CHROME, ...wornIn("", "") }), "", "nothing was recorded");
  assert.equal(dressOf({ ua: "curl/8.5.0", ...wornIn("accept,host,user-agent", TLS) }), "", "it does not claim to be one");
  assert.equal(browserIn("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.1 Safari/605.1.15").sends, false);
  assert.equal(browserIn("Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0").name, "Firefox 133");
});

test("a campaign, a checked name and a real tool all come before what it goes for", () => {
  const rows = asks([["/.env", "env", 9]]);
  const named = (more, verdict) => namesFor({ clients: [client(more)], asks: rows, kits: new Map([[ip, "Kit 4"]]), verdicts: verdict && new Map([[ip, verdict]]) }).tool(client(more));
  assert.equal(named({}), "Kit 4");
  assert.equal(named({ ua: "python-requests/2.31" }), "Kit 4");
  assert.equal(named({ ua: "Nuclei/3.1" }), "Nuclei");
  assert.equal(named({ tool: "openhack" }), "OpenHack");
  const claude = { ua: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)" };
  assert.equal(named(claude, { name: "Anthropic crawler", claim: "Anthropic crawler", verdict: "real" }), "Anthropic crawler, verified");
  assert.equal(named(claude, { name: "Says it's ClaudeBot", claim: "Anthropic crawler", verdict: "fake" }), "Says it's ClaudeBot, fake");
  assert.equal(named(claude), "Says: Anthropic crawler");
  // From a maker's own network without its name: a script is somebody there, a tool is still that tool.
  const there = { name: "Probably somebody using Anthropic's AI", claim: "", role: "network", verdict: "open" };
  assert.equal(named({ ua: "Nuclei/3.1" }, there), "Nuclei");
  assert.equal(named(claude, there), "Says: Anthropic crawler");
  // No name of a program without a match: those from here say what it does.
  const alone = namesFor({ clients: [client()], asks: rows });
  assert.equal(alone.tool(client()), "Secrets hunter");
  assert.equal(alone.tool(client({ ua: "python-requests/2.31" })), "Python script");
  assert.equal(alone.tool(client({ ip: "192.0.2.99" })), "Passing by");
});

test("one that lies about its name is counted for that once", () => {
  const seen = { total: 1, last: S, days: 1, after: [], marked: 0, markedOther: false, attack: 0, login: 0, followed: 0, person: 0, browser: S, took: 0 };
  const why = (known, more = {}) => score({ seen: { ...seen, ...more }, known, gang: null, tor: false, drop: false }, S).reasons.map((r) => r.text);
  assert.ok(why(null).includes("A script dressed as a browser"));
  assert.deepEqual(why({ name: "Google", verdict: "fake" }).filter((t) => /browser|Pretends/.test(t)), ["Pretends to be Google"]);
  assert.equal(why(null, { took: S }).filter((t) => /page after page/.test(t)).length, 1);
});

test("a try to break in counts without a name, and a marked password is not a try", () => {
  const exploit = [{ path: "/x", kind: "exploit", stayed: 1, longest: 5, n: 1 }];
  assert.match(reachOf({ did: exploit, steps: [step({ kind: "exploit", sent: "GET|exploit||exploit" })] }).tried.say, /^sent a known attack$/);
  assert.match(reachOf({ did: exploit, steps: [step({ kind: "exploit", sent: "GET|exploit|break-in SharePoint|exploit" })] }).tried.say, /\(SharePoint\)$/);
  const login = [{ path: "/login", kind: "login", stayed: 1, longest: 5, n: 1 }];
  const tried = (lure) => reachOf({ did: login, steps: [step({ path: "/login", kind: "login", sent: "POST|signin|sign-in failed|login", lure })] });
  assert.equal(tried(0).step, "Asked for one file");
  assert.match(tried(0).tried.attck, /T1110/);
  assert.equal(tried(20).step, "Used planted bait");
  assert.equal(tried(20).tried, null);
  // The step stays what it was, and the page says both.
  const both = [{ path: "/.env", kind: "env", stayed: 1, longest: 5000, n: 1 }, ...exploit];
  assert.match(drawBot(data({ did: both, steps: [step({ path: "/x", kind: "exploit", sent: "GET|exploit||exploit" })] }), { ip }), /<b>Read a fake secret<\/b>.*?<br><b>Tried to break in<\/b>: sent a known attack\. .*?T1190/s);
  assert.equal(attackIn("GET|exploit||exploit"), "");
  assert.equal(attackIn("GET|exploit|break-in way out of the folder|exploit"), "Folder escape break-in");
});

test("shapes put the same address with other numbers together, and programs under one name", () => {
  assert.equal(shapeOf("/a/123/B/"), "/a/#/b");
  assert.equal(shapeOf("/f/0123456789abcdef0123"), "/f/*");
  assert.equal(shapeOf("/feedbacks/x"), "/feedbacks/x");
  assert.equal(shapeOf("/"), "/");
  assert.equal(shapeOf("/ecp/x.js"), shapeOf("/owa/auth/logon.aspx"));
  assert.equal(shapeOf("/AGENTS.md"), "AI agent files");
});

test("the first day of a new site adds nothing, then or later", () => {
  const began = new Map([["old.example", S - 30 * DAY], ["new.example", S - 2 * DAY]]);
  const map = {};
  noteSeen(map, "/a", { site: "new.example", first: S - 2 * DAY + 60, last: S }, began);
  noteSeen(map, "/a", { site: "old.example", first: S - 60, last: S }, began);
  noteSeen(map, "/b", { site: "old.example", first: S - 60, last: S }, began);
  assert.deepEqual([map["/a"][2], map["/b"][2]], [1, 0]);
  assert.equal(normalizeSeen({ shapes: { "/x": "no", "/y": [5, 6, 0] } }).shapes["/y"][0], 5);
  assert.deepEqual(normalizeSeen(null).shapes, {});
  assert.deepEqual(normalizeNews({ rows: [null, { name: "", n: 2 }, { name: "a", n: 3 }] }).rows, [{ name: "a", n: 3 }]);
});

test("new this week, from the records alone", async () => {
  const kept = new Map();
  const queries = [];
  const env = {
    CF_ACCOUNT_ID: "acct", LABYRINTH_AE_TOKEN: "token",
    LABYRINTH_KV: { get: async (key) => (kept.has(key) ? kept.get(key) : null), put: async (key, body) => void kept.set(key, body) },
  };
  const old = { site: "old.example", first: S - 40 * DAY, last: S };
  const fresh = { site: "old.example", first: S - DAY, last: S };
  const answer = (sql) => {
    if (sql.includes("AS kind, sum(")) return [{ path: "/wp-login.php", kind: "html", n: sql.includes("<= NOW()") ? 10 : 40 }, { path: "/.env", kind: "env", n: 50 }];
    if (sql.includes("GROUP BY site")) return [old, { site: "new.example", first: S - 3600 }];
    if (sql.includes("GROUP BY path, site")) return [{ path: "/.env", ...old }, { path: "/owa/", ...fresh }, { path: "/ecp/", ...fresh }, { path: "/only-new", site: "new.example", first: S - 60, last: S }, { path: "/rare", ...fresh }];
    if (sql.includes("AS tool")) return [{ tool: "openhack", ua: "x", sig: "", stack: "", ips: 2, ...fresh }];
    if (sql.includes("AS sent")) return [{ sent: "POST|exploit|break-in SharePoint|exploit", ips: 6, ...fresh }];
    if (sql.includes("GROUP BY path, ip")) return [1, 2, 3, 4].map((i) => ({ path: i % 2 ? "/owa/" : "/ecp/", ip: `192.0.2.${i}` }));
    if (sql.includes("AS ips")) return [{ path: "/.env", ips: 90 }, { path: "/only-new", ips: 20 }, { path: "/owa/", ips: 3 }, { path: "/ecp/", ips: 2 }, { path: "/rare", ips: 1 }];
    throw new Error(`no answer for ${sql}`);
  };
  const real = globalThis.fetch;
  globalThis.fetch = async (_, init) => (queries.push(init.body), Response.json({ data: answer(init.body) }));
  try {
    await noteNews(env, { now: NOW });
    const news = normalizeNews(JSON.parse(kept.get(KEYS.news)));
    assert.deepEqual(news.rows, [{ name: "SharePoint break-in", n: 6 }, { name: "Exchange mail server", n: 4 }, { name: "New tool: OpenHack", n: 2 }]);
    assert.deepEqual(news.up, ["WordPress"]);
    assert.ok(!kept.get(KEYS.seen).includes("192.0.2."), "no address is kept");
    assert.equal(queries.length, 8);
    await noteNews(env, { now: NOW + 3 * 3600000 });
    assert.ok(queries.some((q) => q.includes("toUnixTimestamp(timestamp) > ")), "afterwards only what came since");
  } finally {
    globalThis.fetch = real;
  }
});

test("the page shows all three, and one failed question costs one card", async () => {
  const probes = world({ now: S, probes: 80 });
  const news = normalizeNews({ at: S, rows: [{ name: "<b>x</b>", n: 3 }] });
  const good = await collect(runner(answers(probes)), { dataset: "d", range: "7d" });
  const html = render(good, { base: "/lab", now: S, news });
  assert.match(html, /How far they got \(IPs\)/);
  assert.match(html, /New this week/);
  assert.ok(html.includes("&lt;b&gt;x&lt;/b&gt;") && !html.includes("<b>x</b>"));
  assert.ok(!html.includes(`>${BROWSER}<`));
  const total = [...html.matchAll(/title="(One address on the site|Two or more|Stayed until)[^"]*".*?class="n">(\d+)/gs)].reduce((sum, m) => sum + Number(m[2]), 0);
  assert.equal(total, new Set(probes.map((p) => p.ip)).size, "every address has one step");
  // Whoever tried to break in is in the steps too, and is counted once more apart from them.
  const some = good.results.reach.rows.map((r, i) => ({ ...r, tried: i < 3 ? 1 : 0 }));
  const broke = render({ ...good, results: { ...good.results, reach: { rows: some } } }, { base: "/lab", now: S, news });
  assert.match(broke, /at the furthest step it reached\.<\/p><h2 class="next">At any step<\/h2><div class="rows"><div class="row"><span class="lbl" title="Sent a known attack[^"]*"><a [^>]*>Tried to break in<\/a><\/span>.*?class="n">3</s);
  assert.equal([...broke.matchAll(/, tried to break in</g)].length, 3);
  assert.ok(!render({ ...good, results: { ...good.results, reach: { rows: some.map((r) => ({ ...r, tried: 0 })) } } }, { base: "/lab", now: S, news }).includes("Tried to break in"));
  const bad = render({ ...good, results: { ...good.results, took: { rows: [], error: "no" } } }, { base: "/lab", now: S, news });
  assert.match(bad, /How far they got \(IPs\)<\/h2><p class="empty">Query failed: no/);
  assert.match(bad, /Latest probes/);
  assert.equal(STEPS.length, 5);
  assert.ok(Object.keys(TRAPS).length);
});
