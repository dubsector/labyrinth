// Every page of the dashboard, drawn with hostile text in every place a
// scanner's words can get to: the stored lists and every column of every
// query. Nothing of it may turn into markup, and only the owner sees any.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { dashboard } from "../src/dashboard.js";
import { KEYS } from "../src/store.js";

const EVIL = `"><img src=x onerror=alert(1)><script>alert(1)</script>'\``;
const SECRET = "k".repeat(40);
const now = Math.floor(Date.now() / 1000);
const seal = (body, secret = SECRET) => {
  const payload = Buffer.from(JSON.stringify(body)).toString("base64url");
  return `labyrinth_session=${payload}.${createHmac("sha256", secret).update(payload).digest("base64url")}`;
};
const cookie = seal({ email: EVIL, exp: now + 600 });
const ip = "192.0.2.1";
const docs = {
  [KEYS.gangs]: { v: 1, at: now, gangs: [{ id: 1, name: EVIL, first: now - 9, last: now, probes: 3, ms: 9, why: ["paths", EVIL], tools: [EVIL], providers: [EVIL], paths: [EVIL], members: { [ip]: now, [EVIL]: now } }] },
  [KEYS.known]: { v: 1, at: now, bots: [{ name: EVIL, kind: EVIL, about: EVIL, addresses: 1, probes: 1, ms: 1, last: now, ips: { "192.0.2.2": ["fake", now], [EVIL]: ["real", now] } }] },
  [KEYS.badges]: { v: 1, at: now, ips: { [ip]: [3, now], [EVIL]: [3, now] } },
  [KEYS.networks]: { v: 1, ips: { [ip]: { asn: EVIL, org: EVIL, country: EVIL } } },
  [KEYS.usage]: { v: 1, at: now, day: new Date().toISOString().slice(0, 10), used: 99999, workers: [{ name: EVIL, n: 5 }] },
  [KEYS.flags]: { v: 1, at: now, sites: { [EVIL]: { at: now, on: ["cloudflare", EVIL] }, "a.test": { at: now, on: ["cloudflare"] } } },
  [KEYS.release]: { v: 1, at: now, version: EVIL },
  [KEYS.outside]: { v: 1, shodan: true, abuse: true },
  [KEYS.others]: { v: 1, ips: { [ip]: { shodan: { at: now, ports: [22, EVIL], tags: [EVIL], vulns: 1 }, abuse: { at: now, score: 5, reports: 2, people: 1, usage: EVIL } } } },
  [KEYS.sites]: { v: 1, sites: [{ host: "a.test", name: EVIL }, { host: EVIL, name: EVIL }], gone: [EVIL] },
  [KEYS.inbox]: { v: 1, labels: [{ id: "l1", name: EVIL, ua: EVIL, why: EVIL, examples: [EVIL], bots: 3, probes: 9, at: now * 1000 }], bait: [{ id: "b1", path: `/${EVIL}`, target: EVIL, ips: 9, days: 3, n: 20, why: EVIL, asked: [EVIL], after: EVIL, at: now * 1000 }] },
  [KEYS.job]: { v: 1, log: [{ at: now * 1000, step: EVIL, ok: true, note: EVIL }] },
  [KEYS.decisions]: { v: 1, day: "", today: {}, labels: [{ name: EVIL, ua: EVIL, why: EVIL, at: now * 1000 }], bait: [{ path: `/${EVIL}`, target: EVIL, why: EVIL, at: now * 1000 }] },
};
const env = {
  LABYRINTH_ROLE: "dashboard", OIDC_ISSUER: "https://id.test", OIDC_CLIENT_ID: "c", OIDC_CLIENT_SECRET: "s", LABYRINTH_COOKIE_SECRET: SECRET, CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_CLAUDE_KEY: "k",
  LABYRINTH_KV: { get: async (key, how) => (docs[key] ? (how && how.type === "json" ? docs[key] : JSON.stringify(docs[key])) : null), put: async () => {} },
};
// What was sent, as the database keeps it.
const sent = (id) => ({
  id, skeleton: id, first: now - 50, last: now, kind: "script", head: `${EVIL} http://evil.test/${EVIL}`, got: 500, body: id === 5 ? [...Buffer.from(EVIL)] : null, host: EVIL, port: 1, path: EVIL, ids: "5,7", ip, n: 3, at: now,
  meta: JSON.stringify({ start: EVIL, length: 900, odd: [EVIL], pair: [EVIL, EVIL], inner: { text: EVIL, how: [EVIL], more: true }, fetches: ["load", "call", "test", "inside", "cloud", "address"].map((role) => ({ host: EVIL, port: 0, path: EVIL, role })) }),
});
// Of the team's own tables only what the two pages about it show is hostile here.
const team = (text) => (/FROM signins/.test(text) ? [{ at: now, email: EVIL, ip: EVIL, country: EVIL, browser: EVIL, refused: EVIL }] : /FROM changes/.test(text) ? [{ at: now, who: EVIL, what: EVIL }] : /FROM people ORDER/.test(text) ? [{ email: EVIL, role: "viewer", added: 1, by: EVIL, seen: now * 1000, name: EVIL }] : /email, name FROM people/.test(text) ? [{ email: EVIL, name: EVIL }] : /FROM (people|ended)/.test(text) ? [] : null);
const asked = (id = 5) => ({ bind: (first) => asked(first), all: async () => ({ results: [sent(5), sent(7)] }), first: async () => sent(id), run: async () => ({ meta: {} }) });
env.LABYRINTH_DB = { prepare: (text) => ({ ...asked(), text, bind: (id) => ({ ...asked(id), text }) }), batch: async (all) => all.map(({ text }) => ({ results: team(text) || [sent(5)] })) };
const NUMBERS = /^(n|ms|t|first|last|probes|ips|requests|stayed|timed|longest|lure|flags|people|hour|day|heldMs|plannedMs)$/;

