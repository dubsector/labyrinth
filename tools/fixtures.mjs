// Made-up probes for the preview and the timing script: no network, nothing
// from a real log. Every address is from a range set aside for documentation
// (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24) and every name is an
// example name. The same seed always gives the same data, so two screenshots
// of the same page can be compared.
import { whyOf } from "../src/trial-day.js";
import { listsFor } from "../src/trials.js";
import { sharesOf, turnsOf } from "../src/texts.js";

// A small generator of numbers that only depends on its seed.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HOUR = 3600;
const DAY = 24 * HOUR;
const NETS = ["192.0.2", "198.51.100", "203.0.113"];
const address = (i) => `${NETS[i % 3]}.${1 + (Math.floor(i / 3) % 254)}`;
const hex = (random) => Array.from({ length: 16 }, () => Math.floor(random() * 16).toString(16)).join("");

// What a decoy is, by the path that was asked for.
const BAIT = [
  ["/.env", "env", 30],
  ["/.git/config", "git", 22],
  ["/.env.production", "env", 9],
  ["/.aws/credentials", "env", 8],
  ["/backup/", "index", 8],
  ["/wp-config.php.bak", "env", 7],
  ["/.git/HEAD", "git", 6],
  ["/config.json", "json", 6],
  ["/admin/", "index", 5],
  ["/credentials.json", "json", 4],
  ["/phpmyadmin/", "index", 4],
  ["/backup/2026/", "index", 3],
  ["/.env.local", "env", 3],
  ["/api/.env", "env", 2],
  ["/backup/2026/db/", "index", 2],
  ["/secrets.json", "json", 2],
];

const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
// Who is scanning: where from, what they call themselves, how many addresses
// they use, how patient they are (the share that stays for the whole decoy)
// and how much of the traffic is theirs.
const ACTORS = [
  { ua: "l9explore/1.2.2", asn: 14061, org: "DIGITALOCEAN-ASN", country: "NL", city: "Amsterdam", ips: 6, stays: 0.9, share: 14 },
  { ua: "Mozilla/5.0 (compatible; CensysInspect/1.1; +https://about.censys.io/)", asn: 398324, org: "CENSYS-ARIN-01", country: "US", city: "Ann Arbor", ips: 14, stays: 0.15, share: 9 },
  { ua: "Mozilla/5.0 zgrab/0.x", asn: 6939, org: "HURRICANE", country: "US", city: "Fremont", ips: 5, stays: 0.3, share: 6 },
  { ua: "Nuclei - Open-source project (github.com/projectdiscovery/nuclei)", asn: 24940, org: "Hetzner Online GmbH", country: "DE", city: "Falkenstein", ips: 2, stays: 0.75, share: 12, burst: true },
  { ua: "python-requests/2.32.3", asn: 16509, org: "AMAZON-02", country: "US", city: "Ashburn", ips: 9, stays: 0.55, share: 13 },
  { ua: "Go-http-client/1.1", asn: 132203, org: "Tencent Building, Kejizhongyi Avenue", country: "SG", city: "Singapore", ips: 7, stays: 0.6, share: 9 },
  { ua: "curl/8.5.0", asn: 16276, org: "OVH SAS", country: "FR", city: "Gravelines", ips: 3, stays: 0.8, share: 5 },
  { ua: CHROME, asn: 45102, org: "Alibaba US Technology Co., Ltd.", country: "CN", city: "Hangzhou", ips: 8, stays: 0.35, share: 8 },
  { ua: "", asn: 51167, org: "Contabo GmbH", country: "DE", city: "Nuremberg", ips: 3, stays: 0.7, share: 4 },
  { ua: "Mozilla/5.0 (compatible; ExampleScan/2.0; +https://scanner.example/about)", asn: 396982, org: "GOOGLE-CLOUD-PLATFORM", country: "US", city: "Council Bluffs", ips: 4, stays: 0.5, share: 5 },
  { ua: "Mozilla/5.0 (X11; Linux x86_64)", tool: "artex", asn: 9009, org: "M247 Europe SRL", country: "RO", city: "Bucharest", ips: 2, stays: 0.95, share: 4 },
  { ua: "Expanse, a Palo Alto Networks company, searches across the global IPv4 space", asn: 8075, org: "MICROSOFT-CORP-MSN-AS-BLOCK", country: "IE", city: "Dublin", ips: 5, stays: 0.2, share: 4 },
  { ua: "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36", asn: 64500, org: "Example Broadband", country: "BR", city: "Sao Paulo", ips: 4, stays: 0.4, share: 3 },
  { ua: "Mozilla/5.0 (compatible; InternetMeasurement/1.0; +https://internet-measurement.com/)", asn: 20473, org: "AS-VULTR", country: "GB", city: "London", ips: 3, stays: 0.1, share: 4 },
];

