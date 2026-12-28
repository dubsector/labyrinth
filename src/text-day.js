// The daily work for the lines that Claude writes (texts.js), and at the end of this file the weekly note. First the lines: judging those
// there are, and having one new line written and checked. It is called in the hours in which the experiments have nothing to do
// (maze-day.js), and each time does the first of these that is due:
//
//   mend    what was stopped halfway, and what an owner changed on the Settings page
//   judge   once a day, each line against the one that most visitors get
//   write   once a day at most, one line for one slot, and only while the owner's limits allow (spend.js)
//
// The table experiment_texts comes first and the plan follows it: what stands there as living is what the plan has to have, and mend
// makes it so. So each of these can be stopped at any point, and the next run ends it the same way. Only the other way round
// it is not: a line that was in the plan and is not there any more was taken out by an owner, and never comes back.
//
// Nobody pays twice: the row of the day is written before the first question, and there can only be one for each day. Whatever
// happens after that, this day asks nothing more.
import { dayName } from "./keep.js";
import { KINDS } from "./company-kit.js";
import { sha256, utf8 } from "./hmac.js";
import { readPeople } from "./people.js";
import { PARTS, SLOTS, WAYS, placeOf } from "./places.js";
import { normalizeSites } from "./sites-list.js";
import { PAID, charge, roomFor } from "./spend.js";
import { KEYS, canQuery, readDocForChange } from "./store.js";
import { ASK, askClaude, checkerBody, noteBody, writerBody } from "./text-ask.js";
import { RULES, faultsOf, hasPrivate, namesFor } from "./text-rules.js";
import { TEXTS, freeSlots, judgeSlot, proofOf, safeText, turnsOf } from "./texts.js";
import { CUT, NOT_NOW, WORK, ended, later, logAll, markLine, placeInWords, startOf, trying } from "./trial-day.js";
import { askTables, changeMaze, entryOf, isLiving, perDayAt, planLine, pressLines, pressedLately, putTables } from "./trial-tables.js";
import { TRIALS, beliefsOf, normalizeBoard, normalizePlan, sureOf } from "./trials.js";

const DAY = 86400;
// shown: how many lines that left the writer sees. stuck: after so many seconds no answer comes any more, as both questions together
// may take 400.
const LIMITS = { shown: 8, stuck: 3000 };
const STEP = "texts";

// Whether a run had nothing to do here, so that the weekly note may have it.
export const isIdle = (said) => /^(nothing new|switched off|not now|not due|not set up|no company)|skipped$/i.test(said);
const num = (value) => Math.max(0, Number(value) || 0);
const tenth = (value) => Math.round(value * 10) / 10;
// Never rounded up, and never all of it, as nothing here is that sure.
const percent = (sure) => `${Math.min(99, Math.floor(sure * 100))}%`;

// sites: normalizeSites() of what the run has read already, or null.
export async function noteTexts(env, { now = Date.now(), send, sites = null } = {}) {
  if (!env.LABYRINTH_KV || !env.LABYRINTH_DB || !canQuery(env)) return "skipped";
  const at = Math.floor(now / 1000);
  const its = await look({ env, now, at, today: dayName(at), last: dayName(at - WORK.settle - DAY) });
  const { plan, isOn } = its;
  if (!plan) return isOn ? "not now, as there is no plan yet" : "switched off";
  if (!plan.on) return isOn ? "the experiments are off, skipped" : "switched off";
  if (now < plan.from) return "not now, as a new plan is about to begin";
  const said = (await mend(its)) || "";
  if (said) return said;
  if (!isOn) return "switched off";
  if (its.day !== its.last) return "not now, as yesterday is not added up yet";
  const { living, marks } = its;
  if (living.length && !marks.some((m) => m.step === STEP)) {
    const did = await trying(its, STEP, its.last, 0, (cut) => judgeAll(its, cut));
    // That this worked says nothing of Claude, so Health goes on saying that no answer comes (judge in runs.js).
    return hadNoAnswer(its) && did !== NOT_NOW ? `once a day: ${did}` : did;
  }
  return write(its, send, sites);
}
// Whether the last question had no answer. The newest row is the first.
const hadNoAnswer = ({ rows }) => rows.length > 0 && ["broken", "declined"].includes(rows[0].state);

// All that is read each time. The lines themselves are only read of those that are living. isAgain: for the second look in the same run, after
// something has changed or minutes have gone by. It leaves out what does not count any more, as a run may only ask so often.
async function look({ env, now, at, today, last }, isAgain = false) {
  const [outside, maze, board, rows, marks] = await Promise.all([
    readDocForChange(env, KEYS.outside),
    readDocForChange(env, KEYS.maze),
    isAgain ? null : readDocForChange(env, KEYS.trials),
    askTables(env, "SELECT day, at, part, place, slot, choice, state, print, counts_from, led, proved, numbers, CASE WHEN state IN ('ready', 'in', 'lead') THEN text ELSE '' END AS text FROM experiment_texts ORDER BY day DESC"),
    isAgain ? [] : askTables(env, "SELECT day, step, slice, n FROM experiment_steps WHERE day = ?1 AND step IN (?2, 'try ' || ?2)", last, STEP),
  ]);
  return {
    env, now, at, today, last, isAgain, rows, marks,
    // Off until an owner turns it on (outside.js).
    isOn: Boolean(outside) && outside.texts === true,
    plan: normalizePlan(maze && maze.trials), day: String((board && board.day) || ""), living: rows.filter((r) => isLiving(r.state)),
  };
}

