// Asking Claude about a new name: each once, never the made-up ones, within the
// day's and the month's limits, and only a sure answer with a source is used.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lookUpNames, noteSaid, namesWaiting, normalizeNames, NAME_LIMITS } from "../src/names.js";
import { looksMade, nameIn } from "../src/self-name.js";
import { buildRequest, patternsFrom } from "../src/research.js";
import { withDecisions, normalizeDecisions } from "../src/decide.js";
import { clientFor, shownAs } from "../src/classify.js";
import { normalizeRules, saysId } from "../src/rules.js";
import { bot } from "../src/bot.js";
import { setSwitch } from "../src/outside.js";
import { learn } from "../src/learn.js";
import { dashboardPages, KEYS } from "../src/store.js";

const NOW = Date.now();
const EVIL = '"><img src=x>';
const row = (ua, more = {}) => ({ ua, sig: "0011223344556677", stack: "8899aabb", headers: "host", transport: "HTTP/1.1", n: 3, ips: 2, last: NOW / 1000, ...more });
const good = { label: "Frobnik (port scanner)", evidence: `A scanner. ${EVIL}`, repo: "https://github.com/a/frobnik", sources: [], confidence: "high" };

function world({ uas = ["frobnik/1.2"], docs = {}, answer = () => good, result = {}, env = {}, ips = ["192.0.2.1", "198.51.100.1", "203.0.113.1"] } = {}) {
  const store = new Map(Object.entries(docs).map(([k, v]) => [k, JSON.stringify(v)]));
  const w = { store, calls: [], queries: [] };
  w.env = { CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_CLAUDE_KEY: "SECRET", LABYRINTH_KV: { get: async (k, how) => (store.has(k) ? (how ? JSON.parse(store.get(k)) : store.get(k)) : null), put: async (k, v) => void store.set(k, v) }, ...env };
  w.doc = (key) => (store.has(key) ? JSON.parse(store.get(key)) : null);
  w.go = async (options = {}) => {
    const real = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      w.queries.push(init.body);
      if (init.body.includes("index1 AS ip")) return Response.json({ data: uas.flatMap((u) => ips.map((ip) => ({ ua: typeof u === "string" ? u : u.ua, ip, n: 1 }))) });
      return Response.json({ data: init.body.includes("AS path") ? [{ sig: "0011223344556677", path: "/.env", n: 2 }] : uas.map((u) => (typeof u === "string" ? row(u) : u)) });
    };
    try {
      return await lookUpNames(w.env, { now: NOW, ask: async (key, model, asked) => (w.calls.push(asked), { status: "done", usd: 0.3, findings: Object.fromEntries(asked.map((a) => [a.id, answer(a)])), ...result }), ...options });
    } finally {
      globalThis.fetch = real;
    }
  };
  return w;
}

test("the name is read out of a user agent, and ordinary browsers have none", () => {
  const key = (ua) => (nameIn(ua) || {}).key || "";
  assert.deepEqual(nameIn("ureq/2.12.1"), { key: "ureq", word: "ureq", match: "ureq/" });
  assert.equal(key("Mozilla/5.0 (compatible; FooBot/1.0; +https://foo.example)"), "foobot");
  assert.equal(key("Mozilla/5.0 (Slackware; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"), "slackware");
  for (const ua of [
    "", null, "Mozilla/5.0", "-", "/", "test/1.0", "bot/1.0", EVIL,
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15",
    "Mozilla/5.0 (X11; Linux x86_64; rv:109.0) Gecko/20100101 Firefox/115.0",
    "Mozilla/5.0 (Linux; Android 13; Redmi Note 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0 Mobile Safari/537.36",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0 Mobile/15E148 Safari/604.1",
  ]) assert.equal(key(ua), "", String(ua));
  for (const made of ["xkqvztr", "aGbVcsGdQ", "kz81x92a", "zzz9999", "a1b2"]) assert.ok(looksMade(made), made);
  for (const real of ["ureq", "HTTrack", "wpscan", "masscan", "GuzzleHttp", "libwww-perl", "l9explore", "zgrab"]) assert.ok(!looksMade(real), real);
});

