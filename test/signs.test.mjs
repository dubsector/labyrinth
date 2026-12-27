// Tools that hide: what proves one, what only looks like one, and what says nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { agentIn, cleanSigns, DESCRIBED, inOrder, isPh4, knownBy, programOf, saysMore, signsOf } from "../src/signs.js";
import { labyrinth, toolFor } from "../src/trap.js";
import { clientFor, firmTool, shownAs } from "../src/classify.js";
import { clientOf, valuesOf } from "../src/record.js";
import { nameTesters, normalizeGangs, noteGangs } from "../src/gangs.js";
import { namesFor } from "../src/aims.js";

const IP = "203.0.113.7";
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const ask = (path, headers = {}, cf) => {
  const request = new Request(`https://example.com${path}`, { headers });
  if (cf) Object.defineProperty(request, "cf", { value: cf });
  return request;
};
const tool = (path, headers, cf) => toolFor(ask(path, headers, cf), path);

test("the made-up addresses of OpenHack prove it, whatever it calls itself", () => {
  for (const path of ["/ph4-0a1b2c3d4e", "/api/ph4-0a1b2c3d4e", "/ph4-0a1b2c3d/4e5f6a7b", "/static/ph4-0A1B2C3D4E"]) assert.ok(isPh4(path), path);
  for (const path of ["/ph4-0a1b2c3d4", "/ph4-0a1b2c3d4e5", "/graph4-0a1b2c3d4e", "/ph4-0a1b2c3d", "/ph4", "/ph4-zzzzzzzzzz"]) assert.ok(!isPh4(path), path);
  assert.equal(tool("/ph4-0a1b2c3d4e", { "user-agent": CHROME }), "openhack");
  assert.equal(tool("/", { "x-openhack-engagement": "e1", "user-agent": CHROME }), "openhack");
  assert.equal(tool("/", { "user-agent": "Mozilla/5.0 (compatible; security-assessment)" }), "openhack-like");
  assert.equal(shownAs("openhack-like", "Mozilla/5.0 (compatible; security-assessment)"), "Looks like OpenHack");
  assert.equal(tool("/", { "user-agent": "ARTEX-Assessment/1.0 (engagement=FS-17)" }), "artex");
});

test("a sign of a tool traps nothing by itself", async () => {
  for (const headers of [{ "user-agent": "Mozilla/5.0 (compatible; security-assessment)" }, { "user-agent": CHROME, accept: "*/*", "accept-language": "en" }])
    for (const path of ["/", "/about", "/ph4-0a1b2c3d4e"]) assert.equal(await labyrinth(ask(path, headers), { delayMs: 1 }), null, path);
});

test("six of the ten API addresses in the order of OpenHack look like it, any other order does not", () => {
  const at = (paths, gap = 1) => paths.map((path, i) => [path, 1000 + i * gap]);
  assert.equal(inOrder(at(DESCRIBED)), 10);
  assert.equal(inOrder(at(DESCRIBED.slice(2, 8))), 6);
  assert.equal(inOrder(at(DESCRIBED.slice(0, 5))), 0);
  assert.equal(inOrder(at([...DESCRIBED].reverse())), 0);
  assert.equal(inOrder(at(DESCRIBED, 0)), 0, "all in one second says nothing");
  assert.equal(inOrder(at(DESCRIBED, 3600)), 0, "spread over hours neither");
  const asks = at(DESCRIBED).map(([path, first]) => ({ ip: IP, path, first }));
  assert.deepEqual(signsOf({ asks }), { [IP]: { tool: "openhack-like", why: ["order"], n: 10 } });
  assert.equal(signsOf({ asks, wears: new Set([IP]) })[IP].tool, "openhack", "two signs that support it are enough");
  assert.deepEqual(signsOf({ asks: [...asks, { ip: IP, path: "/ph4-0a1b2c3d4e", first: 1 }] })[IP], { tool: "openhack", why: ["names"] });
});

test("what Nuclei sends by default looks like Nuclei, a script with the same three names does not", () => {
  const same = { accept: "*/*", "accept-language": "en", "user-agent": CHROME };
  assert.equal(tool("/.env", same), "nuclei-like");
  assert.equal(tool("/.env", { ...same, "accept-encoding": "gzip, br" }, { clientAcceptEncoding: "gzip" }), "nuclei-like");
  assert.equal(tool("/.env", same, { clientAcceptEncoding: "gzip, deflate, br" }), null);
  assert.equal(tool("/.env", { ...same, "accept-language": "en-US,en;q=0.9" }), null);
  assert.equal(tool("/.env", { ...same, referer: "https://example.com/" }), null);
  assert.equal(shownAs("nuclei-like", CHROME), "Looks like Nuclei");
  // A name of its own goes first, and the pacing sorts it as before.
  assert.equal(shownAs("nuclei-like", "sqlmap/1.8"), "sqlmap");
  assert.equal(clientFor(firmTool("nuclei-like"), CHROME), "Claims to be a browser");
  assert.equal(clientFor(firmTool("openhack-like"), CHROME), "OpenHack");
  assert.equal(firmTool("artex"), "artex");
});

