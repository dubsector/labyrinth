// The made-up company's mail server: what scanners look at, on its own name only,
// and nothing kept of what they send.
import { test } from "node:test";
import assert from "node:assert/strict";
import { withLabyrinth, forget } from "../src/index.js";
import { KEYS } from "../src/store.js";
import { buildFrom, isExchange, VERSION_FILE } from "../src/exchange.js";
import { fileDecoy } from "../src/decoys.js";

const STORY = { name: "Acme Tools", app: "acme", people: ["Ada", "Ben", "Cleo", "Dan"].map((name) => ({ name, role: "Support" })), servers: [{ name: "acme-web-1", use: "Website" }, { name: "acme-post-1", use: "Mail" }] };
const today = (days = 0) => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
const NAMES = [{ name: "mail", at: 1 }];

async function ask(url, { names = NAMES, daedalus, hosts = "acme.example", build = `15.2.1111.7 ${today()}`, method = "GET", headers = {}, body, env: more = {} } = {}) {
  forget();
  const list = { v: 1, sites: [{ host: "acme.example", name: "x", minotaur: true, api: true, names, daedalus }, { host: "shop.example", name: "y", minotaur: true, api: true }] };
  const rows = [];
  const lines = [];
  const store = new Map([[KEYS.sites, JSON.stringify(list)]]);
  const env = {
    LABYRINTH_SEED: "5".repeat(64), LABYRINTH_KEY: "6".repeat(64), LABYRINTH_LURES: "full", LABYRINTH_DELAY_MS: "5", LABYRINTH_MIN_DELAY_MS: "5", LABYRINTH_MAX_DELAY_MS: "20",
    LABYRINTH_COMPANY_HOSTS: hosts, LABYRINTH_MAIL_BUILD: build,
    LABYRINTH_AE: { writeDataPoint: (p) => rows.push(p) }, LABYRINTH_MISS_AE: { writeDataPoint: (p) => rows.push(p) },
    LABYRINTH_KV: { get: async (k, how) => (store.has(k) ? (how ? JSON.parse(store.get(k)) : store.get(k)) : null), put: async () => {} },
    ...more,
  };
  const waits = [];
  const log = console.log;
  console.log = (...all) => lines.push(all.join(" "));
  try {
    const request = new Request(url, { method, headers: { "cf-connecting-ip": "192.0.2.9", "user-agent": "x/1", ...(body ? { "content-length": String(body.length), "content-type": "application/x-www-form-urlencoded" } : {}), ...headers }, body });
    const site = withLabyrinth({ fetch: async () => new Response("own 404", { status: 404 }) }, { story: STORY });
    const res = await site.fetch(request, env, { waitUntil: (p) => waits.push(p) });
    const text = await res.text();
    await Promise.all(waits);
    return { status: res.status, headers: res.headers, text, where: res.headers.get("location"), kept: JSON.stringify(rows) + lines.join("\n") };
  } finally {
    console.log = log;
  }
}
const MAIL = "https://mail.acme.example";
const SERVICES = ["/autodiscover/autodiscover.xml", "/EWS/Exchange.asmx", "/mapi/emsmdb", "/mapi/nspi/", "/rpc/rpcproxy.dll", "/oab/", "/powershell", "/Microsoft-Server-ActiveSync"];
const HOLES = ["/autodiscover/autodiscover.json?@a.example/x", "/owa/auth/x.js"];
const ALL = ["/owa/", "/ecp/", "/owa/auth/logon.aspx", VERSION_FILE, ...SERVICES, ...HOLES];

test("only a company that is all made up has a mail server, and only once its name is on the list", async () => {
  for (const path of ALL) {
    for (const [url, options] of [["https://shop.example", {}], ["https://acme.example", { hosts: "" }], ["https://acme.example", { names: [{ name: "api", at: 1 }] }]]) {
      const got = await ask(url + path, options);
      assert.ok(got.status === 404 && !got.headers.get("x-feserver"), `${url}${path} ${got.status}`);
    }
  }
  assert.equal((await ask(`${MAIL}/owa/`, { names: [{ name: "mail", at: 1, gone: 2 }] })).text, "own 404");
  // Its name answers from the first minute, and nothing points to it before it is on the list.
  const early = { names: [], daedalus: 1 };
  assert.equal((await ask("https://acme.example/owa/", early)).where, null);
  assert.equal((await ask(`${MAIL}/owa/`, early)).status, 302);
});

