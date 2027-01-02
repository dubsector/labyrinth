// The one page that asks for no login: what is on it, what never is, and that
// it opens nothing else.
import { test } from "node:test";
import assert from "node:assert/strict";
import { withFresh } from "../src/fresh.js";
import { bot } from "../src/bot.js";
import { labyrinthFetch } from "../src/index.js";
import { shared, cleanCopy, drawShared, normalizeShares, shareBot, sharingOn, ledTo, ownWords, mentions, SHARE } from "../src/share.js";
import { setSwitch } from "../src/outside.js";
import { dashboardPages, KEYS } from "../src/store.js";
import { PLACES } from "../src/places.js";
import { trialDocs } from "../tools/fixtures.mjs";

const T = Math.floor(Date.now() / 1000) - 3600;
const EVIL = '"><script>alert(1)</script>';
const IP = "192.0.2.7";
const kvOf = (docs = {}) => {
  const store = new Map(Object.entries(docs).map(([k, v]) => [k, JSON.stringify(v)]));
  const ttl = new Map();
  return { store, ttl, get: async (key, as) => (!store.has(key) ? null : ((as && as.type) || as) === "json" ? JSON.parse(store.get(key)) : store.get(key)), put: async (key, value, how) => void (store.set(key, value), ttl.set(key, how)) };
};
const envOf = (docs, more) => ({
  LABYRINTH_ROLE: "dashboard", LABYRINTH_DASHBOARD_PATH: "/", LABYRINTH_DASHBOARD_HOST: "lab.secretshop.test", LABYRINTH_COOKIE_SECRET: "c".repeat(40), OIDC_ISSUER: "https://id.test", OIDC_CLIENT_ID: "i", OIDC_CLIENT_SECRET: "s",
  CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_IGNORE_IPS: "192.0.2.200", LABYRINTH_ALLOWED_EMAILS: "janedoe@mailhost.test", LABYRINTH_LOOKUP_OFF: "1", LABYRINTH_KV: kvOf(docs), ...more,
});
const step = (path, more = {}) => ({ t: T, ip: IP, path, kind: "env", ms: 7000, stayed: 1, site: "www.secretshop.test", sent: "", lure: 0, flags: 0, token: "", ...more });
const STEPS = [
  step("/.env"), step("/.env"), step("/secretshop.zip"), step("/%73ecretshop-backup.sql"), step("/janedoe/id_rsa"), step(`/x${EVIL}`),
  step("/files/", { kind: "index" }), step("/files/planted-list.sql"), step("/vault-{t}/", { lure: 10 }), step("/led-here.txt", { lure: 3 }), step("/staff", { kind: "company" }),
  step("/wp-login.php", { kind: "login", lure: 20, token: "0123456789abcdef0123", sent: "POST|login|login refused|login" }),
];
// What the records say: STEPS, or others.
const records = (steps, ua = "curl/8", asked = []) => async (url, init) => {
  assert.equal(new URL(url).host, "api.cloudflare.com", "nobody else is asked");
  const q = init.body;
  asked.push(q);
  const data = /AS timed/.test(q) ? (steps.length ? [{ n: steps.length, ms: steps.length * 7000, stayed: 1, timed: 2, longest: 9000, first: T, last: T + 60 }] : [{ n: 0 }])
    : /AS ua/.test(q) ? [{ ip: IP, tool: "", ua, sig: "0123456789abcdef", stack: "", asn: "64500", org: "Example Net", country: "DE", city: "Berlin", n: 3, ms: 21000, first: T, last: T }]
    : /AS stayed, blob9/.test(q) ? steps.slice(0, 300)
    : /AS n FROM .* blob12 = /.test(q) ? [{ ip: "192.0.2.8", n: 1 }] : /GROUP BY path, kind/.test(q) ? (assert.match(q, /max\(double6\) AS lure/), steps.map((s) => ({ path: s.path, kind: s.kind, lure: s.lure, n: 1, ms: 7000, last: T }))) : [];
  return Response.json({ data });
};
async function during(fetch, work) {
  const real = globalThis.fetch;
  globalThis.fetch = fetch;
  try {
    return await work();
  } finally {
    globalThis.fetch = real;
  }
}
async function press(env, form, { ua = "curl/8", ip = IP, done = "" } = {}) {
  const url = new URL(`https://lab.secretshop.test/bot?ip=${ip}${done}`);
  return during(records(STEPS, ua), () => bot(new Request(url), env, { url, base: "", home: "/", pages: dashboardPages(""), session: { email: "janedoe@mailhost.test" }, token: "tok", form: form ? new URLSearchParams({ ip, ...form }) : null }));
}
const DOCS = {
  [KEYS.sites]: { v: 1, sites: [{ host: "secretshop.test", name: "Corner Bakery", at: 1 }], gone: [] },
  [KEYS.outside]: { v: 1, shodan: true, abuse: true, share: true },
  [KEYS.others]: { v: 1, ips: { [IP]: { shodan: { at: T, ports: [22], tags: ["scanner"], vulns: 4 }, abuse: { at: T, score: 100, reports: 5277, people: 90, usage: "Data Center" } } } },
};
const links = (env) => normalizeShares(JSON.parse(env.LABYRINTH_KV.store.get(KEYS.shares) || "null"));
const copyKey = (link) => `${KEYS.shares}/${link.key}`;
const copy = (env, link) => JSON.parse(env.LABYRINTH_KV.store.get(copyKey(link)));
const visit = (env, path, init) => labyrinthFetch(new Request(`https://lab.secretshop.test${path}`, init), env, { waitUntil() {}, passThroughOnException() {} });

