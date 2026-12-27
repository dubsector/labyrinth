// The dashboard as an app on a phone: what a browser needs to install it, and that
// it says nothing to anybody who is not signed in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { inflateSync } from "node:zlib";
import worker from "../worker.js";
import { dashboard } from "../src/dashboard.js";
import { ICONS } from "../src/app-icons.js";
import { points } from "../tools/icons.mjs";

const SECRET = "x".repeat(40);
const env = (more) => ({
  LABYRINTH_ROLE: "dashboard", LABYRINTH_DASHBOARD_PATH: "/", LABYRINTH_DASHBOARD_HOST: "lab.test", OIDC_ISSUER: "https://id.test", OIDC_CLIENT_ID: "c", OIDC_CLIENT_SECRET: "s", LABYRINTH_COOKIE_SECRET: SECRET,
  LABYRINTH_ALLOWED_EMAILS: "owner@lab.test", CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_KV: { get: async () => null, put: async () => {} }, ...more,
});
const payload = Buffer.from(JSON.stringify({ email: "owner@lab.test", at: Date.now(), exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
const cookie = `labyrinth_session=${payload}.${createHmac("sha256", SECRET).update(payload).digest("base64url")}`;
globalThis.fetch = async (url) => (String(url).includes("analytics_engine/sql") ? Response.json({ data: [] }) : new Response("{}", { status: 404 }));
const ask = (path, { signedIn = false, method = "GET", ...more } = {}) => dashboard(new Request(`https://lab.test${path}`, { method, headers: signedIn ? { cookie } : {} }), env(more));
const FILES = { "/icon-192.png": ["icon192", 192, false], "/icon-512.png": ["icon512", 512, false], "/icon-maskable.png": ["maskable", 512, true] };

test("the app is described to whoever is signed in, and to nobody else", async () => {
  const refused = await ask("/app.webmanifest");
  assert.equal(refused.status, 403);
  assert.ok(!(await refused.text()).includes("start_url"));
  const res = await ask("/app.webmanifest", { signedIn: true });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /^application\/manifest\+json/);
  assert.match(res.headers.get("cache-control"), /^private/);
  const said = await res.json();
  assert.deepEqual([said.name, said.display, said.start_url, said.scope, said.id], ["Labyrinth", "standalone", "/", "/", "/"]);
  assert.deepEqual(said.icons.map((i) => i.src).sort(), Object.keys(FILES).sort());
  assert.ok(!JSON.stringify(said).includes("lab.test"), "neither the address nor anybody's name is in it");
  const lab = await (await ask("/lab/app.webmanifest", { signedIn: true, LABYRINTH_DASHBOARD_PATH: "/lab" })).json();
  for (const at of [lab.start_url, ...lab.icons.map((i) => i.src)]) assert.ok(at.startsWith(lab.scope), at);
});

test("the icons open without a cookie, are real pictures, and show the mark", async () => {
  for (const [path, [name, size, maskable]] of Object.entries(FILES)) {
    const res = await ask(path);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "image/png");
    const file = Buffer.from(await res.arrayBuffer());
    assert.equal(file.toString("base64"), ICONS[name]);
    assert.equal(file.subarray(1, 4).toString(), "PNG");
    assert.deepEqual([file.readUInt32BE(16), file.readUInt32BE(20)], [size, size]);
    const at = file.indexOf("IDAT");
    const rows = inflateSync(file.subarray(at + 4, at + 4 + file.readUInt32BE(at - 4)));
    const drawn = points(size, maskable);
    for (let y = 0; y < size; y++) assert.ok(rows.subarray(y * (size + 1) + 1, (y + 1) * (size + 1)).equals(Buffer.from(drawn.subarray(y * size, (y + 1) * size))), `${path} row ${y}: run tools/icons.mjs again`);
    if (!maskable) continue;
    // A phone may cut an icon to a circle of 80 percent.
    drawn.forEach((point, i) => point === 17 && assert.ok(Math.hypot((i % size) + 0.5 - size / 2, Math.floor(i / size) + 0.5 - size / 2) <= size * 0.4, "the whole mark is inside the part that is always shown"));
  }
  assert.equal(await (await ask("/icon-192.png", { method: "HEAD" })).text(), "");
  assert.equal((await ask("/icon-192.png", { method: "POST" })).status, 405);
});

test("only the dashboard's own pages name the app, and may load it", async () => {
  for (const path of ["/", "/live", "/learn", "/campaigns", "/payloads", "/known", "/history", "/sites", "/daedalus", "/settings", "/setup", "/bot?ip=192.0.2.1"]) {
    const res = await ask(path, { signedIn: true });
    const html = await res.text();
    assert.match(html.split("</head>")[0], /<link rel="manifest" href="\/app\.webmanifest" crossorigin="use-credentials">/, path);
    assert.match(html, /<meta name="theme-color" content="#0c0f0e">/, path);
    const policy = res.headers.get("content-security-policy");
    assert.match(policy, /manifest-src https:\/\/lab\.test\/app\.webmanifest;/, path);
    assert.match(policy, /img-src data: https:\/\/lab\.test\/icon-192\.png https:\/\/lab\.test\/icon-512\.png https:\/\/lab\.test\/icon-maskable\.png;/, path);
    assert.ok(!html.includes("serviceWorker"), "nothing is kept on the phone");
    assert.equal(res.headers.get("cache-control"), "no-store", path);
  }
  for (const path of ["/logout", "/share/nothing", "/callback"]) {
    const res = await ask(path);
    assert.ok(!/manifest|theme-color/.test(await res.text()), path);
    assert.ok(!/manifest/.test(res.headers.get("content-security-policy") || ""), path);
  }
});

test("another host that the same Worker answers for has no app", async () => {
  for (const path of ["/app.webmanifest", ...Object.keys(FILES)]) {
    const res = await worker.fetch(new Request(`https://shop.test${path}`, { headers: { cookie } }), env({ ASSETS: undefined }), { waitUntil() {}, passThroughOnException() {} });
    assert.ok(!/png|manifest/.test(res.headers.get("content-type") || ""), path);
    assert.ok(!/labyrinth/i.test(await res.text()), path);
  }
});
