// The Experiments page of the dashboard, {base}/learn/experiments: what the maze tries by
// itself, what holds bots longer, what it changed because of that, and the switch for all
// of it. The daily work (trial-day.js) writes the board, the page only draws it: looking at
// it asks Analytics Engine nothing.
//
// The names and the ways are our own words (places.js). What can come from a bot is only the
// name of a kind of bot in the log, and all of it goes through esc(). The lines that Claude writes and the
// weekly note have cards of their own (text-page.js).
import { esc, page, htmlResponse, secure, heading, freshNonce, views, VIEWS_CSS } from "./shell.js";
import { canQuery, readDoc, KEYS } from "./store.js";
import { bigTile, card, cell, duration, fmt, note, numCell, table, when, REPORT_CSS, REPORT_JS } from "./report.js";
import { PARTS, WAYS, placeOf } from "./places.js";
import { TRIALS, leastAt, normalizeBoard, normalizePlan, whenSure } from "./trials.js";
import { askTables, changeMaze, isLiving, lineRemoved, logLine, pressLines, putTables, takeOut } from "./trial-tables.js";
import { TEXTS_CSS, linesCard, notesCard, readTexts } from "./text-page.js";
import { switchesOf } from "./outside.js";
import { companiesIn } from "./way.js";
import { mayBe, mayOpen, placeInWords } from "./people.js";
import { forget } from "./index.js";

const DAY = 86400;
// Cut off and never rounded up, so that nothing looks surer than it is: 99.6%, 93%.
const percent = (share) => `${share < 0.99 ? Math.floor(share * 100 + 1e-9) : Math.min(99.9, Math.floor(share * 1000 + 1e-9) / 10)}%`;
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / (DAY * 1000));
const plural = (n, one) => `${fmt(n)} ${one}${n === 1 ? "" : "s"}`;

// ---- in words --------------------------------------------------------------------

// How much longer or shorter, as a range: { from: 0.05, to: 0.6 } is "5% to 60% longer".
export function rangeInWords({ from, to }) {
  const [a, b] = [Math.round(from * 100), Math.round(to * 100)];
  if (a < 0 && b > 0) return `${-a}% shorter to ${b}% longer`;
  const [least, most] = [Math.abs(a), Math.abs(b)].sort((x, y) => x - y);
  return `${least === most ? `about ${most}%` : `${least}% to ${most}%`} ${b > 0 ? "longer" : a < 0 ? "shorter" : "longer"}`;
}
const isClear = ({ from, to }) => from > 0 || to < 0;

// How a place stands: { word, tone, order, about }. The rules are those of judge() in trials.js.
//   pinned     until when the owner put it back, in unix seconds, or 0
//   research   how many of 10 visitors are in the research group. A winner is only checked with those
export function standingOf(place, entry, pinned = 0, research = TRIALS.research) {
  if (pinned) return { word: "Put back", tone: "wait", order: 3, about: `An owner put this back. It stays as it was until ${when(pinned)}, for everybody but the research group.` };
  if (!entry) return { word: "Not started", tone: "off", order: 7, about: "The maze has not looked at this yet." };
  if (entry.uneven) return { word: "On hold", tone: "wait", order: 2, about: "The research group did not get the ways evenly. That points to a fault, so nothing is decided here for now." };
  const from = placeOf(entry.from);
  const nobody = research ? "" : " The research group is set to 0, so nobody new is counted for that. If too few were counted before, it stays as it is.";
  const early = entry.choices.some((c, i) => !entry.dropped.includes(i) && c.n < leastAt(place));
  return {
    quiet: { word: "Too few visitors", tone: "off", order: 6, about: `Fewer than ${TRIALS.quiet} new visitors a day come here. That is too few to learn from, so it stays as it was. Only the research group gets every way.` },
    taken: { word: "Taken over", tone: "good", order: 1, about: `Too few visitors come here to learn from them. So the maze uses what won somewhere else${from ? `: ${esc(placeInWords(from.key))}` : ""}.` },
    waiting: { word: "Waits its turn", tone: "off", order: 5, about: `Only ${TRIALS.atOnce} things are tried at a time, and in some modules one after the other. Something else comes first.` },
    paused: { word: "Paused", tone: "off", order: 4, about: `Only ${TRIALS.atOnce} things are tried at a time, those that the most visitors come to. Until there is room again, everybody gets this as it was. What was counted is kept, and it goes on from there.` },
    running: early
      ? { word: "Too early", tone: "", order: 2, about: `At least one way was seen by fewer than ${leastAt(place)} visitors. Nothing ${place.door ? "wins" : "is decided"} before that.` }
      : entry.sure >= TRIALS.leaning
        ? { word: "Leaning", tone: "", order: 2, about: entry.sure >= TRIALS.won && place.door && entry.lead ? "One way holds bots longest. It wins at a weekly look at which it does not seem to drive off those who would go on into the maze. If it surely does, everything stays as it was." : entry.sure >= TRIALS.won ? "One way looks surely the best. That is decided at the next weekly look." : `One way looks best, but that is not sure enough yet. It wins at ${TRIALS.won * 100}%.` }
        : { word: "No clear lead", tone: "", order: 2, about: "The ways are too close to each other to tell them apart so far." },
    won: entry.confirmed
      ? { word: "Won and confirmed", tone: "good", order: 0, about: `It won${entry.wonDay ? ` on ${entry.wonDay}` : ""}, and was still the best when it was checked again with new visitors of the research group. If another way is ahead there at two weekly looks in a row, it is tried again.${nobody}` }
      : { word: "Won", tone: "good", order: 0, about: `It won${entry.wonDay ? ` on ${entry.wonDay}` : ""}. From ${TRIALS.confirmDays} days on it is checked again once a week, only with visitors of the research group who came later, at least ${TRIALS.least} for each way. At ${TRIALS.confirm * 100}% it is confirmed. If another way is ahead by then, it is tried again.${nobody}` },
    ended:
      entry.ending === "fewer"
        ? { word: "Drove bots off", tone: "off", order: 4, about: "The new way holds bots longer at the door, but fewer of them went on into the maze. So it stays as it was." }
      : entry.ending === "same"
        ? { word: "No difference", tone: "off", order: 4, about: `After ${TRIALS.endDays} days all ways hold bots about equally long. So it stays as it was.` }
        : { word: "Too few visitors to tell", tone: "off", order: 4, about: `${TRIALS.endDays} days were not enough to tell. So it stays as it was.` },
  }[entry.state];
}
// Only where it means something: a lead among a handful of visitors is luck.
const leadOf = (place, entry) => (entry && entry.lead !== null && ["running", "won", "taken"].includes(entry.state) && !entry.uneven ? place.choices[entry.lead] : null);
// Of 100 visitors, how many get each way now: 10 of them always as it was, the research group evenly, and all others by what was learned.
function givenOf(plan, place) {
  if (!Object.hasOwn(plan.now, place.key)) return place.choices.map((_, c) => (c ? 0 : 100));
  const learned = Object.hasOwn(plan.pins, place.key) ? [1] : plan.now[place.key]["*"];
  const alive = place.choices.filter((one) => !one.gone).length;
  return place.choices.map((one, c) => 100 * ((c ? 0 : TRIALS.asItWas) + (one.gone ? 0 : plan.research / 10 / alive) + (1 - TRIALS.asItWas - plan.research / 10) * (learned[c] || 0)));
}
// Whether anybody but the research group gets something other than how it was.
const isMoved = (plan, key) => Boolean(plan && plan.on && !placeOf(key).slot && Object.hasOwn(plan.now, key) && Object.values(plan.now[key]).some((list) => list.slice(1).some((share) => share > 0)));

