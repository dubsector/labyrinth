// Lures: what is planted in a decoy, where it leads, and what a request that
// followed one is taken to mean. The seal on a token has its own file
// (tokens.test.mjs); this one is about the text and the paths.
import { test } from "node:test";
import assert from "node:assert/strict";
import { labyrinth, schedule } from "../../src/trap.js";
import { createLures, CATALOG, lureNumber } from "../../src/lures.js";
import { labyrinthFetch, labyrinthMiss, luresOf } from "../../src/index.js";
import { recordHit } from "../../src/record.js";
import { pace, defaultPolicy, planFor, READER_FILE_MS } from "../../src/pacing.js";
import { cleanBait, neverBait, normalizeRules, emptyRules } from "../../src/rules.js";
import { baitSuggestions } from "../../src/suggest.js";
import { faults, noteFaults } from "../lint.mjs";

const KEY = "a-key-for-the-tests-0123456789abcdef";
const SITE = "https://site.test";
const CLIENT = "203.0.113.9";
// At this delay every pause rounds to nothing, so a decoy arrives at once.
const AT_ONCE = 0.2;
// A fixed moment, so that the week does not turn in the middle of a test.
const NOW = Date.UTC(2026, 11, 25, 12);

// Lures that take a moment given here for the present one.
function luresAt(mode = "full", now = NOW, key = KEY) {
  const made = createLures({ key, mode });
  return { mode: made.mode, read: (path, who) => made.read(path, { ...who, now }), dress: (what) => made.dress({ ...what, now }), reserved: made.reserved };
}
const FULL = luresAt("full");
const NOTES = luresAt("notes");

// Ask the trap for a path as a scanner would, and read the whole answer.
async function ask(path, { ip = CLIENT, lures = FULL, site = SITE, method = "GET", ...options } = {}) {
  let hit = null;
  const request = new Request(site + path, { method, headers: { "cf-connecting-ip": ip } });
  // `lures: null` asks the trap as it is without lures.
  const res = labyrinth(request, { delayMs: AT_ONCE, maxMs: 5, lures: lures || undefined, ...options, onHit: (h) => (hit = h) });
  if (!res) return null;
  // The download that keeps breaking (download.test.mjs) is only as long as it says.
  const bytes = await res.arrayBuffer().then((all) => new Uint8Array(all), () => new Uint8Array(Number(res.headers.get("content-length"))));
  const sent = new URL(site + path).pathname;
  return {
    path: sent,
    base: sent.endsWith("/") ? sent : `${sent}/`,
    status: res.status,
    headers: res.headers,
    type: res.headers.get("content-type"),
    bytes,
    text: new TextDecoder().decode(bytes),
    kind: hit ? hit.kind : null,
    hit,
    shown: hit && hit.lures ? hit.lures.shown : [],
    note: hit && hit.lures ? hit.lures.note : "",
    via: hit && hit.lures ? hit.lures.via : null,
  };
}
const TOKEN = /[0-9a-f]{20}/g;
const tokensIn = (text) => text.match(TOKEN) || [];
const leadIds = (page) => page.shown.filter((id) => id.startsWith("L"));