// Changes some fields of some rows, each named by its day, as one statement.
const CHANGED = ["state", "choice", "counts_from", "led", "proved", "ended", "why", "numbers"];
const change = (list) => [
  `UPDATE experiment_texts AS e SET ${CHANGED.map((name) => `${name} = coalesce(m.${name}, e.${name})`).join(", ")} FROM (SELECT json_extract(value, '$.day') AS day, ${CHANGED.map((name) => `json_extract(value, '$.${name}') AS ${name}`).join(", ")} FROM json_each(?1)) AS m WHERE e.day = m.day`,
  JSON.stringify(list),
];
// A line of the log. It names the number of a line, and never its words or its fingerprint, as the log can be downloaded while the line is in use.
const tell = ({ at, today }, r, what, note, numbers = {}) => ({ key: `${what}|${r.part}.${r.place}|${r.day}|${today}`, at, part: r.part, place: r.place, what, choice: r.choice, note, numbers });

// ---- mend ------------------------------------------------------------------------------------

async function mend(its) {
  const { env, at, rows } = its;
  const stuck = rows.filter((r) => r.state === "asked" && at - r.at >= LIMITS.stuck);
  if (stuck.length) {
    await putTables(env, [change(stuck.map(({ day }) => ({ day, state: "broken", why: "It was stopped before an answer was there." })))]);
    for (const r of stuck) r.state = "broken";
  }
  return agree(its);
}

// Where the plan and the table do not say the same. entries: what the plan has to have instead, by slot. came: lines that
// are new in it. gone: [[row, state, why], ...] for lines that are living only in the table.
function apart({ plan, living }) {
  const [entries, came, gone] = [{}, [], []];
  // Not one line in any slot, all of them off, and nobody pressed anything: the plan was lost, or an older version of Labyrinth, which knows
  // no lines, has written it anew. Then the lines were not taken out, and the table still says which ones are in use.
  const isLost = !plan.texts && !(plan.pressed && plan.pressed.why === "text") && SLOTS.every(({ key }) => !plan.now[key] || plan.now[key].list.length < 2);
  for (const slot of SLOTS) {
    const { key, part, id } = slot;
    const entry = plan.now[key] || null;
    const isIn = (number) => Boolean(entry) && entry.list.some(([other]) => other === number);
    const lines = {};
    let leader = 0;
    const mine = living.filter((r) => r.part === part && r.place === id);
    for (const r of mine) {
      const takenOut = plan.pressed && plan.pressed.why === "text" && plan.pressed.key === key && plan.pressed.at >= r.at;
      if (r.slot !== slot.slot.v) gone.push([r, "out", "What stands around it has changed."]);
      else if (!isIn(r.choice) && ((r.state !== "ready" && !isLost) || takenOut)) gone.push([r, "removed", "It is not in the plan any more."]);
      else {
        lines[r.choice] = r.text;
        if (r.state === "lead") leader = r.choice;
        if (r.state === "ready") came.push(r);
      }
    }
    const wanted = entryOf(slot, lines, leader);
    if ((entry || mine.length) && JSON.stringify(wanted.list) !== JSON.stringify(entry && entry.list)) entries[key] = wanted;
  }
  return { entries, came, gone };
}

// The line of the plan that holds now, if the database does not have it: whoever changed it was stopped before that could be written. Without it
// the chances of all visitors from then on would be worked out from the plan before.
async function lineOf({ env, at, plan, isAgain }) {
  if (isAgain) return [];
  const begins = Math.ceil(plan.from / 1000);
  const [had] = await askTables(env, "SELECT at, live, lists FROM experiment_plans WHERE at <= ?1 ORDER BY at DESC LIMIT 1", at);
  // On a new installation there is no plan before the first daily one. With one written down, whoever came until then would count for a group.
  if (!had && !plan.from) return [];
  const line = planLine(plan, plan, had && had.at >= begins ? at : begins, "text");
  const slots = (lists) => JSON.stringify(SLOTS.map(({ key }) => lists[key] || { 0: 1 }));
  return had && had.live === line[3] && slots(JSON.parse(had.lists)) === slots(JSON.parse(line[5])) ? [] : [line];
}