// "2 weeks if one is twice as good, 10 weeks if it is a third better."
export function expectInWords({ twice, third }) {
  const weeks = (n) => plural(n, "week");
  if (!twice) return "Not in sight: too few new visitors come here.";
  if (!third) return `${weeks(twice)} if one is twice as good. A smaller difference is not in sight.`;
  return twice === third ? `${weeks(twice)}, also if one is only a third better.` : `${weeks(twice)} if one is twice as good, ${weeks(third)} if it is a third better.`;
}

// What a line of the log is called.
const WHAT = {
  started: "Started", share: "Gave more to", won: "Won", confirmed: "Confirmed", unconfirmed: "Did not hold up", open: "Open again", dropped: "Dropped", ended: "Ended", taken: "Taken over", paused: "Paused", resumed: "Goes on",
  crowd: "New crowd", new: "New way", back: "Put back", cut: "Too many visitors", switch: "Switched", research: "Research group", uneven: "On hold", gap: "Days missing",
  text: "New line", textlead: "Took the lead", textproved: "Proved better", textout: "Left", textfailed: "Did not pass", textremoved: "Taken out", textpaused: "Rests", textswitch: "Lines that Claude writes",
};
const ITSELF = "itself";

// ---- the page --------------------------------------------------------------------

const hidden = (fields) => Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join("");
// Buttons in a row, of which one is pressed.
const pick = ({ here, token }, act, name, choices, now, label) =>
  `<form method="post" action="${here}" class="seg pick" role="group" aria-label="${label}">${hidden({ token, do: act })}` +
  `${choices.map(([value, text]) => `<button name="${name}" value="${value}" aria-pressed="${String(value) === String(now)}">${text}</button>`).join("")}</form>`;
const row = (name, about, does = "") => `<div class="raw"><div class="what"><b>${name}</b><span>${about}</span></div>${does ? `<div class="does">${does}</div>` : ""}</div>`;
const putBack = ({ here, token }, key) => `<form method="post" action="${here}">${hidden({ token, do: "putback", place: key })}<button type="submit" aria-label="Put back: ${esc(placeInWords(key))}">Put back</button></form>`;

function switchCard({ plan, ready }, ctx) {
  const waits = !plan.on && plan.want.on;
  if (!ctx.owner) return `<p class="lead">${plan.on ? "The experiments are on. A few visitors always get the maze as it was, to compare with." : waits ? "The experiments start again with the next daily step." : "The experiments are off. Everybody gets the maze as it was."}</p>`;
  const about = plan.on
    ? ready
      ? "On. A few visitors always get the maze as it was, to compare with."
      : "On. It begins once the last days are written down."
    : waits
      ? "It starts again with the next daily step. Until then everybody gets the maze as it was."
      : "Off. Everybody gets the maze as it was. It takes up to ten minutes to reach everywhere.";
  return card("On or off", row("Let the maze try things by itself", about, pick(ctx, "switch", "on", [[1, "On"], [0, "Off"]], plan.on || waits ? 1 : 0, "Let the maze try things by itself")), "full");
}