const pick = (random, weighted, weightOf) => {
  let total = 0;
  for (const item of weighted) total += weightOf(item);
  let at = random() * total;
  for (const item of weighted) if ((at -= weightOf(item)) < 0) return item;
  return weighted[weighted.length - 1];
};
const PACES = [["steady:steady", 7000], ["under:under", 4200], ["quick:steady", 2500], ["long:long", 30000], ["steady:long", 12000]];
const SITES = ["example.com", "shop.example"];

// The probes themselves, oldest first. `now` is in unix seconds.
//   wide: every probe gets an address, a path, a user agent and a network of
//   its own, so that every table of the page is as long as it can get.
export function world({ now, days = 7, probes = 420, seed = 7, wide = false }) {
  const random = rng(seed);
  const actors = ACTORS.map((a, n) => ({ ...a, first: n * 20, sig: hex(random), stack: hex(random) }));
  const out = [];
  for (let i = 0; i < probes; i++) {
    const actor = wide ? actors[i % actors.length] : pick(random, actors, (a) => a.share);
    // More at night UTC, and one loud afternoon when a template scan ran.
    let t = now - Math.floor(random() * days * DAY);
    if (!wide && actor.burst && random() < 0.8) t = now - 2 * DAY - 5 * HOUR - Math.floor(random() * 2400);
    else if (!wide && random() < 0.35) t -= (t % DAY) - Math.floor(random() * 5 * HOUR);
    const [path, kind] = wide ? [`/backup/${i}/.env`, ["env", "git", "json", "index"][i % 4]] : pick(random, BAIT, (b) => b[2]);
    const [pace, planned] = PACES[Math.floor(random() * PACES.length)];
    const stayed = random() < actor.stays;
    out.push({
      t,
      ip: wide ? address(i) : address(actor.first + Math.floor(random() * random() * actor.ips)),
      path,
      kind,
      tool: actor.tool || "",
      ua: wide && actor.ua ? `${actor.ua} run/${i}` : actor.ua,
      asn: String(wide ? 64512 + i : actor.asn),
      org: wide ? `Example Hosting ${i}` : actor.org,
      country: actor.country,
      city: actor.city,
      ms: stayed ? planned + Math.floor(random() * 400) : Math.max(300, Math.floor(planned * (0.15 + random() * 0.6))),
      stayed: stayed ? 1 : 0,
      site: SITES[random() < 0.72 ? 0 : 1],
      pace,
      sig: actor.sig,
      stack: actor.stack,
      planned,
    });
  }
  return out.sort((a, b) => a.t - b.t);
}

function grouped(probes, keyOf, start, add) {
  const groups = new Map();
  for (const p of probes) {
    const key = keyOf(p);
    if (!groups.has(key)) groups.set(key, start(p));
    add(groups.get(key), p);
  }
  return [...groups.values()];
}
const byCount = (a, b) => b.n - a.n;