// Makes the plan follow the table and the switch. Returns what it did, or "" where all was as it has to be.
async function agree(its) {
  const { env, now, at, today, plan, isOn } = its;
  const { entries, came, gone } = apart(its);
  const isNew = Object.keys(entries).length > 0;
  const turned = plan.texts !== isOn;
  const lines = await lineOf(its);
  if (!isNew && !turned && !came.length && !gone.length) {
    if (lines.length) await putTables(env, lines);
    return "";
  }
  // The store may still give out a copy in which a press is missing, and this would undo it.
  if (await pressedLately(env, at)) return `${NOT_NOW}, as somebody has just changed something`;
  let { from } = plan;
  if (isNew || turned) {
    const slots = ({ now: all, texts }) => JSON.stringify([texts, SLOTS.map(({ key }) => all[key] || null)]);
    let taken = false;
    const { trials } = await changeMaze(env, (doc) => {
      const one = doc.trials;
      if (!one || !one.on || one.salt !== plan.salt || one.from !== plan.from || slots(one) !== slots(plan)) return false;
      taken = true;
      one.texts = isOn;
      if (isNew) Object.assign(one, { was: { research: one.research, now: { ...one.now } }, from: now + TRIALS.settleMs, now: { ...one.now, ...entries } });
    });
    if (!taken) return `${NOT_NOW}, as the plan has just changed`;
    from = trials.from;
    // The switch holds at once, a line only from then on, when every copy of the Maze has it.
    lines.push(...(turned ? pressLines(trials, now, "text") : [planLine(trials, trials, Math.ceil(from / 1000), "text")]));
  }
  const news = [
    ...came.map((r) => tell(its, r, "text", isOn ? "A new line. About 1 in 10 of the visitors get it." : "A new line. It is given out once the lines are on again.")),
    ...gone.map(([r, state, why]) => tell(its, r, state === "out" ? "textout" : "textremoved", why)),
    ...(turned ? [{ key: `textswitch|${at}`, at, part: "", place: "", what: "textswitch", note: isOn ? "The lines that Claude writes are given out." : "The lines that Claude wrote are not given out any more.", numbers: { on: isOn } }] : []),
  ];
  const changed = [...came.map(({ day }) => ({ day, state: "in", counts_from: later(dayName(Math.ceil(from / 1000)), 1) })), ...gone.map(([{ day }, state, why]) => ({ day, state, why, ended: today }))];
  if (changed.length) lines.push(change(changed));
  if (news.length) lines.push(logAll(news));
  if (lines.length) await putTables(env, lines);
  const where = (r) => placeInWords(`${r.part}.${r.place}`);
  return [
    ...came.map((r) => `a new line is ${isOn ? "given out" : "there"}: ${where(r)}`), ...gone.map(([r]) => `a line is gone: ${where(r)}`),
    ...(turned ? [`the lines are ${isOn ? "" : "not "}given out from now on`] : []),
  ].join(", ") || "the plan has the lines as they were decided";
}

// ---- judge -----------------------------------------------------------------------------------

// The sums of one slot by day, group and number, for texts.js. ?1 its part, ?2 and ?3 the first and the last day, ?4 the numbers that
// count. A campaign is one visitor for each number and group, on its first day. With so many networks that is a visitor who had several goes
// at a number, so its chance is that of getting it at least once, as with the ways written by hand (WEIGHED in trial-day.js). The time is cut at
// TEXTS.capMs, and `whole` is not.
const sumsOf = (slot) => {
  const n = slot.at + 1;
  return (
    `WITH seen AS (SELECT day, visitor, campaign, grp, c${n} AS c, p${n} AS p, min(all_capped, ${TEXTS.capMs}) AS x, all_capped AS w FROM experiment_visitors ` +
    `WHERE part = ?1 AND day BETWEEN ?2 AND ?3 AND fresh = 1 AND grp IN (2, 3) AND c${n} IS NOT NULL AND p${n} > 0), ` +
    "sized AS (SELECT *, count(*) OVER (PARTITION BY campaign, grp) AS members FROM (SELECT *, min(day) OVER (PARTITION BY campaign) AS began FROM seen) WHERE campaign = 0 OR day = began), " +
    "one AS (SELECT day, grp, c, CASE WHEN campaign = 0 THEN avg(p) ELSE 1 - pow(1 - min(avg(p), 0.999999), max(members)) END AS p, avg(x) AS x, avg(w) AS w FROM sized " +
    "GROUP BY day, grp, c, campaign, CASE WHEN campaign = 0 THEN visitor END) " +
    "SELECT day, grp, c, count(*) AS n, sum(1 / p) AS f1, sum(1 / (p * p)) AS f2, sum(x / p) AS fx, sum(x * x / p) AS fxx, sum(w) AS whole FROM one WHERE c IN (SELECT value FROM json_each(?4)) GROUP BY day, grp, c"
  );
};
const askSums = (env, slot, first, last, numbers) => askTables(env, sumsOf(slot), slot.part, first, last, JSON.stringify(numbers));

// From when until when a slot gave out no line at all, as the lines or the experiments were off. ?1 since when, ?2 the slots.
const PAUSES =
  "SELECT k.value AS key, p.at, p.until FROM (SELECT at, live, lists, lead(at) OVER (ORDER BY at) AS until FROM experiment_plans WHERE at >= coalesce((SELECT max(at) FROM experiment_plans WHERE at <= ?1), 0)) p, json_each(?2) k " +
  "WHERE p.live = 0 OR (SELECT count(*) FROM json_each(p.lists, '$.\"' || k.value || '\"')) < 2 ORDER BY p.at";
// { "old.note": ["2026-12-20", ...] }: a day counts as one of those if it was so for only a part of it.
async function daysOff({ env, at }, first, keys) {
  const off = Object.fromEntries(keys.map((key) => [key, new Set()]));
  for (const r of await askTables(env, PAUSES, Date.parse(`${first}T00:00:00Z`) / 1000, JSON.stringify(keys))) {
    const end = dayName((r.until || at + 1) - 1);
    for (let day = [dayName(r.at), first].sort()[1]; day <= end; day = later(day, 1)) off[r.key].add(day);
  }
  return Object.fromEntries(keys.map((key) => [key, [...off[key]]]));
}