function tilesOf({ mix, was, running, won, dropped, visitors }, on) {
  const small = ` Fewer than ${TRIALS.gainLeast} visitors on one side is too few to say.`;
  const said = (one) => (one ? (isClear(one) ? rangeInWords(one) : "No clear gain yet") : "Too early");
  const sides = mix ? `${isClear(mix) ? "" : ` So far: ${rangeInWords(mix)}.`} In the smaller group: ${plural(mix.n, "visitor")}, last 30 days.` : small;
  return (
    `<div class="tiles">` +
    bigTile("What the learning gains", said(mix), `How much longer bots stay than when every way is given out evenly.${sides}<br>Against the maze as it was: <b>${was ? rangeInWords(was) + (isClear(was) ? "" : ", so no clear gain yet") : "too early"}</b>.`, " hero words") +
    (on ? bigTile("Experiments running", fmt(running), "Things the maze tries now.") : bigTile("Experiments running", "None", "Everything is off.")) +
    bigTile("Won this month", fmt(won), "Ways that held bots longer.") +
    bigTile("Dropped", fmt(dropped), "Ways only the research group still gets.") +
    bigTile("Visitors counted", fmt(visitors), "New ones in the last 30 days. A visitor is a network. A campaign counts once in each group.") +
    `</div>`
  );
}

// One bar for each way, and what else is known of it.
function choicesOf(place, entry, plan) {
  const given = plan && plan.on ? givenOf(plan, place) : null;
  const now = (share) => (share <= 0 ? "Nobody gets it now." : `Now given to ${share < 1 ? "fewer than 1" : Math.round(share)} of 100.`);
  const most = Math.max(1, ...entry.choices.map((c) => c.whole));
  const badge = (i) => (entry.dropped.includes(i) ? ` <span class="badge">Dropped</span>` : entry.lead === i && leadOf(place, entry) ? ` <span class="badge sure">${entry.state === "won" ? "Won" : "Ahead"}</span>` : "");
  return entry.choices
    .map(
      (c, i) =>
        `<div class="way"><div class="row"><span class="lbl">${esc(place.choices[i].say)}${i ? "" : " <small>(as it was)</small>"}${badge(i)}</span><span class="bar"><span style="width:${Math.max(1, (c.whole / most) * 100).toFixed(1)}%"></span></span><span class="n">${c.n ? duration(c.whole) : "–"}</span></div>` +
        `<p>${c.n ? `${plural(c.n, "visitor")}, ${duration(c.each)} for a request in this module. ${Math.round(c.onward * 100)} of 100 went one step further.` : "Nobody has seen it yet."} ${given ? now(given[i]) : ""}</p></div>`
    )
    .join("");
}

function placesTable({ board, plan }, ctx) {
  const pins = plan ? plan.pins : {};
  const all = WAYS.map((place) => {
    const entry = Object.hasOwn(board.places, place.key) ? board.places[place.key] : null;
    return { place, entry, how: standingOf(place, entry, Object.hasOwn(pins, place.key) ? pins[place.key] : 0, plan ? plan.research : TRIALS.research) };
  });
  all.sort((a, b) => a.how.order - b.how.order || ((b.entry && b.entry.visitors) || 0) - ((a.entry && a.entry.visitors) || 0));
  const none = { html: "–", sort: "" };
  const rows = all.map(({ place, entry, how }) => {
    const lead = leadOf(place, entry);
    const days = entry && entry.since && board.day && ["running", "won"].includes(entry.state) ? Math.max(0, daysBetween(entry.since, board.day) + 1 - entry.held) : null;
    const cells = [
      { html: `<details><summary>${esc(PARTS[place.part].name)}</summary></details>`, sort: PARTS[place.part].name },
      cell(place.name),
      numCell(entry && entry.choices.length ? entry.choices.length : place.choices.length),
      entry ? numCell(entry.visitors) : none,
      lead ? cell(lead.say) : none,
      { html: `<span${how.tone ? ` class="${how.tone}"` : ""}>${how.word}</span>` },
      lead && entry.sure !== null && entry.state !== "taken" ? { html: percent(entry.sure), sort: Math.round(entry.sure * 1000) / 10 } : none,
      entry && entry.state === "won" ? (entry.gain ? { html: rangeInWords(entry.gain), sort: Math.round(entry.gain.from * 100) } : { html: "Too early", sort: "" }) : none,
      days === null ? none : numCell(days),
    ];
    const back = ctx.owner && !Object.hasOwn(pins, place.key) && isMoved(plan, place.key) ? `<div class="back">${putBack(ctx, place.key)}<span>Everybody but the research group gets it as it was, for ${TRIALS.pinDays} days.</span></div>` : "";
    cells.more = `<div class="opened"><p>${how.about}</p>${entry && entry.choices.length ? `<h3>Time in the whole maze on a visitor's first day, up to ${TRIALS.capMs / 60000} minutes</h3>${choicesOf(place, entry, plan)}` : `<p>The ways: ${place.choices.map((c) => esc(c.say)).join("; ")}.</p>`}${back}</div>`;
    return cells;
  });
  return card(
    "Experiments",
    table(
      "trials",
      "experiments",
      [
        { name: "Module" }, { name: "What differs" }, { name: "Choices", num: true, spare: 1 }, { name: "Visitors", num: true }, { name: "Ahead", wide: true }, { name: "State" },
        { name: "How sure", key: "How sure (%)", num: true }, { name: "Gain", key: "Gain, at least (%)", num: true }, { name: "Days", num: true, spare: 2 },
      ],
      rows
    ) +
      note(
        `Open a row to see each way. A way wins when it is the best with ${TRIALS.won * 100}% certainty, after at least ${TRIALS.wonLeast} visitors for each way. That is looked at once a week. ` +
          `A way that is almost surely not the best, twice in a row, is dropped. ` +
          `For the first pages it takes ${TRIALS.doorLeast}, and a new way does not win there while fewer bots seem to go on into the maze.`
      ) +
      note(`Of the things that make no difference, about 3 in 100 are still called a winner within ${TRIALS.endDays} days. That is why each winner is checked again from ${TRIALS.confirmDays} days on.`),
    "full"
  );
}