// What each of the activity page's queries would have answered for these
// probes, under the names report.js asks for them by.
//   earlier: the probes of as long a time before, to hold these against.
export function answers(probes, { bucket = 6 * HOUR, recent = 300, earlier = [] } = {}) {
  const counted = (keyOf, start) => grouped(probes, keyOf, start, (g, p) => ((g.n += 1), (g.ms += p.ms))).sort(byCount);
  const k = (field) => counted((p) => p[field], (p) => ({ k: p[field], n: 0, ms: 0 }));
  return {
    totals: {
      rows: [
        {
          n: probes.length,
          ms: probes.reduce((sum, p) => sum + p.ms, 0),
          ips: new Set(probes.map((p) => p.ip)).size,
          stayed: probes.reduce((sum, p) => sum + p.stayed, 0),
          timed: probes.length,
        },
      ],
    },
    was: { rows: grouped(earlier, (p) => `${p.asn}\n${p.country}`, (p) => ({ asn: p.asn, org: p.org, country: p.country, n: 0, ms: 0, seen: new Set(), began: p.t }), (g, p) => ((g.n += 1), (g.ms += p.ms), g.seen.add(p.ip))).map(({ seen, ...row }) => ({ ...row, ips: seen.size })) },
    each: { rows: grouped([...probes.map((p) => [p, "held"]), ...earlier.map((p) => [p, "before"])], ([p]) => p.ip, ([p]) => ({ ip: p.ip, held: 0, before: 0 }), (g, [p, when]) => (g[when] += p.ms)) },
    seen: { rows: grouped([...earlier, ...probes], (p) => p.ip, (p) => ({ ip: p.ip, n: 0, before: 0, last: p.t, again: 4000000000 }), (g, p) => ((g.n += 1), (g.last = Math.max(g.last, p.t)), earlier.includes(p) ? (g.before = Math.max(g.before, p.t)) : (g.again = Math.min(g.again, p.t)))) },
    versions: { rows: grouped(probes.filter((p) => p.version), (p) => p.version, (p) => ({ v: p.version, t: p.t }), () => {}) },
    blank: { rows: [] },
    sites: { rows: k("site") },
    time: { rows: counted((p) => p.t - (p.t % bucket), (p) => ({ t: p.t - (p.t % bucket), n: 0, ms: 0 })).sort((a, b) => a.t - b.t) },
    networks: { rows: counted((p) => p.asn, (p) => ({ asn: p.asn, org: p.org, n: 0, ms: 0 })) },
    countries: { rows: k("country") },
    paths: { rows: counted((p) => `${p.path}\n${p.kind}`, (p) => ({ k: p.path, kind: p.kind, n: 0, ms: 0 })) },
    traps: { rows: k("kind").sort((a, b) => b.ms - a.ms) },
    clients: { rows: counted((p) => `${p.ip}\n${p.tool}\n${p.ua}\n${p.sig}`, (p) => ({ ip: p.ip, worn: p.worn || 0, bare: p.bare || 0, mute: p.mute || 0, tool: p.tool, ua: p.ua, sig: p.sig, stack: p.stack, n: 0, ms: 0 })) },
    ais: { rows: [] },
    asks: { rows: counted((p) => `${p.ip}\n${p.path}\n${p.kind}`, (p) => ({ ip: p.ip, path: p.path, kind: p.kind, n: 0, ms: 0 })) },
    reach: {
      rows: grouped(
        probes,
        (p) => p.ip,
        (p) => ({ ip: p.ip, seen: new Set(), found: 0, used: 0, tried: 0 }),
        (g, p) => {
          g.seen.add(p.path);
          if (p.stayed && ["env", "git", "json"].includes(p.kind)) g.found = 1;
          if (p.kind === "exploit") g.tried = 1;
          if (p.used) g.used = 1;
        }
      ).map(({ seen, ...row }) => ({ ...row, paths: seen.size })),
    },
    took: { rows: [] },
    sources: {
      rows: grouped(
        probes,
        (p) => p.ip,
        (p) => ({ ip: p.ip, asn: p.asn, org: p.org, country: p.country, n: 0, ms: 0, seen: new Set(), first: p.t, last: p.t }),
        (g, p) => {
          g.n += 1;
          g.ms += p.ms;
          g.seen.add(p.path);
          g.first = Math.min(g.first, p.t);
          g.last = Math.max(g.last, p.t);
        }
      )
        .map(({ seen, ...row }) => ({ ...row, paths: seen.size }))
        .sort(byCount),
    },
    // Two of the addresses, made to have followed a lure: one read a note, one
    // took a link that was shown to somebody else.
    noted: { rows: [{ ips: new Set(probes.map((p) => p.ip)).size }] },
    issued: { rows: probes.slice(0, 1).map((p) => ({ issued: "0123456789abcdef0123", asn: p.asn, org: p.org, first: p.t })) },
    followed: { rows: [...probes].reverse().slice(0, 2).map((p, i) => ({ ip: p.ip, tool: p.tool, ua: p.ua, sig: p.sig, stack: p.stack, asn: p.asn, org: p.org, lure: i ? 1 : 10, flags: i ? 0 : 11, token: i ? "" : "0123456789abcdef0123", n: 2 - i, last: p.t })) },
    recent: { rows: [...probes].reverse().slice(0, recent) },
  };
}