// Answers every query with rows made of its own column names.
async function drawn(address, value, headers = { cookie }) {
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (!String(url).includes("analytics_engine/sql")) return new Response("{}", { status: 404 });
    const names = [...String(init.body).split(" FROM ")[0].matchAll(/\bAS (\w+)/g)].map((m) => m[1]);
    const row = Object.fromEntries(names.map((name) => [name, value(name)]));
    return Response.json({ data: [row, { ...row }] });
  };
  try {
    return await dashboard(new Request(`https://lab.test/lab${address}`, { headers }), env);
  } finally {
    globalThis.fetch = real;
  }
}

const MENU = ["appearance", "tables", "signin", "lookups", "claude", "alerts", "sharing", "accounts", "users", "signins", "changes", "about"];
const PAGES = ["", "?range=30d", `?site=${encodeURIComponent(EVIL)}`, "?known=hide", "/learn", `/learn?done=${encodeURIComponent(EVIL)}`, "/campaigns", "/known", "/history", "/sites", `/bot?ip=${ip}`, "/bot?gang=1", `/bot?ip=${encodeURIComponent(EVIL)}`,
  "/payloads", "/payloads?id=5", "/payloads?id=7", "/sites?sure=a.test", "/daedalus", "/daedalus?host=a.test", "/setup", ...MENU.map((show) => `/settings?show=${show}`)];