function expectCard({ board, plan }, sure) {
  const isTried = ({ key }) => Object.hasOwn(board.places, key) && board.places[key].state === "running" && !board.places[key].uneven && !Object.hasOwn(plan.pins, key);
  const running = plan.on ? WAYS.filter(isTried) : [];
  const rows = running.map((place) => {
    const { perDay, cv, choices, dropped, visitors } = board.places[place.key];
    return row(esc(placeInWords(place.key)), !perDay && !visitors ? "Not in sight: nobody has come to this yet." : expectInWords(sure({ perDay, cv, least: leastAt(place), count: Math.max(2, (choices.length || place.choices.length) - dropped.length) })));
  });
  return card("When to expect an answer", rows.length ? rows.join("") + note("Counted from the day it started. Half of the answers take longer.") : `<p class="empty">Nothing is being tried right now.</p>`);
}

function logTable({ log, plan }, ctx) {
  const pins = plan ? plan.pins : {};
  const seen = new Set();
  const rows = log.map((l) => {
    const place = placeOf(`${l.part}.${l.place}`);
    const newest = place && !seen.has(place.key);
    if (place) seen.add(place.key);
    // Of a line only the number is told here. It stands in the card of the lines.
    const choice = place && Number.isInteger(l.choice) ? (place.slot && l.choice ? { say: `line ${l.choice}` } : place.choices[l.choice]) : null;
    const back = !newest ? "" : Object.hasOwn(pins, place.key) ? `Until ${when(pins[place.key], "minute")}` : ctx.owner && isMoved(plan, place.key) ? putBack(ctx, place.key) : "";
    return [
      { html: when(l.at, "minute"), sort: Number(l.at) },
      cell(place ? placeInWords(place.key) : Object.hasOwn(PARTS, l.part) ? PARTS[l.part].name : "The whole maze"),
      // The daily work writes "back" too, once the time of a place that was put back is over.
      cell(`${l.what === "back" && l.who === ITSELF ? "Tried again" : Object.hasOwn(WHAT, l.what) ? WHAT[l.what] : "Changed"}${choice && l.what !== "back" ? `: ${choice.say}` : ""}`),
      { html: esc(`${l.note}${l.who === ITSELF ? "" : `${l.note ? " " : ""}Pressed by an owner.`}`) + (ctx.owner || !back ? "" : `<br>${back}`) },
      ...(ctx.owner ? [{ html: back }] : []),
    ];
  });
  return card(
    "What it changed by itself",
    rows.length
      ? table("changes", "experiments-log", [{ name: "When", key: "When (UTC)", x: "t", desc: true, sorted: true }, { name: "Module", wide: true }, { name: "What", wide: true }, { name: "Why", wide: true }, ...(ctx.owner ? [{ name: "Put back", x: "skip" }] : [])], rows) +
          (ctx.owner ? note(`Put back gives everybody but the research group the maze as it was, for ${TRIALS.pinDays} days. Only the thing in that line changes.`) : "")
      : `<p class="empty">Nothing yet.</p>`,
    "full"
  );
}

// The months there is data of, the newest first: ["2026-12", "2026-11"].
export function monthsOf(first, last) {
  const [a, b] = [first, last].map((day) => (/^\d{4}-\d\d-\d\d$/.test(String(day)) ? Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1 : NaN));
  if (!(b >= a)) return [];
  return Array.from({ length: Math.min(60, b - a + 1) }, (_, i) => `${Math.floor((b - i) / 12)}-${String(((b - i) % 12) + 1).padStart(2, "0")}`);
}
const DATA = [["experiment-visitors", "Visitors, a line for each day and module"], ["experiment-days", "Sums of each day"], ["experiment-plans", "Who got what, and when that changed"], ["experiment-log", "What was changed, and why"], ["experiment-choices", "All ways there are"], ["experiment-texts", "Lines that Claude wrote"], ["experiment-notes", "The weekly notes"]];

