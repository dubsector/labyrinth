// The export page of the dashboard, {base}/export: every recorded probe (or
// miss) in a range, as one JSON object per line, straight from the Analytics
// Engine SQL API. The tables on the pages are saved by the browser itself
// (tables.js); this is for the rows no page holds.
//
// The tables of the experiments (trial-tables.js) come out here too, a month at a time and
// as CSV, for the Experiments page.
//
// The download is whatever scanners sent, as data. It is served as a file to
// keep, never as a page: an attachment, with its type stated and not to be
// guessed at.
import { plain, htmlResponse } from "./shell.js";
import { sqlRaw, canQuery, literal, withoutIgnored, datasetOf, missesOf, readDoc, isIgnored, KEYS } from "./store.js";
import { RANGES } from "./report.js";
import { normalizeGangs, gangName } from "./gangs.js";
import { normalizeKnown } from "./known.js";
import { normalizeBadges, readBadges } from "./badges.js";
import { stagesOf } from "./returning.js";
import { networkOf } from "./budget.js";
import { oneSite, addressesOf, normalizeSites } from "./sites-list.js";
import { COLUMNS as RESEARCH, askTables } from "./trial-tables.js";
import { mayBe } from "./people.js";

// What a row of each dataset holds, by the position it was stored at (the
// lists at the top of record.js), and the name it is given on the way out.
// double1 of a miss is always 1, so it is left out. sample_interval is how many real
// requests the stored row stands for: 1 unless Analytics Engine was sampling.
const COLUMNS = {
  probes: [
    ["timestamp", "time"],
    ["index1", "ip"],
    ["blob9", "site"],
    ["blob1", "path"],
    ["blob2", "decoy"],
    ["blob3", "tool"],
    ["blob4", "user_agent"],
    ["blob5", "asn"],
    ["blob6", "as_organization"],
    ["blob7", "country"],
    ["blob8", "city"],
    ["blob10", "bot_kind"],
    ["blob11", "pacing"],
    ["blob12", "client_signature"],
    ["blob13", "stack_signature"],
    ["blob14", "header_names"],
    ["blob15", "transport"],
    ["blob16", "trap_version"],
    ["blob17", "lures_shown"],
    ["blob18", "note_token"],
    ["blob19", "came_through_token"],
    ["blob20", "sent"],
    ["double2", "held_ms"],
    ["double3", "stayed"],
    ["double4", "planned_ms"],
    ["double5", "doors_passed"],
    ["double6", "came_through_lure"],
    ["double7", "lure_flags"],
    ["double8", "lure_depth"],
    ["double9", "lure_weeks_old"],
    ["double10", "unknown_name"],
    ["double11", "header_values"],
    ["double12", "key_shown"],
    ["double13", "network_number"],
    ["double14", "key_used"],
    ["double15", "key_shown_to"],
    ["double16", "page_tests"],
    ["double17", "lookup_ms"],
    ["double18", "parts_named"],
    ["double19", "distance"],
    ["double20", "payload"],
    ["double1", "spot"],
    ["_sample_interval", "sample_interval"],
  ],
  misses: [
    ["timestamp", "time"],
    ["index1", "ip"],
    ["blob8", "site"],
    ["blob1", "path"],
    ["blob2", "method"],
    ["blob3", "bot_kind"],
    ["blob4", "user_agent"],
    ["blob5", "asn"],
    ["blob6", "as_organization"],
    ["blob7", "country"],
    ["blob9", "client_signature"],
    ["blob10", "stack_signature"],
    ["blob11", "says_crawler"],
    ["blob12", "trap_version"],
    ["blob13", "near_lure"],
    ["double2", "header_values"],
    ["double3", "payload"],
    ["_sample_interval", "sample_interval"],
  ],
};
// The column the site is stored in differs between the two.
const SITE_COLUMN = { probes: "blob9", misses: "blob8" };