test("a link opens a copy with a few facts, and nothing the owner would not show", async () => {
  const env = envOf(DOCS);
  assert.equal((await press(env, { do: "share", days: "7" })).status, 303);
  const [link] = links(env);
  assert.match(link.key, /^[0-9a-f]{40}$/);
  const res = await visit(env, `/share/${link.key}`);
  const html = await res.text();
  assert.equal(res.status, 200);
  for (const part of [IP, "Example Net", "Germany", "/.env", "/files/", "of 100", "AbuseIPDB"]) assert.ok(html.toLowerCase().includes(part.toLowerCase()), part);
  assert.ok(!html.includes("<script>alert"));
  assert.match(html, /<meta property="og:description" content="[^"<>]*Example Net in Germany\. It lost 1m 24s in a trap over 12 requests\.">/);
  // Neither on the page nor in what was saved for it.
  for (const [where, all] of [["page", html], ["list", env.LABYRINTH_KV.store.get(KEYS.shares)], ["copy", env.LABYRINTH_KV.store.get(copyKey(link))]])
    for (const secret of ["secretshop", "%73ecret", "Corner Bakery", "janedoe", "mailhost", "planted-list", "vault-", "led-here", "/staff", "wp-login", "0123456789abcdef0123", "fake login", "written hint", "Fake", "marked password", "Sign out", "POST|login|", "planted", "Labyrinth answered", "Held longest by", 'href="/', "192.0.2.8"])
      assert.ok(!all.includes(secret), `${secret} in the ${where}`);
  // The link to the project must not tell it where it was pressed.
  assert.match(html, /Labyrinth\.<\/span> <a href="https:\/\/github\.com\/dubsector\/labyrinth" target="_blank" rel="noopener noreferrer">/);
  assert.ok(!(await (await visit(env, `/share/${"a".repeat(40)}`)).text()).includes("GitHub"), "not where anybody can come");
  // The whole panel, with AbuseIPDB for a link and no more, and the click told to nobody.
  for (const part of ["Why ", "Labyrinth saw", "Reported 5,277 times by 90 people", "90 people reported it 5,277 times in 30 days.", "AbuseIPDB <b>100</b>", "Rented server", "Known to scan the internet", "Tried to log in where it has no account", "Berlin", "Remote login (SSH)", "4 known holes", "Not shown here", "What Labyrinth saw", "Its last visit, step by step", "1 other address seems to run the same program.", `href="https://www.abuseipdb.com/check/${IP}" target="_blank" rel="noopener noreferrer"`, `href="https://www.shodan.io/host/${IP}" target="_blank" rel="noopener noreferrer"`]) assert.ok(html.includes(part), part);
  // The score is the one from the bot's own page.
  const own = /aria-label="Score (\d+) of 100"/.exec(await (await press(env)).text())[1];
  assert.deepEqual([/aria-label="Score (\d+) of 100"/.exec(html)[1], String(copy(env, link).bot.panel.rated.score)], [own, own]);
  const without = envOf({ [KEYS.sites]: DOCS[KEYS.sites], [KEYS.outside]: { v: 1, share: true } });
  await press(without, { do: "share", days: "7" });
  assert.ok(copy(without, links(without)[0]).bot.panel.rated.score < copy(env, link).bot.panel.rated.score, "what others said counts in it");
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("referrer-policy"), "no-referrer");
  assert.match(res.headers.get("x-robots-tag"), /noindex/);
  assert.equal(res.headers.get("set-cookie"), null);
});

