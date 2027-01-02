// The daily learning job. Once a day it reads back what was recorded and
//   1. suggests names for clients nobody has named ("names")
//   2. suggests bait from paths scanners asked for that nothing trapped ("bait")
//   3. shifts the pacing mix toward what wasted the most bot time ("pacing")
//   4. optionally asks Claude what the unnamed clients look like ("research")
//   5. acts on the suggestions that are clear, and leaves the rest ("decide")
//
// The free plan allows very little CPU per run, so the job is a list of small
// steps and each scheduled run does exactly one: an hourly trigger walks
// through the day's steps, each with a run to itself, and a step that fails is
// tried again the next hour. The heavy lifting is done by the queries; the
// code here only handles tens of rows.
import { sql, canQuery, readDocForChange, writeDoc, literal, withoutIgnored, KEYS, datasetOf, missesOf } from "./store.js";
import { normalizeRules } from "./rules.js";
import { guessTargets } from "./sort.js";
import { normalizeInbox, labelSuggestions, baitSuggestions, waiting, forOwner } from "./suggest.js";
import { decide, withDecisions, normalizeDecisions, nothingToLookUp, LIMITS as DECIDE } from "./decide.js";
import { learn, normalizePolicy, DEFAULTS } from "./pacing.js";
import { providerFor } from "./providers.js";
import { bounds } from "./index.js";

// For how long after its first decision Labyrinth looks for new paths hourly.
export const OFTEN_DAYS = DECIDE.youngDays;
export const STEPS = ["names", "bait", "pacing", "research", "decide"];
const TRIES = 3;
const WINDOW_DAYS = 14;
export const PACING_DAYS = 28;

const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const emptyJob = () => ({ v: 1, day: "", step: 0, tries: 0, log: [] });
export function normalizeJob(doc) {
  if (!doc || typeof doc !== "object" || doc.v !== 1) return emptyJob();
  return {
    v: 1,
    day: typeof doc.day === "string" ? doc.day.slice(0, 10) : "",
    step: Math.max(0, Math.min(STEPS.length, Math.round(Number(doc.step) || 0))),
    tries: Math.max(0, Math.round(Number(doc.tries) || 0)),
    log: Array.isArray(doc.log) ? doc.log.filter((e) => e && typeof e === "object").slice(0, 40) : [],
  };
}

// The documents one run works on: each is read at most once and written at
// most once, however many steps touch it. A read that fails throws, so a step
// never builds on nothing and then saves over what was stored.
function workspace(env) {
  const docs = new Map();
  const changed = new Set();
  return {
    // What the steps did, in numbers, for the button on the Learning page.
    did: {},
    async get(key) {
      if (!docs.has(key)) docs.set(key, await readDocForChange(env, key));
      return docs.get(key);
    },
    set(key, doc) {
      docs.set(key, doc);
      changed.add(key);
    },
    async save() {
      for (const key of changed) await writeDoc(env, key, docs.get(key));
      changed.clear();
    },
  };
}

// Recent rows, minus anything from the owner's own addresses.
const since = (env, days) => `timestamp > NOW() - INTERVAL '${days}' DAY${withoutIgnored(env)}`;
const hexList = (values) => values.map(literal).join(", ");

// The owner's rules together with what was decided here before.
const allRules = async (work) => withDecisions(normalizeRules(await work.get(KEYS.rules)), await work.get(KEYS.decisions));

// How many of the addresses asking for each path that is not there had asked
// for two or more different traps. Those are scanners, whatever they call
// themselves. A Map by path. Only addresses go into the query, each checked to
// be nothing else; the paths are a scanner's own words and never do.
const MOST_CAUGHT = 500;
async function caughtBy(env) {
  const trapped = await sql(env, `SELECT index1 AS ip, count(DISTINCT blob1) AS traps FROM ${datasetOf(env)} WHERE ${since(env, WINDOW_DAYS)} GROUP BY ip ORDER BY traps DESC LIMIT ${MOST_CAUGHT}`);
  const ips = trapped.filter((r) => Number(r.traps) >= 2 && ADDRESS.test(String(r.ip))).map((r) => `'${r.ip}'`);
  if (!ips.length) return new Map();
  const rows = await sql(env, `SELECT blob1 AS path, count(DISTINCT index1) AS caught FROM ${missesOf(env)} WHERE ${since(env, WINDOW_DAYS)} AND blob2 = 'GET' AND blob13 NOT IN ('shut', 'there') AND index1 IN (${ips.join(", ")}) GROUP BY path ORDER BY caught DESC LIMIT 1000`);
  const out = new Map();
  for (const r of rows) {
    const path = String(r.path).toLowerCase();
    out.set(path, Math.max(out.get(path) || 0, Number(r.caught) || 0));
  }
  return out;
}

