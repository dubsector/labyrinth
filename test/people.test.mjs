// Who may see and do what. Everything here goes through the dashboard's own
// door, with addresses typed and forms sent by hand, as somebody would who
// tries to get past what the pages show them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { dashboard } from "../src/dashboard.js";
import { normalizeMine, dashboardPages, KEYS } from "../src/store.js";
import { normalizeShares, shareBot } from "../src/share.js";
import { letIn, mayOpen, mayPress, noteChange, browserOf, noteSignIn, readNames, readPeople, usernameOf, readChanges, readSignIns, saidOf, setPerson, PEOPLE } from "../src/people.js";

const SECRET = "k".repeat(40);
const OWNER = "owner@site.test";
const [ANA, VIC] = ["ana@site.test", "vic@site.test"];
const b64 = (s) => createHmac("sha256", SECRET).update(s).digest("base64url");

function d1() {
  const db = new DatabaseSync(":memory:");
  const prepare = (text, args = []) => ({
    bind: (...more) => prepare(text, more),
    all: async () => ({ results: db.prepare(text).all(...args) }),
    first: async () => db.prepare(text).get(...args) || null,
    run: async () => ({ results: db.prepare(text).all(...args) }),
  });
  return { db, prepare, batch: async (list) => Promise.all(list.map((s) => s.run())) };
}
function settings(more = {}) {
  const kv = new Map();
  return {
    LABYRINTH_ROLE: "dashboard", LABYRINTH_DASHBOARD_PATH: "/", OIDC_ISSUER: "https://id.test", OIDC_CLIENT_ID: "c", OIDC_CLIENT_SECRET: "s", LABYRINTH_COOKIE_SECRET: SECRET, LABYRINTH_ALLOWED_EMAILS: OWNER,
    CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_CLAUDE_KEY: "k", LABYRINTH_FEED_KEY: "f".repeat(40), LABYRINTH_DB: d1(),
    LABYRINTH_KV: { kv, get: async (key, how) => (kv.has(key) ? (how && (how.type || how) === "json" ? JSON.parse(kv.get(key)) : kv.get(key)) : null), put: async (key, text) => void kv.set(key, text) },
    ...more,
  };
}
const EXP = Math.floor(Date.now() / 1000) + 3600;
let made = 0;
// Somebody signed in: what they carry, and the token their forms need.
function signedIn(email, at = Date.now() + ++made) {
  const payload = Buffer.from(JSON.stringify({ email, at, exp: EXP + made, proved: Date.now() })).toString("base64url");
  return { email, cookie: `labyrinth_session=${payload}.${b64(payload)}`, token: b64(`form.${email}.${EXP + made}`) };
}
// A login server whose word counts, for whoever it is told to name.
const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const jwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "k1" };
const b64url = (v) => Buffer.from(v).toString("base64url");
let idToken = "";
const FIREFOX = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0";
async function signIn(env, email, sub, { username, ip = "203.0.113.20", ua = FIREFOX, country = "DE" } = {}) {
  const start = await dashboard(new Request("https://lab.test/"), env);
  const to = new URL(start.headers.get("location")).searchParams;
  const text = `${b64url(JSON.stringify({ alg: "RS256", kid: "k1" }))}.${b64url(JSON.stringify({ iss: "https://id.test", aud: "c", exp: EXP, nonce: to.get("nonce"), email, sub, preferred_username: username }))}`;
  idToken = `${text}.${b64url(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, Buffer.from(text)))}`;
  const request = new Request(`https://lab.test/callback?code=x&state=${to.get("state")}`, { headers: { cookie: start.headers.get("set-cookie").split(";")[0], "cf-connecting-ip": ip, "user-agent": ua } });
  Object.defineProperty(request, "cf", { value: { country } });
  const res = await dashboard(request, env);
  const session = (res.headers.getSetCookie() || []).map((c) => c.split(";")[0]).find((c) => /^labyrinth_session=.{20}/.test(c));
  return { status: res.status, cookie: session || "", text: await res.text() };
}
// The database of numbers answers with one row that carries text a bot sent.
globalThis.fetch = async (url, init) => {
  if (String(url).endsWith("/openid-configuration")) return Response.json({ issuer: "https://id.test", authorization_endpoint: "https://id.test/authorize", token_endpoint: "https://id.test/token", jwks_uri: "https://id.test/jwks" });
  if (String(url).endsWith("/jwks")) return Response.json({ keys: [jwk] });
  if (String(url).endsWith("/token")) return Response.json({ id_token: idToken });
  if (!String(url).includes("analytics_engine/sql")) return new Response("{}", { status: 404 });
  const text = String(init.body);
  if (/FORMAT JSONEachRow/.test(text)) return new Response('{"ip":"192.0.2.1"}\n');
  const names = [...text.split(" FROM ")[0].matchAll(/\bAS (\w+)/g)].map((m) => m[1]);
  const number = /^(n|ms|t|first|last|probes|ips|requests|stayed|timed|longest|lure|flags|hour|day|minute|at)$/;
  return Response.json({ data: [Object.fromEntries(names.map((name) => [name, name === "payload" ? 1 : number.test(name) ? Math.floor(Date.now() / 1000) - 60 : name === "ip" ? "192.0.2.1" : name === "path" ? "/.env" : name === "site" ? "shop.test" : ""]))] });
};
const open = (env, who, path) => dashboard(new Request(`https://lab.test${path}`, { headers: { cookie: who.cookie, "cf-connecting-ip": "203.0.113.7" } }), env);
const press = (env, who, path, form) => {
  const body = new URLSearchParams({ token: who.token, ...form }).toString();
  return dashboard(new Request(`https://lab.test${path}`, { method: "POST", body, headers: { cookie: who.cookie, origin: "https://lab.test", "content-type": "application/x-www-form-urlencoded", "content-length": String(body.length), "cf-connecting-ip": "203.0.113.7" } }), env);
};
async function team(more) {
  const env = settings(more);
  const owner = signedIn(OWNER);
  for (const [email, role] of [[ANA, "analyst"], [VIC, "viewer"]]) assert.equal((await press(env, owner, "/settings", { do: "add", email, role })).status, 303);
  return { env, owner, ana: signedIn(ANA, Date.now() + 1000), vic: signedIn(VIC, Date.now() + 1000) };
}
const formsIn = (html) => [...html.matchAll(/<form method="post"[^>]*>[\s\S]*?<\/form>/g)].map(([form]) => form);
const actOf = (form) => (/name="do" value="([a-z]*)"/.exec(form) || [])[1] || "";

