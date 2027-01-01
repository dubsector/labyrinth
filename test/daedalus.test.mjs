// Daedalus mode: the wizard's six steps, what a made-up company's domain
// answers, and that every other host answers as it did.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { withLabyrinth, forget } from "../src/index.js";
import { KEYS, dashboardPages } from "../src/store.js";
import { applySite, normalizeSites } from "../src/sites-list.js";
import { companyKey, readCompany, answerFor } from "../src/daedalus.js";
import { KINDS, nameFault, makeStory, makePages, pageFaults, toldOf } from "../src/company-kit.js";
import { wizard } from "../src/wizard.js";
import { sites } from "../src/sites.js";
import { readStory, turnFor } from "../src/world.js";
import { putRight } from "../src/waits.js";
import { isBait } from "../src/trap.js";

const HOST = "example.org";
const SEED = "0123456789abcdef".repeat(4);
const memory = (start = {}) => {
  const kept = new Map(Object.entries(start).map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    kept,
    get: async (key, options) => {
      const v = kept.get(key);
      return v === undefined ? null : options && options.type === "json" ? JSON.parse(v) : v;
    },
    put: async (key, v) => void kept.set(key, v),
    delete: async (key) => void kept.delete(key),
  };
};
const doc = (kv, key) => JSON.parse(kv.kept.get(key) || "null");
const envOf = (kv, more = {}) => ({ LABYRINTH_KV: kv, LABYRINTH_SEED: SEED, LABYRINTH_COOKIE_SECRET: "c".repeat(40), LABYRINTH_ROLE: "dashboard", LABYRINTH_DASHBOARD_HOST: "lab.test", LABYRINTH_DELAY_MS: "20", LABYRINTH_MIN_DELAY_MS: "10", LABYRINTH_MAX_DELAY_MS: "40", ...more });

// A pretend internet: what DNS says, and which addresses answer.
async function online({ dns = {}, live = {}, down = false }, run) {
  const real = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input.url || input));
    if (url.hostname === "cloudflare-dns.com") {
      if (down) throw new Error("no answer");
      const [name, type] = [url.searchParams.get("name"), url.searchParams.get("type")];
      const number = { A: 1, AAAA: 28, MX: 15, TXT: 16 }[type];
      return Response.json({ Status: 0, Answer: (dns[`${name} ${type}`] || []).map((data) => ({ name, type: number, data })) });
    }
    const status = live[url.hostname];
    if (!status) throw new Error("nobody there");
    return new Response("x", { status });
  };
  try {
    return await run();
  } finally {
    globalThis.fetch = real;
  }
}
const BEFORE = {};
const NO_MAIL = { [`${HOST} MX`]: ["0 ."], [`${HOST} TXT`]: ['"v=spf1 -all"'], [`_dmarc.${HOST} TXT`]: ['"v=DMARC1; p=reject;"'] };
const PROXIED = { [`${HOST} A`]: ["192.0.2.1"], [`www.${HOST} AAAA`]: ["2001:db8::1"] };
const FORWARD = { [`${HOST} MX`]: ["13 route1.mx.cloudflare.net.", "86 route2.mx.cloudflare.net."], [`${HOST} TXT`]: ['"v=spf1 include:_spf.mx.cloudflare.net ~all"'], [`_dmarc.${HOST} TXT`]: ['"v=DMARC1; p=reject;"'] };

const session = { email: "owner@example.com", exp: 9e9 };
async function show(env, query = "", form = null, page = wizard, path = "/daedalus") {
  const url = new URL(`https://lab.test${path}${query}`);
  const ctx = { url, base: "", home: "/", pages: dashboardPages(""), session, token: "tok" };
  if (form) ctx.form = new URLSearchParams(form);
  const res = await page(new Request(url, { method: form ? "POST" : "GET" }), env, ctx);
  return { status: res.status, to: res.headers.get("location"), policy: res.headers.get("content-security-policy") || "", text: await res.text() };
}
const stepAt = (html) => /(\d) of 6 done/.exec(html)?.[1];
const shot = (name, html) => process.env.DAEDALUS_SHOTS && writeFileSync(`${process.env.DAEDALUS_SHOTS}/${name}.html`, html);
const failed = (r) => (/<p class="flash bad">([^<]*)/.exec(r.text) || [])[1] || "";

