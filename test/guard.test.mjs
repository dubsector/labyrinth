// The door of the dashboard: who is told of a new sign-in, and what asks to sign in
// once more. Nothing in here is an attack; those are in the tests of hostile text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { dashboard } from "../src/dashboard.js";
import { KEYS, normalizeMine } from "../src/store.js";
import { noteSignIn, readSignIns, readUntold } from "../src/people.js";
import { noteAlerts } from "../src/alerts.js";

const SECRET = "k".repeat(40);
const OWNER = "owner@site.test";
const ANA = "ana@site.test";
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
// A login server whose word counts, for whoever it is told to name.
const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const jwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "k1" };
const b64url = (v) => Buffer.from(v).toString("base64url");
let idToken = "";
const FIREFOX = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0";
// A browser: what it holds, and what the login says of whoever sits at it.
const browser = (more = {}) => ({ jar: new Map(), ua: FIREFOX, country: "DE", ip: "203.0.113.20", ...more });
const cookies = (b) => [...b.jar].map(([name, value]) => `${name}=${value}`).join("; ");
async function ask(env, b, path, init = {}) {
  const request = new Request(`https://lab.test${path}`, { ...init, headers: { cookie: cookies(b), "cf-connecting-ip": b.ip, "user-agent": b.ua, ...init.headers } });
  Object.defineProperty(request, "cf", { value: { country: b.country } });
  const res = await dashboard(request, env);
  for (const line of res.headers.getSetCookie()) {
    const [, name, value, rest] = /^([^=]+)=([^;]*)(.*)$/.exec(line);
    if (/Max-Age=0\b/.test(rest)) b.jar.delete(name);
    else b.jar.set(name, value);
  }
  return res;
}
const send = (env, b, path, form) => {
  const body = new URLSearchParams(form).toString();
  return ask(env, b, path, { method: "POST", body, headers: { origin: "https://lab.test", "content-type": "application/x-www-form-urlencoded", "content-length": String(body.length) } });
};
// The way back from the login. when: what it says about when they signed in there.
async function back(env, b, to, email, sub, { when, username, amr } = {}) {
  const asked = new URL(to).searchParams;
  const text = `${b64url(JSON.stringify({ alg: "RS256", kid: "k1" }))}.${b64url(JSON.stringify({ iss: "https://id.test", aud: "c", exp: EXP, nonce: asked.get("nonce"), email, sub, preferred_username: username, ...(when ? { auth_time: Math.floor(when / 1000) } : {}), ...(amr ? { amr } : {}) }))}`;
  idToken = `${text}.${b64url(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, Buffer.from(text)))}`;
  return ask(env, b, `/callback?code=x&state=${asked.get("state")}`);
}
const signIn = async (env, b, email, sub, more) => back(env, b, (await ask(env, b, "/")).headers.get("location"), email, sub, more);
const tokenOf = (b) => {
  const session = JSON.parse(Buffer.from(decodeURIComponent(b.jar.get("labyrinth_session")).split(".")[0], "base64url").toString());
  return b64(`form.${session.email}.${session.exp}`);
};
// What reached the phone, and whether its server is there.
let phone = [];
let reached = true;
const ntfyOn = (env, on = true) => env.LABYRINTH_KV.kv.set(KEYS.settings, JSON.stringify({ v: 1, ntfy: { on, server: "https://ntfy.test", topic: "bots" } }));
// The database of numbers answers with one row that carries text a bot sent.
globalThis.fetch = async (url, init) => {
  if (new URL(url).host === "ntfy.test") return reached ? (phone.push(JSON.parse(init.body)), Response.json({ event: "message" })) : new Response("", { status: 503 });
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
const people = (env) => env.LABYRINTH_DB.db.prepare("SELECT email, role FROM people WHERE role != ''").all().map((p) => `${p.email} ${p.role}`);
const quiet = async (work) => {
  const real = console.log;
  const said = [];
  console.log = (...words) => said.push(words.join(" "));
  try {
    await work();
  } finally {
    console.log = real;
  }
  return said.join("\n");
};

test("the phone is told of a sign-in from a new device or country, and of no other", async () => {
  const env = settings();
  ntfyOn(env);
  phone = [];
  const home = browser();
  const said = await quiet(async () => {
    assert.equal((await signIn(env, home, OWNER, "one", { username: "olivia" })).status, 302);
    assert.equal(phone.length, 1);
    assert.equal(phone[0].title, "Labyrinth: a sign-in from a new device");
    assert.match(phone[0].message, /^olivia signed in with Firefox on Windows from Germany\./);
    // The same browser again, also after signing out: nothing.
    await ask(env, home, "/logout");
    assert.equal((await signIn(env, home, OWNER, "one", { username: "olivia" })).status, 302);
    assert.equal(phone.length, 1);
    // The same browser in another country, then back home.
    home.country = "FR";
    await ask(env, home, "/logout");
    await signIn(env, home, OWNER, "one", { username: "olivia" });
    assert.equal(phone.length, 2);
    assert.equal(phone[1].title, "Labyrinth: a sign-in from a new country");
    assert.match(phone[1].message, /France/);
    home.country = "DE";
    await ask(env, home, "/logout");
    await signIn(env, home, OWNER, "one", { username: "olivia" });
    assert.equal(phone.length, 2);
    // Somebody else's computer, at the same address, with the same browser.
    await signIn(env, browser(), OWNER, "one", { username: "olivia" });
    assert.equal(phone.length, 3);
    // Two people at one browser are both known there.
    env.LABYRINTH_DB.db.prepare("INSERT INTO people (email, role, added, by, seen, account, theme, font) VALUES (?, 'analyst', 1, '', 0, '', '', '')").run(ANA);
    for (const [who, sub, n] of [[ANA, "two", 4], [OWNER, "one", 4], [ANA, "two", 4]]) {
      await ask(env, home, "/logout");
      await signIn(env, home, who, sub);
      assert.equal(phone.length, n, who);
    }
    // Nobody who was refused rings the phone.
    await signIn(env, browser(), "stranger@site.test", "three");
    assert.equal(phone.length, 4);
  });
  for (const text of [said, JSON.stringify(phone)]) assert.doesNotMatch(text, /@site\.test|203\.0\.113/);
  assert.match(phone[0].click ?? "", /^$/);
  // The list says it too.
  const all = await readSignIns(env);
  assert.deepEqual(all.filter((s) => s.fresh.length).map((s) => s.fresh.join()).reverse(), ["device", "place", "device", "device"]);
  const page = await (await ask(env, home, "/settings?show=signin")).text();
  assert.ok(page.includes("Your last sign-ins"));
});

test("a sign-in the phone could not be told of is told within the hour, and an old one is not", async () => {
  const env = settings();
  ntfyOn(env);
  phone = [];
  reached = false;
  try {
    await quiet(() => signIn(env, browser(), OWNER, "one"));
    assert.equal((await readUntold(env)).length, 1);
  } finally {
    reached = true;
  }
  // The hourly run may have other news too.
  const told = () => phone.filter((m) => /sign-in/.test(m.title));
  await quiet(() => noteAlerts(env));
  assert.equal(told().length, 1);
  assert.equal(told()[0].title, "Labyrinth: a sign-in from a new device");
  assert.match(told()[0].message, /^Somebody on your list signed in/);
  await quiet(() => noteAlerts(env));
  assert.equal(told().length, 1);
  // Alerts are off: nothing is sent, and nothing is saved up for the day they are on.
  ntfyOn(env, false);
  await quiet(() => signIn(env, browser(), OWNER, "one"));
  ntfyOn(env);
  await quiet(() => noteAlerts(env));
  assert.equal(told().length, 1);
  await noteSignIn(env, { email: OWNER, known: false }, Date.now() - 3 * 86400_000);
  assert.equal((await readUntold(env)).length, 0);
  // The list cannot be written: the phone is told all the same.
  env.LABYRINTH_DB.db.exec("CREATE TRIGGER full BEFORE INSERT ON signins BEGIN SELECT RAISE(ABORT, 'full'); END");
  await quiet(() => signIn(env, browser(), OWNER, "one"));
  assert.equal(told().length, 2);
});

test("a table of sign-ins from before gets its new columns", async () => {
  const env = settings();
  env.LABYRINTH_DB.db.exec("CREATE TABLE signins (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, email TEXT NOT NULL, ip TEXT NOT NULL, country TEXT NOT NULL, browser TEXT NOT NULL, refused TEXT NOT NULL) STRICT");
  env.LABYRINTH_DB.db.prepare("INSERT INTO signins (at, email, ip, country, browser, refused) VALUES (?, ?, '', 'DE', 'Firefox on Windows', '')").run(Math.floor(Date.now() / 1000) - 60, OWNER);
  assert.equal((await readSignIns(env))[0].fresh.length, 0);
  assert.deepEqual((await noteSignIn(env, { email: OWNER, country: "FR", known: true })).fresh, ["place"]);
});

const ADD = { do: "add", email: "new@site.test", role: "analyst" };
// Signed in a while ago, at a browser that is known.
async function longSince(env) {
  const b = browser();
  await quiet(() => signIn(env, b, OWNER, "one", { when: Date.now() - 3600_000 }));
  return b;
}
const linkIn = (html) => /<a class="btn" href="([^"]+)"/.exec(html)[1].replace(/&amp;/g, "&");