// How long each kind of bot was held by each way of pacing, and where they gave up.
// only: one more condition, for the records of some sites.
export async function pacingRows(env, only = "") {
  // blob10 is the kind of bot, blob11 the pacing it was given. double2 is ms
  // held, double3 whether it stayed to the end, double4 the ms planned.
  const paced = `FROM ${datasetOf(env)} WHERE ${since(env, PACING_DAYS)}${only} AND blob11 != '' AND blob20 = '' AND double2 > 0`;
  const cap = DEFAULTS.capMs;
  // Analytics Engine wants both answers of an if() to be of one type, and a
  // plain number is not of the type of a column. Made from the column, it is.
  const capped = `if(ms > ${cap}, ms * 0 + ${cap}, ms)`;
  let arms;
  try {
    // Time held per bot first, then bots and totals per way of pacing.
    arms = await sql(
      env,
      `SELECT type, tag, count() AS bots, sum(${capped}) AS total, sum(${capped} * ${capped}) AS sq FROM (` +
        `SELECT blob10 AS type, blob11 AS tag, index1 AS ip, sum(double2 * _sample_interval) AS ms ${paced} GROUP BY type, tag, ip` +
        `) GROUP BY type, tag ORDER BY bots DESC LIMIT 2000`
    );
    arms = arms.map((r) => ({ type: r.type, tag: r.tag, bots: Number(r.bots), sum: Number(r.total), sq: Number(r.sq) }));
  } catch (err) {
    // The simpler form of the same question, without the spread between bots.
    console.log("labyrinth", "pacing fell back to the simpler query:", String(err && err.message));
    arms = await sql(
      env,
      `SELECT blob10 AS type, blob11 AS tag, count(DISTINCT index1) AS bots, sum(double2 * _sample_interval) AS total ${paced} GROUP BY type, tag ORDER BY bots DESC LIMIT 2000`
    );
    arms = arms.map((r) => ({ type: r.type, tag: r.tag, bots: Number(r.bots), sum: Number(r.total) }));
  }
  const waits = await sql(
    env,
    `SELECT blob10 AS type, double3 AS completed, floor(if(double3 > 0, double4, double2) / 1000) AS sec, sum(_sample_interval) AS n ` +
      `${paced} AND double4 > 0 GROUP BY type, completed, sec ORDER BY n DESC LIMIT 5000`
  );
  // The same for the answers to what bots sent (blob20). A failure here costs
  // only this part.
  let says = [];
  try {
    const heard = `FROM ${datasetOf(env)} WHERE ${since(env, PACING_DAYS)}${only} AND blob11 != '' AND blob20 != '' AND double2 > 0`;
    says = await sql(
      env,
      `SELECT type, tag, count() AS bots, sum(${capped}) AS total, sum(${capped} * ${capped}) AS sq FROM (` +
        `SELECT blob10 AS type, blob11 AS tag, index1 AS ip, sum(double2 * _sample_interval) AS ms ${heard} GROUP BY type, tag, ip` +
        `) GROUP BY type, tag ORDER BY bots DESC LIMIT 1000`
    );
    says = says.map((r) => ({ type: r.type, tag: r.tag, bots: Number(r.bots), sum: Number(r.total), sq: Number(r.sq) }));
  } catch (err) {
    console.log("labyrinth", "nothing learned from the answers today:", String(err && err.message));
  }
  return { arms, waits, says };
}