function researchCard({ plan, months, inUse = false }, ctx) {
  const { research } = plan.want;
  const later = research !== plan.research ? ` From the next daily step on. Now it is ${plan.research} in 10.` : "";
  const size =
    row(
      "Size of the research group",
      `Of 10 visitors this many get every way evenly, whatever is ahead. The others are held against them, and that shows how much the learning gains. ${research ? "" : "With 0 nothing measures the gain. Nor is a winner checked again with new visitors. "}${ctx.owner ? "" : `<b>${research} in 10.</b>`}${later}`,
      ctx.owner ? pick(ctx, "research", "size", [0, 1, 2, 3].map((n) => [n, n === TRIALS.researchMost ? `${n} in 10` : String(n)]), research, "Size of the research group") : ""
    );
  const month = `<label>Month <select name="month">${months.map((m) => `<option>${m}</option>`).join("")}</select></label>`;
  const buttons = `<button type="button" class="btn" data-get="csv">CSV</button><button type="button" class="btn" data-get="json">JSON</button>`;
  const download = !ctx.exportAt
    ? ""
    : months.length
      ? `<div class="raw" data-research="${ctx.exportAt}"><div class="what"><b>Download the research data</b><span>One month at a time. It holds no address of a visitor, and no line that Claude wrote while bots get it.</span></div>` +
        `<div class="does">${month}<label>What <select name="what">${DATA.map(([what, text]) => `<option value="${what}">${text}</option>`).join("")}</select></label>` +
        `${buttons}<a class="btn" href="${ctx.exportAt}?what=experiment-columns" download>What each column means</a></div><span class="status" role="status"></span></div>` +
        // Whoever publishes the other file does not tell bots what to look for. This one would.
        (ctx.owner && inUse ? `<div class="raw" data-research="${ctx.exportAt}" data-what="experiment-texts" data-all><div class="what"><b>Lines that Claude wrote, with those in use</b><span>Not for publishing: it tells bots what to look for.</span></div><div class="does">${month}${buttons}</div><span class="status" role="status"></span></div>` : "")
      : row("Download the research data", "There is none yet.");
  return card("Research", size + download);
}

// Everything under the switch of the views.
//   missing   a sentence that says what is not there, or ""
//   unread    the plan could not be read just now, so nothing can be said about it
//   start     the first day that is written down, or ""
//   days      how many days are written down, while there is no board
//   today     "2026-12-27"
//   log       lines of experiment_log, the newest first
//   texts     from readTexts() of text-page.js, or null where that could not be read
//   sure      whenSure() of trials.js
export function drawTrials({ board: boardDoc, plan: planDoc, missing = "", unread = false, start = "", days = 0, today = "", log = [], months = [], texts = null }, { here, token, owner = false, exportAt = "", settings = "", sure = whenSure }) {
  const lead = `<p class="lead">The maze tries small differences and keeps what holds bots longest.</p>`;
  if (unread) return lead;
  const ctx = { here, token, owner, exportAt, settings };
  const plan = normalizePlan(planDoc);
  // The sites go on with a plan that is there, whatever is missing here.
  if (missing && plan && plan.on) return `${lead}<div class="grid top-card">${card("Not learning", `<p>${missing}</p><p>The maze goes on with its last plan.${owner ? " Turn it off here if you do not want that." : ""}</p>`, "full")}${switchCard({ plan, ready: true }, ctx)}</div>`;
  if (missing) return `${lead}<div class="grid">${card("Not running", `<p>${missing}</p>`, "full")}</div>`;
  if (!plan) return `${lead}<div class="grid">${card("Getting ready", "<p>It starts by itself within a few hours. Until then everything stays as it was.</p>", "full")}</div>`;
  const board = normalizeBoard(boardDoc);
  const ready = Boolean(board && board.day);
  const top = `${lead}<div class="grid top-card">${switchCard({ plan, ready }, ctx)}</div>`;
  if (!ready) {
    const all = start && today ? Math.max(0, daysBetween(start, today)) : 0;
    const done = Math.min(days, all);
    const progress = all
      ? `<p>Writing down what came before first: ${done} of ${plural(all, "day")}. Until then everything stays as it was.</p><div class="meter"><span style="width:${((done / all) * 100).toFixed(1)}%"></span></div>`
      : "<p>It needs one whole day to begin with, and today is the first. Until then everything stays as it was.</p>";
    return `${top}<div class="grid two">${card("Getting ready", progress)}${researchCard({ plan, months }, ctx)}</div>`;
  }
  return `${top}${tilesOf(board.tiles, plan.on)}<div class="grid">${notesCard({ texts }, ctx)}${placesTable({ board, plan }, ctx)}${linesCard({ texts, plan, board }, ctx)}${logTable({ log, plan }, ctx)}</div><div class="grid two">${expectCard({ board, plan }, sure)}${researchCard({ plan, months, inUse: Boolean(texts && texts.rows.some(({ choice }) => choice)) }, ctx)}</div>`;
}