test("what lets others in or sends data away asks to sign in again, and one more click does it", async () => {
  const env = settings();
  const b = await longSince(env);
  const old = new Map(b.jar);
  const res = await send(env, b, "/settings", { token: tokenOf(b), ...ADD });
  assert.equal(res.status, 403);
  const html = await res.text();
  assert.match(html, /Please confirm it&#39;s you to continue/);
  assert.deepEqual(people(env), []);
  const to = linkIn(html);
  assert.equal(new URL(to).searchParams.get("prompt"), "login");
  assert.equal(new URL(to).searchParams.get("max_age"), "300");
  const again = await back(env, b, to, OWNER, "one", { when: Date.now() - 2000 });
  assert.equal(again.status, 200);
  const page = await again.text();
  assert.match(page, /One more click does it/);
  assert.match(page, /<button type="submit">Add new@site\.test as Analyst<\/button>/);
  assert.deepEqual(people(env), [], "coming back changes nothing by itself");
  const form = Object.fromEntries([...page.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)">/g)].map((m) => [m[1], m[2]]));
  assert.equal((await send(env, b, "/settings", form)).status, 303);
  assert.deepEqual(people(env), ["new@site.test analyst"]);
  // For five minutes it does not ask again.
  assert.equal((await send(env, b, "/settings", { token: tokenOf(b), do: "role", email: "new@site.test", role: "viewer" })).status, 303);
  // A copy of the session from before is worth nothing any more.
  const copy = browser({ jar: old });
  assert.equal((await ask(env, copy, "/settings")).status, 302);
  // Signing out ends the new one too.
  const held = browser({ jar: new Map(b.jar) });
  await ask(env, b, "/logout");
  assert.equal((await ask(env, held, "/settings")).status, 302);
});

test("no way around signing in again", async (t) => {
  const env = settings();
  ntfyOn(env);
  const start = async () => {
    const b = await longSince(env);
    return { b, to: linkIn(await (await send(env, b, "/settings", { token: tokenOf(b), ...ADD })).text()) };
  };
  // The login still knew them and did not ask.
  const lazy = await start();
  const no = await back(env, lazy.b, lazy.to, OWNER, "one", { when: Date.now() - 3600_000 });
  assert.equal(no.status, 403);
  assert.match(await no.text(), /did not say that it just asked who you are/);
  assert.equal((await send(env, lazy.b, "/settings", { token: tokenOf(lazy.b), ...ADD })).status, 403);
  // Somebody else signs in there: another owner's proof is not this session's.
  env.LABYRINTH_ALLOWED_EMAILS = `${OWNER},${ANA}`;
  const other = await start();
  assert.equal((await back(env, other.b, other.to, ANA, "two", { when: Date.now() })).status, 403);
  assert.equal((await send(env, other.b, "/settings", { token: tokenOf(other.b), ...ADD })).status, 403);
  // The answer is used in a browser with no session, or with another one.
  const alone = await start();
  alone.b.jar.delete("labyrinth_session");
  assert.equal((await back(env, alone.b, alone.to, OWNER, "one", { when: Date.now() })).status, 403);
  assert.ok(!alone.b.jar.get("labyrinth_session"));
  // A session that says it was proved, unsigned.
  const forged = await longSince(env);
  const [payload, sig] = decodeURIComponent(forged.jar.get("labyrinth_session")).split(".");
  forged.jar.set("labyrinth_session", `${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, "base64url")), proved: Date.now() })).toString("base64url")}.${sig}`);
  assert.equal((await send(env, forged, "/settings", { token: "x", ...ADD })).status, 403);
  // After five minutes it asks again.
  const late = await start();
  assert.equal((await back(env, late.b, late.to, OWNER, "one", { when: Date.now() })).status, 200);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 5 * 60_000 + 1000 });
  assert.equal((await send(env, late.b, "/settings", { token: tokenOf(late.b), ...ADD })).status, 403);
  t.mock.timers.reset();
  assert.deepEqual(people(env), []);
  // Everything else on the list asks, and what only makes things safer does not.
  const b = await longSince(env);
  const press = async (path, form) => (await send(env, b, path, { token: tokenOf(b), ...form })).text();
  for (const [path, form] of [["/settings", { do: "ntfy", on: "0" }], ["/settings", { do: "server", server: "https://else.test", topic: "x" }], ["/settings", { do: "feed", on: "1" }], ["/settings", { do: "outside", what: "share", on: "1" }], ["/settings", { do: "remove", email: ANA }], ["/settings", { do: "outside", what: "names", on: "1" }], ["/settings", { do: "claude", month: "50", day: "10" }], ["/settings", { do: "mine", on: "0" }], ["/settings", { do: "others" }], ["/sites", { do: "remove", host: "shop.test" }], ["/sites", { do: "minotaur", host: "shop.test", sure: "1" }], ["/daedalus", { do: "live", host: "shop.test" }], ["/sites", { do: "key", host: "shop.test" }], ["/bot?ip=192.0.2.1", { do: "share", ip: "192.0.2.1", days: "7" }]]) assert.match(await press(path, form), /Please confirm it&#39;s you to continue/, JSON.stringify(form));
  for (const form of [{ do: "ntfy", on: "1" }, { do: "feed", on: "0" }, { do: "outside", what: "share", on: "0" }, { do: "theme", theme: "paper" }, { do: "unshare", key: "x" }]) assert.doesNotMatch(await press("/settings", form), /Sign in again/, JSON.stringify(form));
});

test("a login that does not say when is not believed, and a fresh sign-in counts at once", async () => {
  const env = settings();
  const b = browser();
  await quiet(() => signIn(env, b, OWNER, "one"));
  const res = await send(env, b, "/settings", { token: tokenOf(b), ...ADD });
  assert.equal(res.status, 403);
  const no = await back(env, b, linkIn(await res.text()), OWNER, "one");
  assert.equal(no.status, 403);
  assert.match(await no.text(), /since version 2\.10/);
  assert.equal((await send(env, b, "/settings", { token: tokenOf(b), ...ADD })).status, 403);
  const fresh = browser();
  await quiet(() => signIn(env, fresh, OWNER, "one", { when: Date.now() }));
  assert.equal((await send(env, fresh, "/settings", { token: tokenOf(fresh), ...ADD })).status, 303);
  assert.deepEqual(people(env), ["new@site.test analyst"]);
});

test("a sign-in with only a one-time code comes in, and the passkey is still asked for", async () => {
  const env = settings();
  const came = async (amr, form = ADD) => {
    const b = browser();
    await quiet(() => signIn(env, b, OWNER, "one", { when: Date.now(), amr }));
    assert.equal((await ask(env, b, "/settings")).status, 200);
    return { b, res: await send(env, b, "/settings", { token: tokenOf(b), ...form }) };
  };
  for (const amr of [["otp"], "otp"]) assert.equal((await came(amr)).res.status, 403, JSON.stringify(amr));
  const { b, res } = await came(["otp"]);
  assert.deepEqual(people(env), []);
  // The login asked for the passkey. It still says how its own session began.
  assert.equal((await back(env, b, linkIn(await res.text()), OWNER, "one", { when: Date.now(), amr: ["otp"] })).status, 200);
  assert.equal((await send(env, b, "/settings", { token: tokenOf(b), ...ADD })).status, 303);
  assert.deepEqual(people(env), ["new@site.test analyst"]);
  // A passkey, a code beside a password, and a login that does not say how.
  for (const amr of [["phr"], ["pwd", "otp"], [], undefined]) assert.equal((await came(amr, { do: "role", email: "new@site.test", role: "viewer" })).res.status, 303, JSON.stringify(amr));
});

test("only signing in leaves an address out: a copy of a session can't hide where it is used", async (t) => {
  const env = settings();
  const mine = () => Object.keys(JSON.parse(env.LABYRINTH_KV.kv.get(KEYS.mine) || '{"nets":{}}').nets).sort();
  const visit = async (b) => {
    env.LABYRINTH_MINE = normalizeMine(JSON.parse(env.LABYRINTH_KV.kv.get(KEYS.mine) || "null"));
    return (await ask(env, b, "/settings")).text();
  };
  const NEW = /You are on a new address/;
  const b = browser();
  await quiet(() => signIn(env, b, OWNER, "one", { when: Date.now() - 3600_000 }));
  assert.deepEqual(mine(), ["203.0.113.20"]);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 10 * 60_000 });
  assert.doesNotMatch(await visit(b), NEW);
  // The same session from somewhere else: the page says so, and nothing is noted.
  const copy = browser({ jar: new Map(b.jar), ip: "198.51.100.44", country: "BR" });
  assert.match(await visit(copy), NEW);
  assert.deepEqual(mine(), ["203.0.113.20"]);
  for (const form of [{ do: "here" }, { do: "others" }, { do: "mine", on: "0" }]) assert.equal((await send(env, copy, "/settings", { token: tokenOf(copy), ...form })).status, 403, form.do);
  assert.deepEqual(mine(), ["203.0.113.20"]);
  // The owner on a new address signs in again, and that was all.
  b.ip = "198.51.100.60";
  const asked = await (await send(env, b, "/settings", { token: tokenOf(b), do: "here" })).text();
  const done = await back(env, b, linkIn(asked), OWNER, "one", { when: Date.now() });
  assert.equal(done.status, 302);
  assert.equal(done.headers.get("location"), "/");
  assert.deepEqual(mine(), ["198.51.100.60", "203.0.113.20"]);
  assert.doesNotMatch(await visit(b), NEW);
  t.mock.timers.reset();
});

test("a press is asked about by what it is, also where the address says it", async () => {
  const env = settings();
  const b = await longSince(env);
  const press = async (path, form) => (await send(env, b, path, { token: tokenOf(b), ...form })).text();
  for (const [path, form] of [["/daedalus?do=live", { host: "shop.test" }], ["/daedalus?do=remove", { host: "shop.test", again: "shop.test" }], ["/sites?do=remove", { host: "shop.test" }]]) assert.match(await press(path, form), /Please confirm it&#39;s you to continue/, path);
  // The buttons of another account, named in the address, in the form, or in both.
  for (const act of ["connect", "accountsave", "newkey", "withdraw"])
    for (const [path, form] of [[`/settings?do=${act}`, { id: "1" }], ["/settings", { do: act, id: "1" }], ["/settings?do=font", { do: act, id: "1" }], [`/settings?do=${act}`, { do: "", id: "1" }]]) assert.match(await press(path, form), /Please confirm it&#39;s you to continue/, `${path} ${form.do}`);
  // Only a warning comes first.
  assert.doesNotMatch(await press("/sites", { do: "minotaur", host: "shop.test" }), /Please confirm it&#39;s you to continue/);
});