// What each column holds, for whoever reads the file without this code at
// hand. A test keeps this in step with the lists above and with ADDRESSES.
const PROBE = {
  time: "When it was recorded, in UTC. A probe is written down when the client leaves.",
  ip: "Address of the client.",
  site: "Host name that was asked.",
  path: "What was asked for. A token in it reads {t}, so that one decoy is one path.",
  decoy: "Kind of decoy that was served.",
  tool: "Tool the request says it comes from, or looks like.",
  user_agent: "User-Agent header, as sent.",
  asn: "Number of the network the address belongs to.",
  as_organization: "Name of that network.",
  country: "Two-letter country of the address, by Cloudflare.",
  city: "City of the address, by Cloudflare.",
  bot_kind: "Kind of bot it was taken for. The pacing learns for each kind.",
  pacing: "How the answer was paced: a way for folders and one for files, or say: and the way it was worded, or lead: a page that leads on to others, quick at first and slower with every one that was read to the end, or deep: an answer worth waiting for, held as long as this bot stays, or step: a no or the way to somewhere else, held as long as this bot has waited before. The rest is chosen by a hash of the address, so it stays the same for one client.",
  client_signature: "Hash of the header names and user agent. The same program tends to give the same one.",
  stack_signature: "Hash of the TLS and HTTP details. It does not depend on what the client says it is.",
  header_names: "Names of the headers sent, in alphabetical order, without their values.",
  transport: "HTTP and TLS version.",
  trap_version: "Version of the decoys, so that a change in them can be told from a change in the bots.",
  lures_shown: "Links to other decoys that were in the answer, by their ids.",
  note_token: "Token in the answer, made for this client.",
  came_through_token: "Token the client used, which it can only have from an earlier answer.",
  sent: "For a request that sent something or carried a known attack: method|family|what it asked for|kind of client. Empty for the rest. What was sent is on the Payloads page.",
  held_ms: "How long the client stayed, in milliseconds.",
  stayed: "1 if it stayed until the whole answer had arrived, 0 if it hung up.",
  planned_ms: "How long the whole answer was going to take, in milliseconds.",
  doors_passed: "How many fake folders it had already come through.",
  came_through_lure: "Number of the link it came through, 0 for none.",
  lure_flags: "Sum of: 1 the token was made for this client's network, 2 it followed a written note, 4 that note was the second one, 8 opened in what looks like a person's browser.",
  lure_depth: "How many links deep that link was.",
  lure_weeks_old: "How many weeks old the token was.",
  unknown_name: "1 if the name is made of ordinary words and is on no list, so a bot may have made it up as a test.",
  header_values: "A number made from the values of accept, accept-language and accept-encoding, which are not kept themselves. The same program tends to give the same one. 0 when none was sent or recorded.",
  key_shown: "Number of the place whose planted key this answer held, 0 for none.",
  network_number: "A number for the client's network, when a planted key was shown to it or used by it. It is made with the site's own secret and is no address.",
  key_used: "Number of the place where the planted key that was used here had been taken, 0 for none.",
  key_shown_to: "The network number the used key was made for. Other than network_number, it was passed on. 0 when the key does not say.",
  lookup_ms: "How long it took to look up how long this bot waits, before its answer was timed, in milliseconds and one more. 0 means it was at hand.",
  payload: "The number of what it sent, as the Payloads page keeps it. 0 means that it sent nothing worth keeping.",
  spot: "Where the address is registered, to a whole degree, and the data center that answered. 1 when neither is known. Take 1 away: the remainder after dividing by 65536 is the place, (latitude + 90) * 361 + (longitude + 180) + 1, and the whole part is the three letters of the data center as a number with 26 digits, and one more. 0 means not known in both.",
  distance: "How far away it is. The remainder after dividing by 4096 is the round trip to the address in milliseconds and one more. The whole part is the way from Cloudflare's data center to where the address is registered, in steps of 50 km and one more, or 0 if that is not known. 0 in all: no round trip was given.",
  parts_named: "Which parts of a made-up company the page named because this bot had not seen them: the first, plus 16 times the second. Plus 256 times the part it was told of in the ten minutes before and now came to. 1 the API, 2 the staff sign-in, 3 the mail server, 4 the staff files, 5 the code, 6 the documents.",
  page_tests: "The remainder after dividing by 4 is the sum of: 1 the page named a style sheet and a picture, which only a browser asks for, 2 it named three documents: by a link, as an address in the text, and in words only. The rest is the experiment (see the research data).",
  sample_interval: "How many real requests the row stands for. 1 unless Analytics Engine was sampling; weigh by this when counting.",
};
const ABOUT = {
  probes: PROBE,
  misses: {
    ...PROBE,
    time: "When it was recorded, in UTC.",
    path: "What was asked for and not found.",
    method: "HTTP method.",
    says_crawler: "1 if its user agent names a known crawler.",
    near_lure: "near if the path held a token where no decoy puts it, tested if it named a file nobody has, as scanners do to test a site.",
  },
  addresses: {
    ip: PROBE.ip,
    network: "The /24 it is in, or the /48 for IPv6.",
    gang_id: "Number of the campaign it was put in (called a gang before 0.12.0), null for none. A number is never used twice.",
    gang: "Name of that campaign: a nickname, or what the owner called it.",
    gang_why: "What ties the campaign together: marker (one used what another was shown, close to proof), spread (one list shared out between them, also by a crew that comes back with new addresses), list (nearly the same paths), order (the same first paths in the same order), rare (paths hardly anybody else asks for), wave (the same minutes), tool (the same program), together (the same things in the same minutes), provider (the same provider), network (neighbors on one network who began together), test (the same test for a trap). Before 0.12.0: paths, hours.",
    known_bot: "Search engine, AI crawler or scanning service it says it is.",
    known_kind: "What that one is.",
    known_verdict: "Checked against its owner's own records: real, fake, open (cannot be checked), or empty while it waits.",
    tor_exit: "1 if it was a Tor exit when it was here.",
    spamhaus_drop: "1 if its network was on the Spamhaus DROP list when it was here. (c) The Spamhaus Project SLU.",
    returning_stage: "1 for most. 2 if its network came back a day or more later, 3 after four days or more.",
  },
};
export const ADDRESSES = Object.keys(ABOUT.addresses);

