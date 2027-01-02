// Where Labyrinth keeps things on Cloudflare: reading probes back through the
// Analytics Engine SQL API, and the handful of small JSON documents that hold
// what has been learned (a Workers KV namespace bound as LABYRINTH_KV).
//
// Each document has exactly one writer, so two updates can never overwrite
// each other's work:
//   rules   the owner's decisions, written only by dashboard actions
//   pacing  the pacing mix, written only by the daily job
//   inbox   suggestions waiting for the owner, written only by the daily job
//   job     where the daily job has got to, written only by the daily job
//   networks  who runs the network of addresses recorded without one, as looked
//           up at a public registry; written by the hourly run and by the
//           dashboard page as it is drawn. The one document with two writers:
//           losing a lookup to the other only means asking again.
export const KEYS = { way: "labyrinth/way", wanted: "labyrinth/wanted", spend: "labyrinth/spend", rules: "labyrinth/rules", ipsum: "labyrinth/ipsum", cisa: "labyrinth/cisa", reports: "labyrinth/reports", health: "labyrinth/health", lists: "labyrinth/lists", pacing: "labyrinth/pacing", inbox: "labyrinth/inbox", job: "labyrinth/job", networks: "labyrinth/networks", decisions: "labyrinth/decisions", archive: "labyrinth/archive", sites: "labyrinth/sites", release: "labyrinth/release", returning: "labyrinth/returning", gangs: "labyrinth/gangs", known: "labyrinth/known", makers: "labyrinth/makers", badges: "labyrinth/badges", flags: "labyrinth/flags", usage: "labyrinth/usage", outside: "labyrinth/outside", others: "labyrinth/others", settings: "labyrinth/settings", alerts: "labyrinth/alerts", feed: "labyrinth/feed", key: "labyrinth/key", names: "labyrinth/names", shares: "labyrinth/shares", sharer: "labyrinth/sharer", mine: "labyrinth/mine", ended: "labyrinth/ended", looked: "labyrinth/looked", companies: "labyrinth/companies", seen: "labyrinth/seen", news: "labyrinth/news", unknown: "labyrinth/unknown", maze: "labyrinth/maze", trials: "labyrinth/trials" };

// Where the dashboard lives on this host: /lab, unless LABYRINTH_DASHBOARD_PATH
// says otherwise. "/" puts it at the root, for a host that is nothing but the
// dashboard. Returned without a trailing slash, so the root is "".
export function dashboardBase(env) {
  const raw = trimSlashes(String((env && env.LABYRINTH_DASHBOARD_PATH) || "/lab").trim().slice(0, 100));
  if (raw === "") return "";
  return raw.length <= 60 && /^(\/[A-Za-z0-9_-]+)+$/.test(raw) ? raw : "/lab";
}
// The one host the dashboard answers on, when LABYRINTH_DASHBOARD_HOST names
// it. A Worker that also sits in front of other sites must never serve the
// dashboard's pages under their names. Left unset, any host will do, which is
// right for a dashboard served from inside a single site.
export function onDashboardHost(env, hostname) {
  const host = String((env && env.LABYRINTH_DASHBOARD_HOST) || "").trim().toLowerCase();
  // "lab.example.com." is the same host written out in full.
  const asked = String(hostname || "").toLowerCase();
  return !host || (asked.endsWith(".") ? asked.slice(0, -1) : asked) === host;
}
// One Worker among those that share the data serves the dashboard and runs the
// daily job: the one whose LABYRINTH_ROLE is "dashboard". Every other Worker
// only traps and records, which is also what a Worker with no role does.
export const isDashboardRole = (env) => String((env && env.LABYRINTH_ROLE) || "").trim().toLowerCase() === "dashboard";

// One in another Cloudflare account, which sends its records to the dashboard (node.js).
export const isNodeRole = (env) => String((env && env.LABYRINTH_ROLE) || "").trim().toLowerCase() === "node";

// A path without its one trailing slash, so "/lab/" is "/lab"; "/" stays as it
// is. Written without a pattern on purpose: the path is whatever a scanner
// sent, and a pattern for "the slashes at the end" takes quadratic time on a
// long run of slashes that is not at the end.
export const trimSlash = (pathname) => (pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname);
// The same for every slash at the end.
export function trimSlashes(value) {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) end--;
  return end === value.length ? value : value.slice(0, end);
}