export const TRIALS_CSS =
  `.top-card{margin:0 0 1.25rem}.two{margin-top:1.25rem}#trials td.wide{min-width:9rem}@media (min-width:900px){.two{grid-template-columns:1fr 1fr}}.raw:first-of-type{border-top:0;padding-top:0}.raw:last-child{padding-bottom:0}.does{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem .75rem;min-width:0}.does form,td form,.back form{margin:0}` +
  `.does label{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem;max-width:100%;min-width:0;color:var(--dim)}.does select{color:var(--text);min-width:0;max-width:100%}` +
  `.good{color:var(--green)}.wait{color:var(--warn)}.off{color:var(--dim)}` +
  `.seg.pick{flex:none}.pick button{border:0;background:none;color:var(--dim)}.pick button:hover{color:var(--text)}.pick button[aria-pressed=true]{background:var(--lit,var(--raised));color:var(--green);font-weight:var(--on,inherit);box-shadow:var(--ring,none)}.pick button[name=on][value="0"][aria-pressed=true]{background:var(--raised);color:var(--off,var(--green));box-shadow:var(--rim,none)}` +
  // The headline is words here, not one number, so it may take a second line.
  `.hero.words .big{font-size:1.9rem;line-height:1.25;white-space:normal}.words .note b{color:var(--text);font-weight:600}` +
  `tr.more td{white-space:normal}.opened{max-width:52rem}.opened h3{margin:1rem 0 .5rem;font-size:14px;font-weight:600}.opened p{margin:0 0 .5rem}.way{margin:0 0 .75rem}.way .row{display:grid;grid-template-columns:minmax(0,24rem) minmax(4rem,1fr) 4rem;gap:0 .75rem}.way .lbl{white-space:normal}.way p{margin:0;color:var(--dim)}.way small{color:var(--dim);font-size:.9em}` +
  `.back{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem 1rem;margin-top:1rem;color:var(--dim)}` +
  `.flash{border:1px solid var(--mark);border-left-width:3px;border-radius:4px;background:var(--panel);padding:.6rem .9rem;margin:0 0 1.25rem}.flash.bad{border-color:var(--bad)}` +
  `@media (max-width:640px){.hero.words .big{font-size:1.6rem}.opened{max-width:calc(100vw - 5rem)}.way .row{grid-template-columns:minmax(0,1fr) auto}.way .lbl{grid-column:1/-1}.seg.pick{flex:1 1 auto}.pick button{flex:1 1 auto}}`;

// Runs in the browser: fetches a month page by page and makes one file of it. The database
// wrote the lines (export.js): text is in quotes, a number is not, and what is missing is empty,
// so a line can be read back exactly.
export const RESEARCH_LIB = String.raw`
function researchRows(text) {
  const rows = [];
  let row = [];
  const field = /"((?:[^"]|"")*)"(,|\r\n|$)|([^",\r\n]*)(,|\r\n|$)/y;
  while (field.lastIndex < text.length) {
    const m = field.exec(text);
    if (!m) throw new Error("the file is damaged");
    // An apostrophe in front keeps a spreadsheet from running it (export.js), and is no part of it.
    if (m[1] !== undefined) row.push(m[1].replace(/""/g, '"').replace(/^'(?=[=+\-@\t\r])/, ""));
    else row.push(m[3] === "" ? null : Number(m[3]));
    if ((m[1] === undefined ? m[4] : m[2]) === ",") continue;
    rows.push(row);
    row = [];
  }
  return rows;
}
async function researchText(ask, say) {
  let text = "";
  for (let at = 1; at < 1000; at++) {
    const res = await ask(at);
    if (!res.ok) throw new Error(res.status === 403 ? "your session has ended, reload the page to sign in again" : "the server answered " + res.status);
    text += await res.text();
    if (res.headers.get("x-labyrinth-more") !== "1") break;
    say(at);
  }
  return text;
}
`;
const RESEARCH_JS =
  RESEARCH_LIB +
  String.raw`
function saveResearch(name, type, text) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
for (const box of document.querySelectorAll("[data-research]")) {
  const status = box.querySelector(".status");
  const buttons = [...box.querySelectorAll("button[data-get]")];
  const value = (name) => box.dataset[name] || box.querySelector('select[name="' + name + '"]').value;
  const more = "all" in box.dataset ? { all: 1 } : {};
  for (const button of buttons) button.addEventListener("click", async () => {
    const what = value("what");
    const month = value("month");
    for (const one of buttons) one.disabled = true;
    status.textContent = "Fetching...";
    try {
      const text = await researchText((at) => fetch(box.dataset.research + "?" + new URLSearchParams({ what, month, page: at, ...more }), { credentials: "same-origin" }), (at) => { status.textContent = "Fetching, page " + (at + 1) + "..."; });
      const [headers, ...rows] = researchRows(text);
      const name = "labyrinth-" + what + (more.all ? "-all" : "") + (what === "experiment-choices" ? "" : "-" + month);
      if (!rows.length) status.textContent = "There is nothing in that month.";
      else {
        if (button.dataset.get === "csv") saveResearch(name + ".csv", "text/csv;charset=utf-8", text);
        else saveResearch(name + ".json", "application/json", toJson(headers, rows));
        status.textContent = rows.length.toLocaleString() + (rows.length === 1 ? " line" : " lines") + " saved.";
      }
    } catch (err) {
      status.textContent = "Could not make the file: " + err.message + ".";
    }
    for (const one of buttons) one.disabled = false;
  });
}
`;