// What has been worked out about single addresses, one row each, to join to
// the probes by ip. Only what this project found itself, or read in a public
// list: what an outside service answered about an address (outside.js) is
// that service's to give out, and stays on the bot page.
export function addressRows({ gangs, known, badges, returning }, leaveOut = () => false) {
  const rows = new Map();
  const stages = stagesOf(returning);
  const rowOf = (ip) => {
    if (!rows.has(ip)) {
      const network = networkOf(ip);
      rows.set(ip, { ...Object.fromEntries(ADDRESSES.map((name) => [name, ""])), ip, network, gang_id: null, tor_exit: 0, spamhaus_drop: 0, returning_stage: stages.get(network) || 1 });
    }
    return rows.get(ip);
  };
  for (const g of normalizeGangs(gangs).gangs) for (const ip of Object.keys(g.members)) Object.assign(rowOf(ip), { gang_id: g.id, gang: gangName(g), gang_why: g.why.join(" ") });
  for (const b of normalizeKnown(known).bots) for (const [ip, [verdict]] of Object.entries(b.ips)) Object.assign(rowOf(ip), { known_bot: b.name, known_kind: b.kind, known_verdict: verdict });
  for (const [ip, [marks]] of Object.entries(normalizeBadges(badges).ips)) Object.assign(rowOf(ip), { tor_exit: marks & 1, spamhaus_drop: marks >> 1 });
  return [...rows.values()].filter((row) => !leaveOut(row.ip));
}

// The guide itself, as rows like any other export.
const ACCOUNT_ROWS = [
  ...["probes", "misses"].map((file) => ({ file, column: "account", meaning: "The number of the Cloudflare account it is from. 0 is the one of the dashboard." })),
  { file: "probes", column: "seconds_late", meaning: "How many seconds after it was recorded it arrived here. time is when it arrived, so take these off." },
];
export const columnRows = () =>
  Object.entries(ABOUT).flatMap(([file, about]) => (COLUMNS[file] ? COLUMNS[file].map(([, name]) => name) : ADDRESSES).map((column) => ({ file, column, meaning: about[column] })));

// The list as a query wants it. Sort by the new name, `time`: every query here
// sorts by a name it selects. The raw copy (archive.js) uses it too, and
// leaves the address out unless its owner asked for it.
export const columnsOf = (what, { addresses = true } = {}) =>
  COLUMNS[what].filter(([column]) => addresses || column !== "index1").map(([column, name]) => `${column} AS ${name}`).join(", ");
// With other accounts connected, two columns hold a second thing (link.js). Here they are
// taken apart again, and each line says which account it is from and how late it came.
const SHARED = { "double10 AS unknown_name": "double10 - 2 * floor(double10 / 2) AS unknown_name", "double17 AS lookup_ms": "double17 - 1024 * floor(double17 / 1024) AS lookup_ms" };
const takenApart = (columns, what) =>
  `${columns.replace(/double1[07] AS \w+/g, (c) => SHARED[c] || c)}, floor(double10 / 2) AS account${what === "probes" ? ", floor(double17 / 1024) AS seconds_late" : ""}`;