const steps = {
  async names(env, work, now) {
    const rules = await allRules(work);
    // blob3 is the fingerprinted tool; blob12 and blob13 are the client's signatures.
    const unnamed = `FROM ${datasetOf(env)} WHERE ${since(env, WINDOW_DAYS)} AND blob3 = '' AND blob12 != ''`;
    const [groups, stacks] = await Promise.all([
      sql(
        env,
        `SELECT blob12 AS sig, blob13 AS stack, blob4 AS ua, blob14 AS headers, blob15 AS transport, sum(_sample_interval) AS n, ` +
          `count(DISTINCT index1) AS ips, count(DISTINCT blob1) AS paths, min(toUnixTimestamp(timestamp)) AS first, max(toUnixTimestamp(timestamp)) AS last ` +
          `${unnamed} GROUP BY sig, stack, ua, headers, transport ORDER BY ips DESC, n DESC LIMIT 60`
      ),
      sql(
        env,
        `SELECT blob13 AS stack, count(DISTINCT blob4) AS uas, count(DISTINCT index1) AS ips, sum(_sample_interval) AS n, ` +
          `min(toUnixTimestamp(timestamp)) AS first, max(toUnixTimestamp(timestamp)) AS last ` +
          `${unnamed} GROUP BY stack ORDER BY uas DESC, ips DESC LIMIT 20`
      ),
    ]);
    const previous = await work.get(KEYS.inbox);
    // A first pass decides which clients are worth a suggestion; only those get
    // their paths and networks looked up.
    const first = labelSuggestions({ groups, stacks }, rules, previous, now);
    const hex = (value) => /^[0-9a-f]{8,32}$/.test(String(value));
    const sigs = first.filter((s) => (s.kind === "sig" || s.kind === "says") && hex(s.sig)).map((s) => s.sig);
    const rotating = first.filter((s) => s.kind === "stack" && hex(s.stack)).map((s) => s.stack);
    const details = { paths: [], networks: [], agents: [] };
    if (sigs.length) {
      const these = `${unnamed} AND blob12 IN (${hexList(sigs)})`;
      const [paths, networks] = await Promise.all([
        sql(env, `SELECT blob12 AS sig, blob1 AS path, sum(_sample_interval) AS n ${these} GROUP BY sig, path ORDER BY n DESC LIMIT 300`),
        sql(env, `SELECT blob12 AS sig, blob5 AS asn, blob6 AS org, sum(_sample_interval) AS n ${these} GROUP BY sig, asn, org ORDER BY n DESC LIMIT 200`),
      ]);
      details.paths = paths;
      details.networks = networks.map((r) => ({ sig: r.sig, n: r.n, name: (providerFor(r.asn, r.org) || { name: "" }).name })).filter((r) => r.name);
    }
    if (rotating.length) {
      details.agents = await sql(
        env,
        `SELECT blob13 AS stack, blob4 AS ua, sum(_sample_interval) AS n ${unnamed} AND blob13 IN (${hexList(rotating)}) GROUP BY stack, ua ORDER BY n DESC LIMIT 2000`
      );
    }
    const inbox = normalizeInbox(previous);
    inbox.labels = labelSuggestions({ groups, stacks, details }, rules, previous, now);
    inbox.at = now;
    work.set(KEYS.inbox, inbox);
    return `${inbox.labels.length} clients worth a name`;
  },

  async bait(env, work, now) {
    const rules = await allRules(work);
    // In the misses dataset blob1 is the path, blob2 the method, blob3 the kind
    // of client, and blob11 is "1" when it says it is a search or AI crawler.
    const missed = `FROM ${missesOf(env)} WHERE ${since(env, WINDOW_DAYS)} AND blob2 = 'GET' AND blob13 NOT IN ('shut', 'there')`;
    const [caught, rows, crawled] = await Promise.all([
      caughtBy(env),
      sql(
        env,
        `SELECT blob1 AS path, blob3 AS type, sum(_sample_interval) AS n, count(DISTINCT index1) AS ips, ` +
          `min(toUnixTimestamp(timestamp)) AS first, max(toUnixTimestamp(timestamp)) AS last ` +
          `${missed} AND blob11 = '' GROUP BY path, type ORDER BY ips DESC, n DESC LIMIT 400`
      ),
      sql(env, `SELECT blob1 AS path, sum(_sample_interval) AS n ${missed} AND blob11 = '1' GROUP BY path ORDER BY n DESC LIMIT 500`),
    ]);
    const previous = await work.get(KEYS.inbox);
    const inbox = normalizeInbox(previous);
    const tally = {};
    inbox.bait = baitSuggestions({ rows, crawled, caught }, rules, previous, now, tally);
    // What no name gives away is guessed from what else the same bots were after.
    await guessTargets(env, inbox.bait, rows, missed, rules).catch(() => 0);
    inbox.more = tally.more;
    work.did.looked = tally.looked;
    inbox.at = now;
    work.set(KEYS.inbox, inbox);
    return `${inbox.bait.length} paths worth trapping`;
  },

  async pacing(env, work, now) {
    const rules = normalizeRules(await work.get(KEYS.rules));
    if (rules.paused.pacing) return "pacing is switched off";
    let sums = await pacingRows(env);
    // What the site saw before it moved to this account (before.js).
    const had = env.LABYRINTH_BEFORE ? await env.LABYRINTH_BEFORE("pacing") : null;
    if (had) sums = (await import("./before.js")).addPacing(sums, had);
    const before = normalizePolicy(await work.get(KEYS.pacing), bounds(env));
    const next = learn(before, sums, { now: Math.floor(now / 1000), seed: Math.floor(now / 86400000) });
    work.set(KEYS.pacing, next);
    return `${next.types["*"].bots} bots looked at, ${Object.keys(next.types).length - 1} kinds of bot paced on their own`;
  },

  async research(env, work, now) {
    if (!env.LABYRINTH_CLAUDE_KEY) return "no Claude key set, skipped";
    const rules = await allRules(work);
    const { labels, inbox } = waiting(await work.get(KEYS.inbox), rules);
    const state = inbox.research;
    const today = dayOf(now);
    const month = today.slice(0, 7);
    if (state.month !== month) Object.assign(state, { month, spentUsd: 0, runs: 0 });
    if (state.day === today) return "already ran today";
    const seen = new Set(state.seen);
    // A name that was looked up when it appeared (names.js) is not asked twice.
    const [{ normalizeNames }, { nameIn }] = await Promise.all([import("./names.js"), import("./self-name.js")]);
    const { charge, roomFor } = await import("./spend.js");
    const known = normalizeNames(await work.get(KEYS.names), now).names;
    const lookedUp = (s) => s.kind !== "stack" && Object.hasOwn(known, (nameIn(s.ua) || {}).key || "");
    const fresh = labels.filter((s) => !seen.has(s.id) && !lookedUp(s) && !nothingToLookUp(s));
    if (!fresh.length) return "nothing new to look up";
    const { research, DEFAULT_MODEL, MAX_GROUPS } = await import("./research.js");
    const room = await roomFor(env, "tools", now);
    if (!room.fit) {
      state.last = { at: now, status: "blocked", note: room.full };
      work.set(KEYS.inbox, inbox);
      return `${room.full} Skipped`;
    }
    const asked = fresh.slice(0, Math.min(MAX_GROUPS, room.fit));
    const model = String(env.LABYRINTH_CLAUDE_MODEL || DEFAULT_MODEL);
    // The day is marked before the call, so that whatever happens next there is
    // no second paid request today.
    state.day = today;
    state.runs += 1;
    const settle = await charge(env, "tools", asked.length, now);
    work.set(KEYS.inbox, inbox);
    await work.save();
    let result;
    try {
      result = await research(env.LABYRINTH_CLAUDE_KEY, model, asked);
    } catch (err) {
      result = { status: "failed", note: String(err && err.message).slice(0, 200), usd: err && err.free ? 0 : undefined, searches: 0 };
    }
    await settle(result.usd);
    state.last = { at: now, status: result.status, note: String(result.note || "").slice(0, 400), usd: result.usd || 0, searches: result.searches || 0, asked: asked.length, model, suspect: Boolean(result.suspect) };
    if (result.status === "done" || result.status === "declined") {
      // Asked and answered (or refused): do not pay to ask about these again.
      state.seen = [...asked.map((s) => s.id), ...state.seen].slice(0, 400);
      for (const s of inbox.labels) {
        const finding = result.findings && result.findings[s.id];
        if (finding) s.research = { ...finding, at: now, suspect: Boolean(result.suspect) };
      }
    }
    work.set(KEYS.inbox, inbox);
    return `${result.status}: asked about ${asked.length}, about $${(result.usd || 0).toFixed(2)}`;
  },

  // Last, so that it sees what the steps before it found.
  async decide(env, work, now) {
    const rules = normalizeRules(await work.get(KEYS.rules));
    if (rules.paused.deciding) return "deciding is switched off";
    const before = await work.get(KEYS.decisions);
    const { labels, bait, inbox } = waiting(await work.get(KEYS.inbox), withDecisions(rules, before), await work.get(KEYS.looked));
    // Suggestions from before this was counted are counted now.
    if (bait.some((s) => s.caught === undefined)) {
      // Without an answer the older rules decide alone.
      const caught = await caughtBy(env).catch(() => new Map());
      for (const s of bait) if (s.caught === undefined) s.caught = caught.get(s.path) || 0;
    }
    const { doc, made } = decide({ labels, bait }, before, rules, { now, research: Boolean(env.LABYRINTH_CLAUDE_KEY), looked: new Set(inbox.research.seen) });
    if (!made.bait && !made.labels) return "nothing clear enough to act on";
    work.set(KEYS.decisions, doc);
    Object.assign(work.did, { trapped: made.bait, named: made.labels });
    return `${made.bait} paths trapped, ${made.labels} clients named`;
  },
};