test("a new link is there to copy at once, and the menu is shut the next time", async () => {
  // A real KV may go on giving out what it held a minute ago.
  const env = envOf(DOCS);
  const kv = env.LABYRINTH_KV;
  const old = new Map(kv.store);
  const slow = withFresh({ ...env, LABYRINTH_KV: { put: kv.put, get: async (key, how) => { const had = old.get(key); return had === undefined ? null : how ? JSON.parse(had) : had; } } });
  const made = await press(slow, { do: "share", days: "7" });
  assert.equal(made.headers.get("location"), `/bot?ip=${IP}&done=shared`);
  const html = await (await press(slow, null, { done: "&done=shared" })).text();
  const menu = /<details class="columns share"( open)?>.*?<\/details>/s;
  const address = `https://lab.secretshop.test/share/${links(env)[0].key}`;
  assert.ok(menu.exec(html)[1] && menu.exec(html)[0].includes(`value="${address}"><button type="button" class="btn main" data-copy="${address}">Copy link</button>`));
  assert.ok(!menu.exec(html)[0].includes("Make the link"));
  assert.equal(menu.exec(await (await press(slow)).text())[1], undefined);
});

test("the copy holds for some minutes, and the page of the bot itself offers to turn it off", async () => {
  const env = envOf(DOCS);
  await press(env, { do: "share", days: "1" });
  const before = await (await visit(env, `/share/${links(env)[0].key}`)).text();
  env.LABYRINTH_KV.store.set(KEYS.others, "null");
  assert.equal((await (await visit(env, `/share/${links(env)[0].key}`)).text()).replace(/nonce="\w+"/, ""), before.replace(/nonce="\w+"/, ""));
  const { key } = links(env)[0];
  assert.ok((await (await press(env)).text()).includes(`https://lab.secretshop.test/share/${key}`));
  assert.equal((await press(env, { do: "unshare", key })).status, 303);
  assert.equal(links(env).length, 0);
  assert.equal((await visit(env, `/share/${key}`)).status, 404);
});

test("wrong, expired and turned off links look the same", async () => {
  const env = envOf(DOCS);
  await press(env, { do: "share", days: "1" });
  const doc = JSON.parse(env.LABYRINTH_KV.store.get(KEYS.shares));
  assert.ok(env.LABYRINTH_KV.ttl.get(KEYS.shares).expirationTtl <= 86400);
  doc.links[0].until = Math.floor(Date.now() / 1000) - 1;
  env.LABYRINTH_KV.store.set(KEYS.shares, JSON.stringify(doc));
  const answers = await Promise.all(["f".repeat(40), doc.links[0].key, "x", "", "a/b", "__proto__", doc.links[0].key.slice(1)].map(async (key) => { const r = await visit(env, `/share/${key}`); return `${r.status} ${JSON.stringify([...r.headers])} ${await r.text()}`; }));
  assert.equal(new Set(answers).size, 1);
  assert.match(answers[0], /^404 /);
});

test("a link opens no other page, and takes no form", async () => {
  const env = envOf(DOCS);
  await press(env, { do: "share", days: "7" });
  const { key } = links(env)[0];
  assert.equal((await visit(env, `/share/${key}`, { method: "POST", body: "do=unshare" })).status, 405);
  const real = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ issuer: "https://id.test", authorization_endpoint: "https://id.test/auth", token_endpoint: "https://id.test/t", jwks_uri: "https://id.test/j" });
  try {
    for (const [name, path] of Object.entries(dashboardPages(""))) {
      if (["share", "logout", "callback"].includes(name)) continue;
      const res = await visit(env, `${path}?key=${key}`, { headers: { cookie: `labyrinth_session=${key}`, referer: `https://lab.secretshop.test/share/${key}` } });
      // The icons of the phone app are for anybody: they only show the mark.
      assert.ok((["icon192", "icon512", "maskable"].includes(name) ? [200] : [302, 403]).includes(res.status), `${name} ${res.status}`);
      assert.ok(!(await res.text()).includes(IP), name);
    }
  } finally {
    globalThis.fetch = real;
  }
  // No login set up: nothing at all is served, this page neither.
  assert.equal((await visit({ ...env, OIDC_CLIENT_SECRET: "" }, `/share/${key}`)).status, 403);
  // And only on the dashboard's own host.
  assert.notEqual((await labyrinthFetch(new Request(`https://www.secretshop.test/share/${key}`), env, { waitUntil() {}, passThroughOnException() {} }) || { status: 404 }).status, 200);
});