// The one query an export sends, and the name of the file it becomes, or
// { error } when what was asked for is not on the short lists above. Nothing
// from the request reaches the text except through those lists and
// literal(), which lets only a plain host name through.
export function exportQuery(env, { what, range, site }) {
  if (!Object.hasOwn(COLUMNS, what || "")) return { error: "Ask for what=probes or what=misses." };
  if (!Object.hasOwn(RANGES, range || "")) return { error: `Ask for a range: ${Object.keys(RANGES).join(", ")}.` };
  let quoted = "";
  if (site) {
    try {
      // A domain and its www address are one site (sites-list.js).
      quoted = addressesOf(oneSite(site)).map(literal).join(", ");
    } catch {
      return { error: "That is not a site name." };
    }
  }
  const dataset = what === "probes" ? datasetOf(env) : missesOf(env);
  return {
    text:
      `SELECT ${env.LABYRINTH_ACCOUNT ? takenApart(columnsOf(what), what) : columnsOf(what)} FROM ${dataset} ` +
      `WHERE timestamp > NOW() - INTERVAL '${RANGES[range].days}' DAY${withoutIgnored(env)}` +
      `${quoted ? ` AND ${SITE_COLUMN[what]} IN (${quoted})` : ""} ORDER BY time FORMAT JSONEachRow`,
    file: `labyrinth-${what}-${range}${quoted ? `-${oneSite(site)}` : ""}${env.LABYRINTH_ACCOUNT ? `-account-${env.LABYRINTH_ACCOUNT}` : ""}-${new Date().toISOString().slice(0, 10)}.ndjson`,
  };
}

// ---- the research data of the experiments ----------------------------------------

// By what is asked for: the table, what its lines are sorted by, how its time is written, how
// many lines come in one text, and how many in one page. The lists of a plan can be long, so
// there are few of those in either.
const TABLES = {
  "experiment-visitors": { table: "experiment_visitors", order: "day, part, visitor", time: "day", lines: 500, page: 2500 },
  "experiment-days": { table: "experiment_days", order: "day, part, place, choice, grp, kind", time: "day", lines: 500, page: 2500 },
  "experiment-plans": { table: "experiment_plans", order: "at", time: "s", lines: 10, page: 50 },
  "experiment-log": { table: "experiment_log", order: "id", time: "s", lines: 250, page: 2500 },
  "experiment-choices": { table: "experiment_choices", order: "part, place, choice, print", time: "", lines: 1000, page: 5000 },
  "experiment-texts": { table: "experiment_texts", order: "day", time: "day", lines: 50, page: 500 },
  "experiment-notes": { table: "experiment_notes", order: "week", time: "day", column: "week", lines: 10, page: 50 },
};
// Who pressed something is nobody else's business. And a line that Claude wrote stays out of the file while bots get it, or whoever
// publishes the file would hand them the list of what to look for. A draft that is still being checked may be one in a minute, and
// a fingerprint is enough to tell a line by. A draft that did not pass can be the same line once more, or nearly, and what was thought about
// any line, also one that is long gone, can quote another. So while there is one in use, all of that stays out, whatever is in it.
const USED = "IN ('asked', 'ready', 'in', 'lead')";
const ANY = `EXISTS (SELECT 1 FROM experiment_texts AS used WHERE used.state ${USED})`;
const WORDS = `state ${USED} OR (state NOT IN ('out', 'removed') AND ${ANY})`;
const IN_USE = Object.fromEntries(Object.entries({ text: WORDS, print: WORDS, idea: ANY, answers: ANY }).map(([name, hidden]) => [`experiment_texts.${name}`, `CASE WHEN ${hidden} THEN '' ELSE ${name} END`]));
const INSTEAD = { "experiment_log.who": "CASE WHEN who = 'itself' THEN who ELSE 'a person' END", ...IN_USE };
// One field as the database writes it: text in quotes, a number as it is, nothing for what is
// missing. A text that a spreadsheet would run gets an apostrophe in front, as in tables.js.
const fieldSql = (is) => `CASE typeof(${is}) WHEN 'null' THEN '' WHEN 'text' THEN '"' || CASE WHEN substr(${is}, 1, 1) IN ('=', '+', '-', '@', char(9), char(13)) THEN '''' ELSE '' END || replace(${is}, '"', '""') || '"' ELSE ${is} END`;
// In groups, as the database takes only so many steps inside each other.
const joined = (list, size = 8) => (list.length <= size ? list.join(" || ',' || ") : joined(Array.from({ length: Math.ceil(list.length / size) }, (_, i) => `(${list.slice(i * size, (i + 1) * size).join(" || ',' || ")})`), size));
const monthStart = (month, on = 0) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + on, 1));

