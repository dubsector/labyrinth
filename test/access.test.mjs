// Signing in with Cloudflare Access: only a token that Cloudflare signed, for
// this very dashboard, still good, and with a person's address on it.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { accessOf } from "../src/access.js";
import worker from "../worker.js";

const AUD = "ab".repeat(32);
const HOST = "https://lab.test";
const CERTS = "https://my-team.cloudflareaccess.com/cdn-cgi/access/certs";
const b64 = (value) => Buffer.from(typeof value === "string" ? value : value instanceof ArrayBuffer ? new Uint8Array(value) : JSON.stringify(value)).toString("base64url");
const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };
let ours, other, jwk;
before(async () => {
  [ours, other] = await Promise.all([1, 2].map(() => crypto.subtle.generateKey(algorithm, true, ["sign", "verify"])));
  jwk = { ...(await crypto.subtle.exportKey("jwk", ours.publicKey)), kid: "k1", use: "sig" };
});
const good = () => ({ iss: "https://my-team.cloudflareaccess.com", aud: [AUD], type: "app", email: "Owner@Example.com", sub: "u", iat: 1, nbf: 1, exp: Math.floor(Date.now() / 1000) + 600 });
async function token(claims = {}, { key = ours, head = {} } = {}) {
  const body = `${b64({ alg: "RS256", kid: "k1", ...head })}.${b64({ ...good(), ...claims })}`;
  return `${body}.${b64(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key.privateKey, new TextEncoder().encode(body)))}`;
}
const settings = { LABYRINTH_ROLE: "dashboard", LABYRINTH_DASHBOARD_PATH: "/", LABYRINTH_DASHBOARD_HOST: "lab.test", LABYRINTH_UPDATE_CHECK_OFF: "1", LABYRINTH_COOKIE_SECRET: "k".repeat(40), LABYRINTH_ACCESS_TEAM: "my-team", LABYRINTH_ACCESS_AUD: AUD };
async function get(path, { method, body, headers = {}, env = {}, keys = () => [jwk], asked = [] } = {}) {
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    const found = keys();
    return found ? Response.json({ keys: found }) : new Response("", { status: 503 });
  };
  try {
    return await worker.fetch(new Request(`${HOST}${path}`, { method, body, headers }), { ...settings, ...env }, { waitUntil() {} });
  } finally {
    globalThis.fetch = real;
  }
}
const cookieOf = (res, name) => (res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`)) || "").split(";")[0];

test("the settings: both or neither, and a pasted address will do", () => {
  assert.equal(accessOf({}), null);
  const right = { issuer: "https://my-team.cloudflareaccess.com", aud: AUD };
  for (const team of ["my-team", " My-Team ", "my-team.cloudflareaccess.com", "https://my-team.cloudflareaccess.com/"]) assert.deepEqual(accessOf({ LABYRINTH_ACCESS_TEAM: team, LABYRINTH_ACCESS_AUD: AUD.toUpperCase() }), right, team);
  assert.match(accessOf({ LABYRINTH_ACCESS_TEAM: "my-team" }).problem, /AUD is not set/);
  assert.match(accessOf({ LABYRINTH_ACCESS_AUD: AUD }).problem, /TEAM is not set/);
  for (const team of ["evil.example/x", "https://evil.example", "a.b", "x@y", "team.cloudflareaccess.com.evil.example"]) assert.match(accessOf({ LABYRINTH_ACCESS_TEAM: team, LABYRINTH_ACCESS_AUD: AUD }).problem, /not a team name/, team);
  assert.match(accessOf({ LABYRINTH_ACCESS_TEAM: "my-team", LABYRINTH_ACCESS_AUD: "short" }).problem, /not an AUD tag/);
});

test("signing in: by way of the callback, back to the page it began on, with a session", async () => {
  const start = await get("/sites");
  assert.deepEqual([start.status, start.headers.get("location")], [302, "/callback"]);
  const stash = cookieOf(start, "labyrinth_oidc");
  const back = await get("/callback", { headers: { "cf-access-jwt-assertion": await token(), cookie: stash } });
  assert.deepEqual([back.status, back.headers.get("location")], [302, "/sites"]);
  const inside = await get("/history", { headers: { cookie: cookieOf(back, "labyrinth_session") } });
  assert.equal(inside.status, 200);
  assert.match(await inside.text(), /owner@example\.com/);
  // Without the note of where it began, it is the front page.
  assert.equal((await get("/callback", { headers: { "cf-access-jwt-assertion": await token() } })).headers.get("location"), "/");
  const out = await get("/logout");
  assert.match(await out.text(), /https:\/\/my-team\.cloudflareaccess\.com\/cdn-cgi\/access\/logout/);
});

test("no other token gets in", async () => {
  const past = Math.floor(Date.now() / 1000) - 5;
  const bad = {
    "another application": await token({ aud: ["cd".repeat(32)] }),
    "another team": await token({ iss: "https://evil.cloudflareaccess.com" }),
    "ran out": await token({ exp: past }),
    "no end": await token({ exp: undefined }),
    "not yet": await token({ nbf: past + 4000 }),
    "a letter that passes for a k": await token({ email: "mar\u212a@example.com" }),
    "a machine's": await token({ email: undefined, common_name: "x.access", sub: "" }),
    "not an application's": await token({ type: "org" }),
    "another key": await token({}, { key: other }),
    "no signature": `${(await token()).split(".").slice(0, 2).join(".")}.`,
    "says it is unsigned": await token({}, { head: { alg: "none" } }),
    "signed with a secret": await token({}, { head: { alg: "HS256" } }),
    "unknown key": await token({}, { head: { kid: "k9" } }),
    rubbish: "a.b.c",
  };
  const changed = (await token()).split(".");
  changed[1] = b64({ ...good(), email: "evil@example.com" });
  bad["changed after signing"] = changed.join(".");
  for (const [what, jwt] of Object.entries(bad)) {
    const res = await get("/callback", { headers: { "cf-access-jwt-assertion": jwt } });
    assert.equal(res.status, 403, what);
    assert.equal(cookieOf(res, "labyrinth_session"), "", what);
  }
  // The token only counts at the callback, where Access guards the way in.
  assert.equal((await get("/sites", { headers: { "cf-access-jwt-assertion": await token() } })).status, 302);
  assert.match(await (await get("/callback")).text(), /does not guard this address yet.*lab\.test\/callback/);
});

test("the list of who may sign in counts here too", async () => {
  const env = { LABYRINTH_ALLOWED_EMAILS: "someone@example.com" };
  const res = await get("/callback", { env, headers: { "cf-access-jwt-assertion": await token() } });
  assert.deepEqual([res.status, cookieOf(res, "labyrinth_session")], [403, ""]);
  assert.equal((await get("/callback", { env: { LABYRINTH_ALLOWED_EMAILS: "owner@example.com" }, headers: { "cf-access-jwt-assertion": await token() } })).status, 302);
});

test("a new key is fetched when Cloudflare changes it, but not for every made-up one", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 2 * 3600_000 });
  const asked = [];
  const next = { ...jwk, kid: "k2" };
  let keys = [jwk];
  const visit = async (kid) => (await get("/callback", { asked, keys: () => keys, headers: { "cf-access-jwt-assertion": await token({}, { head: { kid } }) } })).status;
  assert.deepEqual([await visit("k1"), await visit("k1"), asked.length], [302, 302, 1]);
  assert.equal(asked[0], CERTS);
  for (let i = 0; i < 5; i++) assert.equal(await visit(`made-up-${i}`), 403);
  assert.equal(asked.length, 1);
  keys = [jwk, next];
  t.mock.timers.tick(61_000);
  assert.deepEqual([await visit("k2"), asked.length], [302, 2]);
  t.mock.timers.tick(2 * 3600_000);
  keys = null;
  assert.equal(await visit("k1"), 502);
});

test("shut unless a login is complete, and the traps work all the same", async () => {
  for (const env of [{ LABYRINTH_ACCESS_AUD: "" }, { LABYRINTH_ACCESS_TEAM: "" }, { LABYRINTH_ACCESS_TEAM: "", LABYRINTH_ACCESS_AUD: "" }, { LABYRINTH_COOKIE_SECRET: "" }]) {
    for (const path of ["/", "/callback", "/sites"]) {
      const res = await get(path, { env, headers: { "cf-access-jwt-assertion": await token() } });
      assert.equal(res.status, 403, JSON.stringify(env));
      assert.match(await res.text(), /Dashboard locked/);
    }
  }
  const probe = await get("/wp-login.php", { env: { LABYRINTH_DELAY_MS: "20", LABYRINTH_MIN_DELAY_MS: "10", LABYRINTH_MAX_DELAY_MS: "30" }, headers: { "cf-connecting-ip": "203.0.113.9" } });
  assert.equal(probe.status, 200, "Access is asked for the callback only, so bots still reach the traps");
  await probe.text();
});

test("signing in again: signed out there first, and only a token made after that counts", async () => {
  const at = Math.floor(Date.now() / 1000);
  const start = await get("/settings");
  const back = await get("/callback", { headers: { "cf-access-jwt-assertion": await token({ iat: at - 600 }), cookie: cookieOf(start, "labyrinth_oidc") } });
  const session = cookieOf(back, "labyrinth_session");
  const [email, exp] = (({ email, exp }) => [email, exp])(JSON.parse(Buffer.from(session.split("=")[1].split(".")[0], "base64url")));
  const key = await crypto.subtle.importKey("raw", Buffer.from(settings.LABYRINTH_COOKIE_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const formToken = b64(await crypto.subtle.sign("HMAC", key, Buffer.from(`form.${email}.${exp}`)));
  const body = new URLSearchParams({ token: formToken, do: "feed", on: "1" }).toString();
  const asked = await get("/settings", { method: "POST", body, headers: { origin: HOST, cookie: session, "content-type": "application/x-www-form-urlencoded", "content-length": String(body.length) } });
  assert.equal(asked.status, 403);
  const to = new URL(/<a class="go" href="([^"]+)"/.exec(await asked.text())[1]);
  assert.equal(to.origin + to.pathname, "https://my-team.cloudflareaccess.com/cdn-cgi/access/logout");
  assert.equal(to.searchParams.get("returnTo"), `${HOST}/callback`);
  const cookie = `${session}; ${cookieOf(asked, "labyrinth_oidc")}`;
  // The token from before is not enough.
  const old = await get("/callback", { headers: { "cf-access-jwt-assertion": await token({ iat: at - 600 }), cookie } });
  assert.equal(old.status, 403);
  assert.ok(!cookieOf(old, "labyrinth_session"));
  const fresh = await get("/callback", { headers: { "cf-access-jwt-assertion": await token({ iat: at + 2 }), cookie } });
  assert.equal(fresh.status, 200);
  assert.match(await fresh.text(), /<button type="submit" class="go">Turn the data feed on<\/button>/);
  assert.ok(cookieOf(fresh, "labyrinth_session"));
});