test("hostile text stays text on every page", async () => {
  let shown = 0;
  for (const address of PAGES) {
    for (const value of [() => EVIL, (name) => (NUMBERS.test(name) ? now : name === "ip" ? ip : EVIL)]) {
      const res = await drawn(address, value);
      const html = await res.text();
      assert.ok(res.status < 500 || address.startsWith("/bot"), `${address} ${res.status}`);
      assert.ok(!/<img|<script>/i.test(html), address);
      // No tag carries a handler either, which a lost quote would give it.
      for (const [tag] of html.matchAll(/<[a-z][^>]*>/g)) assert.ok(!/\son\w+\s*=/i.test(tag.replace(/"[^"]*"/g, "")), `${address} ${tag.slice(0, 120)}`);
      assert.match(res.headers.get("content-security-policy"), /default-src 'none'/, address);
      assert.match(res.headers.get("content-security-policy"), /frame-ancestors 'none'/, address);
      if (html.includes("&lt;script&gt;")) shown++;
    }
  }
  assert.ok(shown > 15, `the text did reach the pages (${shown})`);
});

test("the list of people and the change log keep hostile text as text too", async () => {
  env.LABYRINTH_ALLOWED_EMAILS = EVIL;
  try {
    for (const show of ["users", "changes", "signins", "signin"]) {
      const html = await (await drawn(`/settings?show=${show}`, () => EVIL)).text();
      assert.ok(html.includes("&lt;script&gt;"), show);
      assert.ok(!/<img|<script>/i.test(html), show);
      for (const [tag] of html.matchAll(/<[a-z][^>]*>/g)) assert.ok(!/\son\w+\s*=/i.test(tag.replace(/"[^"]*"/g, "")), `${show} ${tag.slice(0, 120)}`);
    }
  } finally {
    delete env.LABYRINTH_ALLOWED_EMAILS;
  }
});

test("nobody without a good session sees anything", async () => {
  const bad = {
    none: "",
    "signed with another key": seal({ email: "a@b.test", exp: now + 600 }, "x".repeat(40)),
    "run out": seal({ email: "a@b.test", exp: now - 1 }),
    "without an end": seal({ email: "a@b.test" }),
    "the sign-in's own cookie": seal({ state: "s", nonce: "n", verifier: "v", next: "/" }),
    unsigned: `labyrinth_session=${Buffer.from(JSON.stringify({ email: "a@b.test", exp: now + 600 })).toString("base64url")}.`,
  };
  for (const [what, value] of Object.entries(bad)) {
    for (const address of [...PAGES, "/export?what=probes&range=7d", "/export?what=addresses"]) {
      const res = await drawn(address, () => "SEEN", value ? { cookie: value } : {});
      assert.ok([302, 403].includes(res.status), `${what} ${address} ${res.status}`);
      assert.ok(!(await res.text()).includes("SEEN"));
    }
  }
});

test("somebody taken off the list of who may sign in is out at once", async () => {
  const session = { cookie: seal({ email: "was@site.test", exp: now + 600 }) };
  assert.equal((await drawn("/campaigns", () => EVIL, session)).status, 200);
  env.LABYRINTH_ALLOWED_EMAILS = "Owner@site.test, other@site.test";
  try {
    assert.equal((await drawn("/campaigns", () => EVIL, session)).status, 403);
    assert.equal((await drawn("/campaigns", () => EVIL, { cookie: seal({ email: "owner@site.test", exp: now + 600 }) })).status, 200);
  } finally {
    delete env.LABYRINTH_ALLOWED_EMAILS;
  }
});

test("signing in: only a fresh token, made for this sign-in by the right login, opens the door", async () => {
  const make = () => crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const [keys, others] = await Promise.all([make(), make()]);
  const jwk = { ...(await crypto.subtle.exportKey("jwk", keys.publicKey)), kid: "k1" };
  const b64 = (v) => Buffer.from(v).toString("base64url");
  const token = async (claims, key = keys.privateKey, header = { alg: "RS256", kid: "k1" }) => {
    const text = `${b64(JSON.stringify(header))}.${b64(JSON.stringify(claims))}`;
    return `${text}.${b64(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, Buffer.from(text)))}`;
  };
  const real = globalThis.fetch;
  let idToken = "";
  globalThis.fetch = async (url) => {
    if (String(url).endsWith("/openid-configuration")) return Response.json({ issuer: "https://id.test", authorization_endpoint: "https://id.test/authorize", token_endpoint: "https://id.test/token", jwks_uri: "https://id.test/jwks" });
    if (String(url).endsWith("/jwks")) return Response.json({ keys: [jwk] });
    return Response.json({ id_token: idToken });
  };
  // One whole sign-in; claims and state can be bent on the way.
  const attempt = async ({ bend = {}, key, header, state, raw } = {}, more = {}) => {
    const settings = { ...env, ...more };
    const start = await dashboard(new Request("https://lab.test/lab/campaigns"), settings);
    const to = new URL(start.headers.get("location"));
    const stash = start.headers.get("set-cookie").split(";")[0];
    idToken = raw || (await token({ iss: "https://id.test", aud: "c", exp: now + 300, nonce: to.searchParams.get("nonce"), email: "owner@site.test", sub: "one", ...bend }, key, header));
    const back = await dashboard(new Request(`https://lab.test/lab/callback?code=x&state=${state || to.searchParams.get("state")}`, { headers: { cookie: stash } }), settings);
    const session = (back.headers.getSetCookie() || []).some((c) => /^labyrinth_session=[^;]{20}/.test(c));
    if (session) assert.equal(back.headers.get("location"), "/lab/campaigns");
    return session;
  };
  try {
    assert.equal(await attempt(), true);
    const refused = {
      "no account": { bend: { sub: undefined } },
      "an account that is no text": { bend: { sub: 7 } },
      "a letter that passes for a k": { bend: { email: "mar\u212a@site.test" } },
      "run out": { bend: { exp: now - 5 } },
      "no end": { bend: { exp: undefined } },
      "another sign-in's": { bend: { nonce: "x" } },
      "no nonce": { bend: { nonce: undefined } },
      "for another program": { bend: { aud: "other" } },
      "from another login": { bend: { iss: "https://evil.test" } },
      "signed by somebody else": { key: others.privateKey },
      "another state": { state: "x" },
      unsigned: { raw: `${b64('{"alg":"none"}')}.${b64(JSON.stringify({ iss: "https://id.test", aud: "c", exp: now + 300, email: "owner@site.test" }))}.` },
    };
    for (const [what, how] of Object.entries(refused)) assert.equal(await attempt(how), false, what);
    const list = { LABYRINTH_ALLOWED_EMAILS: "owner@site.test" };
    assert.equal(await attempt({}, list), true);
    assert.equal(await attempt({ bend: { email: "x@site.test" } }, list), false);
    assert.equal(await attempt({ bend: { email: undefined, preferred_username: "owner@site.test" } }, list), false, "a user name is no address");
  } finally {
    globalThis.fetch = real;
  }
});

test("the dashboard is never served unencrypted, and a page that is not its own is left alone", async () => {
  const ask = (address, headers = { "cf-ray": "1" }) => dashboard(new Request(address, { headers }), env);
  for (const path of ["/lab", "/lab/feed?what=block", "/lab/share/abc", "/lab/callback?code=1&state=2"]) {
    const res = await ask(`http://lab.test${path}`, { "cf-ray": "1", cookie, authorization: "Bearer x" });
    assert.equal(res.status, 308, path);
    assert.equal(res.headers.get("location"), `https://lab.test${path}`);
    assert.equal(res.headers.get("set-cookie"), null);
  }
  assert.equal(await ask("http://lab.test/about"), null);
  assert.notEqual((await ask("http://localhost/lab/export", {})).status, 308);
});