test("a sure answer with a source becomes a name, once", async () => {
  const w = world();
  assert.equal((await w.go()).labelled, 1);
  const decisions = w.doc(KEYS.decisions);
  const rules = withDecisions(normalizeRules(null), decisions);
  assert.equal(clientFor(null, "frobnik/9.9", rules, "", ""), "Frobnik (port scanner)");
  assert.equal(normalizeDecisions(decisions).labels[0].url, "https://github.com/a/frobnik");
  assert.equal(decisions.bait.length, 0, "nothing about what is trapped");
  assert.equal((await w.go()).note, "no new names");
  assert.equal(w.calls.length, 1);
  // Undone stays undone.
  const undone = withDecisions(normalizeRules({ v: 1, dismissed: [saysId("frobnik/")] }), decisions);
  assert.equal(clientFor(null, "frobnik/9.9", undone, "", ""), "Unknown");
});

test("an answer that is not sure, has no source or is suspect names nobody", async () => {
  for (const change of [{ answer: () => ({ ...good, confidence: "medium" }) }, { answer: () => ({ ...good, repo: "", sources: [] }) }, { answer: () => ({ ...good, repo: "javascript:alert(1)" }) }, { answer: () => ({ ...good, label: "Googlebot" }) }, { answer: () => undefined }, { result: { suspect: true } }, { result: { status: "declined", findings: undefined } }]) {
    const w = world(change);
    assert.equal((await w.go()).labelled, 0);
    assert.equal(w.doc(KEYS.names).names.frobnik.state, "unsure");
    assert.equal((await w.go()).note, "no new names", "and it is not paid for twice");
  }
});

test("nothing is asked without a key, with learning off, or about what is known", async () => {
  for (const change of [{ env: { LABYRINTH_CLAUDE_KEY: "" } }, { docs: { [KEYS.rules]: { v: 1, paused: { learning: true } } } }, { uas: ["zgrab/0.x", "python-requests/2.1", "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", "xkqvztr/1.0"] }]) {
    const w = world(change);
    await w.go();
    assert.equal(w.calls.length, 0, JSON.stringify(change));
  }
  // Deciding off: looked up, but no name is given.
  const w = world({ docs: { [KEYS.rules]: { v: 1, paused: { deciding: true } } } });
  assert.deepEqual([(await w.go()).labelled, w.doc(KEYS.decisions)], [0, null]);
});

test("a few at a time, and an end to the day and to the month", async () => {
  const uas = Array.from({ length: 60 }, (_, i) => `tool${String.fromCharCode(97 + (i % 26))}${"aeiou"[i % 5]}x${i > 25 ? "o" : ""}/1.0`);
  const w = world({ uas });
  for (let i = 0; i < 12; i++) await w.go();
  assert.ok(w.calls.every((asked) => asked.length <= NAME_LIMITS.perRun));
  assert.ok(w.calls.flat().length > 12 && w.calls.flat().length < 60);
  assert.equal((await w.go()).note, "Today's limit of $2.00 is used up. Skipped");
  assert.equal((await w.go({ now: NOW + 86400000 })).asked, NAME_LIMITS.perRun);
  const dear = world({ uas, result: { usd: 1.2 } });
  for (let i = 0; i < 5; i++) await dear.go();
  assert.equal(dear.calls.length, 2, "two dollars a day");
  // The month's budget is shared with the daily research.
  const month = new Date(NOW).toISOString().slice(0, 7);
  const spent = world({ docs: { [KEYS.inbox]: { v: 1, research: { month, spentUsd: 18.99 } }, [KEYS.names]: { v: 1, month, spentUsd: 1 } } });
  assert.equal((await spent.go()).note, "This month's limit of $20.00 is used up. Skipped");
  assert.equal(spent.calls.length, 0);
});

test("a failed call is tried once more, and a refused key waits for tomorrow", async () => {
  const w = world();
  const broken = { ask: async () => { throw new Error("529"); } };
  assert.ok((await w.go(broken)).error);
  assert.ok((await w.go(broken)).error);
  assert.equal((await w.go()).note, "no new names");
  const blocked = world({ result: { status: "blocked", note: "bad key", findings: undefined } });
  await blocked.go();
  assert.match((await blocked.go()).note, /^held until tomorrow/);
  assert.equal(blocked.calls.length, 1);
});