// The one question a page of a table asks, as [text, ...values], or { error }. Every name in it is
// from the lists above and from trial-tables.js; what was asked for only ever is a value.
//   all   with the lines in use, for an owner only
export function researchQuery({ what, month, page = "1", all = false }) {
  if (!Object.hasOwn(TABLES, what || "")) return { error: "There is no such table." };
  const { table, order, time, column = time === "s" ? "at" : "day", lines, page: size } = TABLES[what];
  if (time && !/^20\d\d-(0[1-9]|1[0-2])$/.test(month || "")) return { error: "Ask for a month, as in month=2026-12." };
  if (!/^[1-9]\d{0,3}$/.test(page)) return { error: "Ask for a page: 1, 2 and so on." };
  const names = RESEARCH[table].map(([name]) => name);
  const edges = !time ? [] : [monthStart(month), monthStart(month, 1)].map((at) => (time === "day" ? at.toISOString().slice(0, 10) : at.getTime() / 1000));
  const where = time ? ` WHERE ${column} >= ?1 AND ${column} < ?2` : "";
  const instead = (key) => Object.hasOwn(INSTEAD, key) && !(all && Object.hasOwn(IN_USE, key));
  const line = joined(names.map((name) => fieldSql(instead(`${table}.${name}`) ? `(${INSTEAD[`${table}.${name}`]})` : name)));
  return {
    names, size, file: `labyrinth-${what}${all ? "-all" : ""}${time ? `-${month}` : ""}-${page}.csv`,
    ask: [
      `SELECT (i - 1) / ${lines} AS b, count(*) AS n, group_concat(line, char(13) || char(10)) AS text FROM (SELECT row_number() OVER (ORDER BY ${order}) AS i, ${line} AS line FROM ${table}${where} ORDER BY ${order} LIMIT ${size} OFFSET ?${edges.length + 1}) GROUP BY b ORDER BY b`,
      ...edges, (Number(page) - 1) * size,
    ],
  };
}
// The meanings of all columns, as a text to read.
const ABOUT_CLAUDE = [
  "Two kinds of things are tried. The ways in experiment_choices were written by hand. The lines in experiment_texts were written by Claude, one a day at the most, and written_by says by which model. So the two can be compared, but they are judged by different rules: a line comes and goes within weeks, and what counts for it is at most 60 seconds of a visitor's time.",
  "A line in experiment_texts has a place and a number, as a way has a place and a choice. In experiment_visitors and experiment_days it is counted under that number. Number 0 is no line. While a line is in use or being checked, its text and its fingerprint are left out here, so that nobody can tell bots what to look for. For as long as there is any such line, so are the text and the fingerprint of every draft that did not pass, and in all rows the idea and what the check said, as these can repeat a line in use. A line that has left keeps its text and its fingerprint. All of it is in the file once no line is in use, and an owner can download it at any time.",
  "The notes in experiment_notes were written by Claude from numbers alone. They can be wrong, and nothing is decided by them.",
].join("\n");
export const researchGuide = () =>
  `The research data of the experiments. A time is in UTC. An empty field means that it is not known, or was not shown.\n\n${ABOUT_CLAUDE}\n\n${Object.values(TABLES).map(({ table }) => `${table}\n${RESEARCH[table].map(([name, meaning]) => `  ${name}: ${meaning}`).join("\n")}\n`).join("\n")}`;

// One weekly note as a text to read.
async function notePage(request, env, asked) {
  const week = asked.get("week") || "";
  if (!/^20\d\d-\d\d-\d\d$/.test(week)) return htmlResponse(plain("Ask for a week by its Monday, as in week=2026-12-21."), 400);
  if (!env.LABYRINTH_DB) return htmlResponse(plain("There is no database: bind one as LABYRINTH_DB."), 503);
  const { noteAsText } = await import("./text-page.js");
  const [row] = await askTables(env, "SELECT * FROM experiment_notes WHERE week = ?1", week);
  const text = row && noteAsText(row);
  return text ? new Response(request.method === "HEAD" ? null : text, { headers: fileHeaders(`labyrinth-note-${week}.txt`, "text/plain") }) : htmlResponse(plain("There is no note about that week."), 404);
}