test("the owner's own address cannot be shared, nor for longer than offered, nor without end", async () => {
  const env = envOf(DOCS);
  await press(env, { do: "share", days: "7" }, { ip: "192.0.2.200" });
  for (const days of ["0", "365", "x", ""]) assert.equal((await press(env, { do: "share", days })).status, 200, days);
  assert.equal(links(env).length, 0);
  for (let i = 0; i < SHARE.most; i++) assert.equal(await shareBot(env, { ip: IP }, 7), "");
  assert.match(await shareBot(env, { ip: IP }, 7), /already 30/);
});

test("words of the owner are found however they are written", () => {
  const words = ownWords({ hosts: ["grand-shop.example", "www.b.example"], names: ["My Site"], emails: ["me.too@x.example"], addresses: ["2001:db8::7"] });
  for (const path of ["/grand-shop.zip", "/GRANDSHOP.tar", "/%2567rand_shop.sql", "/mysite/", "/metoo.pem", "/log?ip=2001:db8::7"]) assert.ok(mentions(path, words), path);
  for (const path of ["/.env", "/wp-login.php", "/www/config"]) assert.ok(!mentions(path, words), path);
  const all = [step("/a/", { kind: "index" }), step("/a/b/", { kind: "index" }), step("/ab"), step("/c", { lure: 1 })];
  assert.deepEqual(all.filter((s) => !ledTo(all)(s)).map((s) => s.path), ["/a/", "/ab"]);
});

test("a copy from before it was the bot's own page is made anew, once it is known whose name to leave out", async () => {
  const env = envOf(DOCS, { LABYRINTH_ALLOWED_EMAILS: "" });
  await press(env, { do: "share", days: "7" });
  const [link] = links(env);
  const now = Math.floor(Date.now() / 1000);
  env.LABYRINTH_KV.store.set(copyKey(link), JSON.stringify({ v: 1, updated: now, checked: now, bot: { ip: IP, client: "OLD", n: 3 } }));
  const sharer = env.LABYRINTH_KV.store.get(KEYS.sharer);
  env.LABYRINTH_KV.store.delete(KEYS.sharer);
  const see = () => during(records(STEPS), () => visit(env, `/share/${link.key}`));
  assert.equal((await see()).status, 404);
  env.LABYRINTH_KV.store.set(KEYS.sharer, sharer);
  const html = await (await see()).text();
  assert.ok(html.includes("Why ") && html.includes("step by step") && !html.includes("OLD") && !html.includes("janedoe"));
});

test("a visit brings the page up to date, now and then, and through the same filter", async () => {
  // The owner is known only by who was signed in.
  const env = envOf(DOCS, { LABYRINTH_ALLOWED_EMAILS: "" });
  await press(env, { do: "share", days: "7" });
  const [link] = links(env);
  const later = [...STEPS, step("/new-one.php"), step("/janedoe-new.zip"), step("/new-led", { lure: 5 }), ...Array.from({ length: 120 }, (_, i) => step(`/many-${i}.php`))];
  const asked = [];
  const see = (steps = later) => during(records(steps, "curl/8", asked), async () => (await visit(env, `/share/${link.key}`)).text());
  const age = (seconds) => env.LABYRINTH_KV.store.set(copyKey(link), JSON.stringify({ ...copy(env, link), checked: Math.floor(Date.now() / 1000) - seconds }));
  assert.ok(!(await see()).includes("/new-one.php") && !asked.length, "just made, so nothing is read");
  age(3600);
  const html = await see();
  assert.ok(html.includes("/new-one.php") && html.includes("/many-119.php"));
  assert.equal(copy(env, link).bot.steps.length, later.length);
  for (const secret of ["janedoe", "new-led", "secretshop", "vault-"]) assert.ok(!html.includes(secret) && !env.LABYRINTH_KV.store.get(copyKey(link)).includes(secret), secret);
  const { length } = asked;
  await Promise.all([see(), see(), see()]);
  assert.equal(asked.length, length, "many visits cost no more than one");
  assert.ok(!html.includes("not change"));
});