// Whether today's steps are done, by the job document as it is stored.
export const dayDone = (doc, now) => {
  const job = normalizeJob(doc);
  return job.day === dayOf(now) && job.step >= STEPS.length;
};

// Do one piece of the day's work. options: { now, all } - all runs every step
// that does not cost money, for the "check now" button. Returns what happened.
export async function tick(env, options = {}) {
  const now = Number(options.now) || Date.now();
  if (!env.LABYRINTH_KV) return { ok: false, note: "No LABYRINTH_KV namespace is bound, so there is nowhere to keep what is learned." };
  if (!canQuery(env)) return { ok: false, note: "CF_ACCOUNT_ID and LABYRINTH_AE_TOKEN are needed to read the recorded probes." };
  const work = workspace(env);
  let rules, job;
  try {
    rules = normalizeRules(await work.get(KEYS.rules));
    job = normalizeJob(await work.get(KEYS.job));
  } catch (err) {
    return { ok: false, note: `What is stored could not be read, so nothing was changed: ${String(err && err.message).slice(0, 120)}` };
  }
  const today = dayOf(now);
  const notes = [];

  const run = async (name) => {
    const entry = { at: now, step: name, ok: true, note: "" };
    try {
      entry.note = String(await steps[name](env, work, now)).slice(0, 200);
    } catch (err) {
      entry.ok = false;
      entry.note = String(err && err.message).slice(0, 200);
    }
    job.log = [entry, ...job.log].slice(0, 40);
    notes.push(`${name}: ${entry.note}`);
    return entry.ok;
  };

  if (options.all) {
    // On request: everything but the paid step, in one go.
    if (rules.paused.learning) return { ok: false, note: "Learning is switched off." };
    let ok = true;
    for (const name of STEPS) if (name !== "research") ok = (await run(name)) && ok;
    work.set(KEYS.job, job);
    await work.save();
    // For whoever pressed the button: what it did, and what is left to them.
    const left = forOwner(await work.get(KEYS.inbox), withDecisions(rules, await work.get(KEYS.decisions)), { now, research: Boolean(env.LABYRINTH_CLAUDE_KEY), paths: await work.get(KEYS.looked) }).total;
    return { ok, note: notes.join("; "), did: { looked: 0, trapped: 0, named: 0, ...work.did, left } };
  }

  // While Labyrinth is young, new paths are looked for every hour, not once a
  // day. A check that changed nothing is not worth a line on the page.
  if (options.check) {
    if (rules.paused.learning || rules.paused.deciding) return { ok: true, note: "switched off" };
    const { began } = normalizeDecisions(await work.get(KEYS.decisions));
    if (began && now - began > OFTEN_DAYS * 86400000) return { ok: true, note: "once a day is enough by now" };
    const before = job.log;
    const ok = (await run("bait")) && (await run("decide"));
    if (ok && !work.did.trapped && !work.did.named) job.log = before;
    else work.set(KEYS.job, job);
    await work.save();
    return { ok, note: notes.join("; ") };
  }

  if (options.only) {
    const ok = await run(options.only);
    work.set(KEYS.job, job);
    await work.save();
    return { ok, note: notes.join("; ") };
  }

  if (job.day !== today) Object.assign(job, { day: today, step: 0, tries: 0 });
  // idle: nothing was left to do, so this run has its CPU time to spare.
  if (job.step >= STEPS.length) return { ok: true, idle: true, note: "Today's run is finished." };
  if (rules.paused.learning) {
    Object.assign(job, { step: STEPS.length, tries: 0 });
    job.log = [{ at: now, step: "all", ok: true, note: "learning is switched off, skipped" }, ...job.log].slice(0, 40);
    work.set(KEYS.job, job);
    await work.save();
    return { ok: true, note: "Learning is switched off." };
  }
  // The try is counted before the step runs: a run the platform ends half way
  // (out of CPU) then still counts, and the step is passed over in the end.
  if (job.tries >= TRIES) Object.assign(job, { step: job.step + 1, tries: 0 });
  if (job.step >= STEPS.length) {
    work.set(KEYS.job, job);
    await work.save();
    return { ok: true, note: "Today's run is finished." };
  }
  job.tries += 1;
  await writeDoc(env, KEYS.job, job);
  const ok = await run(STEPS[job.step]);
  // A step that keeps failing is passed over, so one broken query cannot hold
  // up the rest of the day.
  if (ok || job.tries >= TRIES) Object.assign(job, { step: job.step + 1, tries: 0 });
  work.set(KEYS.job, job);
  await work.save();
  return { ok, note: notes.join("; ") };
}