// GET {base}/export?what=experiment-visitors&month=2026-12&page=1, or what=experiment-columns, or
// what=experiment-note&week=2026-12-21. With what=experiment-texts an owner may add all=1.
// The database writes the lines, so that a page of them costs this Worker little.
// x-labyrinth-more says that there is another page.
async function researchPage(request, env, asked, role) {
  const what = asked.get("what");
  const all = asked.has("all");
  if (all && !mayBe(role, "owner")) return htmlResponse(plain("Only an owner may have the lines that are in use."), 403);
  if (what === "experiment-note") return notePage(request, env, asked);
  if (what === "experiment-columns") return new Response(request.method === "HEAD" ? null : researchGuide(), { headers: fileHeaders("labyrinth-experiment-columns.txt", "text/plain") });
  const query = researchQuery({ what, month: asked.get("month"), page: asked.get("page") || "1", all: all && what === "experiment-texts" });
  if (query.error) return htmlResponse(plain(query.error), 400);
  if (!env.LABYRINTH_DB) return htmlResponse(plain("There is no database: bind one as LABYRINTH_DB."), 503);
  const headers = fileHeaders(query.file, "text/csv");
  if (request.method === "HEAD") return new Response(null, { headers });
  let rows;
  try {
    rows = await askTables(env, ...query.ask);
  } catch (err) {
    return htmlResponse(plain(`The data could not be fetched: ${String(err && err.message).slice(0, 200)}`), 502);
  }
  const more = rows.reduce((sum, r) => sum + Number(r.n), 0) >= query.size;
  const head = query.ask.at(-1) ? "" : `${query.names.map((name) => `"${name}"`).join(",")}\r\n`;
  return new Response(head + rows.map((r) => `${r.text}\r\n`).join(""), { headers: { ...headers, ...(more ? { "x-labyrinth-more": "1" } : {}) } });
}

const fileHeaders = (name, type = "application/x-ndjson") => ({
  "content-type": `${type}; charset=utf-8`,
  "content-disposition": `attachment; filename="${name}"`,
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex",
  "referrer-policy": "same-origin",
});

// GET {base}/export?what=addresses|columns
// GET {base}/export?what=probes|misses&range=24h|7d|30d|90d&site=name
// GET {base}/export?what=experiment-...  the research data, above
// dashboard.js has already checked the session by the time this runs. The
// answer from the SQL API is passed on as it arrives, never read here, so a
// download of a hundred thousand rows costs this Worker the same as one row.
export async function exportPage(request, env, ctx) {
  const asked = ctx.url.searchParams;
  const what = asked.get("what");
  if (/^experiment-/.test(what || "")) return researchPage(request, env, asked, (ctx.session && ctx.session.role) || "owner");
  if (what === "addresses" || what === "columns") {
    let rows = [...columnRows(), ...(env.LABYRINTH_ACCOUNT ? ACCOUNT_ROWS : [])];
    if (what === "addresses") {
      const [gangs, known, badges, returning] = await Promise.all(["gangs", "known", "badges", "returning"].map((name) => (name === "badges" ? readBadges(env) : readDoc(env, KEYS[name]))));
      rows = addressRows({ gangs, known, badges, returning }, (ip) => isIgnored(env, ip));
    }
    const text = rows.map((row) => `${JSON.stringify(row)}\n`).join("");
    return new Response(request.method === "HEAD" ? null : text, { headers: fileHeaders(`labyrinth-${what}-${new Date().toISOString().slice(0, 10)}.ndjson`) });
  }
  // Which names belong to which site has to be known first.
  normalizeSites(await readDoc(env, KEYS.sites));
  const query = exportQuery(env, { what: asked.get("what"), range: asked.get("range"), site: asked.get("site") });
  if (query.error) return htmlResponse(plain(query.error), 400);
  if (!canQuery(env)) return htmlResponse(plain("Analytics is not configured: set CF_ACCOUNT_ID and the LABYRINTH_AE_TOKEN secret."), 503);
  const headers = fileHeaders(query.file);
  // Asking only for the headers runs no query.
  if (request.method === "HEAD") return new Response(null, { headers });
  let answer;
  try {
    answer = await sqlRaw(env, query.text);
  } catch (err) {
    return htmlResponse(plain(`The data could not be fetched: ${String(err && err.message).slice(0, 200)}`), 502);
  }
  if (!answer.ok) return htmlResponse(plain(`The data could not be fetched: SQL ${answer.status}: ${(await answer.text()).slice(0, 200)}`), 502);
  return new Response(answer.body, { headers });
}