// How one number did on the days that count: { n, f1, f2, fx, fxx, whole }.
const NOTHING = { n: 0, f1: 0, f2: 0, fx: 0, fxx: 0, whole: 0 };
function addUp(sums, number, counts) {
  const all = { ...NOTHING };
  for (const r of sums) if (r.c === number && counts(r)) for (const name of Object.keys(all)) all[name] += num(r[name]);
  return all;
}
const figuresOf = ({ n, f1, fx, whole }) => ({ n, seconds: f1 ? tenth(fx / f1 / 1000) : null, whole: n ? tenth(whole / n / 1000) : null });
// What is written down of a line for the page and for the next writer, held against another number:
// { what, day, days, n, nLead, seconds, whole, sure, against: { number, seconds, whole }, from, to }. what is that of the verdict, "" without one.
// from and to: so many seconds longer or shorter, nine times in ten. They and `sure` are null while there are too few visitors on either side.
function numbersOf(what, its, other, sure, days, last) {
  const enough = [its, other.its].every(({ n }) => n >= TEXTS.least);
  const [a, b] = enough ? beliefsOf([other.its, its]) : [];
  const off = enough ? 1.645 * Math.hypot(a.error, b.error) : 0;
  const { n: nLead, ...theirs } = figuresOf(other.its);
  return { what, day: last, days, ...figuresOf(its), nLead, sure: enough ? sure : null, against: { number: other.number, ...theirs }, from: enough ? tenth((b.mean - a.mean - off) / 1000) : null, to: enough ? tenth((b.mean - a.mean + off) / 1000) : null };
}
const readNumbers = (text) => {
  try {
    return JSON.parse(text) || {};
  } catch {
    return {};
  }
};

async function judgeAll(its, cut) {
  const { env, now, at, today, last, living } = its;
  const done = markLine([[last, STEP, 0, 1, living.length, 1], ended(STEP, last, 0)], at);
  // Too much for a run, twice. Tomorrow there may be less, and a day without a verdict does no harm.
  if (cut >= CUT) {
    await putTables(env, [done]);
    return "the lines could not be judged today, as that took too long";
  }
  const slots = SLOTS.map((slot) => ({ slot, mine: living.filter((r) => r.part === slot.part && r.place === slot.id && r.counts_from && r.counts_from <= last) })).filter(({ mine }) => mine.length);
  const [changed, news] = [[], []];
  if (slots.length) {
    const oldest = [later(last, 1 - TEXTS.windowDays), slots.flatMap(({ mine }) => mine.map((r) => r.counts_from)).sort()[0]].sort()[1];
    const [off, ...sums] = await Promise.all([
      daysOff(its, oldest, slots.map(({ slot }) => slot.key)),
      ...slots.map(({ slot, mine }) => askSums(env, slot, [oldest, mine.map((r) => r.counts_from).sort()[0]].sort()[1], last, [0, ...mine.map((r) => r.choice)])),
    ]);
    slots.forEach(({ slot, mine }, i) => {
      const found = judgeOne({ last, today, begins: later(dayName(Math.ceil((now + TRIALS.settleMs) / 1000)), 1) }, mine, sums[i], off[slot.key]);
      changed.push(...found.changed);
      news.push(...found.news.map(([r, what, note, numbers]) => tell(its, r, what, note, numbers)));
    });
  }
  // The table first: from here on the plan has to follow, in this run or the next.
  if (await pressedLately(env, at)) return NOT_NOW;
  await putTables(env, [...(changed.length ? [change(changed)] : []), ...(news.length ? [logAll(news)] : []), done]);
  const said = `judged the lines up to ${last}: ${news.length ? `${news.length} news` : "nothing decided"}`;
  const then = await look(its, true);
  const follows = then.plan && then.plan.on ? await agree(then) : "";
  return follows && !follows.startsWith(NOT_NOW) ? `${said}, and the plan follows` : said;
}

// The verdicts for one slot. mine: its living lines that have a day to count. begins: the first whole day on which what is decided now holds.
function judgeOne({ last, today, begins }, mine, sums, off) {
  const leader = mine.find((r) => r.state === "lead") || null;
  const lead = leader ? leader.choice : 0;
  const from = Object.fromEntries(mine.map((r) => [r.choice, r.counts_from]));
  const verdicts = judgeSlot(sums, { last, lead, from, off }, sureOf);
  const [changed, news] = [[], []];
  const inWords = lead ? `Line ${lead}` : "No line";
  let next = null;
  for (const r of mine) {
    if (r === leader) continue;
    const first = [r.counts_from, from[lead] || ""].sort()[1];
    const counts = ({ day }) => day >= first && !off.includes(day);
    const [its, other] = [r.choice, lead].map((number) => addUp(sums, number, counts));
    const verdict = verdicts.find(({ number }) => number === r.choice) || null;
    const numbers = numbersOf(verdict ? verdict.what : "", its, { number: lead, its: other }, its.n && other.n ? Math.round(sureOf([other, its]) * 1e4) / 1e4 : null, new Set(sums.filter(counts).map(({ day }) => day)).size, last);
    const now = { day: r.day, numbers: JSON.stringify(numbers) };
    if (!verdict) changed.push(now);
    else if (verdict.what === "lead") {
      next = r;
      changed.push({ ...now, state: "lead", led: begins });
      news.push([r, "textlead", `It held visitors longer than ${lead ? `line ${lead}` : "no line"} so far, with ${percent(verdict.sure)} certainty. That is no proof yet.`, numbers]);
    } else {
      const why = verdict.what === "out" ? `${inWords} holds visitors at least as long, with ${percent(1 - verdict.sure)} certainty.` : verdict.sure === null ? `Too few visitors in ${TEXTS.days} days.` : `No difference was seen in ${TEXTS.days} days.`;
      changed.push({ ...now, state: "out", ended: today, why });
      news.push([r, "textout", why, numbers]);
    }
  }
  if (leader) {
    const had = readNumbers(leader.numbers);
    // Against no line, which only the research group gets while a line leads.
    const research = sums.filter(({ grp }) => grp === 2);
    const counts = ({ day }) => day >= leader.led && !off.includes(day);
    const look = leader.proved ? null : proofOf(sums, { last, lead, led: leader.led, off }, sureOf);
    const [its, none] = [lead, 0].map((number) => addUp(research, number, counts));
    const numbers = numbersOf("lead", its, { number: 0, its: none }, look ? look.sure : had.sure ?? null, new Set(research.filter(counts).map(({ day }) => day)).size, last);
    const now = { day: leader.day, numbers: JSON.stringify(numbers) };
    if (look && look.proved) {
      now.proved = last;
      news.push([leader, "textproved", `Proved better than no line with ${percent(look.sure)} certainty, among ${look.n} research visitors since it leads.`, numbers]);
    }
    if (next) {
      const why = `Line ${next.choice} took the lead.`;
      Object.assign(now, { state: "out", ended: today, why });
      news.push([leader, "textout", why, numbers]);
    }
    changed.push(now);
  }
  return { changed, news };
}