// ---- the presses -----------------------------------------------------------------

const MESSAGES = {
  on: "The maze may try things again. It starts with the next daily step.",
  off: "The experiments are off. It takes up to ten minutes to reach everywhere.",
  research: "Saved. It counts from the next daily step on.",
  back: `Put back for ${TRIALS.pinDays} days. It takes up to ten minutes to reach everywhere.`,
  taken: "Taken out, for good. It takes up to ten minutes to reach everywhere.",
  unwritten: "Done, but it could not be written into the list of changes.",
};

// Does what one button asks for: { done } with the name of a message, or { error }.
async function press(env, ctx, now) {
  const said = (name) => String(ctx.form.get(name) || "");
  const act = said("do");
  const seconds = Math.floor(now / 1000);
  let done = "";
  let entry = null; //  of the log
  let why = ""; //      for a change that holds at once
  let change;
  let more = []; //     further changes for the tables
  let isSo = () => false; // whether it is that way already, so that nothing is written twice
  if (act === "switch" && ["0", "1"].includes(said("on"))) {
    const on = said("on") === "1";
    done = on ? "on" : "off";
    if (!on) why = "switch";
    entry = { what: "switch", note: on ? "Turned on, from the next daily step." : "Turned off. Everybody gets the maze as it was.", numbers: { on } };
    isSo = (plan) => plan.want.on === on && (on || !plan.on);
    change = (plan) => Object.assign(plan, { on: on && plan.on, want: { ...plan.want, on } }, on ? {} : { pressed: { at: seconds, why, key: "" } });
  } else if (act === "research" && /^[0-3]$/.test(said("size"))) {
    const research = Number(said("size"));
    done = "research";
    entry = { what: "research", note: `Set to ${research} in 10, from the next daily step.`, numbers: { research } };
    isSo = (plan) => plan.want.research === research;
    change = (plan) => Object.assign(plan, { want: { ...plan.want, research } });
  } else if (act === "putback" && placeOf(said("place")) && !placeOf(said("place")).slot) {
    const { key, part, id } = placeOf(said("place"));
    const until = seconds + TRIALS.pinDays * DAY;
    done = "back";
    why = "back";
    entry = { what: "back", part, place: id, choice: 0, note: `For ${TRIALS.pinDays} days.`, numbers: { until } };
    change = (plan) => Object.assign(plan, { pins: { ...plan.pins, [key]: until }, pressed: { at: seconds, why, key } });
  } else if (act === "takeout" && placeOf(said("place")) && placeOf(said("place")).slot && /^[1-9]\d{0,2}$/.test(said("choice"))) {
    const { key, part, id } = placeOf(said("place"));
    const choice = Number(said("choice"));
    done = "taken";
    why = "text";
    entry = { what: "textremoved", part, place: id, choice, note: "It does not come back." };
    more = [lineRemoved(key, choice, new Date(now).toISOString().slice(0, 10))];
    change = async (plan) => {
      if (!takeOut(plan, key, choice)) return (gone = true), false;
      // With the lines off nobody gets it, so there is time to have the table first. A plan without any line can look like one that was lost, and
      // then the table alone says which lines there are (apart in text-day.js). If this fails, nothing has changed.
      if (!plan.texts && !logged) await putTables(env, [...more.splice(0), log()]);
      logged = logged || !plan.texts;
      return Object.assign(plan, { pressed: { at: seconds, why, key } });
    };
  } else return { error: "There is no such button." };

  let gone = false;
  let same = false;
  let logged = false;
  const log = () => logLine({ ...entry, key: `${entry.what}|${entry.part || ""}.${entry.place || ""}|${now}`, at: seconds, who: ctx.session.email || "an owner" });
  let plan;
  try {
    ({ trials: plan } = await changeMaze(env, (doc) => {
      same = Boolean(doc.trials) && isSo(doc.trials);
      return doc.trials && !same ? change(doc.trials) : false;
    }));
  } catch (err) {
    // The table has it already, and the hourly run goes by the table.
    if (!logged) throw err;
    console.log("labyrinth", "a line that was taken out is still in the plan:", String(err && err.message).slice(0, 120));
    return { error: "The line is written down as taken out, but the maze could not be saved just now. It leaves the maze with the next hourly run." };
  }
  if (!plan) return { error: "The experiments are not ready yet. Try again in a few hours." };
  if (same) return { done };
  // The line may have left by itself since the page was drawn, or is not in the maze yet. Then the table alone says it is there.
  if (gone) {
    const { part, place, choice } = entry;
    const [row] = await askTables(env, "SELECT state FROM experiment_texts WHERE part = ?1 AND place = ?2 AND slot = ?3 AND choice = ?4", part, place, placeOf(said("place")).slot.v, choice);
    if (!row || !isLiving(row.state)) return { error: "That line is not in use any more." };
    why = "";
  } else forget();
  try {
    await putTables(env, [...(why ? pressLines(plan, now, why) : []), ...more, ...(logged ? [] : [log()])]);
  } catch (err) {
    // It was only in the table, so nothing is done.
    if (gone) throw err;
    console.log("labyrinth", "a change of the experiments was not written down:", String(err && err.message).slice(0, 120));
    return { done: "unwritten" };
  }
  return { done };
}