// The dashboard's own addresses under that base.
export const dashboardPages = (base) => ({ home: base || "/", callback: `${base}/callback`, logout: `${base}/logout`, live: `${base}/live`, liveNew: `${base}/live/new`, liveRoom: `${base}/live/room`, learn: `${base}/learn`, way: `${base}/learn/maze`, trials: `${base}/learn/experiments`, wanted: `${base}/campaigns/wanted`, reports: `${base}/campaigns/reports`, export: `${base}/export`, history: `${base}/history`, sites: `${base}/sites`, daedalus: `${base}/daedalus`, gangs: `${base}/campaigns`, payloads: `${base}/payloads`, known: `${base}/known`, bot: `${base}/bot`, inter: `${base}/inter.woff2`, mono: `${base}/mono.woff2`, feed: `${base}/feed`, settings: `${base}/settings`, setup: `${base}/setup`, share: `${base}/share`, app: `${base}/app.webmanifest`, icon192: `${base}/icon-192.png`, icon512: `${base}/icon-512.png`, maskable: `${base}/icon-maskable.png` });

// The names of the two Analytics Engine datasets, as given to their bindings
// in wrangler.toml. Set LABYRINTH_DATASET and LABYRINTH_MISS_DATASET if yours
// are called something else. A name goes straight into a query, so it has to
// be a plain identifier.
const named = (value, fallback) => (/^[A-Za-z_][A-Za-z0-9_]{0,60}$/.test(String(value || "")) ? String(value) : fallback);
export const datasetOf = (env) => named(env && env.LABYRINTH_DATASET, "labyrinth");
export const missesOf = (env) => named(env && env.LABYRINTH_MISS_DATASET, "labyrinth_misses");

export const canQuery = (env) => Boolean(env && env.CF_ACCOUNT_ID && env.LABYRINTH_AE_TOKEN);

// Runs one query and returns its rows. The text is always built here from
// fixed pieces and from values this code made itself (see literal()); nothing a
// scanner sent is ever part of it.
export async function sql(env, text) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/analytics_engine/sql`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.LABYRINTH_AE_TOKEN}`, "content-type": "text/plain" },
    // Said outright, because the documentation disagrees with itself about
    // what comes back when it is left out.
    body: `${text} FORMAT JSON`,
  });
  if (!res.ok) {
    const err = new Error(`SQL ${res.status}: ${(await res.text()).slice(0, 200)}`);
    // Somebody listens while the pages are checked after an update (page-check.js).
    if (env.LABYRINTH_REFUSED) env.LABYRINTH_REFUSED(err);
    throw err;
  }
  return (await res.json()).data || [];
}

// The database refuses a query of more than 10,000 characters, and that is only some five
// hundred addresses. A longer list is asked for in several queries: these are the lists, each
// ready to be put between brackets, with room left for the rest of the query.
export const LIST_SIZE = 7000;
export function addressLists(ips, size = LIST_SIZE) {
  const lists = [];
  let last = "";
  for (const ip of ips) {
    const next = `'${ip}'`;
    if (last && last.length + next.length + 2 > size) {
      lists.push(last);
      last = "";
    }
    last += last ? `, ${next}` : next;
  }
  if (last) lists.push(last);
  return lists;
}

// The same request for a caller that wants the answer as it arrives, not as
// rows: resolves to the SQL API's own response, unread. The text has to end
// in its own FORMAT. This is what lets an export of any size pass through the
// Worker without costing it any work per row.
export function sqlRaw(env, text) {
  return fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/analytics_engine/sql`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.LABYRINTH_AE_TOKEN}`, "content-type": "text/plain" },
    body: text,
  });
}

// A value for a query, quoted. Only plain host names and hex fingerprints get
// through: anything else throws before a query is ever sent.
export function literal(value) {
  const s = String(value);
  if (!/^[a-z0-9][a-z0-9.-]{0,99}$/.test(s)) throw new Error("not a safe value for a query");
  return `'${s}'`;
}

// The owner's own addresses, from the LABYRINTH_IGNORE_IPS secret (separated by
// commas or spaces). Their probes are still trapped but never recorded, and
// anything already recorded from them is left out of every query, so testing
// the trap does not skew the stats or what is learned. Kept as a secret so the
// addresses appear nowhere in the code or the configuration.
const ADDRESS = /^[0-9a-f:.]{3,45}$/;
let parsed = { raw: null, list: [] };
export function ignoredIps(env, now = Date.now()) {
  const raw = String((env && env.LABYRINTH_IGNORE_IPS) || "");
  if (parsed.raw !== raw) {
    const list = raw.toLowerCase().split(/[\s,]+/).filter((ip) => ADDRESS.test(ip)).slice(0, 50);
    parsed = { raw, list };
  }
  const mine = activeMine(env, now);
  return mine.length ? [...parsed.list, ...mine.map((net) => net.replace("/64", ""))] : parsed.list;
}