// A stand-in for the SQL API: tells the queries apart by a piece of their
// text and answers from the above. For the timing script, which goes through
// report() exactly as a real request does.
const TELLS = [
  ["blob4 LIKE '%CCBot%'", "ais"],
  ["AS before, max(toUnix", "seen"],
  ["SELECT blob5 AS asn, blob6 AS org, SUM", "networks"],
  ["AS began", "was"],
  ["AS held", "each"],
  ["blob16 AS v", "versions"],
  ["AS tried", "reach"],
  ["AS pages", "took"],
  ["AND blob10 = ", "asks"],
  ["AS issued", "issued"],
  ["blob18 != ''", "noted"],
  ["double6 > 0", "followed"],
  ["toUnixTimestamp(timestamp) AS t,", "recent"],
  ["count(DISTINCT index1) AS ips", "totals"],
  ["blob5 != ''", "blank"],
  ["blob5 = ''", "blank"],
  ["blob9 AS k,", "sites"],
  ["intDiv(", "time"],
  ["count(DISTINCT blob1) AS paths", "sources"],
  ["blob5 AS asn, blob6 AS org, SUM", "networks"],
  ["blob7 AS k,", "countries"],
  ["blob1 AS k,", "paths"],
  ["blob2 AS k,", "traps"],
  ["AS mute", "clients"],
  ["blob1 AS path, blob2 AS kind", "asks"],
  ["SELECT index1 AS ip, SUM(_sample_interval) AS n FROM", "sources"],
];
// The same for questions that are only about some of the probes: by address, network,
// country, path or trap (picked.js).
export function picking(probes, options) {
  return async (sql) => {
    let some = probes;
    // Some paths of one trap, or some of another.
    const pairs = [...sql.matchAll(/\(blob2 = '([^']*)' AND blob1 IN \(([^)]*)\)\)/g)];
    if (pairs.length) {
      const those = new Set(pairs.flatMap(([, kind, paths]) => [...paths.matchAll(/'([^']*)'/g)].map((v) => `${kind} ${v[1]}`)));
      return runner(answers(some.filter((p) => those.has(`${p.kind} ${p.path}`)), options))(sql);
    }
    for (const [column, field] of [["index1", "ip"], ["blob5", "asn"], ["blob7", "country"], ["blob1", "path"], ["blob2", "kind"]]) {
      const m = sql.match(new RegExp(` AND ${column} (?:IN \\(([^)]*)\\)|= ('[^']*'))`));
      const values = m && new Set([...(m[1] || m[2]).matchAll(/'([^']*)'/g)].map((v) => v[1]));
      if (values && !(column === "blob2" && sql.includes("AS pages"))) some = some.filter((p) => values.has(p[field]));
    }
    return runner(answers(some, options))(sql);
  };
}
export function runner(results) {
  return async (sql) => {
    const tell = TELLS.find(([piece]) => sql.includes(piece));
    if (!tell) throw new Error(`no made-up answer for: ${sql.slice(0, 60)}`);
    // A copy each time: the page changes some rows as it draws them.
    return results[tell[1]].rows.map((row) => ({ ...row }));
  };
}

// ---- the lines that Claude writes ----------------------------------------------

// Rows of experiment_texts as some weeks would leave them, the newest first. All lines here are made up, and no other file of the repository has
// one of them (test/text-page.test.mjs looks), as what is written here can be read by whoever runs a scanner.
export function textRows(now) {
  const day = (back) => new Date((now - back * DAY) * 1000).toISOString().slice(0, 10);
  const row = (back, key, choice, state, text, { idea = "", lever = "unfinished", why = "", from = null, led = null, proved = null, ended = null, numbers = {}, checked = true, usd = 0.21 } = {}) => ({
    day: day(back), at: now - back * DAY, part: key.split(".")[0], place: key.split(".")[1], slot: 1, choice, text, print: String(back).padStart(16, "0"), idea, lever,
    written_by: "claude-fable-5-2", checked_by: checked ? "claude-opus-5-6" : "", ask: 1, rules: 1, shown: "[]", faults: checked ? "[]" : JSON.stringify([why]), answers: checked ? '{"fits_place":true}' : "", state,
    counts_from: from === null ? "" : day(from), led: led === null ? "" : day(led), proved: proved === null ? "" : day(proved), ended: ended === null ? "" : day(ended), why, numbers: JSON.stringify(numbers), usd,
  });
  // As text-day.js writes them once a day: number is what it was held against, and from and to are seconds.
  const did = (what, n, seconds, whole, nLead, sure, number, theirs, from = null, to = null) => ({ what, day: day(1), days: 15, n, seconds, whole, nLead, sure, against: { number, seconds: theirs, whole: 2 * theirs }, from, to });
  return [
    row(2, "backup.line", 2, "in", "The copies from the old warehouse system are listed on a page of their own. Nobody has moved them over so far.", { idea: "It hints at a second list that is not linked here.", lever: "kept_elsewhere", from: 1, numbers: did("", 2, 26, 41, 10, null, 0, 22) }),
    row(3, "ci.line", null, "failed", "The nightly job was moved on 4 March and has been slower since then.", { why: "It names a date.", checked: false, usd: 0.16 }),
    row(6, "old.note", 9, "in", "Two of the invoice jobs still write their results here, as the new server has no room for them yet.", { idea: "It gives a reason why fresh files keep turning up on this server.", lever: "left_behind", from: 5, numbers: did("", 35, 36, 93.6, 45, 0.68, 7, 31, -8.2, 12.9) }),
    row(8, "ci.line", null, "failed", "Ask the platform team before a build is started again.", { why: "It tells the reader to do something.", checked: false, usd: 0.15 }),
    row(12, "api.notice", 4, "in", "The order numbers from before the move are answered by the old service, which is slower.", { idea: "It explains a delay before anybody notices it.", lever: "delay_explained", from: 11, numbers: did("", 44, 18, 31, 88, 0.31, 0, 21, -7.4, 3.2) }),
    row(14, "ci.line", null, "declined", "", { why: "Claude declined to answer.", checked: false, usd: 0.02 }),
    row(17, "old.note", 7, "lead", "A few of the old report folders were never copied over. They stay here until somebody has sorted them.", { idea: "It names a kind of folder that is still to be found here.", lever: "left_behind", from: 16, led: 1, numbers: did("lead", 3, 31, 70, 4, null, 0, 25) }),
    row(24, "api.notice", 3, "out", "The invoices are counted anew every night, so totals may differ for a while.", { from: 23, ended: 4, why: "The line before it was probably better.", numbers: did("out", 96, 17, 30, 104, 0.28, 0, 20, -8.8, 2.9) }),
    row(33, "backup.line", 1, "removed", "The copies of the customer pictures are missing here because of their size.", { from: 32, ended: 20, why: "An owner took it out.", numbers: did("", 51, 23, 40, 61, 0.55, 0, 22, -5.1, 7.3) }),
    row(39, "files.note", 3, "lead", "The settings for the second warehouse are not in this copy. They were never merged.", { idea: "It says that another file like this one exists.", lever: "incomplete_here", from: 38, led: 22, proved: 1, numbers: did("lead", 118, 29, 61, 121, 0.964, 0, 23, 0.8, 11.2) }),
    row(46, "old.note", 4, "out", "The printer queue is the last thing that has not been moved.", { from: 45, led: 30, ended: 1, why: "Line 7 did better.", numbers: did("lead", 88, 28, 55, 92, 0.71, 0, 25, -4.4, 10.1) }),
    row(61, "files.note", 1, "out", "A few of these values are out of date, but nobody knows which ones.", { from: 60, ended: 32, why: "No difference was seen in 28 days.", numbers: did("end", 74, 24, 44, 80, 0.52, 0, 23, -6.3, 7.1) }),
  ];
}
// What those in use look like in the plan, by slot.
const LIVING = ["in", "lead"];
export function slotsOf(rows) {
  return Object.fromEntries(["old.note", "files.note", "api.notice", "backup.line", "ci.line"].map((key) => {
    const mine = rows.filter((r) => `${r.part}.${r.place}` === key && LIVING.includes(r.state));
    const lead = mine.find(({ state }) => state === "lead");
    return [key, { v: 1, list: sharesOf(mine.map(({ choice }) => choice), lead ? lead.choice : 0).map(([number, share]) => (number ? [number, share, mine.find(({ choice }) => choice === number).text] : [number, share])) }];
  }));
}
// Rows of experiment_notes. "kind 1" is a name that a bot gave itself.
export function noteRows(now) {
  const monday = (weeks) => { const date = new Date(now * 1000); return new Date((now - (((date.getUTCDay() + 6) % 7) + 7 * weeks) * DAY) * 1000).toISOString().slice(0, 10); };
  const row = (weeks, note, unsure = []) => ({ week: monday(weeks), at: now - weeks * 7 * DAY, written_by: "claude-fable-5-2", ask: 1, state: "done", note: JSON.stringify(note), numbers: "{}", names: JSON.stringify({ "kind 1": "Nuclei-style fake browser", "kind 2": "Python script" }), unsure: JSON.stringify(unsure), usd: 0.18 });
  return [
    row(1, {
      headline: "One line in the files is now proved better than none, and the other places are still open.",
      changed: ["Line 3 below the key was proved better than no line. That rests on 118 research visitors.", "On the front page of the old server line 7 took the lead with 142 visitors. That is no proof yet.", "Most of the visitors were kind 1, with 214 of 431."],
      worth_trying: ["Leave the redirect to the old server alone for two more weeks, as it has too few visitors to say anything.", "Look at whether kind 2 leaves earlier since it came back 37 times."],
      doubt: "The numbers do not show whether a bot stayed because of the line, or because it was slower that week.",
    }, ["37"]),
    row(2, { headline: "Nothing can be said about this week, which is normal.", changed: ["No place changed. There were 164 counted visitors."], worth_trying: [], doubt: "With so few visitors, chance is larger than any difference." }),
    row(3, { headline: "The longer wait on the old server was confirmed.", changed: ["It rests on 903 visitors."], worth_trying: ["Try the same wait at the backups."], doubt: "" }),
  ];
}
// What readTexts() of text-page.js would give for all of that.
export function textsRead(now) {
  const rows = textRows(now);
  const today = new Date(now * 1000).toISOString().slice(0, 10);
  const all = rows.map(({ day, part, place, slot, choice, state, proved, numbers }) => ({ day, part, place, slot, choice, state, proved, end: JSON.parse(numbers).what === "end" ? 1 : 0 }));
  return {
    on: true, noteOn: true, today: false, all, rows, notes: noteRows(now),
    turns: turnsOf(all, { "old.note": 36, "files.note": 14.2, "api.notice": 12.1, "backup.line": 11, "ci.line": 6.4 }, today),
  };
}

// ---- the experiments of the maze ----------------------------------------------

// A board, a plan and a log as the daily work would leave them after some weeks, with every
// state a place can be in. The shares and the reasons come from the code that makes them. `now` is in unix seconds.
export function trialDocs(now, places) {
  const day = (back) => new Date((now - back * DAY) * 1000).toISOString().slice(0, 10);
  const salt = "0123456789abcdef0123456789abcdef";
  // chances: how likely each way is the best. times: how long each held its visitors, in seconds.
  const made = (key, state, { n = 0, chances = null, times = [], ...more } = {}) => {
    const count = places[key].choices.length;
    const entry = {
      state, ending: "", since: "", held: 0, looks: 0, lead: null, sure: null, low: Array(count).fill(0), lost: 0, dropped: [], wonDay: null, confirmed: null, from: null, uneven: false, perDay: 12, cv: 2.4,
      visitors: 0, gain: null, ...(chances ? { lead: chances.indexOf(Math.max(...chances)), sure: Math.max(...chances) } : {}), ...more,
    };
    entry.next = listsFor(key, entry, { count, chances });
    entry.choices = entry.next["*"].map((share, i) => ({ n: n ? n + i * 7 : 0, whole: (times[i] || 0) * 1000, each: (times[i] || 0) * 160, onward: n ? 0.2 + i * 0.07 : 0, share }));
    entry.visitors = entry.choices.reduce((sum, one) => sum + one.n, 0);
    return entry;
  };
  const states = {
    "old.wait": made("old.wait", "won", { n: 640, chances: [0.001, 0.029, 0.97], times: [61, 65, 94], wonDay: day(33), confirmed: day(5), since: day(61), looks: 8, gain: { from: 0.05, to: 0.6 }, perDay: 98 }),
    "old.names": made("old.names", "running", { n: 140, chances: [0.41, 0.589, 0.001], times: [30, 34, 21], dropped: [2], since: day(48), looks: 6, perDay: 98 }),
    "old.lead": made("old.lead", "won", { n: 820, chances: [0.04, 0.96], times: [58, 83], wonDay: day(40), confirmed: day(12), since: day(61), looks: 8, gain: { from: 0.11, to: 0.75 }, perDay: 98 }),
    "files.beside": made("files.beside", "won", { n: 212, chances: [0.004, 0.996], times: [48, 71], wonDay: day(6), since: day(41), looks: 5, gain: { from: 0.08, to: 0.71 }, perDay: 44 }),
    "sent.wait": made("sent.wait", "running", { n: 180, chances: [0.07, 0.93], times: [52, 66], since: day(20), held: 9, looks: 1, perDay: 38 }),
    "onward.door": made("onward.door", "running", { n: 31, chances: [0.61, 0.39], times: [43, 40], since: day(9), looks: 1, perDay: 9 }),
    "map.wait": made("map.wait", "running", { n: 95, chances: [0.42, 0.58], times: [30, 32], since: day(30), looks: 4, perDay: 7 }),
    "map.lead": made("map.lead", "waiting", { perDay: 7 }),
    "vite.wait": made("vite.wait", "ended", { n: 90, chances: [0.45, 0.55], times: [36, 37], ending: "same", since: day(97), looks: 12, perDay: 1.5 }),
    "vite.lead": made("vite.lead", "taken", { lead: 1, from: "old.lead", perDay: 1.5 }),
    "line.way": made("line.way", "running", { n: 95, chances: [0.1, 0.7, 0.1, 0.1], times: [30, 41, 29, 31], uneven: true, since: day(36), looks: 5, perDay: 11 }),
    "ask.way": made("ask.way", "ended", { n: 40, chances: [0.2, 0.5, 0.3], times: [28, 33, 30], ending: "unclear", since: day(95), looks: 12, perDay: 5 }),
  };
  for (const key of Object.keys(places)) if (!places[key].slot) states[key] ||= made(key, "quiet", { perDay: 0.4 });
  const pins = { "sent.wait": now + 21 * DAY };
  const list = Object.entries(states);
  const line = (back, key, what, choice, note, who = "itself") => ({ at: now - Math.round(back * DAY), part: places[key] ? places[key].part : "", place: places[key] ? places[key].id : "", what, choice, note, who });
  const by = (back, key, what, numbers) => line(back, key, what, what === "started" ? null : states[key].lead, whyOf({ what, numbers }, states[key]));
  return {
    board: {
      v: 1, salt, at: now - 5 * HOUR, day: day(1), sums: day(1), places: states,
      tiles: {
        mix: { n: 1840, from: 0.06, to: 0.31 }, was: { n: 912, from: -0.03, to: 0.44 }, running: list.filter(([key, one]) => one.state === "running" && !pins[key]).length,
        won: list.filter(([, one]) => one.wonDay > day(31)).length, dropped: list.reduce((sum, [, one]) => sum + one.dropped.length, 0), visitors: 6120,
      },
    },
    plan: { v: 1, salt, on: true, asOf: day(1), research: 2, now: { ...Object.fromEntries(list.map(([key, one]) => [key, one.next])), ...slotsOf(textRows(now)) }, texts: true, from: (now - 3 * HOUR) * 1000, was: null, pins, kept: {}, want: { on: true, research: 2 }, pressed: null },
    log: [
      line(0.4, "files.note", "textproved", 3, "Better than no line, 96.4% sure. 118 visitors, among research visitors only."),
      line(1.1, "old.note", "textlead", 7, "Ahead of line 4, 91% sure. 142 visitors."),
      line(1.2, "map.wait", "share", 1, "Its visitors stayed longer so far. From 50 to 58 in 100."),
      by(5.1, "old.wait", "confirmed", { sure: 0.97, visitors: 903 }),
      by(6.1, "files.beside", "won", { sure: 0.996, visitors: 431 }),
      line(9, "sent.wait", "back", 0, "For 30 days.", "owner@example.com"),
      by(12.1, "old.lead", "confirmed", { sure: 0.96, visitors: 744 }),
      by(12.1, "vite.lead", "taken", { from: "old.lead" }),
      line(20, "", "research", null, "Set to 2 in 10, from the next daily step.", "owner@example.com"),
      by(33.1, "old.wait", "won", { sure: 0.998, visitors: 1941 }),
      by(61, "old.wait", "started", {}),
    ],
  };
}