test("the header values are kept as a number only", () => {
  const of = (headers, cf) => valuesOf(new Headers(headers), cf);
  const one = of({ accept: "*/*", "accept-language": "en" }, { clientAcceptEncoding: "gzip" });
  assert.ok(Number.isInteger(one) && one > 0 && one < 2 ** 32);
  assert.equal(of({ accept: "*/*", "accept-language": "en", "accept-encoding": "gzip, br" }, { clientAcceptEncoding: "gzip" }), one, "what Cloudflare makes of the encodings does not matter");
  assert.notEqual(of({ accept: "*/*", "accept-language": "de" }, { clientAcceptEncoding: "gzip" }), one);
  assert.equal(of({ "user-agent": "x" }), 0);
  assert.ok(!JSON.stringify(clientOf(ask("/", { accept: "text/x-secret" }))).includes("x-secret"));
});

const step = (t, more) => ({ ip: IP, t, tool: "", ua: "curl/8.5.0", headers: "accept,user-agent", path: "/", kind: "env", lure: 0, flags: 0, stayed: 1, ...more });
test("an AI pentest agent uses several programs and acts on what it read", () => {
  const key = step(1000, { lure: 20 });
  const go = step(1200, { ua: "Go-http-client/2.0" });
  assert.deepEqual(agentIn([key, go]), { act: "password", programs: ["curl", "Go program"] });
  assert.equal(agentIn([key, step(1200)]), null, "one program");
  assert.equal(agentIn([step(1000), go]), null, "acted on nothing");
  assert.equal(agentIn([key, { ...go, t: 9000 }]), null, "not within an hour");
  assert.equal(agentIn([key, go, step(1300, { flags: 8 })]), null, "a person looked");
  assert.equal(agentIn([key, step(1200, { ua: CHROME })]), null, "a disguise that says nothing is no second program");
  assert.equal(agentIn([step(1000, { lure: 3, flags: 2 }), go]).act, "note");
  const routes = ["customers", "orders", "invoices", "users", "export"].map((name, i) => step(1010 + i, { ua: "Go-http-client/2.0", kind: "rest", path: `/api/v1/${name}` }));
  const read = step(1000, { ua: "Go-http-client/2.0", kind: "rest", path: "/openapi.json" });
  const chrome = step(2000, { ua: CHROME.replace("Chrome/", "HeadlessChrome/") });
  assert.deepEqual(agentIn([read, ...routes, chrome]), { act: "routes", programs: ["Go program", "headless Chrome"] });
  assert.equal(agentIn([read, ...routes.slice(1), chrome]), null);
  assert.equal(programOf({ ua: CHROME, headers: "accept" }), "");
});

test("the better sign wins, and every name says what it rests on", () => {
  assert.ok(saysMore("openhack", "openhack-like") && saysMore("agent-like", "nuclei-like") && saysMore("agent-like", ""));
  assert.ok(!saysMore("agent-like", "openhack-like") && !saysMore("agent-like", "openhack") && !saysMore("agent-like", "artex"));
  const doc = { signs: { [IP]: { tool: "agent-like", why: ["agent"], act: "password", programs: ["curl", "<b>x"] }, "<b>": { tool: "openhack", why: ["names"] } } };
  const { signs } = normalizeGangs(doc);
  assert.deepEqual(Object.keys(signs), [IP]);
  const rows = [{ ip: IP, tool: "", ua: "curl/8.5.0" }, { ip: IP, tool: "artex", ua: "artex" }];
  nameTesters(rows, doc);
  assert.deepEqual(rows.map((r) => shownAs(r.tool, r.ua)), ["Looks like an AI pentest agent", "Artex"]);
  assert.match(knownBy(rows.slice(0, 1), signs[IP]), /used curl and <b>x, and it signed in with a password/);
  assert.equal(knownBy([{ tool: "artex", ua: "ARTEX-Assessment/1.0 (engagement=FS-17)" }]), "Artex: its user agent says so, for engagement FS-17.");
  assert.match(knownBy([{ tool: "openhack", headers: "accept,x-openhack-engagement" }]), /header/);
  assert.match(knownBy([{ tool: "nuclei-like" }]), /^Nuclei: /);
  assert.equal(knownBy([{ tool: "", ua: "curl/8" }]), "");
  assert.deepEqual(cleanSigns({ [IP]: { tool: "constructor", why: ["names"] } }, () => true, 9), {});
  assert.equal(namesFor({ clients: [], signs }).name({ ip: IP, tool: "", ua: CHROME }), "Looks like an AI pentest agent");
});