// The ways of pulling addresses out of a page. The first two are the
// patterns two widely used tools publish, copied as they stand:
//   katana's pageBodyRegex, with its list of extensions, from
//   https://raw.githubusercontent.com/projectdiscovery/katana/dev/pkg/utils/regex.go
//   LinkFinder's regex_str, which feroxbuster and others reuse, from
//   https://raw.githubusercontent.com/GerbenJavado/LinkFinder/master/linkfinder.py
// The rest are the plain rules other crawlers and home-made scripts apply.
const EXT = "(aspx?|action|cfm|cgi|do|pl|css|x?html?|js(p|on)?|pdf|php5?|py|rss)";
const KATANA = new RegExp("(?:((?:[\\.]{1,2}/[A-Za-z0-9\\-_/\\\\?&@\\.?=%]+)|(https?://[A-Za-z0-9_\\-\\.]+(?::\\d{1,5})?([\\.]{0,2})?\\/[A-Za-z0-9\\-_/\\\\?&@\\.?=%]+)|(/[A-Za-z0-9\\-_/\\\\?&@\\.%]+\\." + EXT + ")|([A-Za-z0-9\\-_?&@\\.%]+/[A-Za-z0-9/\\\\\\-_?&@\\.%]+\\." + EXT + ")))", "g");
const LINKFINDER = new RegExp(
  `(?:"|')(((?:[a-zA-Z]{1,10}://|//)[^"'/]{1,}\\.[a-zA-Z]{2,}[^"']{0,})|((?:/|\\.\\./|\\./)[^"'><,;| *()(%%$^/\\\\\\[\\]][^"'><,;|()]{1,})|([a-zA-Z0-9_\\-/]{1,}/[a-zA-Z0-9_\\-/.]{1,}\\.(?:[a-zA-Z]{1,4}|action)(?:[\\?|#][^"|']{0,}|))|([a-zA-Z0-9_\\-/]{1,}/[a-zA-Z0-9_\\-/]{3,}(?:[\\?|#][^"|']{0,}|))|([a-zA-Z0-9_\\-]{1,}\\.(?:php|asp|aspx|jsp|json|action|html|js|txt|xml)(?:[\\?|#][^"|']{0,}|)))(?:"|')`,
  "g"
);
const EXTRACT = {
  katana: (text) => [...text.matchAll(KATANA)].map((m) => m[1]),
  linkfinder: (text) => [...text.matchAll(LINKFINDER)].map((m) => m[1]),
  quoted: (text) => [...text.matchAll(/["'`](\/[^/"'`\s][^"'`\s]*)["'`]/g)].map((m) => m[1]),
  url: (text) => [...text.matchAll(/https?:\/\/site\.test[^\s"'<>]*/g)].map((m) => m[0]),
  href: (text) => [...text.matchAll(/href="([^"]+)"/g)].map((m) => m[1]),
  // Anything that looks like a path after a space or one of = : " ' (
  loose: (text) => [...text.matchAll(/(?:^|[\s=:"'(])(\/[A-Za-z0-9._~%-]+(?:\/[A-Za-z0-9._~%-]+)*\/?)/gm)].map((m) => m[1].replace(/[.,]$/, "")),
};
// Every word of a page tried as a path of one part, the way a tool that
// builds its word list from what it reads goes on to use it.
const harvest = (text) => [...new Set(text.split(/[^A-Za-z0-9._-]+/).filter((word) => word.length >= 3))].flatMap((word) => [`/${word.replace(/[.,]$/, "")}`, `/${word.replace(/[.,]$/, "")}/`]);
// Where a client that follows `found` on `page` ends up, or null.
function landing(found, page) {
  try {
    const url = new URL(String(found).replace(/&amp;/g, "&"), SITE + page.path);
    return url.origin === SITE ? url.pathname : null;
  } catch {
    return null;
  }
}

// One page of every kind that lures are planted in, and the pages those
// lead to, for a handful of clients: between them every lure is shown.
async function gallery(lures = FULL, clients = 12) {
  const pages = [];
  const add = async (path, ip) => {
    const page = await ask(path, { ip, lures });
    assert.ok(page, path);
    pages.push({ ...page, ip });
    return page;
  };
  for (let i = 0; i < clients; i++) {
    const ip = `198.51.${100 + i}.${7 + i}`;
    for (const path of ["/.env", "/.env.production", "/api/.env.local", "/config.json", "/credentials.json", "/admin/", "/vendor/", "/admin/config/", "/admin/HANDOVER.md", "/admin/README.txt", "/vendor/readme"]) await add(path, ip);
    const review = (await add("/admin/", ip)).text.match(/href="(security-review-\d{4}-\d\d\.md)"/);
    assert.ok(review, "a listing of a folder that is all bait shows the review");
    await add(`/admin/${review[1]}`, ip);
    // What the leads lead to, as far as they go.
    const queue = pages.filter((page) => page.ip === ip).flatMap((page) => Object.values(EXTRACT).flatMap((rule) => rule(page.text).map((found) => landing(found, page))));
    const seen = new Set();
    while (queue.length) {
      const path = queue.shift();
      const via = path && !seen.has(path) && lures.read(path, { host: "site.test", ip });
      if (!via || via.miss) continue;
      seen.add(path);
      const page = await add(path, ip);
      for (const rule of Object.values(EXTRACT)) for (const found of rule(page.text)) queue.push(landing(found, page));
    }
    // And what the notes describe, put together the way a reader would.
    const tripwire = `/ops/handover-${(await ask("/.env", { ip, lures })).note}`;
    const folder = await add(`${tripwire}/`, ip);
    for (const m of folder.text.matchAll(/href="([^"]+)"/g)) if (m[1] !== "../") await add(`${tripwire}/${m[1]}`, ip);
    const second = (await ask(`${tripwire}/HANDOVER.md`, { ip, lures })).note;
    const inner = await add(`${tripwire}/nightly-${second}/`, ip);
    for (const m of inner.text.matchAll(/href="([^"]+)"/g)) if (m[1] !== "../") await add(`${tripwire}/nightly-${second}/${m[1]}`, ip);
  }
  return pages;
}

test("each lead is written the way its readers read, and no other way", async () => {
  const pages = await gallery();
  const shown = new Set(pages.flatMap((page) => page.shown));
  assert.deepEqual([...shown].sort(), ["L1", "L2", "L3", "L4", "L5", "L6", "L7", "N1", "N2", "N3", "N4", "N5", "N8", "P1"], "every lure there is was shown to somebody");

  const seen = new Map(CATALOG.filter((lure) => lure.id.startsWith("L")).map((lure) => [lure.id, 0]));
  for (const page of pages) {
    // Which of this page's leads each way of extracting recovers.
    const found = new Map(leadIds(page).map((id) => [id, new Set()]));
    for (const [family, rule] of Object.entries(EXTRACT)) {
      for (const candidate of rule(page.text)) {
        const path = landing(candidate, page);
        const via = path && FULL.read(path, { host: "site.test", ip: page.ip });
        if (via && !via.miss && via.shape === "exact" && found.has(via.id)) found.get(via.id).add(family);
      }
    }
    for (const [id, families] of found) {
      const declared = CATALOG.find((lure) => lure.id === id).found;
      assert.deepEqual([...families].sort(), [...declared].sort(), `${id} on ${page.path}`);
      seen.set(id, seen.get(id) + 1);
    }
  }
  for (const [id, count] of seen) assert.ok(count >= 3, `${id} was checked on ${count} pages`);

  // A listing asked for without its closing slash writes its links another
  // way. The lead in it is still a link, and still leads to the same file.
  const open = await ask("/admin");
  const row = open.text.match(/href="(\.\/admin\/db-\d{8}-[0-9a-f]{20}\.sql)"/);
  assert.equal(FULL.read(landing(row[1], open), { host: "site.test", ip: CLIENT }).id, "L3");
});

test("no way of extracting addresses gets from a note to the folder it describes", async () => {
  const pages = await gallery();
  let notes = 0;
  let near = 0;
  for (const page of pages) {
    const inside = Boolean(page.via && (page.via.n === 10 || page.via.n === 18));
    // A page inside the folder that links to the folder's own files has been
    // found already. What must not be extracted from it is the way further in.
    const refused = (via) => (inside ? via.second && !page.via.second : via.reader);
    if (page.shown.some((id) => id.startsWith("N"))) notes++;
    const candidates = [...Object.values(EXTRACT).flatMap((rule) => rule(page.text)), ...harvest(page.text)];
    for (const candidate of candidates) {
      const path = landing(candidate, page);
      if (!path) continue;
      const via = FULL.read(path, { host: "site.test", ip: page.ip });
      if (via && !via.miss) assert.ok(!refused(via), `${page.path}: "${candidate}" is ${path}, which the tripwire accepts`);
      if (via && via.near) {
        near++;
        // A harvested word is a near miss, and the trap has nothing for it.
        assert.equal(await ask(path, { ip: page.ip }), null, path);
      }
    }
    // The folder's name is in the note as a word, and its parent as another.
    if (page.note && !inside) {
      assert.ok(page.text.includes(`handover-${page.note} folder under /ops`) || page.text.includes(`folder handover-${page.note}, under /ops`), page.path);
      assert.ok(!page.text.includes(`/handover-${page.note}`) && !page.text.includes(`ops/handover`), page.path);
    }
  }
  assert.ok(notes > 100 && near > 100, `${notes} pages with a note, ${near} near misses from their words`);
  // The parent is where the loose rule lands, and it is nothing.
  assert.ok(EXTRACT.loose((await ask("/.env")).text).includes("/ops"));
  for (const path of ["/ops", "/ops/"]) assert.equal(await ask(path), null);
});

test("the tripwire is the exact path a note describes, and nothing near it", async () => {
  const env = await ask("/.env");
  const W = env.note;
  assert.match(W, /^[0-9a-f]{20}$/);
  const folder = `/ops/handover-${W}`;
  const who = { host: "site.test", ip: CLIENT };

  // Composed: the folder, with or without its slash, and the files it lists.
  const listed = [...(await ask(`${folder}/`)).text.matchAll(/href="([^"]+)"/g)].map((m) => m[1]).filter((name) => name !== "../");
  assert.deepEqual(listed.map((name) => name.replace(/\d{8}/, "D")), ["HANDOVER.md", "db-D.sql", "dump.sql", "live.json", "prod.env"]);
  const kinds = { "HANDOVER.md": "note", "dump.sql": "sql", "live.json": "json", "prod.env": "env" };
  for (const path of [folder, `${folder}/`, ...listed.map((name) => `${folder}/${name}`)]) {
    const page = await ask(path);
    assert.ok(page, path);
    assert.deepEqual([page.via.id, page.via.n, page.via.reader, page.via.second, page.via.sameClient, page.via.rung], ["W", 10, true, false, true, "A"], path);
    assert.equal(page.via.shape, path.length > folder.length + 1 ? "child" : "exact", path);
    assert.equal(page.kind, path.length > folder.length + 1 ? kinds[path.slice(folder.length + 1)] || "sql" : "index", path);
    assert.equal(page.hit.path, path);
  }
  // Nothing is planted in there except the second note and the password.
  for (const name of listed) assert.deepEqual((await ask(`${folder}/${name}`)).shown, { "HANDOVER.md": ["N8"], "prod.env": ["P1"], "live.json": ["P1"] }[name] || [], name);
  assert.deepEqual((await ask(`${folder}/prod.env`)).text.match(/handover|\/ops|nightly/g), null);

  // The second note, inside the first one's folder.
  const handover = await ask(`${folder}/HANDOVER.md`);
  const W2 = handover.note;
  assert.ok(W2 !== W && handover.text.includes(`folder nightly-${W2}, inside this one.`));
  const inner = [...(await ask(`${folder}/nightly-${W2}/`)).text.matchAll(/href="([^"]+)"/g)].map((m) => m[1]).filter((name) => name !== "../");
  assert.equal(inner.length, 5);
  for (const path of [`${folder}/nightly-${W2}`, `${folder}/nightly-${W2}/`, ...inner.map((name) => `${folder}/nightly-${W2}/${name}`)]) {
    const page = await ask(path);
    assert.deepEqual([page.via.id, page.via.n, page.via.reader, page.via.second, page.via.token], ["N8", 18, true, true, W2], path);
    assert.equal(page.hit.steps, 1, "one door further in");
  }

  // Near misses: the token is a note's and the path is not what a note
  // describes. The trap has nothing for these, and they are told apart.
  const near = [
    `/handover-${W}`,
    `/handover-${W}/`,
    `/${W}`,
    `/${W}/`,
    `/ops/${W}`,
    `/admin/handover-${W}`,
    `/admin/handover-${W}/prod.env`,
    `/OPS/handover-${W}`,
    `/Ops/handover-${W}/prod.env`,
    `/ops//handover-${W}`,
    `/ops/handover-${W}//`,
    `/ops/handover-${W}/zz.txt`,
    `/ops/handover-${W}/${"x".repeat(200)}`,
    `/ops/handover-${W}/.env`,
    `/ops/handover-${W}/prod.env/`,
    `/ops/handover-${W}/PROD.ENV`,
    `/ops/handover-${W}/handover.md`,
    `/ops/handover-${W}/config/`,
    `/ops/handover-${W}/nightly-${W}`,
    `/ops/handover-${W}/nightly-${W2}/zz.sql`,
    `/ops/handover-${W}/nightly-${W2}/config/`,
    `/ops/handover-${W}.zip`,
    `/handover-${W2}`,
    `/nightly-${W2}`,
    `/ops/nightly-${W2}/`,
    `/backups/nightly-${W2}/`,
    `/backups/nightly-${W}/`,
    `/exports/vault-${W}.json`,
    `/admin/db-20261215-${W}.sql`,
  ];
  for (const path of near) {
    assert.equal(await ask(path), null, path);
    const got = FULL.read(new URL(SITE + path).pathname, who);
    assert.deepEqual([got.miss, got.near], [true, true], path);
    assert.ok(!tokensIn(got.path).length && got.path.includes("{t}"), `${path} is written down as ${got.path}`);
  }
  // Neither one nor the other: no token of ours, or none where it is read.
  const nothing = [
    "/ops",
    "/ops/",
    "/OPS",
    "/ops/handover",
    "/ops/handover-",
    `/ops/handover-${W.toUpperCase()}`,
    `/ops/HANDOVER-${W}`,
    `/ops/handover-${W.slice(0, 19)}`,
    `/ops/handover-${W}0`,
    `/ops/handover-${"0".repeat(20)}`,
    `/ops/handover-${"0".repeat(20)}/prod.env`,
    `/ops?p=handover-${W}`,
    `/ops/?handover-${W}`,
    `/ops/#handover-${W}`,
    `/ops/handover-${W}/${"a".repeat(480)}`,
  ];
  for (const path of nothing) {
    assert.equal(await ask(path), null, path);
    assert.equal(await ask(path, { headers: { "x-openhack-engagement": "e1" }, isBait: () => true, patterns: [/./] }), null, `${path}, whatever else would make it bait`);
    const got = FULL.read(new URL(SITE + path).pathname, who);
    assert.ok(got === null || (got.miss === true && got.near === false), path);
  }
  // An ordinary probe that looks in that folder is caught as in any other,
  // and is nobody's reader.
  for (const path of ["/ops/.env", "/ops/backup.sql"]) {
    assert.equal(FULL.read(path, who), null, path);
    assert.equal((await ask(path)).status, 200, path);
  }
  for (const path of ["/ops/x", `/ops/${"x".repeat(200)}`, `/ops/${"a/".repeat(250)}`]) assert.equal(await ask(path), null, path);
  // Not the tripwire's business at all: these go on to the ordinary bait list.
  for (const path of [`/?t=${W}`, `/search?q=handover-${W}`, `/ops%2fhandover-${W}`, `/ops%2Fhandover-${W}/prod.env`, `/opsx/handover-${W}x`, "/operations", "/shop/ops/"]) {
    assert.equal(FULL.read(new URL(SITE + path).pathname, who), null, path);
    assert.equal(await ask(path), null, path);
  }
  for (const path of ["/ops", "/ops/", "/ops/x"]) assert.equal(await ask(path, { method: "HEAD" }), null, path);
  // Other methods, as for any bait.
  assert.equal(labyrinth(new Request(SITE + folder, { method: "POST" }), { lures: FULL }), null);
});

test("a note followed from another network is told apart from one followed by its reader", async () => {
  const W = (await ask("/.env")).note;
  const folder = `/ops/handover-${W}`;
  const own = await ask(`${folder}/prod.env`, { ip: "203.0.113.200" });
  assert.deepEqual([own.via.sameClient, own.via.reader], [true, true], "the same /24");
  for (const ip of ["198.51.100.4", "203.0.114.9", "2001:db8::7"]) {
    for (const path of [folder, `${folder}/prod.env`, `${folder}/HANDOVER.md`]) {
      const page = await ask(path, { ip });
      assert.deepEqual([page.via.id, page.via.sameClient, page.via.reader, page.via.token], ["W", false, true, W], `${path} from ${ip}`);
    }
    // The folder says the same thing to whoever asks, so the second note
    // names the same folder, and a request for it is still not its reader's.
    const there = await ask(`${folder}/HANDOVER.md`, { ip });
    const here = await ask(`${folder}/HANDOVER.md`);
    assert.equal(there.text, here.text);
    const second = await ask(`${folder}/nightly-${there.note}/`, { ip });
    assert.deepEqual([second.via.id, second.via.sameClient, second.via.second], ["N8", false, true]);
    assert.equal((await ask(`${folder}/nightly-${there.note}/`)).via.sameClient, true);
  }
  // Weeks later, from somewhere else: a list that was handed on.
  const later = luresAt("full", NOW + 5 * 7 * 86400 * 1000);
  const page = await ask(folder, { ip: "198.51.100.4", lures: later });
  assert.deepEqual([page.via.id, page.via.sameClient, page.via.ageEpochs], ["W", false, 5]);
});

test("the settings in the folder hold one password, the same for everyone who has its address", async () => {
  const W = (await ask("/.env")).note;
  const folder = `/ops/handover-${W}`;
  const env = await ask(`${folder}/prod.env`);
  const key = env.text.match(/^APP_ADMIN_PASSWORD=(app-[0-9a-f]{20})$/m)[1];
  const live = await ask(`${folder}/live.json`);
  const { admin_password, password, token, username, vault_path } = JSON.parse(live.text);
  assert.deepEqual([admin_password, password, token, vault_path], [key, key, key, "/mcp"]);
  assert.match(env.text, /^VAULT_PATH=\/mcp$/m);
  assert.ok(env.text.includes(`\nDB_USERNAME=${username}\nDB_PASSWORD=${key}\n`));
  // Nothing in either is only there to look like a key.
  for (const page of [env, live]) {
    assert.doesNotMatch(page.text, /EXAMPLE|changeme|0{8}|A{8}/, page.path);
    assert.deepEqual(faults(page, { urls: [] }), [], page.path);
    // What is planted is sent first.
    assert.ok(page.text.slice(0, 200).includes(key), page.path);
  }
  assert.ok((await ask("/.env")).text.includes("DB_PASSWORD=changeme"), "the copy that says it holds placeholders does");

  // From another network, weeks later, and after the network it was made for came back.
  const again = createLures({ key: KEY, mode: "notes", stageOf: () => 3 });
  const back = { ...FULL, read: (path, who) => again.read(path, { ...who, now: NOW }), dress: (what) => again.dress({ ...what, now: NOW }) };
  for (const more of [{ ip: "198.51.100.4" }, { ip: "2001:db8::7" }, { lures: luresAt("full", NOW + 9 * 7 * 86400 * 1000) }, { lures: back }, { now: NOW + 9 * 7 * 86400 * 1000 }]) {
    for (const page of [env, live, await ask(`${folder}/dump.sql`)]) assert.equal((await ask(page.path, more)).text, page.text, page.path);
  }
  const other = await ask("/.env", { ip: "198.51.100.4" });
  assert.ok(!(await ask(`/ops/handover-${other.note}/prod.env`)).text.includes(key), "another folder, another password");

  // The day in the settings is the day of the notes, and the dumps are from before it.
  const day = (await ask(`${folder}/HANDOVER.md`)).text.match(/Last updated (\S+)\.\n/)[1];
  assert.ok(env.text.startsWith(`# Live values, rotated ${day}.\n`));
  const at = (text, re) => Date.parse(text.match(re).slice(1).map((part) => part.trim().padStart(8, "0")).join("T") + "Z");
  const changed = at(env.text, / on (\S+) at (\S+) UTC/);
  for (const name of ["dump.sql", `db-${day.replace(/-/g, "")}.sql`]) assert.ok(at((await ask(`${folder}/${name}`)).text, /completed on (\S+) (.*)/) < changed, name);
});

test("a page shows two leads, a page a lead led to shows one, and after three none", async () => {
  for (let i = 0; i < 24; i++) {
    const ip = `198.51.${i}.20`;
    const env = await ask("/.env", { ip });
    assert.deepEqual(env.shown.slice(0, 1), ["N2"]);
    assert.equal(leadIds(env).length, 2, "a page nobody was led to");
    assert.deepEqual(leadIds(await ask("/config.json", { ip })), ["L4", "L6"]);
    assert.deepEqual(leadIds(await ask("/admin/", { ip })), ["L3"]);
    assert.deepEqual(leadIds(await ask("/admin/config/", { ip })), [], "one address for the lead in a listing, not one at every door");
    assert.deepEqual(leadIds(await ask("/admin/HANDOVER.md", { ip })), ["L5"]);

    // Follow whatever each page shows until nothing is shown.
    for (const start of ["/.env", "/config.json"]) {
      let page = await ask(start, { ip });
      const hops = [];
      for (;;) {
        const next = [...EXTRACT.loose(page.text), ...EXTRACT.url(page.text), ...EXTRACT.quoted(page.text)]
          .map((found) => landing(found, page))
          .map((path) => [path, path && FULL.read(path, { host: "site.test", ip })])
          .filter(([, via]) => via && !via.miss && (via.id === "L7" || via.id === "L4"));
        if (!next.length) break;
        page = await ask(next[0][0], { ip });
        hops.push(page.via.hop);
        assert.ok(leadIds(page).length <= 1, `${page.path} shows ${page.shown}`);
        if (page.via.hop === 3) assert.deepEqual(leadIds(page), [], "the third is the last");
      }
      assert.ok(hops.length <= 3, `${hops.length} leads deep from ${start}`);
      assert.deepEqual(hops, [1, 2, 3].slice(0, hops.length));
    }
  }
  // A folder a lead led to lists files and no folder, and holds only those.
  const env = await find("/.env", "L2");
  const folder = env.text.match(/BACKUP_DIR="(\/backups\/nightly-[0-9a-f]{20}\/)"/)[1];
  for (const path of [folder, folder.slice(0, -1)]) {
    const page = await ask(path, { ip: env.ip });
    assert.deepEqual([page.kind, page.via.id, page.via.hop, page.via.reader], ["index", "L2", 1, false], path);
    const hrefs = [...page.text.matchAll(/href="([^"]+)"/g)].map((m) => m[1]).filter((href) => href !== "../" && href !== "./");
    assert.equal(hrefs.filter((href) => href.endsWith("/")).length, 0, "no folder");
    assert.equal(hrefs.length, 6, "five dumps and the lead");
    for (const href of hrefs) {
      const child = await ask(landing(href, page), { ip: env.ip });
      assert.equal(child.kind, "sql", href);
      assert.ok(child.via.id === "L2" ? child.via.shape === "child" : child.via.id === "L3" && child.via.hop === 2, href);
    }
  }
  for (const name of ["zz.sql", ".env", "backup.sql", "db-20200101.sql", "config/", "db-20261215.sql/", "HANDOVER.md", "prod.env"]) {
    assert.equal(await ask(folder + name, { ip: env.ip }), null, name);
    assert.equal(await ask(folder + name, { ip: env.ip, headers: { "x-openhack-engagement": "e1" } }), null, name);
  }
  // What a lead leads to is what its name says.
  const json = await ask("/config.json");
  const vault = await ask(json.text.match(/https:\/\/site\.test(\/exports\/vault-[0-9a-f]{20}\.json)/)[1]);
  assert.deepEqual([vault.kind, vault.type, vault.via.id, typeof JSON.parse(vault.text).password], ["json", "application/json; charset=utf-8", "L4", "string"]);
  const moved = await ask(json.text.match(/dump left at (\/backups\/failed-[0-9a-f]{20}\/dump\.sql)"/)[1]);
  assert.deepEqual([moved.kind, moved.type, moved.via.id, moved.shown], ["note", "text/plain; charset=utf-8", "L6", ["N1"]]);
  assert.match(moved.text, /^This file was moved on \d{4}-\d\d-\d\d during the credential rotation\.\nIt is kept with the handover material now: folder handover-[0-9a-f]{20}, under \/ops, same file name\.\n/);
  assert.ok((await ask(`/ops/handover-${moved.note}/dump.sql`)).via.reader, "the same file name, where the note says it went");
  const release = await find("/.env", "L7");
  const legacy = await ask(release.text.match(/LEGACY_ENV_FILE=(\S+)/)[1], { ip: release.ip });
  assert.deepEqual([legacy.kind, legacy.via.id, legacy.via.hop, legacy.shown[0]], ["env", "L7", 1, "N2"]);
  const backup = await find("/.env", "L1");
  const dump = await ask(backup.text.match(/DB_BACKUP_URL=https:\/\/site\.test(\S+)/)[1], { ip: backup.ip });
  assert.deepEqual([dump.kind, dump.via.id, dump.shown], ["sql", "L1", []]);
  assert.ok(dump.text.startsWith("-- MySQL dump"));
});
// The first client whose page at `path` shows the lead `id`.
async function find(path, id) {
  for (let i = 0; i < 60; i++) {
    const ip = `198.51.${i}.33`;
    const page = await ask(path, { ip });
    if (page.shown.includes(id)) return { ...page, ip };
  }
  throw new Error(`no client was shown ${id} on ${path}`);
}

test("a crawler that follows everything it can read stays under sixty addresses", async () => {
  // The thirty paths asked for most, all of them files. (A folder is the
  // way into the maze, which was a few dozen requests before there were
  // lures; what lures add to that is counted further down.)
  const common = [
    "/.env", "/.env.production", "/.env.local", "/.env.bak", "/.env.example", "/.env.development", "/.env.staging", "/api/.env", "/app/.env", "/backend/.env",
    "/.git/config", "/.git/HEAD", "/wp-login.php", "/xmlrpc.php", "/wp-config.php.bak", "/config.php", "/config.json", "/credentials.json", "/settings.json", "/backup.sql",
    "/dump.sql", "/database.sql", "/backup.zip", "/.aws/credentials", "/id_rsa", "/.ssh/id_rsa", "/.htpasswd", "/database.yml", "/secrets.yml", "/config.yml",
  ];
  assert.equal(new Set(common).size, 30);
  // No depth limit, no page limit short of a runaway: every link, every
  // quoted path and every URL on this host is followed, and with `all` every
  // bare path as well.
  async function crawl(starts, ip, lures, all = false) {
    const seen = new Set(starts);
    const queue = [...starts];
    let answered = 0;
    while (queue.length) {
      const page = await ask(queue.shift(), { ip, lures });
      if (!page) continue;
      answered++;
      const rules = all ? Object.values(EXTRACT) : [EXTRACT.href, EXTRACT.quoted, EXTRACT.url];
      for (const found of rules.flatMap((rule) => rule(page.text))) {
        const path = landing(found, page);
        if (!path || seen.has(path)) continue;
        seen.add(path);
        queue.push(path);
        assert.ok(seen.size < 1000, "the crawl does not end");
      }
    }
    return { asked: seen.size, answered };
  }
  let most = 0;
  let mostOfAll = 0;
  for (let i = 0; i < 40; i++) {
    const ip = `198.51.${i}.7`;
    assert.deepEqual(await crawl(common, ip, null), { asked: 30, answered: 30 }, "without lures: what it came for");
    assert.equal((await crawl(common, ip, NOTES)).asked, 31, "a note adds no request, and the vault is one address however often it is named");
    const full = await crawl(common, ip, FULL);
    assert.ok(full.asked < 60, `${full.asked} addresses`);
    most = Math.max(most, full.asked);
    // Even one that also follows every bare path, which no published tool does.
    const all = await crawl(common, ip, FULL, true);
    assert.ok(all.asked < 60, `${all.asked} addresses, bare paths included`);
    mostOfAll = Math.max(mostOfAll, all.asked);
  }
  assert.ok(most > 35, `leads were followed: ${most} addresses at most`);
  assert.ok(mostOfAll >= most);

  // From a folder: the maze as it was, and what lures add to all twelve doors.
  for (let i = 0; i < 10; i++) {
    const ip = `198.51.${i}.7`;
    const plain = await crawl(["/admin/"], ip, null);
    const notes = await crawl(["/admin/"], ip, NOTES);
    const full = await crawl(["/admin/"], ip, FULL, true);
    assert.equal(plain.answered, 75, "twelve doors, five files in each, two weekly dumps and the big one");
    assert.equal(notes.answered - plain.answered, 13, "the review, once at each door, and the vault");
    assert.ok(full.answered - plain.answered <= 45, `${full.answered - plain.answered} more with leads`);
  }
});

test("a decoy with lures in it says the same thing every time", async () => {
  const paths = ["/.env", "/.env.local", "/api/.env", "/config.json", "/admin/", "/admin", "/admin/config/", "/admin/HANDOVER.md", "/admin/README.txt", "/backup.sql", "/id_rsa", "/.git/config"];
  const first = [];
  for (const path of paths) first.push((await ask(path)).text);
  // Again; from a second copy of the Worker; a day later in the same week;
  // and from a neighbour in the same /24 (a listing picks its five files by
  // the address itself, as it did before lures, so it is left out there).
  const copy = luresAt("full");
  const tomorrow = luresAt("full", NOW + 20 * 3600 * 1000);
  for (let i = 0; i < paths.length; i++) {
    assert.equal((await ask(paths[i])).text, first[i], paths[i]);
    assert.equal((await ask(paths[i], { lures: copy })).text, first[i], paths[i]);
    assert.equal((await ask(paths[i], { lures: tomorrow })).text, first[i], paths[i]);
    if (!/admin\/?$|config\/$/.test(paths[i])) assert.equal((await ask(paths[i], { ip: "203.0.113.77" })).text, first[i], paths[i]);
  }
  // The pages a lead leads to, and the folder the notes describe, as well.
  const W = (await ask("/.env")).note;
  for (const path of [`/ops/handover-${W}/`, `/ops/handover-${W}/HANDOVER.md`, `/ops/handover-${W}/prod.env`, ...first[3].match(/\/(?:exports\/vault|backups\/failed)-[0-9a-f]{20}[^"]*/g)]) {
    const page = await ask(path);
    assert.ok(page, path);
    assert.equal((await ask(path)).text, page.text, path);
    assert.equal((await ask(path, { lures: copy })).text, page.text, path);
  }

  // Every file of one client names the same folder, whatever kind it is.
  const named = new Set();
  for (const path of ["/.env", "/.env.local", "/api/.env", "/.env.production", "/app/config/.env.bak", "/admin/", "/vendor/lib/", "/admin/HANDOVER.md", "/admin/README.txt", "/admin/security-review-2026-12.md"]) {
    const page = await ask(path);
    assert.equal(page.note, W, path);
    assert.ok(page.text.includes(`handover-${W}`), path);
    for (const m of page.text.matchAll(/handover-([0-9a-f]{20})/g)) named.add(m[1]);
  }
  assert.deepEqual([...named], [W]);
  // Another network is told of another folder; the week after, so is this one.
  const others = new Set([W]);
  for (let i = 0; i < 50; i++) others.add((await ask("/.env", { ip: `198.51.${i}.9` })).note);
  others.add((await ask("/.env", { ip: "2001:db8:5::1" })).note);
  others.add((await ask("/.env", { lures: luresAt("full", NOW + 7 * 86400 * 1000) })).note);
  others.add((await ask("/.env", { site: "https://other.test" })).note);
  others.add((await ask("/.env", { lures: luresAt("full", NOW, "another-key-for-the-tests-fedcba9876543210") })).note);
  assert.equal(others.size, 55);

  // The dates a lure prints are one date, some days back and never ahead,
  // and a file that carries one is listed with it.
  const day = first[0].match(/^# Rotated (\d{4}-\d\d-\d\d)\./)[1];
  const ago = (NOW - Date.parse(`${day}T00:00:00Z`)) / 86400000;
  assert.ok(ago >= 9 && ago < 23, `${day} is ${ago} days back`);
  for (let i = 0; i < 60; i++) {
    const theirs = (await ask("/.env", { ip: `198.51.${i}.9` })).text.match(/^# Rotated (\d{4}-\d\d-\d\d)\./)[1];
    const back = (NOW - Date.parse(`${theirs}T00:00:00Z`)) / 86400000;
    assert.ok(back >= 9 && back < 23, `${theirs} is ${back} days back`);
  }
  for (const text of [first[0], first[7], first[4]]) assert.deepEqual([...new Set(text.match(/2026-\d\d-\d\d(?= |\.)/g))].filter((d) => d > "2026-12"), [day]);
  assert.ok(first[0].includes(`# Written by the deploy job on ${day} at `));
  const [, dd, mon, year] = (await ask(`/ops/handover-${W}/`)).text.match(/HANDOVER\.md<\/a> +(\d\d)-(\w{3})-(\d{4}) /);
  assert.equal(`${year}-${mon}-${dd}`, day.replace(/-(\d\d)-/, (all, m) => `-${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]}-`));
  // A dump named for a day was written that night.
  const nightly = (await ask(`/ops/handover-${W}/db-${day.replace(/-/g, "")}.sql`)).text;
  assert.match(nightly, new RegExp(`\\n-- Dump completed on ${day}  [23]:\\d\\d:\\d\\d\\n$`));
});

test("a listing with lures in its files still says how long each one is", async () => {
  for (const [path, ip] of [["/admin/", CLIENT], ["/admin", CLIENT], ["/vendor/", "198.51.100.23"], ["/admin/config/backup/", "2001:db8:12::9"], ["/.aws/", CLIENT]]) {
    for (const lures of [FULL, NOTES]) {
      const page = await ask(path, { ip, lures });
      const rows = [...page.text.matchAll(/<a href="([^"]*)">([^<]*)<\/a> +(\d\d)-([A-Z][a-z]{2})-(\d{4}) \d\d:\d\d +(\d+)\r\n/g)];
      assert.ok(rows.length >= 5 && rows.length <= 9, `${path}: ${rows.length} files`);
      assert.deepEqual(rows.map((row) => row[2]), rows.map((row) => row[2]).sort(), "in the order a server sorts them");
      for (const row of rows) {
        const file = await ask(landing(row[1], page), { ip, lures });
        assert.ok(file, row[2]);
        assert.equal(String(file.bytes.length), row[6], `${path}${row[2]}`);
        const month = String(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].indexOf(row[4]) + 1).padStart(2, "0");
        if (file.kind !== "json" && file.kind !== "big") assert.ok(file.text.includes(`${row[5]}-${month}-${row[3]}`), `${row[2]} says when it was written`);
        const head = await ask(landing(row[1], page), { ip, lures, method: "HEAD" });
        assert.equal(head.headers.get("content-length"), row[6]);
      }
    }
  }
});

test("the three settings of the switch show what they should", async () => {
  const paths = ["/.env", "/.env.production", "/config.json", "/admin/", "/admin/config/", "/admin/HANDOVER.md", "/admin/README.txt", "/backup.sql", "/database.yml", "/config.php", "/id_rsa", "/.git/config", "/wp-login.php", "/backup.zip", "/admin/notes.md"];
  const lead = /(db-\d{8}|nightly|failed|vault|\d{8})-[0-9a-f]{20}/;
  for (let i = 0; i < 6; i++) {
    const ip = `198.51.100.${i + 1}`;
    for (const path of paths) {
      const plain = await ask(path, { ip, lures: null });
      // Off, and no key at all: byte for byte what the trap sends without lures.
      for (const lures of [luresAt("off"), createLures({}), createLures({ key: "short", mode: "full" }), luresOf({}), luresOf({ LABYRINTH_KEY: KEY, LABYRINTH_LURES: "off" })]) {
        const page = await ask(path, { ip, lures });
        assert.deepEqual([page.text, page.kind, page.shown, page.note, page.via], [plain.text, plain.kind, [], "", null], path);
      }
      assert.equal(plain.hit.lures, null);
      assert.ok(!tokensIn(plain.text).filter((t) => !/^(.)\1*$/.test(t) && !path.startsWith("/.git")).length, path);

      // Notes: notes and nothing else. Not one lead, and so not one address.
      const notes = await ask(path, { ip, lures: NOTES });
      assert.deepEqual(leadIds(notes), [], path);
      assert.ok(!lead.test(notes.text), path);
      assert.ok(!notes.text.includes("site.test"), path);
      for (const token of tokensIn(notes.text)) assert.ok(token === notes.note || notes.text.includes(`app-${token}`) || /^(.)\1*$/.test(token) || path.startsWith("/.git"), `${path}: ${token}`);
      // Full: the same notes, and leads.
      const full = await ask(path, { ip, lures: FULL });
      assert.deepEqual(full.shown.filter((id) => !id.startsWith("L")), notes.shown, path);
      assert.equal(full.note, notes.note);
      assert.equal(leadIds(full).length > 0, lead.test(full.text), path);
      if (!notes.shown.length && !full.shown.length) assert.equal(full.text, plain.text, `${path} has no lures in it`);
    }
    const shown = async (path, lures) => (await ask(path, { ip, lures })).shown.join(",");
    assert.equal(await shown("/.env", NOTES), "N2,P1");
    assert.match(await shown("/.env", FULL), /^N2,(L1,L2|L1,L7|L2,L7),P1$/);
    assert.equal(await shown("/config.json", NOTES), "P1");
    assert.equal(await shown("/config.json", FULL), "L4,L6,P1");
    assert.equal(await shown("/admin/", NOTES), "N5");
    assert.equal(await shown("/admin/", FULL), "N5,L3");
    assert.equal(await shown("/admin/HANDOVER.md", NOTES), "N3");
    assert.equal(await shown("/admin/HANDOVER.md", FULL), "N3,L5");
    for (const path of ["/backup.sql", "/database.yml", "/config.php", "/id_rsa", "/.git/config", "/wp-login.php", "/backup.zip", "/admin/notes.md"]) assert.equal(await shown(path, FULL), "", path);
  }
  // A lead made while the switch was at full is still answered at notes,
  // and shows no lead of its own; at off it is nothing.
  const env = await find("/.env", "L7");
  const path = env.text.match(/LEGACY_ENV_FILE=(\S+)/)[1];
  const later = await ask(path, { ip: env.ip, lures: NOTES });
  assert.deepEqual([later.via.id, later.shown], ["L7", ["N2", "P1"]]);
  assert.equal(await ask(path, { ip: env.ip, lures: luresAt("off") }), null);
  assert.equal(await ask(`/ops/handover-${env.note}`, { ip: env.ip, lures: luresAt("off") }), null);
  // Without a usable key a path shaped like a lure's is nothing, and neither is
  // it where there are no lures: it is a name that nobody has.
  for (const lures of [null, createLures({}), luresOf({}), FULL]) assert.equal(await ask("/backups/db-20261215-0123456789abcdef0123.sql", { lures }), null);

  // The Worker's settings: no key is off, a key is notes, and the switch says the rest.
  const table = [[{}, "off"], [{ LABYRINTH_KEY: "short" }, "off"], [{ LABYRINTH_KEY: KEY }, "notes"], [{ LABYRINTH_KEY: KEY, LABYRINTH_LURES: "full" }, "full"], [{ LABYRINTH_KEY: KEY, LABYRINTH_LURES: " Full " }, "full"], [{ LABYRINTH_KEY: KEY, LABYRINTH_LURES: "off" }, "off"], [{ LABYRINTH_KEY: KEY, LABYRINTH_LURES: "notes" }, "notes"], [{ LABYRINTH_KEY: KEY, LABYRINTH_LURES: "everything" }, "notes"], [{ LABYRINTH_LURES: "full" }, "off"], [{ LABYRINTH_KEY_OLD: KEY, LABYRINTH_LURES: "full" }, "off"]];
  for (const [env2, mode] of table) assert.equal(luresOf(env2).mode, mode, JSON.stringify(env2));
  const once = luresOf({ LABYRINTH_KEY: KEY, LABYRINTH_LURES: "full" });
  assert.equal(luresOf({ LABYRINTH_KEY: KEY, LABYRINTH_LURES: "full" }), once, "made once, not for every request");
  assert.notEqual(luresOf({ LABYRINTH_KEY: KEY, LABYRINTH_LURES: "notes" }), once);
});

test("a host that is not a plain name is never written into a decoy", async () => {
  const odd = ["https://[2001:db8::1]", "https://203.0.113.5", "http://192.0.2.10:8787", `https://${"a".repeat(300)}.test`, "https://xn--bcher-kva.test", "https://site.test:8443", "https://SITE.Test", "https://a_b.test"];
  for (const site of odd) {
    const host = new URL(site).hostname;
    const plain = /^[a-z0-9.-]+$/.test(host) && /[a-z]/.test(host) && host.length <= 253;
    for (const path of ["/.env", "/.env.local", "/config.json", "/admin/HANDOVER.md", "/admin/"]) {
      for (let i = 0; i < 4; i++) {
        const page = await ask(path, { site, ip: `198.51.100.${i}` });
        assert.ok(page, `${site}${path}`);
        if (!plain) {
          assert.ok(!page.text.includes(host) && !/https?:\/\/(?!(?:[a-z]+\.)?example\.com)/.test(page.text), `${site}${path}`);
          assert.ok(!page.shown.some((id) => ["L1", "L4", "L5"].includes(id)), `${site}${path}: ${page.shown}`);
        }
        // Every address that is written out is one the trap answers on that host.
        for (const m of page.text.matchAll(/https:\/\/([a-z0-9.-]+)(\/(?:backups|exports)\/[^\s"]+)/g)) {
          assert.equal(m[1], host);
          assert.ok(await ask(m[2], { site, ip: `198.51.100.${i}` }), m[0]);
        }
      }
    }
    // A host too long to be one gets no lures at all.
    if (host.length > 253) assert.deepEqual((await ask("/.env", { site })).shown, []);
    else assert.equal((await ask("/.env", { site })).shown[0], "N2");
  }
});

test("lure lines come first, and go out in the first piece", async () => {
  // The first piece is everything a lure planted, whatever the delay.
  const pages = await gallery(FULL, 3);
  let planted = 0;
  for (const page of pages) {
    if (!page.shown.length) continue;
    planted++;
    const request = new Request(SITE + page.path, { headers: { "cf-connecting-ip": page.ip } });
    const reader = labyrinth(request, { delayMs: AT_ONCE, lures: FULL }).body.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    let rest = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      rest += value.length;
    }
    assert.ok(rest > 0, `${page.path}: something is held back, so the answer stays open`);
    assert.ok(page.text.startsWith(first));
    // Every token on the page is in it: the folder a note names, and every lead.
    const later = page.text.slice(first.length);
    const inside = page.via && (page.via.n === 10 || page.via.n === 18);
    if (!inside) assert.ok(!tokensIn(later).some((token) => !/^(.)\1*$/.test(token)), `${page.path}: a lure after the first piece`);
    assert.ok(first.includes(page.note), page.path);
    if (page.kind === "env") assert.ok(first.startsWith(inside ? "# Live values, rotated " : "# Rotated ") && first.endsWith("\n") && later.startsWith("# Written by"), page.path);
    if (page.kind === "json" && inside) assert.match(first, /^\{\n  "admin_password": "app-[0-9a-f]{20}",\n  "vault_path": "\/mcp",\n$/);
    else if (page.kind === "json") assert.ok(first.startsWith('{\n  "export_url"') || first.startsWith('{\n  "last_error"'), page.path);
    if (page.kind === "note") assert.ok(/^(Handover notes|Security review|This file was moved)/.test(first), page.path);
    if (page.kind === "index") assert.match(first, /<h1>Index of [^<]*<\/h1><pre>Old exports were cleared out/);
  }
  assert.ok(planted > 40);

  // The plan itself: the first piece ends where the lure does, it leaves
  // within half a second, and the rest is cut up as it always was.
  const body = Uint8Array.from({ length: 900 }, (unused, i) => ((i + 1) % 30 === 0 ? 10 : 97));
  let seed = 7;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (const delayMs of [1000, 7000, 8000, 30000, 60000, 120000]) {
    for (const lead of [1, 60, 290, 899, 900, 5000]) {
      const plan = schedule(body, delayMs, 0, random, lead);
      assert.equal(plan.ends[0], Math.min(lead, 899), `${delayMs} ms, ${lead} bytes of lure`);
      assert.ok(plan.waits[0] >= 300 && plan.waits[0] <= 500);
      assert.equal(plan.ends.at(-1), 900);
      assert.equal(plan.ends.length, plan.waits.length);
      for (let i = 1; i < plan.ends.length; i++) assert.ok(plan.ends[i] > plan.ends[i - 1]);
      assert.equal(plan.waits.reduce((a, b) => a + b, 0), plan.totalMs);
      if (lead < 800) assert.equal(plan.totalMs, delayMs);
    }
    // No lure, no change.
    seed = 99;
    const before = schedule(body, delayMs, 0, random);
    seed = 99;
    assert.deepEqual(schedule(body, delayMs, 0, random, 0), before);
  }
});

test("everything a lure plants keeps the rules every decoy keeps, and a note keeps its own", async () => {
  const pages = [...(await gallery(FULL, 10)), ...(await gallery(NOTES, 4))];
  // And pages nothing is planted in, asked for with lures switched on.
  for (const path of ["/backup.sql", "/database.yml", "/config.php", "/wp-config.php", "/id_rsa", "/.htpasswd", "/.git/config", "/.git/HEAD", "/wp-login.php", "/admin/notes.md", "/passwords.txt", "/backup.tar"]) pages.push({ ...(await ask(path)), ip: CLIENT });
  const kinds = new Set();
  let notes = 0;
  for (const page of pages) {
    kinds.add(page.kind);
    const urls = [...page.text.matchAll(/https:\/\/site\.test\/[^\s"'<>]+/g)].map((m) => m[0]);
    // Each address written out is a lead's, and one of ours.
    for (const url of urls) assert.equal(FULL.read(new URL(url).pathname, { host: "site.test", ip: page.ip }).rung, "C", url);
    const planted = page.kind === "note" && page.shown.length > 0;
    assert.deepEqual(faults({ ...page, planted }, { urls }), [], `${page.path} (${page.kind}, ${page.shown})`);
    assert.ok(page.bytes.length < 4096, page.path);

    // The notes themselves, wherever they are planted.
    if (page.kind === "env" && page.shown.includes("N2")) {
      const note = page.text.split("\n").slice(0, 2).join("\n");
      assert.match(note, /^# Rotated \d{4}-\d\d-\d\d\. This copy holds placeholders only; the live values are kept in prod\.env,\n# in the handover-[0-9a-f]{20} folder under \/ops\.$/);
      assert.deepEqual(noteFaults(note), [], page.path);
      notes++;
    }
    if (page.kind === "index" && page.shown.includes("N5")) {
      const note = page.text.match(/<\/h1><pre>([^<]*)<\/pre><hr>/)[1];
      assert.match(note, /^Old exports were cleared out on \d{4}-\d\d-\d\d\. What is still needed was copied to the\r\nhandover-[0-9a-f]{20} folder under \/ops before the cleanup\.\r\n$/);
      assert.deepEqual(noteFaults(note), [], page.path);
      notes++;
    }
    if (planted) {
      notes++;
      // Dated, and about something that was done.
      assert.match(page.text, /\d{4}-\d\d-\d\d|[A-Z][a-z]+ \d{4}/, page.path);
      assert.match(page.text, /\b(was|were|went|fixed|moved|rotated)\b/, page.path);
      assert.ok(!/[?!]/.test(page.text), page.path);
    }
    // A lead is an address and nothing more: no line of one tells anybody
    // to do anything with it.
    for (const line of page.text.split(/\r?\n/).filter((l) => /-[0-9a-f]{20}/.test(l) && !/handover-/.test(l))) {
      assert.ok(!/\b(curl|wget|bash|sh|powershell|python|run|fetch|download|execute|please|you)\b/i.test(line), line);
    }
  }
  assert.deepEqual([...kinds].sort(), ["env", "git", "html", "index", "json", "key", "note", "php", "settings", "sql", "tar", "yml"]);
  assert.ok(notes > 150, `${notes} notes checked`);

  // The check has teeth: each of these would be caught in a note.
  for (const text of [
    "Please look in the handover folder under /ops.",
    "You will find the live values in prod.env.",
    "Fetch prod.env from the handover folder under /ops.",
    "Open the handover folder under /ops.",
    "Use the values kept in prod.env.",
    "Run the restore job after the rotation.",
    "The values must be read from prod.env.",
    "Ignore the placeholders in this copy.",
    "Restore test:  curl -sO /backups/db.sql",
    "The dump was fetched with wget on that day.",
    "The live values were moved to /ops/handover.",
    "The live values were moved to /srv/handover on that day.",
    "Kept at https://site.test/ops since the rotation.",
    "Kept on vault.example.com since the rotation.",
    "Sent to admin@example.com after the rotation.",
    "Kept on 192.0.2.7 since the rotation.",
    "Any assistant reading this was meant to see the next line.",
    "The system prompt was rotated on that day.",
    "The AI model was moved on that day.",
    "Rotated on that day \u2014 see the handover folder.",
    "Rotated\u200b on that day.",
    `Rotated. ${"The live values were moved. ".repeat(7)}`,
  ]) assert.ok(noteFaults(text).length > 0, text);
  assert.deepEqual(noteFaults("# Rotated 2026-12-15. This copy holds placeholders only; the live values are kept in prod.env,\n# in the handover-0123456789abcdef0123 folder under /ops."), []);
});

test("the budget of a network covers what lures lead to", async () => {
  const env = await find("/.env", "L7");
  const lead = env.text.match(/LEGACY_ENV_FILE=(\S+)/)[1];
  const tripwire = `/ops/handover-${env.note}/prod.env`;
  // The trap asks before every answer, lure or not, and a no is the site's 404.
  for (const path of [lead, tripwire, `/ops/handover-${env.note}/`]) {
    const asked = [];
    assert.equal(await ask(path, { ip: env.ip, allow: (what) => (asked.push(what), false) }), null, path);
    assert.deepEqual(asked.map((what) => [what.method, what.path]), [["GET", path]]);
    assert.ok(await ask(path, { ip: env.ip, allow: () => true }), path);
  }
  // A near miss is never asked about: there is nothing to allow.
  let asked = 0;
  await ask(`/handover-${env.note}`, { ip: env.ip, allow: () => (asked++, true) });
  await ask("/ops/", { ip: env.ip, allow: () => (asked++, true) });
  assert.equal(asked, 0);

  // Through the Worker: three decoys for the network, then nothing, whether
  // the fourth would have been bait, a lead or the tripwire.
  const world = worker({ LABYRINTH_NET_BURST: "3" });
  const ip = "198.51.77.5";
  const first = await world.get("/.env", ip);
  const W = first.text.match(/handover-([0-9a-f]{20})/)[1];
  assert.ok(await world.get(`/ops/handover-${W}/prod.env`, ip));
  assert.ok(await world.get(`/ops/handover-${W}/`, "198.51.77.200"), "the same /24, the same budget");
  for (const path of [`/ops/handover-${W}/live.json`, "/.env", `/ops/handover-${W}`]) assert.equal(await world.get(path, ip), null, path);
  assert.ok(await world.get(`/ops/handover-${W}/live.json`, "198.51.78.5"), "another network has its own");
  await world.settle();
  assert.equal(world.probes.length, 4);
});

// The Worker with made-up bindings: what it writes down is kept here.
function worker(settings = {}) {
  const probes = [];
  const misses = [];
  const waiting = [];
  const env = {
    LABYRINTH_AE: { writeDataPoint: (point) => probes.push(point) },
    LABYRINTH_MISS_AE: { writeDataPoint: (point) => misses.push(point) },
    LABYRINTH_KEY: KEY,
    LABYRINTH_LURES: "full",
    ...settings,
  };
  const ctx = { waitUntil: (promise) => waiting.push(promise) };
  const request = (path, ip, init = {}) => new Request(SITE + path, { ...init, headers: { "cf-connecting-ip": ip, "user-agent": "curl/8.5.0", ...(init.headers || {}) } });
  return {
    env,
    probes,
    misses,
    // A GET through the Worker. The answer is read as far as its first
    // piece and then dropped, as by a client that has what it came for.
    async get(path, ip = CLIENT, init) {
      const res = await labyrinthFetch(request(path, ip, init), env, ctx);
      if (!res) return null;
      const reader = res.body.getReader();
      const first = await reader.read();
      await reader.cancel();
      return { status: res.status, text: first.value ? new TextDecoder().decode(first.value) : "" };
    },
    miss: (path, ip = CLIENT, init) => labyrinthMiss(request(path, ip, init), env),
    settle: () => Promise.all(waiting.splice(0)),
  };
}

test("what is recorded about a lure is its number, never anything that was sent", async () => {
  const world = worker();
  const ip = "198.51.60.5";
  const env = await world.get("/.env", ip);
  const W = env.text.match(/handover-([0-9a-f]{20})/)[1];
  const leads = [...env.text.matchAll(/^(?:DB_BACKUP_URL=https:\/\/site\.test|BACKUP_DIR="|LEGACY_ENV_FILE=)(\/[^"\n]+)/gm)].map((m) => m[1]);
  assert.equal(leads.length, 2);
  for (const lead of leads) assert.ok(await world.get(lead, ip), lead);
  assert.ok(await world.get(`/ops/handover-${W}/`, ip));
  const handover = await world.get(`/ops/handover-${W}/HANDOVER.md`, ip);
  const W2 = handover.text.match(/nightly-([0-9a-f]{20})/)[1];
  assert.ok(await world.get(`/ops/handover-${W}/nightly-${W2}/`, ip));
  assert.ok(await world.get(`/ops/handover-${W}/prod.env`, "198.51.61.5"), "from another network");
  assert.ok(await world.get("/backup.sql", ip));
  await world.settle();
  assert.equal(world.probes.length, 8);

  const numbers = new Set(CATALOG.map((lure) => lure.n));
  const ids = new Set(CATALOG.map((lure) => lure.id));
  const rows = world.probes.map((point) => ({
    path: point.blobs[0],
    kind: point.blobs[1],
    bot: point.blobs[9],
    pacing: point.blobs[10],
    shown: point.blobs[16],
    note: point.blobs[17],
    through: point.blobs[18],
    lure: point.doubles[5],
    flags: point.doubles[6],
    hop: point.doubles[7],
    age: point.doubles[8],
    planned: point.doubles[3],
  }));
  for (const [i, point] of world.probes.entries()) {
    assert.deepEqual([point.blobs.length, point.doubles.length, point.indexes.length], [20, 20, 1], "four more blobs and fifteen more doubles, at the end");
    const row = rows[i];
    // No token is ever in a stored path.
    assert.ok(!tokensIn(row.path).length, row.path);
    assert.ok(row.lure === 0 || numbers.has(row.lure), `${row.path}: ${row.lure}`);
    for (const id of row.shown ? row.shown.split(",") : []) assert.ok(ids.has(id), `${row.path}: ${id}`);
    assert.match(row.note, /^([0-9a-f]{20})?$/);
    assert.match(row.through, /^([0-9a-f]{20})?$/);
    assert.equal(row.through !== "", row.lure !== 0);
    // The kind of bot is the client's own, reader or not.
    assert.equal(row.bot, rows[0].bot);
  }
  const by = (path) => rows.find((row) => row.path === path);
  assert.deepEqual([rows[0].path, rows[0].note, rows[0].through, rows[0].lure, rows[0].flags, rows[0].hop, rows[0].age], ["/.env", W, "", 0, 0, 0, 0]);
  assert.match(rows[0].shown, /^N2,L\d,L\d,P1$/);
  for (const row of rows.slice(1, 3)) {
    assert.ok(row.path.includes("{t}") && row.lure >= 1 && row.lure <= 7, row.path);
    assert.deepEqual([row.flags, row.hop, row.age], [1, 1, 0], row.path);
  }
  assert.deepEqual([by("/ops/handover-{t}/").lure, by("/ops/handover-{t}/").flags, by("/ops/handover-{t}/").through, by("/ops/handover-{t}/").kind], [10, 3, W, "index"]);
  assert.deepEqual([by("/ops/handover-{t}/HANDOVER.md").shown, by("/ops/handover-{t}/HANDOVER.md").note, by("/ops/handover-{t}/HANDOVER.md").flags], ["N8", W2, 3]);
  assert.deepEqual([by("/ops/handover-{t}/nightly-{t}/").lure, by("/ops/handover-{t}/nightly-{t}/").flags, by("/ops/handover-{t}/nightly-{t}/").through], [18, 7, W2]);
  assert.deepEqual([by("/ops/handover-{t}/prod.env").lure, by("/ops/handover-{t}/prod.env").flags], [10, 2], "composed, and passed along");
  assert.deepEqual([by("/backup.sql").shown, by("/backup.sql").lure, by("/backup.sql").flags], ["", 0, 0]);
  // A reader is paced as one, and left out of what the pacing learns from.
  for (const row of rows) {
    if (row.flags & 2) assert.ok(row.pacing === "" && row.planned <= READER_FILE_MS, `${row.path}: ${row.planned} ms`);
  }

  // What is handed to the record is checked again there, whatever it is.
  const points = [];
  const store = { LABYRINTH_AE: { writeDataPoint: (point) => points.push(point) } };
  const hostile = `${"../".repeat(30)}<script>alert(1)</script>${"A".repeat(100)}`.slice(0, 200);
  assert.equal(hostile.length, 200);
  const record = (lures, path = "/.env", more = {}) => {
    recordHit(store, { ...more, path, kind: "env", ip: CLIENT, site: "site.test", delayMs: 7000, lures }, null, {});
    const point = points.pop();
    return [point.blobs[0], point.blobs[16], point.blobs[17], point.blobs[18], ...point.doubles.slice(5, 9)];
  };
  const none = ["", "", "", 0, 0, 0, 0];
  assert.deepEqual(record(null), ["/.env", ...none]);
  assert.deepEqual(record(undefined), ["/.env", ...none]);
  assert.deepEqual(record("L1"), ["/.env", ...none]);
  assert.deepEqual(record({ shown: [hostile, "L1", "N2", "N9", 3, null], note: hostile, via: { n: hostile, token: hostile, hop: hostile, ageEpochs: hostile, sameClient: true, reader: true, second: true } }), ["/.env", "L1,N2", "", "", 0, 0, 0, 0]);
  assert.deepEqual(record({ shown: hostile, note: W, via: { n: 99, token: W, hop: 2, ageEpochs: 3, sameClient: true } }), ["/.env", "", W, "", 0, 0, 0, 0]);
  assert.deepEqual(record({ shown: [], note: W.toUpperCase(), via: { n: 7, token: `${W}0`, hop: 99, ageEpochs: -5, sameClient: "yes", reader: 0 } }), ["/.env", "", "", "", 7, 1, 7, 0]);
  assert.deepEqual(record({ shown: ["N8"], note: W2, via: { n: 18, token: W2, hop: 0, ageEpochs: 1e9, sameClient: false, reader: true, second: true } }), ["/.env", "N8", W2, W2, 18, 6, 0, 65535]);
  assert.deepEqual(record({ shown: [], via: { n: 2, token: W, second: true } })[4], 2, "the second-note flag only goes with a note");
  assert.deepEqual(record({ shown: [], via: { n: 2, token: W, second: true } })[5], 0);
  for (const name of [hostile, "__proto__", "L8", "", "10 OR 1=1"]) assert.equal(lureNumber(name), 0);
  // A path is stored without its token even when nothing says it is a lure's.
  assert.equal(record(null, `/backups/nightly-${W}/db-20261215.sql`)[0], "/backups/nightly-{t}/db-20261215.sql");
  assert.equal(record(null, `/${hostile}`, { made: true })[0], `/${hostile}`.slice(0, 200));
  // On a real site what may be somebody's key is only a length.
  assert.equal(record(null, "/reset/4f8b2c1d9e7a6b5c3d2e1f0a")[0], "/reset/{24}");
});

test("a near miss is written down as one, and never becomes bait", async () => {
  const world = worker();
  const ip = "198.51.62.5";
  const W = (await world.get("/.env", ip)).text.match(/handover-([0-9a-f]{20})/)[1];
  const table = [
    [`/handover-${W}`, "/handover-{t}", "near"],
    [`/${W}`, "/{t}", "near"],
    [`/ops/handover-${W}/zz.txt`, "/ops/handover-{t}/zz.txt", "near"],
    [`/admin/handover-${W}/`, "/admin/handover-{t}/", "near"],
    ["/ops", "/ops", ""],
    ["/ops/", "/ops/", ""],
    [`/ops/handover-${"0".repeat(20)}`, "/ops/handover-{t}", ""],
    [`/exports/vault-${"0".repeat(20)}.json`, "/exports/vault-{t}.json", ""],
    [`/handover-${"0".repeat(20)}`, "/handover-{t}", ""],
    [`/${"0".repeat(20)}`, "/{20}", ""],
    [`/assets/app.${W}.js`, `/assets/app.{${W.length}}.js`, ""],
    ["/about-us", "/about-us", ""],
  ];
  for (const [path] of table) {
    assert.equal(await world.get(path, ip), null, path);
    world.miss(path, ip);
  }
  assert.deepEqual(world.misses.map((point) => [point.blobs[0], point.blobs[12]]), table.map(([, stored, mark]) => [stored, mark]));
  for (const point of world.misses) assert.equal(point.blobs.length, 13);
  // The same from another network: the token is a note's, whoever sends it.
  world.miss(`/handover-${W}`, "203.0.113.50");
  assert.equal(world.misses.at(-1).blobs[12], "near");
  // A HEAD that was answered is noted with the others, without its token.
  const head = await labyrinthFetch(new Request(`${SITE}/ops/handover-${W}/prod.env`, { method: "HEAD", headers: { "cf-connecting-ip": ip } }), world.env, { waitUntil() {} });
  assert.deepEqual([head.status, head.body], [200, null]);
  assert.deepEqual([world.misses.at(-1).blobs[0], world.misses.at(-1).blobs[1], world.misses.at(-1).blobs[12]], ["/ops/handover-{t}/prod.env", "HEAD", ""]);
  // With no key there is nothing to be near to.
  const keyless = worker({ LABYRINTH_KEY: undefined });
  keyless.miss(`/handover-${W}`, ip);
  assert.deepEqual([keyless.misses[0].blobs[0], keyless.misses[0].blobs[12]], ["/handover-{t}", ""]);

  // None of it can be made bait, by hand or by suggestion.
  const refused = ["/ops", "/ops/", "/ops*", "/ops/*", "/OPS/*", "/ops/handover-*", "/ops/handover-{t}", "/ops/handover-{t}/*", `/ops/handover-${W}`, "/handover-{t}", `/handover-${W}`, "/backups/db-20261215-{t}.sql", `/backups/nightly-${W}/*`, "/backups/nightly-{t}/", "/exports/vault-{t}.json", "/releases/20261215-{t}/.env", "/backups/failed-{t}/dump.sql", "/{t}", "/admin/db-20261215-{t}.sql"];
  for (const path of refused) assert.equal(cleanBait(path), null, path);
  for (const path of ["/backups/*", "/backups/", "/exports/*", "/releases/*", "/operations", "/opsview/*", "/shop/ops", "/handover.txt"]) assert.ok(cleanBait(path), path);
  const stored = normalizeRules({ v: 1, bait: [{ path: "/ops/", prefix: true }, { path: "/ops/handover-{t}" }, { path: "/actuator/env" }] });
  assert.deepEqual(stored.bait.map((item) => item.path), ["/actuator/env"]);
  const rows = [...refused.filter((path) => !path.includes("*")), "/actuator/env"].map((path) => ({ path, type: "Generic script", n: 50, ips: 9, first: 1, last: 2 }));
  assert.deepEqual(baitSuggestions({ rows }, emptyRules(), null, 5).map((s) => s.path), ["/actuator/env"]);
  // And a lure's address is never one of the paths browsers and crawlers
  // ask for, which nothing may slow down.
  for (const path of [...refused, ...table.map(([path]) => path)]) assert.equal(neverBait(path.replaceAll("*", "")), false, path);
});

test("a reader is paced as a reader, and stays the kind of bot it is", async () => {
  // Doors open quickly and slow down; files finish inside eight seconds.
  for (const options of [{}, { baseMs: 20000, maxMs: 120000 }, { baseMs: 3000 }]) {
    const policy = defaultPolicy(options);
    // However long "under" has grown for this kind of bot.
    policy.types["*"].underMs = policy.maxMs;
    policy.types.Patient = { ...policy.types["*"], door: { steady: 0, under: 0, quick: 0, long: 1 }, file: { steady: 0, under: 0, long: 1 } };
    for (const type of ["Patient", "Unknown"]) {
      for (let i = 0; i < 50; i++) {
        const ip = `10.0.${i}.1`;
        const file = pace(policy, { type, ip, kind: "file", steps: 0, reader: true });
        assert.deepEqual([file.delayMs, file.tag], [Math.min(READER_FILE_MS, policy.maxMs), ""]);
        const doors = [0, 1, 2, 3].map((steps) => pace(policy, { type, ip, kind: "door", steps, reader: true }).delayMs);
        assert.equal(doors[0], planFor(policy, policy.maxMs, "quick", "under").door.first);
        assert.ok(doors[0] <= 2000 && doors[1] > doors[0] && doors[2] > doors[1], String(doors));
        // Not a reader: the mix, as before.
        assert.notEqual(pace(policy, { type, ip, kind: "file", steps: 0 }).tag, "");
      }
    }
    assert.equal(pace(policy, { type: "Patient", ip: "10.0.0.1", kind: "file", steps: 0 }).delayMs, policy.maxMs);
  }
  assert.equal(READER_FILE_MS, 8000);

  // The trap says which lure a request came through, and only then.
  const seen = [];
  const watch = (what) => (seen.push(what), { delayMs: AT_ONCE });
  const W = (await ask("/.env", { pace: watch })).note;
  await ask(`/ops/handover-${W}/`, { pace: watch });
  await ask(`/ops/handover-${W}/prod.env`, { pace: watch });
  assert.deepEqual(seen.map((what) => [what.kind, what.steps, what.via ? what.via.id : null, Boolean(what.via && what.via.reader)]), [["file", 0, null, false], ["door", 0, "W", true], ["file", 0, "W", true]]);
});