const handler = withLabyrinth({ fetch: async (request) => new Response(`the site of ${new URL(request.url).hostname}`, { status: new URL(request.url).pathname === "/" ? 200 : 404 }) });
async function visit(env, address, init = {}) {
  const waits = [];
  const res = await handler.fetch(new Request(address, { ...init, headers: { "cf-connecting-ip": "203.0.113.9", "user-agent": "x/1", ...(init.headers || {}) } }), env, { waitUntil: (p) => waits.push(p) });
  const text = await res.text();
  await Promise.all(waits);
  return { status: res.status, text, headers: res.headers };
}

// All six steps, with no mail or with mail passed on.
async function build(kv, { mail = "none", contact = "security@example.com", shots = false } = {}) {
  const env = envOf(kv);
  const press = async (fields, query = "") => {
    const r = await show(env, query, { host: HOST, ...fields });
    assert.equal(r.status, 303, `${JSON.stringify(fields)}: ${failed(r)}`);
    const next = await show(env, new URL(r.to, "https://lab.test").search);
    return next.text;
  };
  const keep = (n, html) => shots && shot(n, html);
  keep("step0", (await show(env)).text);
  await online({ dns: BEFORE }, async () => {
    let html = await press({ do: "start", name: "Example Co" });
    assert.equal(stepAt(html), "0");
    keep("step1", html);
    assert.match(failed(await show(env, "", { host: HOST, do: "domain" })), /Tick the box/);
    html = await press({ do: "domain", sure: "1" });
    assert.equal(stepAt(html), "1");
    html = await press({ name: "Example Co", kind: "support" }, "?do=kind");
    html = await press({ name: "Example Co", kind: "software" }, "?do=kind");
    keep("step2", html);
    assert.match(failed(await show(env, "", { host: HOST, do: "named", name: "Example Co" })), /Search the name/);
    assert.match(failed(await show(env, "", { host: HOST, do: "named", name: "Another Co", searched: "1" })), /another name/);
    html = await press({ do: "name", name: "Example Co" });
    html = await press({ do: "named", name: "Example Co", searched: "1" });
    assert.equal(stepAt(html), "2");
    const facts = (page) => [...page.matchAll(/<dt>(People|Products|Look)<\/dt><dd>([^<]*)/g)].map((m) => m[2]);
    const [people, products, look] = facts(html);
    const again = facts(await press({ do: "draw", what: "people" }));
    assert.ok(again[0] !== people && again[1] === products && again[2] === look, "only the people are new");
    html = await show(env, `?host=${HOST}`).then((r) => r.text);
    keep("step3", html);
    const preview = await show(env, `?host=${HOST}&page=/`);
    assert.ok(preview.text.includes("Example Co") && preview.text.includes(`/daedalus?host=${HOST}&amp;page=`) && !/href="\/(?!daedalus)/.test(preview.text));
    assert.match(preview.policy, /form-action 'none'/);
    keep("home", preview.text);
    html = await press({ do: "keep" });
    assert.equal(stepAt(html), "3");
    if (mail !== "forward") html = await press({ mail, contact: "" }, "?do=mail");
    keep(`step4-${mail}`, html);
    html = await press({ do: "contact", contact });
    assert.equal(stepAt(html), "4");
  });
  const other = mail === "forward" ? FORWARD : NO_MAIL;
  // With nothing there every line waits. With the records, all but the route.
  await online({ dns: BEFORE }, async () => assert.equal((await press({ do: "records" })).match(/>Waiting</g).length, 6));
  await online({ dns: { [`${HOST} AAAA`]: ["100::"], [`www.${HOST} AAAA`]: ["100::"] } }, async () => assert.equal((await press({ do: "records" })).match(/>Waiting</g).length, 6, "records that do not go through Cloudflare do not count"));
  const waiting = await online({ dns: { ...PROXIED, ...other } }, () => press({ do: "records", apex: "1798300000-" + "a".repeat(32), www: "x" }));
  assert.equal(waiting.match(/>Waiting</g).length, 1);
  keep(`step5-${mail}`, waiting);
  assert.match(failed(await show(env, "", { host: HOST, do: "live" })), /step 5/);
  // What the owner's browser does: asks the domain, and hands in the answers.
  const doors = JSON.parse(/data-doors="([^"]*)"/.exec(waiting)[1].replace(/&quot;/g, '"'));
  assert.equal(doors.length, 2);
  forget();
  const receipts = [];
  for (const door of doors) receipts.push(JSON.parse((await visit(env, door)).text).receipt);
  assert.equal((await visit(env, doors[0].replace(HOST, `www.${HOST}`))).status, 404, "a door opens on its own host only");
  assert.equal((await visit(env, doors[0].slice(0, -1) + "z")).status, 404);
  const swapped = await online({ dns: { ...PROXIED, ...other } }, () => press({ do: "records", apex: receipts[1], www: receipts[0] }));
  assert.equal(stepAt(swapped), "4", "a receipt counts for its own host only");
  const placed = await online({ dns: { ...PROXIED, ...other } }, () => press({ do: "records", apex: receipts[0], www: receipts[1] }));
  assert.equal(stepAt(placed), "5");
  keep("step6", placed);
  const live = await online({ dns: { ...PROXIED, ...other }, live: { [HOST]: 522 } }, () => press({ do: "live" }));
  assert.match(live, /It is on\./);
  keep("live", live);
  forget();
  return env;
}

