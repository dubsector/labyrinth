// What the Experiments page (experiments.js) says about Claude's share in the maze: the lines that Claude writes for it, whose turn
// is next, what became of each, and the weekly note. And the two presses that take lines out: one of them, or all at once.
// The daily work (text-day.js) writes all of it down, and here it is only read.
//
// A line, the idea behind it, what the check said and the note were written by a model, and the names of kinds of bots
// may come from a bot. All of it goes through esc(), and nothing in it becomes a link.
import { askTables, changeMaze, isLiving, logLine, perDayAt, pressLines, putTables } from "./trial-tables.js";
import { PARTS, SLOTS, WAYS, placeOf } from "./places.js";
import { placeInWords } from "./people.js";
import { card, cell, duration, fmt, note, numCell, table } from "./report.js";
import { esc } from "./shell.js";
import { roomFor } from "./spend.js";
import { TEXTS, turnsOf } from "./texts.js";
import { forget } from "./index.js";

const DAY = 86400;
const its = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});
const listOf = (value) => (Array.isArray(value) ? value : []);
const plural = (n, one) => `${fmt(n)} ${one}${n === 1 ? "" : "s"}`;
// What a table holds as JSON, or nothing where it is empty or damaged.
function read(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// ---- days in words ---------------------------------------------------------------

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const isDay = (day) => /^\d{4}-(0[1-9]|1[0-2])-\d\d$/.test(String(day));
const secondsOf = (day) => Date.parse(`${day}T00:00:00Z`) / 1000;
// "21 to 27 December", "28 December to 3 January", for the week that begins with that Monday.
export function weekInWords(monday) {
  if (!isDay(monday)) return "that week";
  const [from, to] = [0, 6].map((days) => new Date((secondsOf(monday) + days * DAY) * 1000));
  const said = (day) => `${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]}`;
  return from.getUTCMonth() === to.getUTCMonth() ? `${from.getUTCDate()} to ${said(to)}` : `${said(from)} to ${said(to)}`;
}

const dayInWords = (day) => (isDay(day) ? `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1].slice(0, 3)}` : "–");

// ---- the lines -------------------------------------------------------------------

const partOf = (key) => PARTS[placeOf(key).part].name;
// Cut off and never rounded up, so that nothing looks surer than it is.
const percent = (share) => `${share < 0.99 ? Math.floor(share * 100 + 1e-9) : Math.min(99.9, Math.floor(share * 1000 + 1e-9) / 10)}%`;

// Why a place does not get a new line today, from turnsOf() in texts.js.
const WAITS = {
  over: () => `all ${TEXTS.numbers} numbers there are have been used, so nothing new comes`,
  paused: ({ wait }) => `${plural(wait, "more day")} of rest, as ${TEXTS.failed} drafts in a row did not pass`,
  full: () => `full, as ${TEXTS.living} are being compared there already`,
  early: ({ wait }) => `${plural(wait, "more day")} to go, as the last line there is still new`,
  quiet: ({ perDay }) => `too quiet, with ${fmt(perDay)} new visitors a day. It takes ${TEXTS.perDay} to learn anything`,
};
function turnsInWords(turns, today) {
  const free = turns.filter(({ why }) => !why);
  const first = free.length
    ? `<p>${today ? "There was a draft today already. Next" : "Next"} is <b>${partOf(free[0].key)}</b>${free.length > 1 ? `, then ${free.slice(1).map(({ key }) => partOf(key)).join(", then ")}` : ""}.</p>`
    : `<p>No place can take a new line right now${today ? ", and there was a draft today already" : ""}.</p>`;
  const others = turns.filter(({ why }) => why);
  return first + (others.length ? `<ul>${others.map((turn) => `<li>${partOf(turn.key)}: ${WAITS[turn.why](turn)}.</li>`).join("")}</ul>` : "");
}

// How a line stands: { word, tone, about }.
//   row    from experiment_texts
//   isOn   whether lines are given out now
export function lineStanding(row, isOn = true) {
  const more = isOn ? "" : " Right now nobody gets it, as the lines are off.";
  if (row.state === "lead" && row.proved) return { word: "Leads, proved better than no line", tone: "good", order: 0, about: `Most visitors get it. It held them longer than no line at all, with at least ${TEXTS.proof * 100}% certainty.${more}` };
  if (row.state === "lead") return { word: "Leads", tone: "", order: 1, about: `Most visitors get it, as it did better than the one before. That is no proof yet, as it can be luck. Once a week it is held against no line at all.${more}` };
  if (row.state === "ready") return { word: "Comes in soon", tone: "", order: 2, about: "It passed, and is put into the maze within the hour." };
  if (row.state === "in") return { word: `New, gets 1 in ${Math.round(1 / TEXTS.each)}`, tone: "", order: 2, about: `It is held against the leader once a day. It takes the lead at ${TEXTS.win * 100}% certainty, and leaves at ${TEXTS.out * 100}% or less. After ${TEXTS.days} days it leaves too, unless it is ahead with ${TEXTS.end * 100}%.${more}` };
  if (row.state === "removed") return { word: "Taken out", tone: "wait", order: 3, about: "An owner took it out. It does not come back." };
  return { word: "Out", tone: "off", order: 3, about: `${row.why || "It left."} It does not come back.` };
}

// How a line did when it was last counted, from experiment_texts.numbers, which text-day.js writes once a day:
//   { n, seconds, whole, sure, from, to, number }, each a number or null
//     whole      seconds as well, without the limit of TEXTS.capMs
//     from, to   how many seconds longer than what it was held against, nine times in ten
//     number     what that was: a line, or 0 for none. The leader is held against none, and only by research visitors
export function figuresOf({ numbers }) {
  const found = its(read(numbers));
  const one = (value) => (Number.isFinite(value) ? value : null);
  return { ...Object.fromEntries(["n", "seconds", "whole", "sure", "from", "to"].map((name) => [name, one(found[name])])), number: one(its(found.against).number) };
}
// "2.1s shorter to 6.4s longer than line 7"
export function againstInWords({ from, to, number }) {
  if (from === null || to === null) return "Too early to say";
  const [a, b] = [from, to].map((value) => Math.abs(value).toFixed(1));
  const said = from < 0 && to > 0 ? `${a}s shorter to ${b}s longer` : from < 0 ? `${b}s to ${a}s shorter` : `${a}s to ${b}s longer`;
  return `${said} than ${number ? `line ${number}` : "no line"}`;
}
const takeOutButton = ({ here, token }, key, number) =>
  `<form method="post" action="${here}">${Object.entries({ token, do: "takeout", place: key, choice: number }).map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join("")}<button type="submit" aria-label="Take out: ${esc(placeInWords(key))}, line ${number}">Take out</button></form>`;

function linesTable({ rows, isOn }, ctx) {
  const none = { html: "–", sort: "" };
  const all = rows.map((row) => ({ row, key: `${row.part}.${row.place}`, how: lineStanding(row, isOn) }));
  all.sort((a, b) => a.how.order - b.how.order || (a.row.day < b.row.day ? 1 : -1));
  const isAny = all.some(({ row }) => isLiving(row.state));
  return table(
    "lines",
    "lines",
    [
      { name: "Place" }, { name: "No.", num: true }, { name: "Line", wide: true }, { name: "State", wide: "state" }, { name: "Visitors", num: true },
      { name: "Stayed", key: "Stayed (seconds)", num: true }, { name: "Compared", key: "Compared, at least so much longer (seconds)", wide: "state", x: "n" }, { name: "How sure", key: "How sure it is better (%)", num: true, spare: 3 },
      { name: "Since", key: "Since (UTC)", x: "t", desc: true, spare: 2 }, ...(ctx.owner && isAny ? [{ name: "Take out", x: "skip" }] : []),
    ],
    all.map(({ row, key, how }) => {
      const did = figuresOf(row);
      const cells = [
        { html: `<details><summary>${partOf(key)}</summary></details>`, sort: partOf(key) },
        numCell(row.choice),
        cell(row.text),
        { html: `<span${how.tone ? ` class="${how.tone}"` : ""}>${how.word}</span>` },
        did.n === null ? none : numCell(did.n),
        did.seconds === null ? none : { html: `${did.seconds.toFixed(1)}s`, sort: did.seconds },
        did.from !== null || isLiving(row.state) ? { html: againstInWords(did), sort: did.from ?? "" } : none,
        did.sure === null ? none : { html: percent(did.sure), sort: Math.round(did.sure * 1000) / 10 },
        { html: dayInWords(row.counts_from || row.day), sort: secondsOf(row.counts_from || row.day) },
        ...(ctx.owner && isAny ? [{ html: isLiving(row.state) ? takeOutButton(ctx, key, row.choice) : "" }] : []),
      ];
      const facts = [
        row.idea ? `The idea behind it: ${esc(row.idea)}` : "",
        `Written by <code>${esc(row.written_by)}</code>, checked by a program and by <code>${esc(row.checked_by)}</code>. Both together cost about $${Number(row.usd || 0).toFixed(2)}.`,
        did.whole ? `Counted without the limit of ${TEXTS.capMs / 1000} seconds, its visitors stayed for ${duration(did.whole * 1000)} on average.` : "",
      ];
      cells.more = `<div class="opened"><p>${esc(placeInWords(key))}. ${esc(how.about)}</p>${facts.filter(Boolean).map((fact) => `<p>${fact}</p>`).join("")}</div>`;
      return cells;
    })
  );
}

// How the ways written by hand did, and those by Claude: { tried, better, same, dropped, failed }.
export function comparedOf(board, all) {
  const entries = WAYS.map(({ key }) => (board && Object.hasOwn(board.places, key) ? board.places[key] : null)).filter((entry) => entry && ["running", "won", "ended"].includes(entry.state));
  const count = (list, is) => list.filter(is).length;
  const ways = entries.reduce((sum, { choices }) => sum + Math.max(0, choices.length - 1), 0);
  const tried = all.filter(({ choice }) => choice !== null && choice !== undefined);
  const isSame = ({ state, end }) => state === "out" && Boolean(end);
  return {
    hand: {
      tried: ways,
      better: count(entries, ({ state, lead }) => state === "won" && lead > 0),
      same: entries.filter(({ state }) => state === "ended").reduce((sum, { choices, dropped }) => sum + choices.length - 1 - count(dropped, (c) => c > 0), 0),
      dropped: entries.reduce((sum, { dropped }) => sum + count(dropped, (c) => c > 0), 0),
      failed: null,
    },
    claude: {
      tried: tried.length, better: count(tried, ({ proved }) => proved), same: count(tried, (one) => !one.proved && isSame(one)), dropped: count(tried, (one) => !one.proved && ["out", "removed"].includes(one.state) && !isSame(one)),
      failed: count(all, ({ state }) => state === "failed" || state === "declined"),
    },
  };
}
function comparedTable(board, all) {
  const { hand, claude } = comparedOf(board, all);
  const row = (name, one) => `<tr><th scope="row">${name}</th>${["tried", "better", "same", "dropped", "failed"].map((what) => `<td class="num">${one[what] === null ? "–" : fmt(one[what])}</td>`).join("")}</tr>`;
  return (
    `<h3>By hand and by Claude</h3><p>The two are judged by different rules, so this is no race. Better means proved, and not only ahead.</p>` +
    `<div class="scroll" tabindex="0" role="group" aria-label="Table, scrolls sideways"><table class="two-kinds"><thead><tr><th></th>${["Tried", "Better", "No difference", "Dropped", "Did not pass"].map((name) => `<th class="num">${name}</th>`).join("")}</tr></thead><tbody>${row("By hand", hand)}${row("By Claude", claude)}</tbody></table></div>`
  );
}

const draftsOf = (rows) =>
  !rows.length
    ? ""
    : `<details class="drafts"><summary>Drafts that did not pass: the last ${fmt(rows.length)}</summary><p>Nobody got these.</p><ul>${rows
        .map((row) => `<li><b>${esc(row.day)}, ${partOf(`${row.part}.${row.place}`)}</b> ${esc(row.why || (row.state === "declined" ? "Claude declined." : "It broke a rule."))}${row.text ? `<q>${esc(row.text)}</q>` : ""}${row.written_by ? `<small>${esc(row.written_by)}</small>` : ""}</li>`)
        .join("")}</ul></details>`;

// The card "Lines that Claude writes".
//   texts   from readTexts(), or null where it could not be read
//   plan    normalizePlan(), board: normalizeBoard()
export function linesCard({ texts, plan, board }, ctx) {
  const about = "Claude can write one new line a day for a place of your fake company, such as a remark on a page. The maze then measures whether it holds bots longer than the line before, and longer than none.";
  const settings = ctx.owner && ctx.settings ? `<a href="${ctx.settings}?show=claude">Turn it on in the settings</a>.` : "An owner can turn it on.";
  if (!texts) return card("Lines that Claude writes", "<p>They could not be read just now. Reload the page in a minute.</p>", "full claude");
  const { on, rows, all, turns, today, stopped = "" } = texts;
  const isOn = on && plan.on && plan.texts;
  const lines = rows.filter((row) => row.choice !== null && row.choice !== undefined);
  const drafts = rows.filter(({ state }) => state === "failed" || state === "declined");
  const state = !on
    ? `<p>Off. ${about} ${settings}</p>`
    : !plan.on
      ? "<p>The experiments are off, so nobody gets a line and nothing new is written.</p>"
      : !plan.texts
        ? "<p>On. It begins within the hour.</p>"
        : stopped
          ? `<p>Nothing new is written right now. ${esc(stopped)}</p>`
          : turnsInWords(turns, today);
  const list = lines.length
    ? linesTable({ rows: lines, isOn }, ctx) +
      note(`Each new line goes to 1 in ${Math.round(1 / TEXTS.each)} of the visitors who get what was learned, and evenly to the research group. Stayed is the time in the whole maze on the first day, up to ${TEXTS.capMs / 1000} seconds. How sure says how likely a line holds bots longer than what it is compared with. A line that leads is compared with no line, by the research group alone.`) +
      note(`Most good lines are never recognized as such, as one sentence changes little. A line that leads is only proved better once the table says so.${ctx.owner && lines.some((row) => isLiving(row.state)) ? " Take out is for good, for everybody, within ten minutes." : ""}`)
    : on && plan.on
      ? `<p class="empty">There is no line yet.</p>`
      : "";
  return card("Lines that Claude writes", state + list + draftsOf(drafts) + (all.some(({ choice }) => choice) ? comparedTable(board, all) : ""), "full claude");
}

// ---- the weekly note ---------------------------------------------------------------

// The note as it is read, with the names of the kinds of bots in it, or null for one that cannot be shown.
// { headline, changed: [], tries: [], doubt, unsure: [], by }, all of it still to be escaped
export function noteOf({ note: said, names, unsure, written_by: by }) {
  const found = its(read(said));
  const known = its(read(names));
  const named = (text) => String(text ?? "").replace(/\bkind (\d)\b/gi, (word, n) => (Object.hasOwn(known, `kind ${n}`) ? String(known[`kind ${n}`]).slice(0, 80) : word));
  const lines = (list) => listOf(list).slice(0, 5).map(named).filter(Boolean);
  const out = { headline: named(found.headline), changed: lines(found.changed), tries: lines(found.worth_trying), doubt: named(found.doubt), unsure: listOf(read(unsure)).slice(0, 20).map(String), by: String(by || "") };
  return out.headline || out.changed.length ? out : null;
}
const noteFoot = (week, { by, unsure }) => ({
  from: `Written by Claude${by ? ` (${by})` : ""} from the numbers of ${weekInWords(week)}. It can be wrong.`,
  unsure: unsure.length ? `Not in the numbers it got: ${unsure.join(", ")}.` : "",
});
export function noteAsText(row) {
  const it = noteOf(row);
  if (!it) return "";
  const foot = noteFoot(row.week, it);
  const part = (title, list) => (list.length ? `${title}\n${list.map((one) => `- ${one}`).join("\n")}\n` : "");
  // One sign of a new line in a text of the model would begin a line of its own here.
  return [`${it.headline}\n`, part("What changed", it.changed), part("Worth trying", it.tries), it.doubt ? `What the numbers cannot show\n${it.doubt}\n` : "", `${foot.from}${foot.unsure ? `\n${foot.unsure}` : ""}\n`].filter(Boolean).join("\n");
}
function noteHtml(row, it, ctx) {
  const foot = noteFoot(row.week, it);
  const part = (title, list) => (list.length ? `<h3>${title}</h3><ul>${list.map((one) => `<li>${esc(one)}</li>`).join("")}</ul>` : "");
  return (
    `${part("What changed", it.changed)}${part("Worth trying", it.tries)}${it.doubt ? `<h3>What the numbers cannot show</h3><p>${esc(it.doubt)}</p>` : ""}` +
    `<p class="by">${foot.unsure ? `<span class="wait">${esc(foot.unsure)}</span> ` : ""}${esc(foot.from)}${ctx.exportAt ? ` <a href="${ctx.exportAt}?what=experiment-note&amp;week=${esc(row.week)}" download>Save as a text file</a>` : ""}</p>`
  );
}
// The card "The week in words", or "" where there is no note and none is to come.
export function notesCard({ texts }, ctx) {
  if (!texts) return "";
  const notes = texts.notes.filter(({ week }) => isDay(week)).map((row) => ({ row, it: noteOf(row) })).filter(({ it }) => it);
  if (!notes.length) return texts.noteOn ? card("The week in words", "<p>The first note comes on a Monday, once a whole week with at least 100 counted visitors is over.</p>", "full claude") : "";
  const [{ row, it }, ...older] = notes;
  return card(
    "The week in words",
    `<div class="words-of"><p class="said">${esc(it.headline)}</p>${noteHtml(row, it, ctx)}</div>` +
      (texts.noteOn ? "" : note("The weekly note is off, so no new one comes.")) +
      older.map((one) => `<details class="older"><summary>${weekInWords(one.row.week)}: ${esc(one.it.headline)}</summary><div class="words-of">${noteHtml(one.row, one.it, ctx)}</div></details>`).join(""),
    "full claude"
  );
}

export const TEXTS_CSS =
  `.claude h3{margin:1.25rem 0 .4rem;font-size:14px;font-weight:600}.claude ul{margin:.25rem 0 .75rem;padding-left:1.2rem}.claude li{margin:.25rem 0}.claude>p:not(.note,.empty){max-width:62rem;margin:0 0 .75rem}td.state{white-space:normal;min-width:9.5rem}#lines td.wide{min-width:20rem}` +
  `.words-of{max-width:52rem}.said{margin:0;font-size:1.25rem;line-height:1.4;font-weight:600}.words-of .by{margin:1rem 0 0;color:var(--dim);font-size:15px}.older{border-top:1px solid var(--line)}.older:first-of-type{margin-top:1rem}.older summary{white-space:normal}.older .words-of{padding-bottom:1rem}.older h3:first-child{margin-top:.25rem}` +
  `.drafts li{margin:.6rem 0}.drafts q{display:block;color:var(--dim)}.drafts small{display:block;color:var(--dim)}.claude .scroll:has(.two-kinds){width:fit-content;max-width:100%}.two-kinds{width:auto}.two-kinds th[scope]{color:var(--text);background:none}`;

// ---- what the page has to read ---------------------------------------------------

// Everything both cards need, for the page:
//   { on, noteOn,   whether the two switches are on
//     rows,         of experiment_texts, whole: those in use, and the newest 60 of the others
//     all,          of each row ever { day, part, place, slot, choice, state, proved, end }. end: 1 if it left as no difference was seen
//     turns,        from turnsOf()
//     today,        whether there was a draft today
//     stopped,      why nothing can be asked right now, whoever's turn it is, or ""
//     notes }       of experiment_notes, the newest first
//   on      switchesOf() of outside.js
//   last    the last day that is written down, or ""
export async function readTexts(env, { on, last = "", now = Date.now() }) {
  const today = new Date(now).toISOString().slice(0, 10);
  const [all, rows, notes, perDay, room] = await Promise.all([
    askTables(env, "SELECT day, part, place, slot, choice, state, proved, CASE WHEN json_valid(numbers) THEN json_extract(numbers, '$.what') = 'end' AND json_extract(numbers, '$.sure') IS NOT NULL END AS end FROM experiment_texts ORDER BY day DESC"),
    askTables(env, "SELECT day, part, place, slot, choice, text, idea, written_by, checked_by, state, counts_from, proved, ended, why, numbers, usd FROM experiment_texts WHERE state IN ('ready', 'in', 'lead') OR day IN (SELECT day FROM experiment_texts ORDER BY day DESC LIMIT 60) ORDER BY day DESC"),
    askTables(env, "SELECT week, written_by, note, names, unsure FROM experiment_notes WHERE state = 'done' ORDER BY week DESC LIMIT 53"),
    last ? perDayAt(env, last) : {},
    env.LABYRINTH_CLAUDE_KEY ? roomFor(env, "texts", now) : { full: "The key for Claude is missing. It goes into the secret LABYRINTH_CLAUDE_KEY." },
  ]);
  const known = ({ part, place, slot }) => { const at = placeOf(`${part}.${place}`); return Boolean(at && at.slot && at.slot.v === slot); };
  return { on: on.texts, noteOn: on.note, all, rows: rows.filter(known), notes, turns: turnsOf(all, perDay, today), today: all.some(({ day }) => day === today), stopped: room.full };
}

// ---- all lines out at once --------------------------------------------------------

// The switch in the settings, turned off. Nobody gets a line any more once each copy of the plan is fresh, which takes ten minutes at the most.
// The lines keep their places, so turning it on brings them back.
export async function allOut(env, { who, now = Date.now() }) {
  const at = Math.floor(now / 1000);
  const { trials: plan } = await changeMaze(env, ({ trials }) => (trials && trials.texts ? Object.assign(trials, { texts: false, pressed: { at, why: "text", key: "" } }) : false));
  if (!plan || !plan.pressed || plan.pressed.at !== at) return;
  forget();
  try {
    await putTables(env, [...pressLines(plan, now, "text"), logLine({ key: `textswitch||${now}`, at, what: "textswitch", note: "Turned off. Nobody gets a line that Claude wrote.", numbers: { on: false }, who })]);
  } catch (err) {
    // The daily work finds what is missing by the time of the press, and writes it down later.
    console.log("labyrinth", "that the lines were turned off was not written down:", String(err && err.message).slice(0, 120));
  }
}