// ---- networks for older probes ---------------------------------------------

// Probes stored before the network was recorded kept their address. Each
// hourly run looks a few of those addresses up at RIPEstat, the public
// registry service of the European internet registry, and remembers who runs
// their network, so the dashboard can show a provider for them. This is the
// one place Labyrinth sends anything to an outside service besides the
// optional research: the bare address of a scanner, nothing else. Twenty an
// hour keeps well inside the free plan's limit on outgoing requests.
const LOOKUPS_PER_RUN = 20;
const REMEMBERED = 3000;
const ADDRESS = /^[0-9a-f:.]{3,45}$/;

export function normalizeNetworks(doc) {
  const ips = {};
  if (doc && typeof doc === "object" && doc.v === 1 && doc.ips && typeof doc.ips === "object") {
    for (const [ip, e] of Object.entries(doc.ips)) {
      if (ADDRESS.test(ip) && e && typeof e === "object") ips[ip] = { a: Math.max(0, Math.round(Number(e.a) || 0)), o: String(e.o || "").slice(0, 120), t: Number(e.t) || 0 };
    }
  }
  return { v: 1, ips };
}

// Ask the registry who announces each address. Returns what it learned, keyed
// by address: { a: AS number (0 if nobody announces it), o: holder, t: when }.
// An address the registry could not answer for is left out, to be asked again.
export async function lookupNetworks(ips, options = {}) {
  const send = options.fetch || fetch;
  const now = Math.floor((Number(options.now) || Date.now()) / 1000);
  const found = {};
  await Promise.all(
    ips
      .filter((ip) => ADDRESS.test(ip))
      .slice(0, LOOKUPS_PER_RUN)
      .map(async (ip) => {
        try {
          const res = await send(`https://stat.ripe.net/data/prefix-overview/data.json?resource=${encodeURIComponent(ip)}&sourceapp=labyrinth`, { signal: AbortSignal.timeout(10000) });
          if (!res.ok) return;
          const body = await res.json();
          const first = body && body.data && Array.isArray(body.data.asns) ? body.data.asns[0] : null;
          found[ip] =
            first && Number(first.asn) > 0
              ? { a: Math.round(Number(first.asn)), o: String(first.holder || "").replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 120), t: now }
              : { a: 0, o: "", t: now };
        } catch {
          // The registry was slow or unreachable; it will be asked again.
        }
      })
  );
  return found;
}