test("a fault or an empty record leaves the last copy, and a link turned off stays off", async () => {
  for (const answer of [async () => new Response("", { status: 500 }), records([])]) {
    const env = envOf(DOCS);
    await press(env, { do: "share", days: "7" });
    const [link] = links(env);
    env.LABYRINTH_KV.store.set(copyKey(link), JSON.stringify({ ...copy(env, link), checked: 1 }));
    const res = await during(answer, () => visit(env, `/share/${link.key}`));
    assert.equal(res.status, 200);
    assert.ok((await res.text()).includes("/.env"));
    // Turned off while a visit was bringing it up to date.
    env.LABYRINTH_KV.store.set(copyKey(link), JSON.stringify({ ...copy(env, link), checked: 1 }));
    const kept = env.LABYRINTH_KV.store.get(copyKey(link));
    await press(env, { do: "unshare", key: link.key });
    assert.equal(env.LABYRINTH_KV.store.get(copyKey(link)), "null");
    env.LABYRINTH_KV.store.set(copyKey(link), kept);
    assert.equal((await visit(env, `/share/${link.key}`)).status, 404);
  }
});

test("a shared page is the bot's own page, to the letter, without what is the owner's", async () => {
  // From the address down to the note at the end.
  const body = (html) => /<div class="whois">.*<p class="note">/s.exec(html)[0];
  // What is the owner's, taken out of their own page by hand.
  const told = (html) =>
    html
      .replace(/<div class="ways">.*?<\/details>.*?<\/div>/s, "")
      .replace(/<form method="post" action="\/bot" class="look">.*?<\/form>/s, "")
      .replace(/<dt>Held longest by<\/dt><dd>.*?<\/dd>/, "")
      .replace(/<dt>How far it got<\/dt><dd>.*?<\/dd>/, "")
      .replace(/<dt>Focus<\/dt><dd>.*?<\/dd>/, "")
      .replace(/(run the same program): .*?<\/dd>/, "$1.</dd>")
      .replace('<th><button type="button">Labyrinth answered</button></th>', "")
      .replace("Tried to log in at a fake login", "Tried to log in where it has no account")
      .replace(/Used a marked password (it found here|that was shown to somebody else)/, "Used a stolen password")
      .replace(/<tbody>.*<\/tbody>/s, (rows) => rows.replace(/<tr>.*?<\/tr>/gs, (row) => {
        const cells = row.split("</td>");
        cells.splice(2, 1);
        if (/ecretshop|janedoe|planted-list|vault-|led-here|\/staff|wp-login/.test(row)) cells[1] = '<td class="wide"><span class="faint">Not shown here</span>';
        cells[3] = '<td class="wide">Stayed to the end';
        return cells.join("</td>");
      }));
  const same = (html) => html.replace(/Followed a written hint[^<]*|Read and understood text[^<]*/, "HINT").replace(/ data-as="[^"]*"/g, "").replace(", Fake company", "");
  for (const more of [{}, { ipsum: true }, { abuse: false, tor: false }, { shodan: false, drop: false }]) {
    const env = envOf({ ...DOCS, [KEYS.outside]: { ...DOCS[KEYS.outside], ...more } });
    await press(env, { do: "share", days: "7" });
    const own = body(await (await press(env)).text());
    const theirs = body(await (await visit(env, `/share/${links(env)[0].key}`)).text());
    assert.ok(!theirs.includes("fake company"));
    // What only a shared page says, once, right under the summary.
    const warned = '<p class="lead">This address did this, and whoever owns it may not know: the computer may be hacked, or shared by many. Paths that would give away a trap are not shown.</p>';
    assert.equal(theirs.split(warned).length, 2);
    assert.equal(same(theirs.replace(warned, "")), same(told(own)), JSON.stringify(more));
  }
});