// Those the owner signed in from (mine.js), by network: an IPv4 address as it
// is, an IPv6 one as the /64 it is in, whose other half changes all the time.
// The document is { v: 1, on, nets: { network: last seen } }, and is put on
// the settings as LABYRINTH_MINE by whoever read it.
export const MINE_DAYS = 30;
export function netOf(ip) {
  const s = String(ip || "").toLowerCase();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) return s.split(".").every((n) => Number(n) < 256) ? s : "";
  if (!/^[0-9a-f:]{3,39}$/.test(s) || s.split("::").length > 2) return "";
  const [head, tail] = s.split("::").map((part) => (part ? part.split(":") : []));
  const groups = tail ? [...head, ...Array(Math.max(1, 8 - head.length - tail.length)).fill("0"), ...tail] : head;
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return "";
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}
// How the addresses of a /64 begin when written the usual way, or null for an
// IPv4 address, which is only itself.
export function prefixesOf(net) {
  if (!net.endsWith("::/64")) return null;
  const groups = net.slice(0, -5).split(":");
  const short = groups.join(":").replace(/(:0)+$/, "");
  return [`${groups.join(":")}:`, ...(short === groups.join(":") ? [] : [`${short}::`])];
}
const NET = /^(\d{1,3}(\.\d{1,3}){3}|[0-9a-f]{1,4}(:[0-9a-f]{1,4}){3}::\/64)$/;
export function normalizeMine(doc) {
  const had = doc && typeof doc === "object" ? doc : {};
  const nets = Object.entries(had.nets && typeof had.nets === "object" ? had.nets : {}).filter(([net, seen]) => NET.test(net) && Number(seen) > 0);
  // Tests made before there was a seal for them (selftest.js): each by address,
  // user agent and time together, for the address may be shared.
  const tests = (Array.isArray(had.tests) ? had.tests : []).filter((t) => t && ADDRESS.test(t.ip) && /^[\w .\/-]{1,80}$/.test(t.ua) && t.from > 0 && t.to > t.from && t.to - t.from <= 86400);
  return {
    v: 1,
    on: had.on !== false,
    nets: Object.fromEntries(nets.slice(0, 50).map(([net, seen]) => [net, Number(seen)])),
    // Whose each of them is, for the Settings page.
    ...(had.who && typeof had.who === "object" ? { who: Object.fromEntries(Object.entries(had.who).filter(([net, email]) => NET.test(net) && typeof email === "string").slice(0, 50)) } : {}),
    ...(tests.length ? { tests: tests.slice(0, 10).map(({ ip, ua, from, to }) => ({ ip, ua, from: Math.floor(from), to: Math.floor(to) })) } : {}),
  };
}
const lapsed = (seen, now) => now / 1000 - seen >= MINE_DAYS * 86400;
export function activeMine(env, now = Date.now()) {
  const mine = env && env.LABYRINTH_MINE;
  return mine && mine.on ? Object.entries(mine.nets).filter(([, seen]) => !lapsed(seen, now)).map(([net]) => net) : [];
}
export function isIgnored(env, ip) {
  if (!ip) return false;
  if (ignoredIps({ LABYRINTH_IGNORE_IPS: env && env.LABYRINTH_IGNORE_IPS }).includes(String(ip).toLowerCase())) return true;
  const mine = activeMine(env);
  return mine.length > 0 && mine.includes(netOf(ip));
}
// A piece of a WHERE clause that leaves those addresses out; index1 is the IP.
// Each one has been checked to be nothing but an address, so it is safe here.
// The Sites page's test hits are saved under this instead of an address, and
// left out with the owner's own.
export const CHECK_IP = "labyrinth-check";
//
// Records of other accounts (accounts.js) are left out as well, unless the caller asks for
// them: LABYRINTH_ACCOUNT is "home" once there are any, "all", or the number of one. It is
// not set where no account was ever connected, and the question is then as it always was.
// Several numbers, as in "0,2", are those together (all-accounts.js).
const accountIs = (which) =>
  !which || which === "all" ? "" : /,/.test(which) ? ` AND (${which.split(",").map((id) => `floor(double10 / 2) = ${Math.floor(Number(id))}`).join(" OR ")})` : (which === "home" || which === "only" ? " AND double10 < 2" : ` AND floor(double10 / 2) = ${Math.floor(Number(which))}`);