// ---- write -----------------------------------------------------------------------------------

const SAID = { software: "Software for small companies.", support: "IT support for small offices.", devices: "Sensors and controllers for buildings." };
// What the companies here do, as a sentence of ours. A line goes to all of them.
function companyIn(drafts, hosts) {
  const kinds = [...new Set(hosts.map((host) => ((drafts && drafts.companies && drafts.companies[host]) || {}).kind).filter((kind) => KINDS.some(({ id }) => id === kind)))];
  return (kinds.length === 1 && SAID[kinds[0]]) || "A small company.";
}

// Names that may be in no line: of the owner's sites, of those who may sign in, and what stands in LABYRINTH_NEVER, separated by commas. They
// are only compared here and go nowhere. Where they cannot be read this throws, and then nothing is written.
export async function privateNames(env, sites) {
  const labels = (host) => String(host || "").toLowerCase().split(".").slice(0, -1).filter((label) => label !== "www");
  const { owners, people } = await readPeople(env);
  const emails = [...owners, ...people].flatMap(({ email, name }) => {
    const [who, where = ""] = String(email).split("@");
    return [name, who, ...who.split(/[^a-z]+/i), ...labels(where)];
  });
  const own = sites.sites.flatMap(({ host, name }) => [name, ...labels(host)]);
  const never = String(env.LABYRINTH_NEVER || "").split(",").slice(0, 200);
  return [...new Set([...own, ...sites.gone.flatMap(labels), ...labels(String(env.LABYRINTH_DASHBOARD_HOST || "").trim()), ...emails, ...never].map((name) => String(name || "").trim()).filter(Boolean))];
}

// What the writer sees of a slot: no line, the living ones, and the last ones that left.
function linesFor(slot, all, sums) {
  const mine = all.filter((r) => r.part === slot.part && r.place === slot.id && r.slot === slot.slot.v);
  const living = mine.filter((r) => isLiving(r.state));
  const now = (number) => {
    const { n, seconds } = figuresOf(addUp(sums, number, () => true));
    return { visitors: n, seconds };
  };
  return [
    { number: 0, text: "no line", state: living.some((r) => r.state === "lead") ? "only a few get it" : "most get it", ...now(0), sure: null },
    ...living.map((r) => ({ number: r.choice, text: r.text, state: r.state === "lead" ? "most get it" : "new, few get it", ...now(r.choice), sure: readNumbers(r.numbers).sure ?? null })),
    ...mine.filter((r) => !isLiving(r.state)).slice(0, LIMITS.shown).map((r) => {
      const { n: visitors = null, seconds = null, sure = null } = readNumbers(r.numbers);
      return { number: r.choice, text: r.text, state: r.state === "removed" ? "taken out by the owner" : "left, as it was not better", visitors, seconds, sure };
    }),
  ];
}