test("the front leads to the sign-in page, which is the company's own", async () => {
  assert.deepEqual([(await ask(`${MAIL}/`)).where], ["/owa/"]);
  const owa = await ask(`${MAIL}/owa/`);
  assert.equal(owa.status, 302);
  assert.equal(owa.where, `${MAIL}/owa/auth/logon.aspx?url=https%3A%2F%2Fmail.acme.example%2Fowa%2F&reason=0`);
  assert.equal(owa.headers.get("x-feserver"), "ACME-POST-1");
  const page = await ask(`${MAIL}/OWA/Auth/Logon.aspx?reason=0`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("x-owa-version"), "15.2.1111.7");
  for (const field of ["username", "password", "destination", "flags"]) assert.ok(page.text.includes(`name="${field}"`));
  assert.ok(page.text.includes("Acme Tools"));
  assert.doesNotMatch(page.text, /microsoft|outlook|exchange|office|src=|url\(/i);
  assert.match(page.headers.get("content-security-policy"), /form-action 'self'/);
  assert.equal((await ask(`${MAIL}/owa/auth/zzcanary-1a2b3c4d.aspx`)).text, "");
  assert.match(page.text, /<link rel="icon" href="\/owa\/auth\/15\.2\.1111\/themes\/resources\/favicon\.ico">/);
});

test("where it has nothing, it answers as such a server does and not with the site's page", async () => {
  for (const path of ["/nothing-here", "/favicon.ico", "/owa/auth/x.js"]) {
    const got = await ask(MAIL + path);
    assert.deepEqual([got.status, got.text, got.headers.get("content-type") || "", got.headers.get("x-powered-by")], [404, "", got.headers.get("content-type") || "", "ASP.NET"], path);
  }
  for (const [path, folder] of [["/ecp/y.js", "ecp"], ["/ecp/proxylogon.ecp", "ecp"], ["/owa/zzcanary-1a2b3c4d", "owa"], ["/ecp/a/b.aspx", "ecp"]]) {
    const got = await ask(MAIL + path);
    assert.deepEqual([got.status, got.where], [302, `${MAIL}/owa/auth/logon.aspx?url=https%3A%2F%2Fmail.acme.example%2F${folder}%2F&reason=0`], path);
    for (const name of ["content-security-policy", "x-robots-tag"]) assert.equal(got.headers.get(name), null);
  }
  const options = await ask(`${MAIL}/Microsoft-Server-ActiveSync`, { method: "OPTIONS" });
  assert.deepEqual([options.status, options.text, options.headers.get("content-type")], [401, "", null]);
  assert.equal((await ask("https://acme.example/ecp/nothing")).text, "own 404");
});

test("the version is a setting, and runs out", async () => {
  const file = await ask(MAIL + VERSION_FILE.replace("current", "Current"));
  assert.deepEqual([file.status, file.headers.get("content-type")], [200, "application/x-ms-application"]);
  assert.ok(file.text.includes('version="15.2.1111.7"'));
  for (const build of [`15.2.1111.7 ${today(47)}`, "", "15.2.1111.7", "newest 2026-01-01", `15.2.1111.7 ${today(-9)}`]) {
    assert.equal((await ask(MAIL + VERSION_FILE, { build })).status, 404, build);
    assert.equal((await ask(`${MAIL}/owa/auth/logon.aspx`, { build })).headers.get("x-owa-version"), null);
  }
  assert.equal(buildFrom(`15.2.1111.7 ${today(44)}`, Date.now()), "15.2.1111.7");
});

test("the services offer ways to sign in, and say who they are to a first step", async () => {
  for (const path of SERVICES) {
    const got = await ask(MAIL + path);
    assert.equal(got.status, 401, path);
    const offers = got.headers.get("www-authenticate");
    assert.match(offers, /^Negotiate, NTLM/);
    assert.equal(/Basic realm="mail\.acme\.example"/.test(offers), /autodiscover|activesync/i.test(path), path);
  }
  const first = btoa(`NTLMSSP\0\x01\0\0\0\x07\x82\x08\xa2${"\0".repeat(24)}`);
  for (const scheme of ["NTLM", "Negotiate"]) {
    const got = await ask(`${MAIL}/EWS/Exchange.asmx`, { headers: { authorization: `${scheme} ${first}` } });
    const [, said] = new RegExp(`^${scheme} (\\S+)$`).exec(got.headers.get("www-authenticate"));
    const bytes = Buffer.from(said, "base64");
    assert.equal(bytes.toString("latin1", 0, 12), "NTLMSSP\0\x02\0\0\0");
    assert.equal(bytes.toString("utf16le", bytes.readUInt32LE(16), bytes.readUInt32LE(16) + bytes.readUInt16LE(12)), "ACME");
    // The list of names: a number, a length and the text, until number 0.
    const names = {};
    let at = bytes.readUInt32LE(44);
    assert.equal(at + bytes.readUInt16LE(40), bytes.length);
    for (; bytes.readUInt16LE(at); at += 4 + bytes.readUInt16LE(at + 2)) names[bytes.readUInt16LE(at)] = bytes.toString("utf16le", at + 4, at + 4 + bytes.readUInt16LE(at + 2));
    assert.deepEqual(names, { 1: "ACME-POST-1", 2: "ACME", 3: "acme-post-1.ad.acme.example", 4: "ad.acme.example" });
  }
});

test("nobody gets in, and nothing that was sent is kept", async () => {
  const user = "someone.real@victim.example";
  const secret = "Hunter2-Zebra";
  const tries = [
    ["/owa/auth.owa", { method: "POST", body: `username=${encodeURIComponent(user)}&password=${secret}` }],
    ["/owa/auth.owa", { method: "POST", body: `username=${encodeURIComponent(user)}&password=${secret}`, headers: { origin: MAIL, referer: `${MAIL}/owa/auth/logon.aspx`, "sec-fetch-site": "same-origin", "sec-fetch-mode": "navigate" } }],
    ["/Microsoft-Server-ActiveSync", { headers: { authorization: `Basic ${btoa(`${user}:${secret}`)}` } }],
    ["/autodiscover/autodiscover.xml", { method: "POST", body: `<a>${user}</a>`, headers: { authorization: `Basic ${btoa(`${user}:${secret}`)}` } }],
    ["/EWS/Exchange.asmx", { headers: { authorization: `NTLM ${btoa(`NTLMSSP\0\x03\0\0\0${user}${secret}`)}` } }],
    [`/autodiscover/autodiscover.json?@x/&Email=${user}`, {}],
  ];
  for (const [path, options] of tries) {
    const got = await ask(MAIL + path, options);
    if (path.endsWith(".owa")) assert.ok(got.status === 302 && got.where.endsWith("reason=2"), path);
    else assert.ok([400, 401].includes(got.status), path);
    for (const said of [user, encodeURIComponent(user), secret, btoa(`${user}:${secret}`), "victim"]) assert.ok(!got.kept.includes(said) && !got.text.includes(said), path);
    assert.ok(got.kept.includes("exchange"), path);
  }
});

test("old holes get what a patched server says", async () => {
  for (const path of HOLES) {
    const got = await ask(MAIL + path, { headers: { cookie: "X-BEResource=localhost~1942062522" } });
    assert.ok([400, 404].includes(got.status) && got.text.length < 20 && got.text !== "own 404", path);
  }
});

test("the company's other names send bots to it", async () => {
  for (const host of ["acme.example", "www.acme.example"]) {
    const got = await ask(`https://${host}/owa/`);
    assert.deepEqual([got.status, got.where], [302, `${MAIL}/owa/`]);
  }
  assert.equal((await ask("https://acme.example/")).text, "own 404");
});

test("a part of a program is no settings file", () => {
  for (const name of ["/a/b.application", "/x.asmx", "/y.dll"]) assert.equal(fileDecoy(name), null);
  assert.ok(fileDecoy("/config.ini"));
  assert.ok(isExchange("/ECP/") && !isExchange("/ecp/other"));
});

test("on its own name there is nothing but a mail server, and what else is asked for is still a probe", async () => {
  const BAIT = ["/.env", "/.git/config", "/backup.sql", "/wp-login.php", "/login", "/api/v1/users", "/index.php?id=../../etc/passwd"];
  for (const path of BAIT) {
    const got = await ask(MAIL + path);
    assert.deepEqual([got.status, got.text, got.headers.get("x-powered-by"), got.headers.get("content-type"), got.headers.get("x-robots-tag")], [404, "", "ASP.NET", null, null], path);
    assert.match(got.kept, /"mail"/, `${path} is written down as trapped`);
  }
  // Elsewhere all is as it was, and so is a name of that kind on a real site.
  assert.equal((await ask("https://acme.example/.env")).status, 200);
  assert.equal((await ask("https://mail.shop.example/.env")).status, 200);
});