test("each role opens its own pages and no other, whatever address is typed", async () => {
  const { env, owner, ana, vic } = await team();
  const viewer = ["/", "/live", "/live/new", "/learn", "/learn/experiments", "/campaigns", "/known", "/history", "/bot?ip=192.0.2.1", "/bot?ip=192.0.2.1&peek=1", "/settings"];
  const analyst = ["/payloads", "/payloads?id=1", "/payloads?id=1&get=1", "/export?what=probes&range=24h", "/export?what=addresses", "/export?what=experiment-log&month=2026-12", "/export?what=experiment-columns", "/feed?what=block", "/sites", "/daedalus"];
  for (const path of viewer) for (const who of [owner, ana, vic]) assert.equal((await open(env, who, path)).status, 200, `${who.email} ${path}`);
  for (const path of analyst) {
    for (const who of [owner, ana]) assert.ok([200, 404].includes((await open(env, who, path)).status), `${who.email} ${path}`);
    const res = await open(env, vic, path);
    assert.equal(res.status, 403, path);
    assert.match(await res.text(), /not for your role/);
  }
  for (const who of [ana, vic]) assert.equal((await open(env, who, "/setup")).status, 403);
  assert.equal((await open(env, owner, "/setup")).status, 200);
  // A page nobody gave a role is an owner's, and every page there is has one.
  for (const page of ["new", "constructor", "__proto__", ""]) for (const role of ["viewer", "analyst", "", "constructor", undefined]) assert.equal(mayOpen(role, page), false, `${role} ${page}`);
  for (const page of Object.keys(dashboardPages(""))) if (!["share", "callback", "logout", "setup"].includes(page)) assert.ok(mayOpen("analyst", page), page);
});

test("a form sent by hand is refused before anything happens", async () => {
  const { env, ana, vic } = await team();
  const before = JSON.stringify([...env.LABYRINTH_KV.kv].filter(([key]) => key !== KEYS.mine));
  const owners = [
    ["/sites", { do: "save", host: "shop.test", name: "x" }], ["/sites", { do: "minotaur", host: "shop.test", sure: "1" }], ["/sites", { do: "minotaur", host: "shop.test" }], ["/sites", { do: "key", host: "shop.test" }],
    ["/daedalus", { do: "start", host: "company.test", name: "x" }], ["/daedalus?do=start", { host: "company.test" }],
    ["/learn", { do: "pause", what: "learning", on: "1" }], ["/learn", { do: "bait", path: "/x", target: "Other" }], ["/learn", { do: "run" }], ["/learn", {}],
    ["/learn/experiments", { do: "switch", on: "0" }], ["/learn/experiments", { do: "research", size: "0" }], ["/learn/experiments", { do: "putback", place: "old.wait" }], ["/learn/experiments", {}],
    ...["outside", "feed", "ntfy", "server", "claude", "unshare", "mine", "test", "look", "add", "role", "remove", "connect", "accountsave", "newkey", "withdraw", "", "nothing", "constructor"].map((act) => ["/settings", { do: act, what: "shodan", on: "1", email: VIC, role: "owner", month: "900", day: "900" }]),
    ["/payloads", { id: "1", word: "right" }], ["/bot", { do: "other", ip: "192.0.2.1" }],
  ];
  for (const [path, form] of owners) for (const who of [ana, vic]) assert.equal((await press(env, who, path, form)).status, 403, `${who.email} ${path} ${form.do}`);
  // Two of the same field: the one that is checked is the one that counts.
  const twice = `token=${ana.token}&do=theme&do=add&theme=dark&email=x@site.test&role=owner`;
  await dashboard(new Request("https://lab.test/settings", { method: "POST", body: twice, headers: { cookie: ana.cookie, origin: "https://lab.test", "content-type": "application/x-www-form-urlencoded", "content-length": String(twice.length) } }), env);
  for (const [path, form] of [["/bot", { ip: "192.0.2.1" }], ["/bot", { do: "share", ip: "192.0.2.1", days: "7" }], ["/campaigns", { id: "1", name: "x" }]]) assert.equal((await press(env, vic, path, form)).status, 403, path);
  assert.equal(JSON.stringify([...env.LABYRINTH_KV.kv].filter(([key]) => key !== KEYS.mine)), before);
  assert.equal(env.LABYRINTH_DB.db.prepare("SELECT count(*) AS n FROM people WHERE role != ''").get().n, 2);
  for (const act of ["new", "constructor", "__proto__", "toString"]) for (const page of ["settings", "bot", "gangs", "constructor"]) assert.equal(mayPress("analyst", page, act), false);
});