export const ofAccount = (env, which) => (env && env.LABYRINTH_ACCOUNT ? { ...env, LABYRINTH_ACCOUNT: which } : env);
// For what fills in a gap: the account that is looked at, and this one when it is all of them.
export const oneOf = (env) => accountIs(env && env.LABYRINTH_ACCOUNT && (env.LABYRINTH_ACCOUNT === "all" ? "home" : env.LABYRINTH_ACCOUNT));
// What is worked out a second time from the records of all accounts, for the pages only
// (all-accounts.js). Whatever decides something has "home" in its settings and gets its own.
export const TWICE = [KEYS.gangs, KEYS.known, KEYS.wanted];
// The campaigns of the second one are numbered from here, so that no number means two.
// Names go round every 600 (nickname() in gangs.js): this is half a round away.
export const COPY_IDS = 6000300;
const connected = (env) => ((env && env.LABYRINTH_ACCOUNTS) || []).filter((a) => !a.gone);
export const isTogether = (env) => Boolean(env && env.LABYRINTH_ACCOUNT && !["home", "only"].includes(env.LABYRINTH_ACCOUNT) && connected(env).length);
export const shownKey = (env, key) => (isTogether(env) && TWICE.includes(key) ? `${key}-all` : key);
// all: the accounts it was made from, 0 is this one. With one that was withdrawn since it
// is worth nothing any more, and is made anew.
export const madeFrom = (env) => [0, ...connected(env).map((a) => a.id)];
export const wholeOf = (env, doc) => (doc && Array.isArray(doc.all) && doc.all.every((id) => madeFrom(env).includes(id)) ? doc : null);
// alone: the second one is not there yet, so this is the one of this account.
export async function readShown(env, key) {
  const at = shownKey(env, key);
  if (at === key) return readDoc(env, key);
  const whole = wholeOf(env, await readDoc(env, at));
  if (whole) return whole;
  const doc = await readDoc(env, key);
  return doc && { ...doc, alone: true };
}
// For what is counted for one account: with more than one connected, another could have a
// say in the second one, so it is only used where there is no other.
export const readSole = (env, key) => readShown(connected(env).length === 1 ? env : ofAccount(env, "home"), key);
export const onlyHere = (env) => accountIs(env && env.LABYRINTH_ACCOUNT && "home");
// When it happened: a record from another account says how late it came (link.js).
export const ARRIVED = "toUnixTimestamp(timestamp)";
export const happened = (env) => (env && env.LABYRINTH_ACCOUNT ? `(${ARRIVED} - floor(double17 / 1024))` : ARRIVED);
export function withoutIgnored(env, now = Date.now()) {
  const list = [...ignoredIps({ LABYRINTH_IGNORE_IPS: env && env.LABYRINTH_IGNORE_IPS }), CHECK_IP];
  const mine = env && env.LABYRINTH_MINE && env.LABYRINTH_MINE.on ? Object.entries(env.LABYRINTH_MINE.nets) : [];
  const tests = (env && env.LABYRINTH_MINE && env.LABYRINTH_MINE.tests) || [];
  return (
    accountIs(env && env.LABYRINTH_ACCOUNT) +
    ` AND index1 NOT IN (${list.map((ip) => `'${ip}'`).join(", ")})` +
    mine
      .map(([net, seen]) => {
        const starts = prefixesOf(net);
        const from = starts ? starts.map((start) => `startsWith(index1, '${start}')`).join(" OR ") : `index1 = '${net}'`;
        // One that has lapsed is somebody else's now, but what is older is not.
        return ` AND NOT ((${from})${lapsed(seen, now) ? ` AND toUnixTimestamp(timestamp) < ${Math.floor(seen + MINE_DAYS * 86400)}` : ""})`;
      })
      .join("") +
    // blob4 is the user agent in both datasets.
    tests.map((t) => ` AND NOT (index1 = '${t.ip}' AND blob4 = '${t.ua}' AND toUnixTimestamp(timestamp) >= ${t.from} AND toUnixTimestamp(timestamp) < ${t.to})`).join("")
  );
}

// For showing a page: a read that fails gives null, like a document that is
// not there, and the key is added to `failed` (when given) so the page can say
// that what it shows may be incomplete.
export async function readDoc(env, key, failed) {
  if (!env.LABYRINTH_KV) return null;
  try {
    return await env.LABYRINTH_KV.get(key, { type: "json" });
  } catch (err) {
    console.log("labyrinth", `could not read ${key}:`, String(err && err.message));
    if (failed) failed.push(key);
    return null;
  }
}

// For a change that is about to be saved. Here a read that fails throws, so
// the change stops: built on nothing, it would replace what is stored. A
// document that is there but damaged still counts as none, as it always has.
export async function readDocForChange(env, key) {
  const stored = await env.LABYRINTH_KV.get(key);
  if (stored === null || stored === undefined) return null;
  try {
    return JSON.parse(stored);
  } catch {
    return null;
  }
}

export async function writeDoc(env, key, doc, options) {
  const body = JSON.stringify(doc);
  try {
    await env.LABYRINTH_KV.put(key, body, options);
  } catch {
    // KV takes one write a second to the same key; wait that out once.
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await env.LABYRINTH_KV.put(key, body, options);
  }
}