test("the campaign job finds the signs, and does not take everybody with OpenHack for one campaign", async () => {
  const kept = globalThis.fetch;
  const others = ["203.0.113.7", "198.51.100.8", "192.0.2.9"];
  let stored = null;
  const env = { CF_ACCOUNT_ID: "a".repeat(32), LABYRINTH_AE_TOKEN: "t", LABYRINTH_KV: { get: async () => null, put: async (key, value) => void (stored = JSON.parse(value)) } };
  globalThis.fetch = async (url, options) => {
    const text = String(options.body);
    let data = [];
    if (text.includes("ph4-")) data = others.map((ip, i) => ({ ip, path: `/ph4-0a1b2c3d4${i}`, first: 1000 + i }));
    else if (text.includes("AS names")) data = others.map((ip, i) => ({ ip, tool: "", ua: CHROME, asn: String(i + 1), org: "", sig: "", stack: "", names: "", http: "", n: 1, ms: 1, first: 1000, last: 1000 }));
    return Response.json({ data });
  };
  try {
    assert.match(await noteGangs(env, { now: 2e12 }), /3 known by what they do/);
  } finally {
    globalThis.fetch = kept;
  }
  assert.equal(stored.gangs.length, 0);
  assert.deepEqual(Object.values(stored.signs).map((s) => s.tool), ["openhack", "openhack", "openhack"]);
});

test("so is one that looks like many programs and used what it found", () => {
  const as = (t, i, more) => step(t, { ua: CHROME, sig: `print${i}`, ...more });
  const key = as(1000, 1, { lure: 20, flags: 9 });
  const four = [key, as(1100, 2), as(1200, 3), as(1300, 4, { flags: 8 })];
  const found = agentIn(four);
  assert.deepEqual(found, { act: "password", programs: [], prints: 4 }, "also in what looks like a browser");
  assert.equal(agentIn(four.slice(0, 3)), null, "three are too few");
  assert.equal(agentIn([key, as(1100, 2), as(3000, 3), as(5000, 4)]), null, "not within an hour");
  assert.equal(agentIn(four.map((r) => ({ ...r, lure: 0 }))), null, "acted on nothing");
  assert.equal(agentIn(four.map((r) => ({ ...r, lure: r.lure ? 3 : 0, flags: 2 }))), null, "a note alone is not enough here");
  assert.equal(agentIn(four.map((r, i) => ({ ...r, lure: 0, used: i === 2 ? 5 : 0 }))).prints, 4, "a planted key counts like a password");
  assert.equal(agentIn([...four, as(1400, 5, { ua: "Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)" })]), null, "a crawler that says so is left alone");
  const { signs } = normalizeGangs({ signs: { [IP]: { tool: "agent-like", why: ["agent"], ...found } } });
  assert.equal(signs[IP].prints, 4);
  assert.equal(knownBy([], signs[IP]), "AI pentest agent: within an hour it looked like 4 different programs, and it signed in with a password or key it had found here. A person with a professional testing tool can look the same.");
});

test("one that came days ago is still found, though the newest visitors fill the list", async () => {
  const { noteGangs } = await import("../src/gangs.js");
  const { KEYS } = await import("../src/store.js");
  const now = 1798232000;
  const [old, service] = ["203.0.113.77", "198.51.100.77"];
  const stored = new Map();
  const env = { LABYRINTH_DATASET: "labyrinth", CF_ACCOUNT_ID: "a".repeat(32), LABYRINTH_AE_TOKEN: "t", LABYRINTH_KV: { get: async (key, how) => (stored.has(key) ? (how ? JSON.parse(stored.get(key)) : stored.get(key)) : null), put: async (key, value) => void stored.set(key, value) } };
  const real = globalThis.fetch;
  let close = "";
  globalThis.fetch = async (url, { body }) => {
    const data = () => {
      if (/AS prints/.test(body)) return [{ ip: old, ua: "Mozilla/5.0 (X11) Chrome/1", prints: 3 }, { ip: old, ua: "curl/8", prints: 1 }, { ip: service, ua: "Mozilla/5.0 (compatible; GPTBot/1.4; +https://openai.com/gptbot)", prints: 9 }];
      if (/blob2 = 'rest'/.test(body)) return [{ ip: old, n: 5 }, { ip: service, n: 50 }];
      if (!/AS stayed FROM/.test(body)) return [];
      close = body;
      return Array.from({ length: 5 }, (_, i) => ({ ip: old, t: now - 90000 + i * 60, ua: "Mozilla/5.0 (X11) Chrome/1", headers: "accept", path: "/a", kind: "env", sig: `aaaaaaa${i}`, used: 0, lure: i === 2 ? 20 : 0, flags: 0, stayed: 1 }));
    };
    return Response.json({ data: data() });
  };
  try {
    await noteGangs(env, { now: now * 1000 });
  } finally {
    globalThis.fetch = real;
  }
  assert.ok(close.includes(old) && !close.includes(service), "a known crawler takes nobody's place");
  assert.equal(JSON.parse(stored.get(KEYS.gangs)).signs[old].tool, "agent-like");
});