// Add what was just learned to what is remembered, newest kept when it is full.
// known: the document as the caller has just read it, to save reading it twice.
export async function rememberNetworks(env, found, known) {
  if (!env.LABYRINTH_KV || !Object.keys(found).length) return;
  const doc = known || normalizeNetworks(await readDocForChange(env, KEYS.networks));
  Object.assign(doc.ips, found);
  // No stored probe is older than 90 days, so no older answer can be needed.
  const newest = Math.max(0, ...Object.values(doc.ips).map((e) => Number(e.t) || 0));
  const kept = Object.entries(doc.ips)
    .filter(([, e]) => newest - (Number(e.t) || 0) < 90 * 86400)
    .sort((x, y) => y[1].t - x[1].t)
    .slice(0, REMEMBERED);
  await writeDoc(env, KEYS.networks, { v: 1, ips: Object.fromEntries(kept) });
}

export async function fillNetworks(env, options = {}) {
  if (!env.LABYRINTH_KV || !canQuery(env) || env.LABYRINTH_LOOKUP_OFF) return "skipped";
  const rows = await sql(env, `SELECT index1 AS ip, sum(_sample_interval) AS n FROM ${datasetOf(env)} WHERE ${since(env, 90)} AND blob5 = '' GROUP BY ip ORDER BY n DESC LIMIT 400`);
  if (!rows.length) return "nothing to look up";
  const doc = normalizeNetworks(await readDocForChange(env, KEYS.networks));
  const todo = rows.map((r) => String(r.ip || "").toLowerCase()).filter((ip) => ADDRESS.test(ip) && !Object.hasOwn(doc.ips, ip)).slice(0, LOOKUPS_PER_RUN);
  if (!todo.length) return "nothing to look up";
  const found = await lookupNetworks(todo, options);
  await rememberNetworks(env, found, doc);
  return `looked up ${todo.length}, found ${Object.values(found).filter((e) => e.a).length}`;
}