test("nothing but what the page shows can be in a copy", () => {
  const odd = cleanCopy({ ip: "x", secret: 1, clients: [EVIL, 7], known: { name: "a", verdict: "constructor" }, what: { label: "a", what: "b", url: "javascript:alert(1)" }, steps: [{ t: 1, path: "/a", sent: "POST|mcp|tools/call read_file|call", kind: "mcp", token: "s" }, { hidden: true, path: "/b" }, null].filter(Boolean), panel: { rated: { level: "__proto__", score: 900, reasons: [{ from: "SANS", text: "x", strength: "weak" }] } } });
  assert.deepEqual([odd.ip, odd.secret, odd.known, odd.what, odd.panel.rated.level, odd.panel.rated.score, odd.panel.rated.reasons], ["", undefined, null, null, "unknown", 100, []]);
  assert.deepEqual(odd.steps, [{ t: 1, ms: 0, stayed: 0, path: "/a", sent: "" }, { t: 0, ms: 0, stayed: 0, hidden: true }]);
  for (const junk of [null, 7, "x", [], {}, { panel: 3, steps: {} }]) assert.ok(drawShared({ updated: 1, until: 2, bot: cleanCopy(junk) }).includes("Shared page"));
});

test("sharing is off until it is switched on, and off means nothing is shown", async () => {
  const fresh = envOf({ ...DOCS, [KEYS.outside]: { v: 1, shodan: true, abuse: true } });
  assert.ok(!(await (await press(fresh)).text()).includes("Make the link"));
  await press(fresh, { do: "share", days: "7" });
  assert.equal(links(fresh).length, 0, "nor can one be made behind its back");
  const env = envOf(DOCS);
  await press(env, { do: "share", days: "7" });
  const path = `/share/${links(env)[0].key}`;
  // Links from before there was a switch keep it on, whatever else is switched.
  env.LABYRINTH_KV.store.set(KEYS.outside, JSON.stringify({ v: 1, shodan: true, abuse: true }));
  assert.equal(await setSwitch(env, "shodan", false), "");
  assert.equal((await visit(env, path)).status, 200);
  assert.equal(await setSwitch(env, "share", false), "");
  assert.equal(await setSwitch(env, "shodan", true), "");
  const off = await visit(env, path);
  assert.deepEqual([off.status, await off.text()], [404, await (await visit(env, `/share/${"a".repeat(40)}`)).text()]);
  assert.ok(!(await (await press(env)).text()).includes('class="columns share"'));
  await setSwitch(env, "share", true);
  assert.equal((await visit(env, path)).status, 200);
  // A switch that cannot be read counts as off.
  const { get } = env.LABYRINTH_KV;
  env.LABYRINTH_KV.get = async (key, how) => { if (key === KEYS.outside) throw new Error("down"); return get(key, how); };
  assert.equal((await visit(env, path)).status, 404);
  assert.deepEqual([sharingOn(null, []), sharingOn(null, [1]), sharingOn({ share: false }, [1]), sharingOn({ share: true }, [])], [false, true, false, true]);
});

test("a scanner told by its test names is called the same on both pages, and made anew too", async () => {
  const env = envOf({ ...DOCS, [KEYS.gangs]: { v: 1, next: 1, at: T, gangs: [], tools: [], testers: { [IP]: "reconx" } } });
  assert.match(await (await press(env)).text(), /reconx/);
  assert.equal((await press(env, { do: "share", days: "7" })).status, 303);
  const [link] = links(env);
  const kept = () => JSON.parse(env.LABYRINTH_KV.store.get(copyKey(link)));
  assert.deepEqual(kept().bot.clients, ["reconx"]);
  const page = () => during(records(STEPS), async () => (await shared(new Request("https://lab.secretshop.test/share/x"), env, link.key)).text());
  assert.match(await page(), /reconx/);
  env.LABYRINTH_KV.store.set(copyKey(link), JSON.stringify({ ...kept(), checked: 1, bot: { ...kept().bot, clients: ["curl"] } }));
  assert.match(await page(), /reconx/);
});

test("a shared page says nothing of the experiments, and does not even read them", async () => {
  const { board, plan } = trialDocs(T, PLACES);
  const env = envOf({ ...DOCS, [KEYS.trials]: board, [KEYS.maze]: { v: 1, trials: plan } });
  assert.equal((await press(env, { do: "share", days: "7" })).status, 303);
  const [link] = links(env);
  const read = [];
  const { get } = env.LABYRINTH_KV;
  env.LABYRINTH_KV.get = async (key, how) => (read.push(key), get(key, how));
  const res = await visit(env, `/share/${link.key}`);
  assert.equal(res.status, 200);
  assert.doesNotMatch(await res.text(), /experiment|research group/i);
  assert.ok(read.length && !read.includes(KEYS.trials), read.join(", "));
  assert.doesNotMatch(JSON.stringify(copy(env, link)), /experiment|double16|page_tests/);
});