test("no page offers what is not for the one who looks", async () => {
  const { env, owner, ana, vic } = await team();
  env.LABYRINTH_KV.kv.set(KEYS.sites, JSON.stringify({ v: 1, sites: [{ host: "shop.test", name: "Shop", at: 1 }] }));
  env.LABYRINTH_KV.kv.set(KEYS.outside, JSON.stringify({ v: 1, shodan: true, share: true }));
  env.LABYRINTH_KV.kv.set(KEYS.gangs, JSON.stringify({ v: 1, at: 1, gangs: [{ id: 1, name: "Night shift", first: 1, last: Math.floor(Date.now() / 1000), probes: 3, ms: 9, why: ["paths"], tools: [], providers: [], paths: ["/.env"], members: { "192.0.2.1": 1, "192.0.2.2": 1 } }] }));
  const pages = { home: "/", learn: "/learn", gangs: "/campaigns", known: "/known", history: "/history", bot: "/bot?ip=192.0.2.1", settings: "/settings", sites: "/sites", daedalus: "/daedalus" };
  let offered = 0;
  for (const [page, path] of Object.entries(pages)) {
    for (const [who, role] of [[owner, "owner"], [ana, "analyst"], [vic, "viewer"]]) {
      const res = await open(env, who, path);
      if (res.status === 403) continue;
      const html = await res.text();
      for (const form of formsIn(html)) {
        if (mayPress(role, page, actOf(form))) offered++;
        else for (const [tag] of form.matchAll(/<(?:button|input|select)\b[^>]*>/g)) assert.ok(/ disabled|type="hidden"/.test(tag), `${role} ${page} ${tag}`);
      }
      for (const [address, needs] of [["/payloads", "payloads"], ["/export", "export"], ["/sites", "sites"], ["/setup", "setup"]]) if (!mayOpen(role, needs)) assert.ok(!html.includes(`"${address}`), `${role} ${page} links to ${address}`);
      if (role === "viewer") assert.doesNotMatch(html, /<dt>Sent<\/dt>|class="rename"/, page);
    }
  }
  assert.ok(offered > 5);
  // What an analyst may only look at still says how things stand.
  assert.match(await (await open(env, ana, "/sites")).text(), /value="Shop"/);
  // The second half of the settings is not there, by its address either.
  for (const show of ["accounts", "users", "changes", "signins", "claude", "alerts", "about"]) for (const who of [ana, vic]) {
    const html = await (await open(env, who, `/settings?show=${show}`)).text();
    assert.match(html, /show=appearance" aria-current="true"/);
    assert.doesNotMatch(html, new RegExp(`show=${show}|LABYRINTH_|${OWNER}`));
  }
});

test("somebody removed is out at the next click, and coming back means signing in again", async () => {
  const { env, owner, vic } = await team();
  assert.equal((await open(env, vic, "/")).status, 200);
  assert.equal((await press(env, owner, "/settings", { do: "remove", email: VIC })).status, 303);
  assert.equal((await open(env, vic, "/")).status, 302);
  assert.equal((await press(env, vic, "/settings", { do: "theme", theme: "gray" })).status, 403);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(await setPerson(env, "add", { email: VIC, role: "viewer" }, OWNER, Date.now() + 5000), "");
  assert.equal((await open(env, vic, "/")).status, 302, "the old session is over");
  assert.equal((await open(env, signedIn(VIC, Date.now() + 6000), "/")).status, 200);
  // A new role counts at the next click as well.
  const late = signedIn(VIC, Date.now() + 6000);
  assert.equal((await open(env, late, "/payloads")).status, 403);
  await press(env, owner, "/settings", { do: "role", email: VIC, role: "analyst" });
  assert.equal((await open(env, late, "/payloads")).status, 200);
});

test("signing out ends the session, for a copy of it too", async () => {
  const { env, owner, ana } = await team();
  const other = signedIn(OWNER);
  assert.equal((await open(env, owner, "/")).status, 200);
  assert.equal((await open(env, owner, "/logout")).status, 200);
  assert.equal((await open(env, owner, "/")).status, 302);
  assert.equal((await press(env, owner, "/settings", { do: "remove", email: ANA })).status, 403);
  assert.equal((await open(env, other, "/")).status, 200, "another sign-in goes on");
  assert.equal((await open(env, ana, "/")).status, 200);
  // Nobody can end somebody else's with a made-up cookie.
  await dashboard(new Request("https://lab.test/logout", { headers: { cookie: `labyrinth_session=x.${other.cookie.split(".").pop()}` } }), env);
  assert.equal((await open(env, other, "/")).status, 200);
});

test("the owners of the Worker's list cannot be touched, and nobody can lock themself out", async () => {
  const { env, owner, ana } = await team();
  const said = async (who, form) => { const res = await press(env, who, "/settings", form); return res.status === 303 ? "" : (/flash bad">([^<]*)/.exec(await res.text()) || [])[1]; };
  for (const form of [{ do: "remove", email: OWNER }, { do: "role", email: OWNER.toUpperCase(), role: "viewer" }, { do: "add", email: ` ${OWNER} `, role: "viewer" }]) assert.match(await said(owner, form), /owner from the Worker/);
  await press(env, owner, "/settings", { do: "role", email: ANA, role: "owner" });
  assert.equal((await open(env, ana, "/settings?show=users")).status, 200);
  assert.match(await said(ana, { do: "remove", email: ANA }), /cannot remove yourself/);
  assert.match(await said(ana, { do: "role", email: ANA, role: "viewer" }), /your own role/);
  for (const [form, why] of [[{ do: "add", email: "no", role: "viewer" }, /not an e-mail/], [{ do: "add", email: "a@b.test", role: "king" }, /no such role/], [{ do: "add", email: ANA, role: "viewer" }, /already/], [{ do: "remove", email: "z@b.test" }, /not on the list/], [{ do: "add", email: "a@b.test,c@d.test", role: "viewer" }, /not an e-mail/]]) assert.match(await said(owner, form), why);
  for (let i = 2; i < PEOPLE.most; i++) assert.equal(await setPerson(env, "add", { email: `p${i}@site.test`, role: "viewer" }, OWNER), "");
  assert.match(await said(owner, { do: "add", email: "more@site.test", role: "viewer" }), /at most/);
  // Off the Worker's list, a former owner is nobody, whatever they had saved.
  await press(env, owner, "/settings", { do: "theme", theme: "gray" });
  assert.equal((await open({ ...env, LABYRINTH_ALLOWED_EMAILS: "else@site.test" }, owner, "/")).status, 302);
});

test("without the Worker's list nobody can be added, and all are owners as before", async () => {
  const env = settings({ LABYRINTH_ALLOWED_EMAILS: "" });
  const anybody = signedIn("anybody@site.test");
  const html = await (await open(env, anybody, "/settings?show=users")).text();
  assert.match(html, /LABYRINTH_ALLOWED_EMAILS/);
  assert.doesNotMatch(html, /value="add"/);
  assert.equal((await press(env, anybody, "/settings", { do: "add", email: "a@b.test", role: "viewer" })).status, 400);
  assert.equal((await open(env, anybody, "/sites")).status, 200);
  // Nor without a database, and then the list alone decides.
  const bare = settings({ LABYRINTH_DB: undefined });
  assert.match(await (await open(bare, signedIn(OWNER), "/settings?show=users")).text(), /LABYRINTH_DB/);
  assert.equal((await open(bare, signedIn(ANA), "/")).status, 302);
});

test("while the database is down only the Worker's own owners who are signed in stay, and nobody signs in", async () => {
  const { env, owner, ana } = await team();
  const down = { ...env, LABYRINTH_DB: { prepare: () => ({ bind: () => ({}) }), batch: async () => { throw new Error("D1 is down"); } } };
  assert.equal((await open(down, owner, "/history")).status, 200);
  assert.equal((await open(down, ana, "/history")).status, 503);
  assert.deepEqual(await letIn(down, ANA), { ok: false, down: true });
  assert.deepEqual(await letIn(down, OWNER), { ok: false, down: true }, "nobody can tell now whose account this is");
  // A copy of a cookie that was signed out is no way in, and neither is one that cannot be looked up.
  const gone = signedIn(OWNER);
  await dashboard(new Request("https://lab.test/logout", { headers: { cookie: gone.cookie } }), env);
  assert.equal((await open(env, gone, "/history")).status, 302);
  assert.equal((await open(down, gone, "/history")).status, 503);
  assert.equal((await open(down, owner, "/history")).status, 200);
  const late = signedIn(OWNER);
  await dashboard(new Request("https://lab.test/logout", { headers: { cookie: late.cookie } }), down);
  assert.equal((await open(down, late, "/history")).status, 503, "signed out while it was down");
  const get = async () => { throw new Error("KV is down"); };
  assert.equal((await open({ ...down, LABYRINTH_KV: { ...env.LABYRINTH_KV, get } }, owner, "/history")).status, 503);
  // The way back in for good is to take the database out: then the Worker's list decides alone.
  assert.deepEqual([await letIn({ ...env, LABYRINTH_DB: undefined }, OWNER), await letIn({ ...env, LABYRINTH_DB: undefined }, ANA)], [{ ok: true }, { ok: false }]);
  // One that fails once is asked again.
  let failed = 0;
  const flaky = { ...env, LABYRINTH_DB: { ...env.LABYRINTH_DB, batch: async (list) => { if (!failed++) throw new Error("once"); return env.LABYRINTH_DB.batch(list); } } };
  assert.equal((await letIn(flaky, OWNER)).ok, true);
});

test("only an owner's own address is left out", async () => {
  const { env, owner, ana, vic } = await team();
  const kept = () => JSON.parse(env.LABYRINTH_KV.kv.get(KEYS.mine) || "null");
  const from = (who, ip) => dashboard(new Request("https://lab.test/history", { headers: { cookie: who.cookie, "cf-connecting-ip": ip } }), { ...env, LABYRINTH_MINE: normalizeMine(JSON.parse(env.LABYRINTH_KV.kv.get(KEYS.mine))) });
  const before = Math.floor(Date.now() / 1000) - 2 * 86400;
  const nets = Object.fromEntries(["198.51.100.7", "198.51.100.8", "198.51.100.9"].map((ip) => [ip, before]));
  env.LABYRINTH_KV.kv.set(KEYS.mine, JSON.stringify({ v: 1, nets }));
  for (const [who, ip] of [[vic, "198.51.100.7"], [ana, "198.51.100.8"]]) assert.equal((await from(who, ip)).status, 200);
  assert.deepEqual(kept().nets, nets);
  await from(owner, "198.51.100.9");
  assert.deepEqual(Object.entries(kept().nets).filter(([, at]) => at > before).map(([ip]) => ip), ["198.51.100.9"]);
  assert.doesNotMatch(await (await open(env, vic, "/settings?show=signin")).text(), /Your own visits/);
  assert.match(await (await open(env, owner, "/settings?show=signin")).text(), /Your own visits/);
});

test("an owner looks as another role: on every page and for every button, until they go back", async () => {
  const { env, owner, ana, vic } = await team();
  const jar = (res) => Object.fromEntries((res.headers.getSetCookie() || []).map((c) => c.split(";")[0].split(/=(.*)/s)));
  const as = async (role, from = owner) => {
    const res = await press(env, from, "/settings", { do: "as", role });
    assert.equal(res.status, 303);
    return { ...from, cookie: `${owner.cookie}; labyrinth_as=${jar(res).labyrinth_as}` };
  };
  assert.match(await (await open(env, owner, "/settings?show=users")).text(), /View as another role/);
  for (const [role, real, called] of [["viewer", vic, "a Viewer"], ["analyst", ana, "an Analyst"]]) {
    const me = await as(role);
    // Every page there is answers as it answers somebody who has that role.
    for (const [page, path] of Object.entries(dashboardPages(""))) {
      if (["share", "callback", "logout"].includes(page)) continue;
      const at = page === "bot" ? `${path}?ip=192.0.2.1` : path || "/";
      const [seen, theirs] = [await open(env, me, at), await open(env, real, at)];
      assert.equal(seen.status, theirs.status, `${role} ${page}`);
      const html = await seen.text();
      if (![200, 403].includes(seen.status) || !(seen.headers.get("content-type") || "").startsWith("text/html")) continue;
      assert.match(html, new RegExp(`You are viewing this as ${called}\\.`), `${role} ${page}`);
      if (seen.status !== 200) continue;
      assert.match(html, /name="role" value="owner"/, page);
      assert.deepEqual(formsIn(html).map(actOf).filter((act) => act !== "as"), formsIn(await theirs.text()).map(actOf), `${role} ${page}`);
    }
    // Forms sent by hand too: nobody is added, no site is saved.
    for (const [path, form] of [["/settings", { do: "add", email: "new@site.test", role: "owner" }], ["/settings", { do: "remove", email: ANA }], ["/sites", { do: "save", host: "more.test" }], ["/settings", { do: "mine", on: "0" }]]) assert.equal((await press(env, me, path, form)).status, 403, `${role} ${path} ${form.do}`);
    assert.equal((await readPeople(env)).people.length, 2);
    // Theirs is still left out of the numbers, as they are the owner all the same.
    const before = Math.floor(Date.now() / 1000) - 2 * 86400;
    env.LABYRINTH_KV.kv.set(KEYS.mine, JSON.stringify({ v: 1, nets: { "198.51.100.9": before } }));
    await dashboard(new Request("https://lab.test/history", { headers: { cookie: me.cookie, "cf-connecting-ip": "198.51.100.9" } }), { ...env, LABYRINTH_MINE: normalizeMine(JSON.parse(env.LABYRINTH_KV.kv.get(KEYS.mine))) });
    assert.ok(JSON.parse(env.LABYRINTH_KV.kv.get(KEYS.mine)).nets["198.51.100.9"] > before);
    const back = await press(env, me, "/settings", { do: "as", role: "owner" });
    assert.equal(back.headers.get("location"), "/settings?show=users");
    assert.equal(jar(back).labyrinth_as, "");
  }
  assert.equal((await open(env, owner, "/setup")).status, 200);
  assert.deepEqual((await readChanges(env)).filter((c) => c.what.includes("viewing")).map((c) => c.what), ["went back to viewing as Owner", "began viewing as Analyst", "went back to viewing as Owner", "began viewing as Viewer"]);
});

test("looking as another role gives nobody a right they do not have", async () => {
  const { env, owner, ana, vic } = await team();
  // Only an owner's press counts, and only for a role there is.
  for (const who of [ana, vic]) for (const role of ["viewer", "analyst", "owner"]) {
    const res = await press(env, who, "/settings", { do: "as", role });
    assert.equal(res.status, 403);
    assert.equal(res.headers.get("set-cookie"), null);
  }
  for (const role of ["", "constructor", "__proto__", "boss"]) assert.equal((await press(env, owner, "/settings", { do: "as", role })).status, 400, role);
  assert.equal((await press(env, { ...owner, token: "x" }, "/settings", { do: "as", role: "viewer" })).status, 403);
  // Whatever the cookie says, sealed or not, nobody gets more than their own role from it.
  const cookie = (role, who) => {
    const payload = b64url(JSON.stringify({ role, of: who.cookie.split(".").pop().slice(0, 22) }));
    return `${payload}.${b64(payload)}`;
  };
  for (const role of ["owner", "analyst", "viewer"]) {
    const res = await open(env, { cookie: `${vic.cookie}; labyrinth_as=${cookie(role, vic)}` }, "/sites");
    assert.equal(res.status, 403);
    assert.doesNotMatch(await res.text(), /You are viewing this as/);
    assert.equal((await open(env, { cookie: `${ana.cookie}; labyrinth_as=${cookie(role, ana)}` }, "/sites")).status, 200);
    assert.equal((await open(env, { cookie: `${ana.cookie}; labyrinth_as=${cookie(role, ana)}` }, "/setup")).status, 403);
  }
  // A forged one, and one from another session, are no cookie at all.
  for (const value of ["x", "x.y", `${cookie("viewer", owner).split(".")[0]}.AAAA`, cookie("viewer", ana)]) assert.equal((await open(env, { cookie: `${owner.cookie}; labyrinth_as=${value}` }, "/setup")).status, 200, value);
  assert.equal((await open(env, { cookie: `${owner.cookie}; labyrinth_as=${cookie("viewer", owner)}` }, "/setup")).status, 403);
  // Signing out ends it too.
  const out = await open(env, owner, "/logout");
  assert.ok(out.headers.getSetCookie().some((c) => c.startsWith("labyrinth_as=;") && /Max-Age=0/.test(c)));
});

test("the links somebody shared end with their right to share", async () => {
  for (const [form, left] of [[{ do: "remove" }, 1], [{ do: "role", role: "viewer" }, 1], [{ do: "role", role: "owner" }, 2]]) {
    const { env, owner } = await team();
    for (const email of [ANA, OWNER]) assert.equal(await shareBot(env, { ip: "192.0.2.1" }, 7, { email }), "");
    const before = normalizeShares(JSON.parse(env.LABYRINTH_KV.kv.get(KEYS.shares)));
    assert.equal((await press(env, owner, "/settings", { ...form, email: ` ${ANA.toUpperCase()}` })).status, 303);
    const links = normalizeShares(JSON.parse(env.LABYRINTH_KV.kv.get(KEYS.shares)));
    assert.equal(links.length, left, JSON.stringify(form));
    for (const gone of before.filter((l) => !links.some((one) => one.key === l.key))) assert.equal(env.LABYRINTH_KV.kv.get(`${KEYS.shares}/${gone.key}`), "null");
  }
});

test("another account with the same address is not let in", async () => {
  const { env } = await team();
  assert.equal((await letIn(env, ANA, { account: "login1.one" })).ok, true);
  assert.equal((await letIn(env, ANA, { account: "login1.one" })).ok, true);
  assert.deepEqual(await letIn(env, ANA, { account: "login1.two" }), { ok: false, other: true, always: false });
  assert.deepEqual([(await letIn(env, OWNER, { account: "login1.a" })).ok, (await letIn(env, OWNER, { account: "login1.b" })).always], [true, true]);
  // Another login server, or a new secret, starts over.
  assert.equal((await letIn(env, ANA, { account: "login2.two" })).ok, true);
  assert.equal((await letIn(env, ANA, { account: "login1.one" })).ok, true);
  assert.equal((await letIn(env, "stranger@site.test", { account: "login1.x" })).ok, false);
});

test("a link is turned off by an owner or by whoever made it", async () => {
  const { env, owner, ana, vic } = await team();
  env.LABYRINTH_KV.kv.set(KEYS.outside, JSON.stringify({ v: 1, share: true }));
  const links = () => JSON.parse(env.LABYRINTH_KV.kv.get(KEYS.shares) || '{"links":[]}').links;
  assert.equal((await press(env, owner, "/bot", { do: "share", ip: "192.0.2.1", days: "7" })).status, 303);
  assert.match(await (await open(env, ana, "/bot?ip=192.0.2.1")).text(), /Somebody else of the team made this link/);
  assert.equal((await press(env, ana, "/bot", { do: "unshare", ip: "192.0.2.1", key: links()[0].key })).status, 403);
  assert.equal(links().length, 1);
  assert.equal((await press(env, owner, "/bot", { do: "unshare", ip: "192.0.2.1", key: links()[0].key })).status, 303);
  assert.equal((await press(env, ana, "/bot", { do: "share", ip: "192.0.2.1", days: "7" })).status, 303);
  assert.doesNotMatch(JSON.stringify(links()), /@/);
  assert.doesNotMatch(await (await open(env, vic, "/bot?ip=192.0.2.1")).text(), /class="columns share"|\/share\//);
  assert.equal((await press(env, ana, "/bot", { do: "unshare", ip: "192.0.2.1", key: links()[0].key })).status, 303);
  assert.equal(links().length, 0);
});

test("everybody has colors, a font and visits of their own", async () => {
  const { env, owner, ana, vic } = await team();
  env.LABYRINTH_KV.kv.set(KEYS.settings, JSON.stringify({ theme: "gray" }));
  const pressed = async (who) => [...(await (await open(env, who, "/settings")).text()).matchAll(/name="(theme|font)" value="(\w+)" aria-pressed="true"/g)].map((m) => m[2]);
  assert.deepEqual(await pressed(vic), ["gray", "follow"], "what was chosen for all is where each one starts");
  await press(env, vic, "/settings", { do: "theme", theme: "paper" });
  await press(env, ana, "/settings", { do: "font", font: "mono" });
  assert.deepEqual([await pressed(vic), await pressed(ana), await pressed(owner)], [["paper", "follow"], ["gray", "mono"], ["gray", "follow"]]);
  assert.equal((await press(env, vic, "/settings", { do: "theme", theme: "constructor" })).status, 400);
  // Only their own other addresses go.
  const at = Math.floor(Date.now() / 1000);
  env.LABYRINTH_MINE = { v: 1, on: true, nets: { "203.0.113.7": at, "203.0.113.8": at, "203.0.113.9": at }, who: { "203.0.113.8": VIC, "203.0.113.9": ANA } };
  env.LABYRINTH_KV.kv.set(KEYS.mine, JSON.stringify(env.LABYRINTH_MINE));
  await press(env, vic, "/settings", { do: "others" });
  assert.deepEqual(Object.keys(JSON.parse(env.LABYRINTH_KV.kv.get(KEYS.mine)).nets), ["203.0.113.7", "203.0.113.9"]);
});

test("every change is one line in the log, without a key, a password or an address", async () => {
  const { env, owner, ana } = await team();
  const lines = async () => (await readChanges(env)).map((c) => `${c.who} ${c.what}`);
  const start = await lines();
  assert.deepEqual(start, [`${OWNER} added ${VIC} as Viewer`, `${OWNER} added ${ANA} as Analyst`]);
  const topic = "secret-topic-name";
  const does = [
    [owner, "/settings", { do: "outside", what: "shodan", on: "0" }, "turned Shodan off"], [owner, "/settings", { do: "server", server: "https://ntfy.test", topic }, "changed where alerts go"],
    [owner, "/settings", { do: "claude", month: "20", day: "2" }, "set Claude's limits to $20 a month and $2 a day"], [owner, "/settings", { do: "role", email: ANA, role: "viewer" }, `made ${ANA} Viewer`],
    [owner, "/settings", { do: "connect", name: "Second", sites: "madeup.test", daily: "1000", open: "ab".repeat(32) }, "connected the account Second, 1000 records a day at most"], [owner, "/settings", { do: "withdraw", id: "1" }, "withdrew account number 1"],
    [owner, "/sites", { do: "save", host: "shop.test", name: "Shop" }, "saved the site shop.test"], [owner, "/sites", { do: "key", host: "shop.test" }, "made a new key for shop.test"], [owner, "/learn", { do: "bait", path: "/old.zip", target: "Other" }, "added the trap /old.zip"],
  ];
  for (const [who, path, form, line] of does) {
    const had = (await lines()).length;
    const res = await press(env, who, path, form);
    assert.ok(res.status === 303 || form.do === "key", line);
    assert.equal((await lines()).length, had + 1, line);
    assert.equal((await lines())[0], `${who.email} ${line}`);
  }
  // What did not work, and what is nobody else's business, is not in it.
  const had = (await lines()).length;
  await press(env, owner, "/settings", { do: "add", email: "no", role: "viewer" });
  await press(env, owner, "/settings", { do: "theme", theme: "gray" });
  assert.equal((await lines()).length, had);
  await open(env, owner, "/export?what=addresses");
  assert.match((await lines())[0], /downloaded the list of addresses/);
  assert.doesNotMatch((await lines()).join("\n"), new RegExp(`${topic}|\\d+\\.\\d+\\.\\d+\\.\\d+|[0-9a-f]{24}`));
  const text = saidOf("learn", new URLSearchParams({ do: "bait", path: `/x/192.0.2.9/2001:db8:1::5/${"a1".repeat(20)}` }));
  assert.doesNotMatch(text, /192\.0|2001:|a1a1a1/);
  assert.match(saidOf("somewhere", new URLSearchParams({ do: "newthing" })), /changed something on somewhere \(newthing\)/);
  for (let i = 0; i < PEOPLE.log + 20; i++) await noteChange(env, OWNER, `line ${i}`);
  const kept = await lines();
  assert.equal(kept.length, PEOPLE.log);
  assert.equal(kept[0], `${OWNER} line ${PEOPLE.log + 19}`);
  assert.match(await (await open(env, owner, "/settings?show=changes")).text(), /line 219/);
});

test("the login history: who, when, from where and with what, and who was refused", async () => {
  const { env, owner, ana, vic } = await team();
  const said = [];
  const real = console.log;
  console.log = (...words) => said.push(words.join(" "));
  try {
    const good = await signIn(env, VIC, "account-1");
    assert.ok(good.cookie);
    assert.equal((await open(env, good, "/")).status, 200);
    const other = await signIn(env, VIC, "account-2", { ip: "2001:db8::7", ua: "curl/8 <b>x</b>", country: "T1" });
    assert.equal(other.cookie, "");
    assert.match(other.text, /another account than before/);
    assert.equal((await signIn(env, "stranger@site.test", "account-3", { country: "FR" })).cookie, "");
    assert.ok((await signIn(env, OWNER, "account-4", { ip: "", country: "" })).cookie);
  } finally {
    console.log = real;
  }
  const all = await readSignIns(env);
  assert.deepEqual(all.map((s) => [s.email, s.ip, s.country, s.browser, s.refused]), [
    [OWNER, "", "", "Firefox on Windows", ""], ["stranger@site.test", "203.0.113.20", "FR", "Firefox on Windows", "list"], [VIC, "2001:db8::7", "T1", "Unknown", "other"], [VIC, "203.0.113.20", "DE", "Firefox on Windows", ""],
  ]);
  assert.doesNotMatch(said.join("\n"), /203\.0\.113|2001:db8|@/);
  // A failed callback proves nobody's name, so it leaves nothing.
  await dashboard(new Request("https://lab.test/callback?code=x&state=y"), env);
  assert.equal((await readSignIns(env)).length, 4);
  // Owners see everybody's, everybody else their own.
  const page = await (await open(env, owner, "/settings?show=signins")).text();
  for (const part of ["stranger@site.test", "2001:db8::7", "Germany", "Not listed", "Other login"]) assert.ok(page.includes(part), part);
  const own = await (await open(env, vic, "/settings?show=signin")).text();
  assert.ok(own.includes("203.0.113.20") && own.includes("2001:db8::7") && !own.includes("stranger@") && !own.includes(OWNER));
  assert.doesNotMatch(await (await open(env, ana, "/settings?show=signin")).text(), /203\.0\.113\.20|2001:db8/);
  // Nowhere else, whoever asks.
  for (const path of ["/", "/settings?show=changes", "/settings?show=users", "/export?what=addresses", "/feed?what=block", "/history"]) assert.doesNotMatch(await (await open(env, owner, path)).text(), /203\.0\.113\.20|2001:db8::7/, path);
});

test("the login history stays short and does not last, and refused ones push nothing out", async () => {
  const env = settings();
  const now = Date.now();
  await noteSignIn(env, { email: OWNER }, now - 91 * 86400_000);
  await noteSignIn(env, { email: ANA }, now - 5000);
  for (let i = 0; i < PEOPLE.refused + 30; i++) await noteSignIn(env, { email: "x@site.test", refused: "list" }, now);
  const all = await readSignIns(env);
  assert.equal(all.filter((s) => s.refused).length, PEOPLE.refused);
  assert.deepEqual(all.filter((s) => !s.refused).map((s) => s.email), [ANA]);
  for (const [ua, is] of [["Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1", "Safari on iPhone"], ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0", "Edge on Windows"], ["Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36", "Chrome on Android"], ["", "Unknown"], [null, "Unknown"]]) assert.equal(browserOf(ua), is);
});

test("a username is shown in place of the address, and opens nothing", async () => {
  const { env, owner } = await team();
  // A table from before there were usernames, as it is on dashboards now.
  env.LABYRINTH_DB.db.exec("ALTER TABLE people DROP COLUMN name");
  assert.equal((await open(env, owner, "/")).status, 200);
  const ana = await signIn(env, ANA, "account-1", { username: "ana" });
  const boss = await signIn(env, OWNER, "account-2", { username: "dedalo" });
  await press(env, { ...owner, cookie: owner.cookie }, "/settings", { do: "role", email: VIC, role: "analyst" });
  assert.match(await (await open(env, ana, "/")).text(), />Signed in as <\/span>ana<\/span>/);
  const page = async (show) => (await open(env, boss, `/settings?show=${show}`)).text();
  assert.match(await page("users"), new RegExp(`>dedalo<[\\s\\S]*${OWNER}[\\s\\S]*>ana<[\\s\\S]*${ANA}`));
  assert.match(await page("signins"), new RegExp(`<td title="${ANA}">ana</td>`));
  assert.match(await page("changes"), new RegExp(`<td title="${OWNER}">dedalo</td>`));
  // Refused: whose name it is, is just what is in doubt.
  await signIn(env, ANA, "account-9", { username: "ana" });
  assert.match(await page("signins"), new RegExp(`<td>${ANA}</td>[\\s\\S]*Other login`));
  // A name of somebody else's lets nobody in, and two of one name are not told apart by it.
  assert.equal((await signIn(env, "x@site.test", "account-3", { username: "dedalo" })).cookie, "");
  assert.ok((await signIn(env, VIC, "account-4", { username: "Dedalo" })).cookie);
  assert.deepEqual([...(await readNames(env))], [[ANA, "ana"]]);
  assert.equal((await readPeople(env)).owners[0].name, "");
  // One that looks like an address or hides what it is, is no username.
  for (const no of [OWNER, "", undefined, "a b", "<b>x</b>", "d\u0435dalo", "x".repeat(41), ".x", 7.5e30, { a: 1 }]) assert.equal(usernameOf(no), "", String(no));
  assert.ok((await signIn(env, ANA, "account-1", { username: OWNER })).cookie);
  assert.match(await page("signins"), new RegExp(`<td>${ANA}</td>`));
});