async function write(its, send, read) {
  const { env, now, at, today, last, plan, rows } = its;
  // After a day on which Claude gave no answer this keeps quiet, so that Health goes on saying so.
  const nothing = hadNoAnswer(its) ? `${NOT_NOW}, as the last question had no answer` : "nothing new";
  if (rows.some((r) => r.day >= today)) return nothing;
  if (!env.LABYRINTH_CLAUDE_KEY) return "not set up, skipped";
  const perDay = await perDayAt(env, last);
  const key = freeSlots(rows, perDay, today).find((free) => Object.hasOwn(plan.now, free));
  if (!key) return nothing;
  const room = await roomFor(env, "texts", now);
  if (!room.fit) return `${room.full} Skipped`;

  const slot = placeOf(key);
  const stored = read || (await readDocForChange(env, KEYS.sites));
  if (!stored) throw new Error("the names of the sites could not be read");
  const sites = read || normalizeSites(stored);
  const [names, drafts, all] = await Promise.all([privateNames(env, sites), readDocForChange(env, KEYS.companies), askTables(env, "SELECT part, place, slot, choice, text, state, numbers FROM experiment_texts WHERE choice IS NOT NULL ORDER BY day DESC")]);
  const mine = (r) => r.part === slot.part && r.place === slot.id;
  const sums = await askSums(env, slot, later(last, 1 - TEXTS.days), last, [0, ...all.filter((r) => mine(r) && isLiving(r.state)).map((r) => r.choice)]);
  const lines = linesFor(slot, all, sums);
  const elsewhere = all.filter((r) => !mine(r) && isLiving(r.state)).map((r) => r.text);
  const body = writerBody(slot.slot, companyIn(drafts, sites.sites.filter((s) => s.daedalus).map((s) => s.host)), lines, elsewhere);

  // From here on this day is used up. Whoever comes second gets no row back, and asks nothing.
  const shown = JSON.stringify(lines.map(({ text, ...figures }) => figures));
  const got = await askTables(
    env,
    "INSERT INTO experiment_texts (day, at, part, place, slot, choice, text, print, idea, lever, written_by, checked_by, ask, rules, shown, faults, answers, state, counts_from, led, proved, ended, why, numbers, usd) " +
      "VALUES (?1, ?2, ?3, ?4, ?5, NULL, '', '', '', '', '', '', ?6, ?7, ?8, '', '', 'asked', '', '', '', '', '', '', ?9) ON CONFLICT DO NOTHING RETURNING day",
    today, at, slot.part, slot.id, slot.slot.v, ASK, RULES, shown, PAID.texts.worst
  );
  if (!got.length) return NOT_NOW;
  const settle = await charge(env, "texts", 1, now);

  // What is known of the draft goes into its row, bit by bit.
  const paid = [];
  const usd = () => (paid.includes(null) ? undefined : paid.reduce((a, b) => a + b, 0));
  const save = (fields) => {
    const names = Object.keys(fields);
    return ["UPDATE experiment_texts SET " + names.map((name, i) => `${name} = ?${i + 2}`).join(", ") + " WHERE day = ?1", today, ...names.map((name) => fields[name])];
  };
  // The end of a draft that is not given out. `said` is for Health, and says no word of the draft.
  const end = async (state, why, fields = {}) => {
    const cost = usd();
    await settle(cost);
    const row = { day: today, part: slot.part, place: slot.id, choice: null };
    const isPaused = turnsOf([{ ...row, slot: slot.slot.v, state }, ...rows], perDay, today).some((turn) => turn.key === key && turn.why === "paused");
    const news = [tell(its, row, "textfailed", state === "failed" ? `A draft did not pass: ${why}.` : why), ...(isPaused ? [tell(its, row, "textpaused", `${TEXTS.failed} drafts in a row did not pass, so nothing is written here for ${TEXTS.pauseDays} days.`)] : [])];
    await putTables(env, [save({ ...fields, state, why, ...(cost === undefined ? {} : { usd: cost }) }), logAll(news)]);
  };
  const where = placeInWords(key);
  // An answer that never came or was of no use, or a refusal. None of these says anything about the place, so it does not rest for them.
  const unanswered = async ({ status, note }, whose, fields) => {
    if (status === "declined") {
      await end("declined", `The model that ${whose} declined.`, fields);
      return `failed: the model that ${whose} declined`;
    }
    await end("broken", `The model that ${whose} gave no ${status === "failed" ? "usable answer" : "answer"}: ${note}`, fields);
    return status === "blocked" ? `blocked: ${note}` : `failed: ${note}`;
  };

  const draft = await askClaude(env.LABYRINTH_CLAUDE_KEY, "writer", body, send);
  paid.push(draft.usd);
  if (draft.status !== "done") return unanswered(draft, "writes", { written_by: draft.model });
  const { text, idea, lever } = draft.answer;
  // A private name is turned away by the rules, and it must not get into the research data that way either.
  const never = namesFor(names, slot.slot);
  const [isPrivate, isTold] = [text, idea].map((words) => hasPrivate(words, never));
  const print = Array.from(sha256(utf8(text)).subarray(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
  const faults = faultsOf(text, slot.slot, { never, earlier: all.filter(mine).map((r) => r.text), others: all.filter((r) => !mine(r)).map((r) => r.text) });
  const written = { text: isPrivate ? "" : text.slice(0, 1000), print: isPrivate ? "" : print, idea: isTold ? "" : idea, lever, written_by: draft.model };
  if (!faults.length && safeText(slot, entryOf(slot, { 1: text }, 0)).list.length < 2) faults.push("not fit for the plan");
  if (faults.length) {
    const rule = faults[0].split(":")[0];
    // The word that broke a rule may be the private name itself.
    await end("failed", rule, { ...written, faults: JSON.stringify(isPrivate ? faults.map((fault) => fault.split(":")[0]) : faults) });
    return `a draft did not pass: ${where}: ${rule}`;
  }
  await putTables(env, [save({ ...written, faults: "[]" })]);

  // Minutes have gone by. If the lines were turned off in them, nothing more is asked.
  const outside = await readDocForChange(env, KEYS.outside);
  if (!outside || outside.texts !== true) {
    await end("broken", "The lines were turned off before it was checked.");
    return "a draft was not checked, as the lines were turned off";
  }
  const check = await askClaude(env.LABYRINTH_CLAUDE_KEY, "checker", checkerBody(slot.slot, text, elsewhere), send);
  paid.push(check.usd);
  if (check.status !== "done") return unanswered(check, "checks", { checked_by: check.model });
  const { answers, against } = check.answer;
  const checked = { checked_by: check.model, answers: JSON.stringify(answers) };
  if (against.length) {
    const why = `the check says ${against.join(", ")}`;
    await end("failed", why, checked);
    return `a draft did not pass: ${where}: ${why}`;
  }

  // It passed. The number is the next one of the slot, and none is ever used again.
  const cost = usd();
  await settle(cost);
  await putTables(env, [
    save({ ...checked, ...(cost === undefined ? {} : { usd: cost }) }),
    ["UPDATE experiment_texts SET state = 'ready', choice = (SELECT coalesce(max(choice), 0) + 1 FROM experiment_texts WHERE part = ?2 AND place = ?3 AND slot = ?4) WHERE day = ?1 AND state = 'asked'", today, slot.part, slot.id, slot.slot.v],
  ]);
  // Minutes have gone by, so the switch and the plan are read again. What does not fit now is put in by the next run.
  const then = await look(its, true);
  const said = then.plan && then.plan.on ? await agree(then) : "";
  return `${said && !said.startsWith(NOT_NOW) ? said : `a new line has passed, and is given out later: ${where}`}, about $${num(cost).toFixed(2)}`;
}

// ---- the weekly note -------------------------------------------------------------------------

// Once a week Claude writes for the owner what the numbers of the week say. It has a switch of its own and needs no lines. It gets numbers and
// words of ours, and nothing of what it writes is ever read again by anything here: it is only shown.
//
// from: the hour on Monday, in UTC, when the Sunday is written down. days: until Wednesday, should something not work before. After that a week
// has no note. least: visitors, as fewer say nothing. log: how many lines of the log it gets.
const WEEKLY = { from: 4, days: 3, least: 100, before: 4, kinds: 8, log: 40 };

// Visitors by group in the days ?1 to ?2, a campaign as one each day, and how long they stayed, at most ten minutes.
const PEOPLE = "FROM (SELECT grp, min(kind_first) AS kind, avg(all_capped) AS x FROM experiment_visitors WHERE part = 'maze' AND fresh = 1 AND grp > 0 AND day BETWEEN ?1 AND ?2 GROUP BY grp, day, CASE WHEN campaign > 0 THEN 'c' || campaign ELSE visitor END)";
const GROUPS = `SELECT grp, count(*) AS n, sum(x) AS x, sum(x * x) AS xx ${PEOPLE} GROUP BY grp ORDER BY grp`;
const TOP = `SELECT kind, count(*) AS n, avg(x) AS x ${PEOPLE} GROUP BY kind ORDER BY n DESC, kind LIMIT ?3`;
// Of the research group alone. Both groups together would make every line look better than no line, as only the learned group mostly gets
// the one that leads, and it stays longer for other reasons.
const LINES = "SELECT part, place, choice, sum(visitors) AS n, sum(whole) AS whole, sum(networks) AS networks FROM experiment_days WHERE grp = 2 AND day BETWEEN ?1 AND ?2 AND part || '.' || place IN (SELECT value FROM json_each(?3)) GROUP BY 1, 2, 3 ORDER BY 1, 2, 3";
const MODULES = "SELECT part, count(*) AS n, sum(onward) AS onward FROM experiment_visitors WHERE part != 'maze' AND fresh = 1 AND grp > 0 AND day BETWEEN ?1 AND ?2 GROUP BY part ORDER BY n DESC";
// What happened, and never why or by whom: those words can hold the name of a bot or of a person.
const EVENTS = "SELECT date(at, 'unixepoch') AS day, part, place, what, choice FROM experiment_log WHERE at >= ?1 AND at < ?2 AND what NOT IN ('new', 'crowd') ORDER BY at, id LIMIT ?3";

const inSeconds = (ms) => (ms === null || ms === undefined ? null : tenth(ms / 1000));
const NUMBER = /\d+(?:,\d{3})*(?:\.\d+)?/g;
const numbersIn = (text) => text.match(NUMBER) || [];
// The numbers in a note that are nowhere in what it was given, as they stand there. The 30 is from the question itself.
export function unsureIn(note, given) {
  const known = new Set([30]);
  const walk = (value) => {
    if (typeof value === "number") known.add(value).add(Math.abs(value)).add(Math.round(value * 1000) / 10);
    else if (typeof value === "string") for (const one of numbersIn(value)) known.add(Number(one.replace(/,/g, "")));
    else if (value && typeof value === "object") for (const one of Object.values(value)) walk(one);
  };
  walk(given);
  const text = [note.headline, ...note.changed, ...note.worth_trying, note.doubt].join(" ").replace(/\bkinds? \d+(?:(?:, | and | or )\d+)*/gi, " ");
  return [...new Set(numbersIn(text))].filter((one) => !known.has(Number(one.replace(/,/g, "")))).slice(0, 20);
}

export async function noteWeek(env, { now = Date.now(), send } = {}) {
  if (!env.LABYRINTH_KV || !env.LABYRINTH_DB || !canQuery(env)) return "skipped";
  const outside = await readDocForChange(env, KEYS.outside);
  if (!outside || outside.note !== true) return "switched off";
  const at = Math.floor(now / 1000);
  const today = dayName(at);
  // 0 is Monday, as 1970 began on a Thursday.
  const weekday = (Math.floor(at / DAY) + 3) % 7;
  if (weekday >= WEEKLY.days || (!weekday && at % DAY < WEEKLY.from * 3600)) return "not due until Monday";
  if (!env.LABYRINTH_CLAUDE_KEY) return "not set up, skipped";
  const [week, sunday] = [later(today, -weekday - 7), later(today, -weekday - 1)];
  const [had] = await askTables(env, "SELECT state, at FROM experiment_notes WHERE week = ?1", week);
  if (had) {
    if (had.state === "asked" && at - had.at >= LIMITS.stuck) await putTables(env, [["UPDATE experiment_notes SET state = 'failed' WHERE week = ?1 AND state = 'asked'", week]]);
    return "not due, as this week had its note";
  }
  const board = normalizeBoard(await readDocForChange(env, KEYS.trials));
  if (!board || board.day < sunday) return "not now, as the week is not added up yet";
  const { visitors, given, names } = await weekIn(env, board, week, sunday);
  if (visitors < WEEKLY.least) return "not due, as there were too few visitors for a note";
  const room = await roomFor(env, "note", now);
  if (!room.fit) return `${room.full} Skipped`;
  const body = noteBody(given);

  // As with a line: first the row, of which there is one for each week, and then the question.
  const got = await askTables(env, "INSERT INTO experiment_notes (week, at, written_by, ask, state, note, numbers, names, unsure, usd) VALUES (?1, ?2, '', ?3, 'asked', '', ?4, ?5, '[]', ?6) ON CONFLICT DO NOTHING RETURNING week", week, at, ASK, JSON.stringify(given), JSON.stringify(names), PAID.note.worst);
  if (!got.length) return NOT_NOW;
  const settle = await charge(env, "note", 1, now);
  const { status, note, answer, usd, model } = await askClaude(env.LABYRINTH_CLAUDE_KEY, "note", body, send);
  await settle(usd ?? undefined);
  const state = status === "done" || status === "declined" ? status : "failed";
  await putTables(env, [["UPDATE experiment_notes SET state = ?2, written_by = ?3, note = ?4, unsure = ?5, usd = coalesce(?6, usd) WHERE week = ?1", week, state, model, answer ? JSON.stringify(answer) : "", JSON.stringify(answer ? unsureIn(answer, given) : []), usd]]);
  if (state === "done") return `the note for the week from ${week} is there${usd === null ? "" : `, about $${usd.toFixed(2)}`}`;
  return status === "blocked" ? `blocked: ${note}` : `failed: ${note}`;
}

// What the model gets: { visitors: how many there were, given, names: { "kind 1": "..." } }.
async function weekIn(env, board, week, sunday) {
  const keys = JSON.stringify(SLOTS.map(({ key }) => key));
  const [groups, earlier, top, lines, modules, events, rows] = await Promise.all([
    askTables(env, GROUPS, week, sunday),
    askTables(env, GROUPS, later(week, -7 * WEEKLY.before), later(week, -1)),
    askTables(env, TOP, week, sunday, WEEKLY.kinds),
    askTables(env, LINES, week, sunday, keys),
    askTables(env, MODULES, week, sunday),
    askTables(env, EVENTS, startOf(week), startOf(sunday) + DAY, WEEKLY.log),
    askTables(env, "SELECT part, place, slot, choice, state, proved, numbers FROM experiment_texts WHERE choice IS NOT NULL AND (state IN ('ready', 'in', 'lead') OR ended >= ?1)", week),
  ]);
  const byGroup = (list) => list.map(({ grp, n, x, xx }) => {
    const mean = x / n;
    // Under 30 visitors a range would look surer than it is.
    const off = n >= TEXTS.least ? 1.645 * Math.sqrt(Math.max(0, xx / n - mean * mean) / (n - 1)) : null;
    return { group: grp, visitors: n, seconds: inSeconds(mean), range: off === null ? null : [inSeconds(Math.max(0, mean - off)), inSeconds(mean + off)] };
  });
  const names = Object.fromEntries(top.map(({ kind }, i) => [`kind ${i + 1}`, String(kind)]));
  const stateOf = (r) => (r.state === "lead" ? (r.proved ? "proved better than no line" : "took the lead") : isLiving(r.state) ? "new" : r.state === "removed" ? "taken out by the owner" : "left");
  const slots = SLOTS.map((slot) => {
    const mine = rows.filter((r) => r.part === slot.part && r.place === slot.id && r.slot === slot.slot.v);
    const seen = lines.filter((r) => r.part === slot.part && r.place === slot.id);
    return { place: placeInWords(slot.key), lines: seen.map(({ choice, n, whole, networks }) => {
      const row = mine.find((r) => r.choice === choice);
      return { number: choice, state: !choice ? "no line" : row ? stateOf(row) : "left", visitors: n, seconds: inSeconds(whole / networks), sure: (row && readNumbers(row.numbers).sure) ?? null };
    }) };
  }).filter((one) => one.lines.length);
  const places = WAYS.filter(({ key }) => Object.hasOwn(board.places, key) && board.places[key].choices.length).map(({ key, choices }) => {
    const { state, lead, since, choices: did } = board.places[key];
    // What won is counted over all the time there is (scores in trial-day.js).
    return { place: placeInWords(key), state, counted_since: state === "won" ? "" : since, ...(state === "won" ? { best: choices[lead].say } : {}), choices: did.map((one, c) => ({ way: choices[c] ? choices[c].say : `way ${c}`, visitors: one.n, seconds: inSeconds(one.whole) })) };
  });
  const given = {
    week: { from: week, to: sunday },
    groups: { this_week: byGroup(groups), four_weeks_before: byGroup(earlier) },
    places, lines_by_claude: slots,
    happened: events.map(({ day, part, place, what, choice }) => ({ day, what, place: placeOf(`${part}.${place}`) ? placeInWords(`${part}.${place}`) : Object.hasOwn(PARTS, part) ? PARTS[part].name : "", ...(choice === null ? {} : { choice }) })),
    modules: modules.filter(({ part }) => Object.hasOwn(PARTS, part)).map(({ part, n, onward }) => ({ module: PARTS[part].name, visitors: n, went_on: onward })),
    kinds: top.map(({ n, x }, i) => ({ kind: `kind ${i + 1}`, visitors: n, seconds: inSeconds(x) })),
  };
  return { visitors: groups.reduce((all, { n }) => all + n, 0), given, names };
}