// ---- the page, asked for ---------------------------------------------------------

// Each piece of the hourly run has a run of its own, three minutes after the one before. Where
// two neighbours began together, the Worker is still called once an hour, and that one
// run has no room for the experiments.
const isHourly = (runs) => Boolean(runs && runs.has("maze") && runs.has("names bots go by") && Math.abs(runs.get("maze").began - runs.get("names bots go by").began) < 90);

export async function trials(request, env, ctx) {
  const here = ctx.pages.trials;
  let failure = "";
  if (ctx.form) {
    let outcome;
    try {
      outcome = await press(env, ctx, Date.now());
    } catch (err) {
      outcome = { error: `That did not work, and nothing was changed: ${String(err && err.message).slice(0, 200)}` };
    }
    if (!outcome.error) return new Response(null, { status: 303, headers: { location: `${here}?done=${outcome.done}`, "cache-control": "no-store", "x-robots-tag": "noindex" } });
    failure = outcome.error;
  }

  const unread = [];
  const [board, maze, sites, outside] = await Promise.all([KEYS.trials, KEYS.maze, KEYS.sites, KEYS.outside].map((key) => readDoc(env, key, unread)));
  // A list that could not be read says nothing about the companies.
  const its = unread.includes(KEYS.sites) || Boolean(companiesIn(sites).length);
  const nothing = [[], [], [], []];
  let unknown = false;
  const [[log, span, steps, first], runs, texts] =
    env.LABYRINTH_DB && its
      ? await Promise.all([
          Promise.all([
            askTables(env, "SELECT at, part, place, what, choice, note, who FROM experiment_log ORDER BY at DESC, id DESC LIMIT 100"),
            askTables(env, "SELECT (SELECT min(day) FROM experiment_visitors) AS first, (SELECT max(day) FROM experiment_visitors) AS last"),
            askTables(env, "SELECT count(*) AS n FROM (SELECT day FROM experiment_steps WHERE step = 'rows' GROUP BY day HAVING min(done) > 0)"),
            askTables(env, "SELECT day FROM experiment_steps WHERE step = 'start'"),
          ]).catch(() => ((unknown = true), nothing)),
          import("./health.js").then(({ readRuns }) => readRuns(env)).catch(() => null),
          readTexts(env, { on: switchesOf(outside), last: String((board && board.day) || "") }).catch((err) => (console.log("labyrinth", "the lines that Claude wrote could not be read:", String(err && err.message).slice(0, 120)), null)),
        ])
      : [nothing, null, null];
  const started = Boolean(board && board.day);
  const missing = !env.LABYRINTH_DB
    ? "This needs a database: bind one as <code>LABYRINTH_DB</code>."
    : !its
      ? `This needs a made-up company, as only that has a maze.${ctx.pages.sites ? ` <a href="${ctx.pages.sites}">Add one under Sites</a>.` : ""}`
      : !canQuery(env)
        ? "This cannot read the recorded visits yet: set <code>CF_ACCOUNT_ID</code> and <code>LABYRINTH_AE_TOKEN</code>."
        : !started && isHourly(runs)
          ? `This needs a Worker that runs every three minutes: set <code>crons</code> in its settings to <code>["*/3 * * * *"]</code> and deploy once more.`
          : "";
  const role = ctx.session.role || "owner";
  const done = ctx.url.searchParams.get("done");
  const flash = failure ? `<p class="flash bad">${esc(failure)}</p>` : Object.hasOwn(MESSAGES, done || "") ? `<p class="flash" role="status">${MESSAGES[done]}</p>` : "";
  const nonce = freshNonce();
  const body =
    heading(ctx.session, ctx.base, "learn") +
    (its ? views(ctx.base, "trials") : "") +
    flash +
    (unread.length || unknown ? `<p class="flash bad">Not everything could be read just now, so this page may be missing things. Reload it in a minute.</p>` : "") +
    drawTrials(
      { board, plan: its && maze ? maze.trials : null, missing, unread: unread.includes(KEYS.maze), start: String((first[0] && first[0].day) || ""), days: Number(steps[0] && steps[0].n) || 0, today: new Date().toISOString().slice(0, 10), log, months: span[0] ? monthsOf(span[0].first, span[0].last) : [], texts },
      { here, token: ctx.token, owner: mayBe(role, "owner"), exportAt: mayOpen(role, "export") ? ctx.pages.export : "", settings: ctx.pages.settings }
    ) +
    `<div id="tip" hidden></div>`;
  return htmlResponse(page("Labyrinth: experiments", body, { app: ctx.base, css: REPORT_CSS + VIEWS_CSS + TRIALS_CSS + TEXTS_CSS, script: REPORT_JS + RESEARCH_JS, nonce }), failure ? 400 : 200, [secure(nonce, true)]);
}