test("six steps make a company, and only its own domain changes", async () => {
  const kv = memory({ [KEYS.sites]: { v: 1, sites: [{ host: "shop.test", name: "Shop", at: 1 }] } });
  const plain = [];
  const others = ["https://shop.test/", "https://shop.test/nothing", "https://unlisted.test/", "https://unlisted.test/nothing", `https://${HOST}/`, `https://sub.${HOST}/`];
  for (const address of others) plain.push(await visit(envOf(kv), address));
  assert.deepEqual(plain.map((r) => r.status), [200, 404, 200, 404, 200, 200]);

  const env = await build(kv, { shots: true });
  const list = normalizeSites(doc(kv, KEYS.sites));
  assert.deepEqual(list.sites.map((s) => [s.host, Boolean(s.minotaur), Boolean(s.daedalus)]), [["shop.test", false, false], [HOST, true, true]]);
  for (const [i, address] of others.entries()) {
    const now = await visit(env, address);
    if (i === 4) assert.ok(now.text.includes("Example Co") && !now.text.includes("the site of"));
    else assert.deepEqual([now.status, now.text, [...now.headers]], [plain[i].status, plain[i].text, [...plain[i].headers]], address);
  }

  const kept = readCompany(doc(kv, companyKey(HOST)), HOST);
  assert.ok(kept.pages.size >= 10 && kept.pages.size <= 12, "the full site, without the sign-in and the page for nothing found");
  // The pages are written in this installation's own way (markup.js), and say the same, but
  // for the numbers of the maze, which are its own (waits.js).
  const words = (html) => html.replace(/<style>[\s\S]*?<\/style>|<[^>]*>/g, " ").split(/\s+/).filter(Boolean).sort().join(" ");
  for (const host of [HOST, `www.${HOST}`]) {
    for (const [path, html] of kept.pages) {
      const got = await visit(env, `https://${host}${path}`);
      assert.deepEqual([got.status, words(got.text), got.headers.get("x-robots-tag")], [200, words(putRight(html, turnFor(SEED, HOST))), "noindex, nofollow"]);
      assert.notEqual(got.text, html);
      assert.match(got.headers.get("content-security-policy"), /form-action 'none'/);
    }
    const missing = await visit(env, `https://${host}/no-such-page`);
    assert.deepEqual([missing.status, words(missing.text)], [404, words(kept.missing)]);
    assert.match((await visit(env, `https://${host}/robots.txt`)).text, /Disallow: \/intranet\//);
    const note = (await visit(env, `https://${host}/.well-known/security.txt`)).text;
    assert.ok(note.includes("# Whatever is typed or sent here may be kept.\n"));
    assert.match(note, /security research project\. The company and everything on this site are fictitious/);
    assert.match(note, /^Contact: mailto:security@example\.com$/m);
    // The traps come in where there is no page, tell the same story, and say too
    // that they are not for search engines.
    const people = await visit(env, `https://${host}/intranet/people.html`);
    assert.equal(people.status, 200);
    assert.ok(people.text.includes("Example Co") && kept.story.people.every((p) => people.text.includes(p.name)));
    assert.match(people.headers.get("x-robots-tag"), /noindex/);
    assert.equal((await visit(env, `https://${host}/.env`)).status, 200);
  }
  assert.equal((await visit(env, `https://${HOST}/`, { method: "POST", body: "a=b" })).status, 404);
  assert.ok(!(await visit(env, "https://shop.test/.env")).text.includes("Example Co"));
  // Its other names: copies of the pages, or a part with no pages of its own.
  const at = (path, part) => answerFor(kept, new Request(`https://x.test${path}`), new URL(`https://x.test${path}`), part);
  assert.match(await at("/", "staging").text(), /<p><b>Staging\./);
  assert.deepEqual([at("/", "main").status, at("/", "docs").status, at("/", "").status, at("/.well-known/security.txt", "docs").status], [200, 404, 404, 200]);
  assert.equal(JSON.parse((await visit(env, `https://api.${HOST}/`)).text).name, "Example Co API");
  const nothing = await visit(env, `https://api.${HOST}/nothing-here`);
  assert.deepEqual([nothing.status, JSON.parse(nothing.text), nothing.headers.get("content-type")], [404, { error: "not found" }, "application/json; charset=utf-8"]);
  assert.match((await visit(env, `https://docs.${HOST}/nothing-here`)).headers.get("content-type"), /^text\/html/);
  assert.ok(!(await visit(env, `https://git.${HOST}/.env`)).text.includes("Example Co"));
  // One that was taken back is off, for the trap as well.
  const before = kv.kept.get(KEYS.sites);
  const taken = JSON.parse(before);
  taken.sites.find((s) => s.host === HOST).names = [{ name: "api", at: 1, gone: 2 }];
  kv.kept.set(KEYS.sites, JSON.stringify(taken));
  forget();
  for (const path of ["/", "/.env", "/swagger.json"]) assert.equal((await visit(env, `https://api.${HOST}${path}`)).status, 404, path);
  kv.kept.set(KEYS.sites, before);
  forget();
  // Its API is on from the start, and knows the numbers its own pages mention.
  assert.equal(JSON.parse((await visit(env, `https://${HOST}/swagger.json`)).text).info.title, "Example Co API");
  const mentioned = /\b([A-Z]{2,5})-(\d{5,6})\b/.exec([...kept.pages.values()].join(" ").replace(/INV[A-Z]?-\d+/g, ""));
  const key = /app-[0-9a-f]{20}/.exec((await visit({ ...env, LABYRINTH_KEY: "k".repeat(40) }, `https://${HOST}/.env`)).text)[0];
  const found = await visit({ ...env, LABYRINTH_KEY: "k".repeat(40) }, `https://${HOST}/api/v1/orders/${mentioned[2]}`, { headers: { "x-api-key": key } });
  assert.equal(JSON.parse(found.text).number, mentioned[0]);
  assert.ok((await visit(env, "https://shop.test/swagger.json")).text.startsWith("the site of"));

  // The Sites page shows it, and has no quick way to remove it.
  const page = await show(env, "?add=company", null, sites, "/sites");
  shot("sites", page.text);
  assert.match(page.text, /<a class="btn chip lit" href="[^"]*daedalus\?host=[^"]*" title="Daedalus mode is on\. Opens its six steps"/);
  assert.ok(!page.text.includes(">Manage<") && page.text.match(/>Daedalus<\/a>/g).length === 1, "a normal site has no such switch");
  // Minotaur mode asks first, and a press without the answer changes nothing.
  const pressed = await show(env, "", { host: "shop.test", do: "minotaur" }, sites, "/sites");
  assert.match(pressed.to, /\/sites\?sure=shop\.test#sure$/);
  assert.ok(!doc(kv, KEYS.sites).sites.some((s) => s.host === "shop.test" && s.minotaur));
  assert.match((await show(env, `?sure=${HOST}`, null, sites, "/sites")).text, /Turn Minotaur mode off for [^<]*\?<\/h2><p>The fake company goes off with it/);
  assert.match(page.text, /Live since/);
  assert.match(applySite(doc(kv, KEYS.sites), { do: "remove", host: HOST }).error, /fake company/);

  // Switched off, the domain has nothing at all, and the story waits.
  await show(env, "", { do: "off", host: HOST });
  forget();
  for (const path of ["/", "/.env", "/intranet/"]) {
    const off = await visit(env, `https://${HOST}${path}`);
    assert.deepEqual([off.status, off.text], [404, "Not found\n"], path);
  }
  shot("off", (await show(env, `?host=${HOST}`)).text);
  await show(env, "", { do: "on", host: HOST });
  forget();
  assert.equal((await visit(env, `https://${HOST}/`)).status, 200);
  // Minotaur mode is the same switch.
  await kv.put(KEYS.sites, JSON.stringify(applySite(doc(kv, KEYS.sites), { do: "calm", host: HOST }).doc));
  forget();
  assert.equal((await visit(env, `https://${HOST}/`)).status, 404);

  assert.match(failed(await show(env, "", { do: "remove", host: HOST, again: "example.com" })), /type example\.org/);
  assert.equal((await show(env, "", { do: "remove", host: HOST, again: HOST })).status, 303);
  assert.equal(kv.kept.has(companyKey(HOST)), false);
  assert.deepEqual(normalizeSites(doc(kv, KEYS.sites)).sites.map((s) => s.host), ["shop.test"]);
});

test("with mail passed on, the contact may be on the domain itself", async () => {
  const kv = memory();
  await build(kv, { mail: "forward", contact: `security@${HOST}`, shots: true });
  assert.equal(doc(kv, companyKey(HOST)).contact, `security@${HOST}`);

  const other = memory();
  const env = envOf(other);
  await online({}, async () => {
    await show(env, "", { do: "start", host: HOST, name: "Example Co" });
    await show(env, "", { do: "domain", host: HOST, sure: "1" });
    await show(env, "", { do: "name", host: HOST, name: "Example Co", kind: "devices" });
    await show(env, "", { do: "named", host: HOST, name: "Example Co", kind: "devices", searched: "1" });
    await show(env, "", { do: "keep", host: HOST });
    await show(env, "?do=mail", { mail: "none", host: HOST, contact: "" });
    assert.match(failed(await show(env, "", { do: "contact", host: HOST, contact: `security@${HOST}` })), /nothing sent to that address would arrive/);
    assert.match(failed(await show(env, "", { do: "contact", host: HOST, contact: "nobody" })), /e-mail address/);
  });
});

test("only an empty domain gets past the first step", async () => {
  const listed = { [KEYS.sites]: { v: 1, sites: [{ host: HOST, name: "", at: 1 }] } };
  for (const [what, world, start, said] of [
    ["one of the sites", {}, listed, /one of your sites/],
    ["a page there", { live: { [HOST]: 200 } }, {}, /A page answers/],
    ["a page that moves on", { live: { [`www.${HOST}`]: 302 } }, {}, /A page answers/],
    ["an address", { dns: { [`${HOST} A`]: ["192.0.2.9"] } }, {}, /leads somewhere already/],
    ["an address on www", { dns: { [`www.${HOST} A`]: ["192.0.2.9"] } }, {}, /www address leads/],
    ["mail", { dns: { [`${HOST} MX`]: ["10 mail.example.net."] } }, {}, /mail servers/],
    ["no answer from DNS", { down: true }, {}, /could not be looked up/],
  ]) {
    const env = envOf(memory(start));
    await online(world, async () => {
      await show(env, "", { do: "start", host: `www.${HOST}` });
      const html = (await show(env, `?host=${HOST}`)).text;
      assert.match(html, said, what);
      assert.doesNotMatch(html, />Next</, what);
      await show(env, "", { do: "domain", host: HOST, sure: "1" });
      assert.equal(stepAt((await show(env, `?host=${HOST}`)).text), "0", what);
    });
  }
  const env = envOf(memory());
  for (const [host, said] of [["lab.test", /dashboard lives there/], ["shop.example.org", /whole domain/], ["not a host", /look like a domain/]]) assert.match(failed(await show(env, "", { do: "start", host })), said);
  assert.match((await show(envOf(memory(), { LABYRINTH_SEED: "" }))).text, /LABYRINTH_SEED/);
  // A saved draft that is damaged is no draft, and nothing comes of it.
  const odd = envOf(memory({ [KEYS.companies]: { v: 1, companies: { [HOST]: { empty: "yes", name: "<b>Bank", kind: "x", named: true, kept: 1, records: ["route", "x"], checks: 3 } } } }));
  const html = (await show(odd, `?host=${HOST}`)).text;
  assert.ok(stepAt(html) === "0" && !html.includes("<b>Bank"));
});

test("a company that cannot be read answers nothing, and never asks for a site", async () => {
  const on = { v: 1, sites: [{ host: HOST, name: "", at: 1, minotaur: true, daedalus: 5 }] };
  const story = makeStory(SEED, HOST, { name: "Example Co", kind: "software" });
  const good = { v: 1, host: HOST, story: toldOf(story), contact: "security@example.com", ...makePages(story) };
  assert.ok(readCompany(good, HOST));
  for (const bad of [null, {}, { ...good, host: "example.net" }, { ...good, pages: {} }, { ...good, pages: { "/": "<script>" } }, { ...good, contact: "" }, { ...good, story: { name: "x" } }, { ...good, v: 2 }]) {
    assert.equal(readCompany(bad, HOST), null);
    forget();
    const env = envOf(memory({ [KEYS.sites]: on, ...(bad ? { [companyKey(HOST)]: bad } : {}) }));
    for (const path of ["/", "/.env"]) assert.deepEqual([(await visit(env, `https://${HOST}${path}`)).text], ["Not found\n"]);
  }
  // A list of sites that cannot be read makes no host a company's.
  forget();
  const env = envOf({ get: async () => { throw new Error("KV is down"); } });
  assert.equal((await visit(env, "https://shop.test/")).text, "the site of shop.test");
  // A site's own Worker never serves one.
  forget();
  assert.equal((await visit(envOf(memory({ [KEYS.sites]: on, [companyKey(HOST)]: good }), { LABYRINTH_ROLE: "" }), `https://${HOST}/`)).text, `the site of ${HOST}`);
  forget();
});

test("the old blog of a company is asked at the front page, and the website keeps the rest", async () => {
  const sites = { v: 1, sites: [{ host: HOST, name: "", at: 1, minotaur: true, api: true, daedalus: 5 }] };
  const story = makeStory(SEED, HOST, { name: "Example Co", kind: "software" });
  for (const role of ["dashboard", "node"]) for (const on of [["blog"], []]) {
    forget();
    const doc = { v: 1, host: HOST, story: { ...toldOf(story), on }, contact: "security@example.com", ...makePages(story) };
    const env = envOf(memory({ [KEYS.sites]: sites, [companyKey(HOST)]: doc }), { LABYRINTH_ROLE: role, LABYRINTH_KEY: "k".repeat(40) });
    const home = (await visit(env, `https://${HOST}/`)).text;
    assert.match(home, /^<!DOCTYPE html>/);
    assert.equal((await visit(env, `https://${HOST}/?utm_source=x`)).text, home);
    const writer = await visit(env, `https://${HOST}/?author=1`);
    if (on.length) assert.notEqual(writer.text, home);
    else assert.equal(writer.text, home);
    assert.equal(writer.status, on.length ? 301 : 200);
  }
  forget();
});

test("what is made is different for every seed, and asks nothing of a visitor", () => {
  const homes = new Set();
  for (let i = 0; i < 60; i++) {
    for (const { id } of KINDS) {
      const story = makeStory(`seed ${i} ${"x".repeat(32)}`, HOST, { name: "Example Co", kind: id });
      const { pages, missing, robots } = makePages(story);
      assert.deepEqual([...Object.values(pages), missing].flatMap(pageFaults), []);
      assert.equal(Object.keys(pages).length, 6);
      assert.ok(readStory(toldOf(story)));
      for (const path of Object.keys(pages)) assert.ok(path === "/" || !isBait(path), path);
      for (const [, path] of robots.matchAll(/Disallow: (.*)/g)) assert.ok(path === "/intranet/" || path === "/login" || isBait(path), path);
      homes.add(pages["/"]);
    }
  }
  assert.equal(homes.size, 180);
  const page = (inside) => `<!DOCTYPE html><html><head><meta name="robots" content="noindex, nofollow"></head><body>${inside}</body></html>`;
  assert.deepEqual(pageFaults(page("<p>Fine</p>")), []);
  for (const bad of ["<form>", '<input name="a">', "<script>1</script>", '<p onclick="a()">x</p>', '<a href="https://example.com/">x</a>', "someone@example.com", "Call 555 010 0199", "12 Main Street", "$20", "Sign up today", '<img src="/a.png">']) assert.ok(pageFaults(page(bad)).length, bad);
  assert.ok(pageFaults("<!DOCTYPE html><p>Fine</p>").length, "it must keep search engines away");
});

test("a real company's name is refused, and one close to it", () => {
  for (const name of ["Microsoft", "Microsft", "Gogle Tools", "Adobe Systems", "Pay Pal", "First Bank", "City Clinic", "Ltd", "A", "<b>", "Quill & Co", "", "x".repeat(41)]) assert.notEqual(nameFault(name), "", name);
  for (const name of ["Example Co", "Harbor Pine", "Brightfold", "Slate Yard Systems"]) assert.equal(nameFault(name), "", name);
});