test("no address is sent, and nothing a bot wrote gets into a query", async () => {
  const w = world({ uas: [row(`frobnik/1.0 (from 192.0.2.7 and 2001:db8::7) ' OR 1=1`, { sig: "' OR 1=1" })] });
  await w.go();
  assert.ok(w.queries.every((q) => !q.includes("OR 1=1")));
  // Of a name only what has the form of one, with nothing in it that could end the text it stands in.
  assert.deepEqual([...new Set(w.queries.flatMap((q) => q.match(/LIKE '[^']*'/g) || []))], ["LIKE '%frobnik%'"]);
  const sent = JSON.stringify(buildRequest("m", patternsFrom(w.calls[0])));
  assert.ok(sent.includes("name_in_question") && !sent.includes("192.0.2.7") && !sent.includes("2001:db8"));
});

test("damaged documents are read as nothing", () => {
  for (const doc of [null, 5, { v: 1, names: [EVIL] }, { v: 1, names: { [EVIL]: {}, ok1: 5, okay: { state: EVIL, url: "javascript:1", label: EVIL } } }]) {
    const read = normalizeNames(doc);
    assert.ok(!JSON.stringify(read).includes("<img"));
  }
});

async function pageOf(names, { form = null, key = "SECRET", rules = null } = {}) {
  const ip = "192.0.2.7";
  const w = world({ docs: { ...(names ? { [KEYS.names]: { v: 1, names } } : {}), ...(rules ? { [KEYS.rules]: rules } : {}) }, env: { LABYRINTH_CLAUDE_KEY: key, LABYRINTH_LOOKUP_OFF: "1" } });
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => Response.json({ data: init.body.includes("blob4 AS ua") ? [{ ip, ...row("frobnik/1.2"), first: NOW / 1000, tool: "", asn: 1, org: "x", country: "US", city: "" }] : init.body.includes("AS t, index1") ? [{ t: NOW / 1000, ip, path: "/.env", kind: "env", ms: 5, stayed: 1 }] : init.body.includes("count(") || init.body.includes("sum(") ? [{ n: 3, ms: 5, timed: 1, stayed: 1, longest: 5, first: NOW / 1000, last: NOW / 1000 }] : [] });
  try {
    const url = new URL(`https://lab.test/bot?ip=${ip}`);
    const res = await bot(new Request(url), w.env, { url, base: "", home: "/", pages: dashboardPages(""), session: { email: "o@s.test", exp: 9e9 }, token: "t", form });
    return { status: res.status, html: await res.text(), w };
  } finally {
    globalThis.fetch = real;
  }
}
test("what was found short of certain is kept, and one from before that is asked about once more", async () => {
  const old = { v: 1, names: { frobnik: { at: NOW - 86400000, state: "unsure", tries: 1, label: "", what: "", url: "" } } };
  // Also when it came once, from one address, and long before the latest.
  const w = world({ uas: [row("frobnik/1.2", { ips: 1, first: NOW / 1000 })], docs: { [KEYS.names]: old }, answer: () => ({ ...good, confidence: "none", label: "", repo: "", evidence: "Looks for open doors." }) });
  assert.equal((await w.go()).asked, 1);
  assert.ok(w.queries.some((q) => q.includes("lower(blob4) LIKE '%frobnik%'")));
  assert.equal((await world({ uas: [row("frobnik/1.2", { ips: 1, first: NOW / 1000 })] }).go()).note, "no new names");
  const { state, label, what } = w.doc(KEYS.names).names.frobnik;
  assert.deepEqual([state, label, what, w.doc(KEYS.decisions)], ["unsure", "", "Looks for open doors.", null]);
  assert.equal((await w.go()).note, "no new names");
  // One that tried to steer the answer leaves nothing behind, and is not asked about again.
  const bad = world({ answer: () => ({ ...good, confidence: "none" }), result: { suspect: true } });
  await bad.go();
  assert.equal(bad.doc(KEYS.names).names.frobnik.what, "");
  assert.equal((await bad.go()).note, "no new names");
});

test("a bot's page says what was found, as text, and nothing until then", async () => {
  const entry = { at: NOW, state: "clear", tries: 1, label: "Frobnik", what: EVIL, url: "https://github.com/a/frobnik" };
  const { html } = await pageOf({ frobnik: entry });
  assert.ok(html.includes("What it is") && html.includes("<b>Frobnik</b>") && html.includes('href="https://github.com/a/frobnik"') && !html.includes("<img src=x"));
  for (const names of [null, { frobnik: { ...entry, state: "unsure", what: "" } }, { frobnik: { ...entry, state: "asking" } }, { frobnik: { ...entry, state: "failed" } }]) assert.ok(!(await pageOf(names)).html.includes("What it is"));
  // What is not certain is said, but gives no name.
  const maybe = (await pageOf({ frobnik: { ...entry, state: "unsure", url: "" } })).html;
  assert.ok(maybe.includes("Not certain. ") && !maybe.includes("<b>Frobnik</b>") && !maybe.includes(">Source</a>") && !maybe.includes("<img src=x"));
  assert.ok(!(await pageOf({ frobnik: entry }, { rules: { v: 1, dismissed: [saysId("frobnik/")] } })).html.includes("<b>Frobnik</b>"));
});

test("the owner can switch it off, and sees how many names wait", async () => {
  const uas = ["frobnik/1.2", "quuxer/1.0", "blorper/3.1", "wibbler/2.0", "snorkle/1.1", "python-requests/2.1", "xkqvztr/1.0"];
  const w = world({ uas });
  const waiting = async () => {
    const real = globalThis.fetch;
    globalThis.fetch = async (url, init) => Response.json({ data: init.body.includes("index1 AS ip") ? uas.flatMap((ua) => ["192.0.2.1", "198.51.100.1", "203.0.113.1"].map((ip) => ({ ua, ip, n: 1 }))) : uas.map((u) => row(u)) });
    try {
      return await namesWaiting(w.env, NOW);
    } finally {
      globalThis.fetch = real;
    }
  };
  assert.deepEqual(await waiting(), { waiting: 5 });
  assert.equal(await setSwitch(w.env, "names", false), "");
  assert.equal((await w.go()).note, "switched off");
  assert.equal(w.calls.length, 0);
  assert.deepEqual(await waiting(), { waiting: 0 });
  await setSwitch(w.env, "names", true);
  const first = await w.go();
  assert.deepEqual([first.asked, first.left], [4, 1]);
  assert.deepEqual(await waiting(), { waiting: 1 });
  assert.match(await setSwitch({ ...w.env, LABYRINTH_CLAUDE_KEY: "" }, "names", true), /LABYRINTH_CLAUDE_KEY/);
});

test("the Learning page shows the source beside a name it gave", async () => {
  const w = world({ docs: { [KEYS.decisions]: { v: 1, labels: [{ name: "Frobnik", ua: "frobnik/", at: NOW, why: "w", url: "https://github.com/a/frobnik" }, { name: "Other", ua: "other/", at: NOW, why: "w", url: 'https://x"onclick=1' }] } } });
  const real = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ data: [] });
  try {
    const url = new URL("https://lab.test/learn");
    const html = await (await learn(new Request(url), w.env, { url, base: "", session: { email: "o@s.test", exp: 9e9 }, token: "t" })).text();
    assert.ok(html.includes('Frobnik <a href="https://github.com/a/frobnik"') && !html.includes("onclick=1"));
  } finally {
    globalThis.fetch = real;
  }
});

test("a name that bots on three networks use is what they say they are, until Claude knows more", async () => {
  const silent = (ip) => row("Mozilla/5.0 (compatible) Silent/1.0", { ip });
  const w = world({ uas: ["Mozilla/5.0 (compatible) Silent/1.0"] });
  const said = async () => {
    const real = globalThis.fetch;
    globalThis.fetch = async () => Response.json({ data: w.rows });
    try {
      return await noteSaid(w.env, { now: NOW });
    } finally {
      globalThis.fetch = real;
    }
  };
  w.rows = [silent("192.0.2.1"), silent("198.51.100.1"), silent("203.0.113.1"), ...["192.0.2.1", "192.0.2.2", "192.0.2.3", "198.51.100.1"].map((ip) => row("Mozilla/5.0 (compatible) Rarely/1.0", { ip })), ...["192.0.2.1", "198.51.100.1", "203.0.113.1"].map((ip) => row("Mozilla/5.0 (compatible; Googlebot/2.1)", { ip }))];
  assert.match(await said(), /^1 names/);
  const rules = () => withDecisions(normalizeRules(null), w.doc(KEYS.decisions));
  assert.equal(shownAs("", "Mozilla/5.0 (compatible) Silent/1.0", rules(), "", ""), "Says: Silent");
  assert.match(await said(), /^0 names/);
  // Claude is still asked, and a sure answer takes its place.
  await w.go({ now: NOW });
  assert.equal(shownAs("", "Mozilla/5.0 (compatible) Silent/1.0", rules(), "", ""), good.label);
  // One that was undone does not come back.
  const undone = world({});
  undone.rows = w.rows;
  undone.store.set(KEYS.rules, JSON.stringify({ v: 1, dismissed: [saysId("silent/")] }));
  Object.assign(w, { env: undone.env, rows: undone.rows });
  assert.match(await said(), /^0 names/);
});

test("one that is no browser is shown by the name it gives itself, and a system is nobody's name", async () => {
  const { shownAs } = await import("../src/classify.js");
  const shown = (ua) => shownAs("", ua);
  assert.deepEqual(
    ["probe-discovery/1.0", "Mozilla/5.0 (compatible; lightspeed)", "Mozilla/5.0 (X11; Linux x86_64) W10Audit/1.0", "git/2.43.0", "Example Recorded Future Crawler", "python-requests/2.34.2"].map(shown),
    ["Says: probe-discovery", "Says: lightspeed", "Says: W10Audit", "Git client", "Recorded Future", "Python script"]
  );
  const firefox = "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:134.0) Gecko/20100101 Firefox/134.0";
  assert.equal(nameIn(firefox), null);
  for (const ua of [firefox, `${firefox} SomeApp/3.1`, "Mozilla/5.0", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"]) assert.equal(shown(ua), "Claims to be a browser", ua);
  assert.equal(shown("Nokia7250/1.0 (3.14) Profile/MIDP-1.0 Configuration/CLDC-1.0"), "Unknown");
  assert.ok(!shown('x"><img src=x onerror=alert(1)>/1').includes("<"));
});
test("a system that was once taken for a bot's name is dropped again", async () => {
  const label = (name, ua) => ({ name, ua, at: NOW, why: "w" });
  const w = world({ uas: [], docs: { [KEYS.decisions]: { v: 1, labels: [label("Says: Ubuntu", "ubuntu"), label("Says: Silent", "silent/"), label("Ubuntu scanner", "ubuntu/9")] } } });
  const real = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ data: [] });
  try {
    await noteSaid(w.env, { now: NOW });
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(w.doc(KEYS.decisions).labels.map((l) => l.name), ["Says: Silent", "Ubuntu scanner"]);
});

test("a name that fewer than three networks use waits until more do, but one whose question failed does not", async () => {
  const few = ["192.0.2.1", "192.0.2.2", "192.0.2.3", "198.51.100.1"];
  const w = world({ ips: few });
  assert.deepEqual([(await w.go()).note, w.calls.length, w.doc(KEYS.names)], ["no new names", 0, null], "nothing is asked, paid or written");
  const more = world({ ips: [...few, "203.0.113.9"] });
  await more.go();
  assert.equal(more.calls.length, 1);
  const again = world({ ips: few, docs: { [KEYS.names]: { v: 1, names: { frobnik: { at: NOW - 3600000, state: "failed", tries: 1 } } } } });
  await again.go();
  assert.equal(again.calls.length, 1);
});

test("the browsers of phones and the small ones are no names to ask about", () => {
  for (const ua of ["Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/21.0 Chrome/110.0 Safari/537.36", "UCBrowser/12.0 Mobile", "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/110.0 Safari/537.36 Vivaldi/6.0"]) assert.equal(nameIn(ua), null, ua);
});

test("one address that came by once is no question, and words of an ordinary browser are no names", async () => {
  const at = NOW / 1000;
  const once = row("frobnik/1.2", { ips: 1, first: at - 3600 });
  for (const [uas, asked] of [[[once], 0], [[{ ...once, first: at - 50000 }], 1], [[once, row("frobnik/1.3", { ips: 1, first: at - 90000, last: at - 90000 })], 1], [[{ ...once, ips: 2 }], 1]]) {
    const w = world({ uas });
    await w.go();
    assert.equal(w.calls.length, asked);
  }
  for (const ua of ["Mozilla/5.0 (X11; U; Linux i686; en-US) Gecko/2008", "Mozilla/5.0 (Frob 5X Build/MMB29P)"]) assert.equal((nameIn(ua) || {}).key, ua.includes("Frob") ? "frob" : undefined, ua);
});
