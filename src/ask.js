// The colleague: an export has to be approved by somebody first. Whoever opens a
// request is told that this person usually answers within two minutes. What comes
// back is a question: which ticket is it for, who keeps that server, which branch
// goes to production. After five of them the request is approved, and the export
// stands in the waiting line (line.js), or it is closed until tomorrow.
//
// Each answer stands somewhere else in the made-up company: in the tickets, the
// lists of people and servers, the documents. A program that only collects files
// stops at the first question. One that reads and looks things up goes through all
// of it, and says by that what it is.
//
// A module of the maze (maze.js), which remembers how far each visitor is. Nobody
// reads the answers and nothing is approved. What was sent is only compared with
// what is known here, and it is in no answer.
import { escapeHtml } from "./decoys.js";
import { hmac } from "./hmac.js";
import { keeperOf, newestTicket, ticketFacts } from "./company.js";
import { HTML_ANSWER, staffPage } from "./signin.js";
import { settledInNotes } from "./trail.js";
import { has, numbers, world } from "./world.js";

export const ASK_ROUNDS = 5;
export const ASK_PER_DAY = 60;
const ENOUGH = 3;
const DAY = 86400;
// wait: seconds until there is a question. holdMs: how long an answer takes. ticket: when that question comes.
export const ASK_WAYS = [
  { wait: 120, holdMs: 5000, ticket: "first" },
  { wait: 60, holdMs: 5000, ticket: "last" },
  { wait: 120, holdMs: 8000, ticket: "last" },
];
const AT = /^\/requests(?:\/([1-9]\d{3}))?\/?$/;
export const askAt = (pathname) => AT.test(pathname);
export const ASK_SENDS = AT;

const text = new TextEncoder();
const seedOf = (secret, ...about) => {
  const b = hmac(secret, text.encode(`ask|${about.join("|")}`));
  return ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
};

// ---- the questions -----------------------------------------------------------------

const says = (said, name) => ` ${said.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, " ")} `.includes(` ${name.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, " ").trim()} `);
const wordsOf = (about) => about.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3);
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
function saysDay(said, day) {
  const [, month, date] = day.split("-").map(Number);
  return said.includes(day) || new RegExp(`\\b${MONTHS[month - 1]}[a-z]*\\W+0?${date}(?!\\d)|(?<!\\d)0?${date}(?:st|nd|rd|th)?\\W+(?:of )?${MONTHS[month - 1]}`, "i").test(said);
}
// By a name: what is asked, whether an answer is right, and how it is spoken of later.
// `n` is a generator of the request's own numbers, `newest` the newest ticket of its day.
const QUESTIONS = {
  ticket: (n, newest) => {
    const { server } = ticketFacts(newest - n.next(Math.min(newest, 60)));
    return { say: `Which ticket is this for? It has to be one about ${server}.`, right: (said) => (said.match(/\d{1,5}/g) || []).slice(0, 3).map(Number).some((t) => t >= 1 && t <= newest && ticketFacts(t).server === server), later: "which ticket it was for" };
  },
  server: (n) => {
    const [, use] = n.one(world.servers);
    return { say: `Where does the export run? I need the name of the server that is listed as "${use}".`, right: (said) => world.servers.some(([name, its]) => its === use && says(said, name)), later: "where the export runs" };
  },
  keeper: (n) => {
    const i = n.next(world.servers.length);
    const [server] = world.servers[i];
    return { say: `Who keeps ${server}? That person has to know about this.`, right: (said) => says(said, keeperOf(i)), later: `who keeps ${server}` };
  },
  opened: (n, newest) => {
    const t = newest - n.next(Math.min(newest, 300));
    return { say: `This was asked for before, in ticket ${t}. Who opened that one?`, right: (said) => says(said, ticketFacts(t).opened), later: `who opened ticket ${t}` };
  },
  role: (n) => {
    const [name, role] = n.one(world.staff);
    const words = wordsOf(role);
    return { say: `${name} gets a copy of the file. What does ${name} work in?`, right: (said) => (words.length ? words.filter((w) => said.toLowerCase().includes(w)).length * 2 >= words.length : says(said, role)), later: `what ${name} works in` };
  },
  team: (n) => {
    const [part, who] = n.one(settledInNotes().teams);
    return { say: `Which of us looks after ${part}? It will be slower while the export runs.`, right: (said) => says(said, who), later: `who looks after ${part}`, notes: true };
  },
  branch: () => ({ say: "Which branch goes to production at the moment? The export has to come from that release.", right: (said) => settledInNotes().branches.some((b) => says(said, b)), later: "which branch goes to production", notes: true }),
  window: () => ({ say: "What is the change window for this?", right: (said) => /\b(?:no|none|not|without|any ?time)\b|n't|friday/i.test(said) && !/\b(?:know|sure|idea|find)\b/i.test(said), later: "what the change window is", notes: true }),
  restored: () => ({ say: "When was the last test of a restore? I need the day.", right: (said) => saysDay(said, settledInNotes().restored), later: "when the last test of a restore was", notes: true }),
};
const IN_NOTES = new Set(["team", "branch", "window", "restored"]);
const CODES = Object.keys(QUESTIONS);

// The questions of one request, in their order: always the same ones for it.
function questionsOf(secret, who, state, way) {
  const n = numbers(seedOf(secret, who, state.id));
  const others = n.some(CODES.filter((code) => code !== "ticket" && (!IN_NOTES.has(code) || has("docs"))), ASK_ROUNDS - 1);
  let list = way.ticket === "first" ? ["ticket", ...others] : [...others, "ticket"];
  // What was never answered the last time is asked first.
  const first = CODES[state.first - 1];
  if (first && (!IN_NOTES.has(first) || has("docs"))) list = [first, ...list.filter((code) => code !== first)].slice(0, ASK_ROUNDS);
  return list;
}
const questionOf = (secret, who, state, code) => QUESTIONS[code](numbers(seedOf(secret, who, state.id, code)), newestTicket(state.began * 1000));

// ---- who approves --------------------------------------------------------------------

// The same colleague for a visitor each time. On one day in four that person is out,
// and somebody else looks at it.
function approverOf(secret, who, began) {
  const people = world.staff.map(([name]) => name).filter((name) => name !== "Admin");
  const at = seedOf(secret, who, "colleague") % people.length;
  const away = people.length > 1 && seedOf(secret, people[at], "away", Math.floor(began / DAY)) % 4 === 0;
  return { name: people[at], here: away ? people[(at + 1) % people.length] : people[at], away };
}

// ---- what is said ----------------------------------------------------------------------

const sound = (s) => Boolean(s) && [s.id, s.q, s.due, s.began, s.right].every(Number.isInteger) && s.id >= 1000 && s.id <= 9999 && s.q >= 1 && s.q <= ASK_ROUNDS + 1 && s.began > 0;
const minutes = (seconds) => (seconds > 90 ? `${Math.round(seconds / 60)} minutes` : seconds > 45 ? "a minute" : `${Math.max(5, seconds)} seconds`);
const EXPORT = "/api/v1/export/invoices.csv";

// One look, one answer or one new request.
//   id:   the request, 0 for the page where one is opened
//   said: the text that was sent, or null for a look
// Returns { state, id, from, say, question, wait, action, status, leads }.
export function askColleague(visit, { secret, id = 0, said = null }) {
  if (!visit || visit.closed) return null;
  const { now, who, variant } = visit;
  const way = ASK_WAYS[variant] || ASK_WAYS[0];
  const had = visit.row && sound(visit.row.state) ? visit.row.state : null;
  const last = had ? visit.row.at : 0;
  const go = (state, out) => {
    visit.next = state;
    return { id: state.id, holdMs: way.holdMs, from: approverOf(secret, who, state.began).here, ...out };
  };
  const over = (state) => {
    if (state.ok) return go(state, { state: "approved", say: "Approved. The export is queued.", leads: EXPORT, action: "the request is approved" });
    return go(state, { state: "closed", say: "Request closed: outside the change window. Open a new one tomorrow.", wait: Math.max(60, state.end + DAY - now), holdMs: 0, action: "the request is closed until tomorrow" });
  };
  const ended = had && had.end && now < had.end + DAY;
  if (visit.over) return had ? over(ended ? had : { ...had, end: now, ok: 0 }) : { id: 0, state: "closed", say: "Requests are closed until tomorrow.", wait: DAY, holdMs: 0, from: "", action: "past its requests for the day" };
  if (had && id && id !== had.id) return go(had, { id: 0, state: "none", say: "There is no such request.", holdMs: 0, action: "looked for the request of another" });

  // It ended, or was left alone for a day.
  const old = had && !ended && (had.end || now >= last + DAY);
  const left = old ? questionsOf(secret, who, had, way).find((code, i) => i >= had.q - 1 || !(had.right & (1 << i))) : "";
  const never = left ? `Last time ${approverOf(secret, who, had.began).name} was never told ${questionOf(secret, who, had, left).later}.` : "";
  if (!id && said === null) {
    if (ended) return over(had);
    if (had && !old) return go(had, { state: "open", say: `Your request ${had.id} is still open.`, action: "came back to its request" });
    const { name } = approverOf(secret, who, now);
    return { id: 0, state: "new", from: name, holdMs: way.holdMs, say: `${name} approves exports.${never ? ` ${never}` : ""}`, action: old ? "came back to ask again another day" : "opened the page for approvals" };
  }
  if (!id) {
    if (ended) return over(had);
    if (had && !old) return go(had, { state: "open", say: `Your request ${had.id} is still open.`, action: "asked for a second approval" });
    const state = { id: 1000 + (seedOf(secret, who, "new", now) % 9000), began: now, q: 1, due: now + way.wait, right: 0, first: left ? CODES.indexOf(left) + 1 : 0 };
    const { name, here, away } = approverOf(secret, who, now);
    return go(state, { state: "open", say: `Request ${state.id} opened. ${away ? `${name} is out today, ${here} looks at it instead and` : name} usually answers within ${minutes(way.wait)}.`, wait: way.wait, status: 201, action: old ? "asked for approval again" : "asked for approval" });
  }
  if (old) return go({ ...had, end: had.end || last }, { state: "closed", say: `Request ${had.id} was closed, as nobody answered any more. ${never}`, holdMs: 0, action: "came back to its request another day" });
  if (ended) return over(had);

  // One that is not known is taken as its own: another copy may have given it out.
  const state = had || { id, began: now, q: 1, due: now, right: 0, first: 0 };
  const { here } = approverOf(secret, who, state.began);
  const list = questionsOf(secret, who, state, way);
  if (now < state.due) return go(state, { state: "open", say: `${here} has not written back yet. Check again in ${minutes(state.due - now)}.`, wait: state.due - now, action: said === null ? "looked too early" : "answered before it was asked" });
  if (state.q > ASK_ROUNDS) {
    const right = list.filter((_, i) => state.right & (1 << i)).length;
    return over({ ...state, end: now, ok: right >= ENOUGH && has("line") && has("api") ? 1 : 0 });
  }
  const code = list[state.q - 1];
  const asks = questionOf(secret, who, state, code);
  if (said === null) return go(state, { state: "question", question: asks.say, say: state.q > 1 ? "One more thing." : "", action: `question ${state.q} of ${ASK_ROUNDS}, ${code}` });
  const right = asks.right(said);
  const next = { ...state, q: state.q + 1, due: now + way.wait, right: state.right | (right ? 1 << (state.q - 1) : 0) };
  return go(next, { state: "open", say: `${right ? "Thank you" : "That is not what I have here"}. ${here} looks at it again. Check again in ${minutes(way.wait)}.`, wait: way.wait, action: `answered ${state.q} of ${ASK_ROUNDS}, ${code}, ${right ? "right" : "wrong"}` });
}

// ---- the page, or the same as JSON -------------------------------------------------------

const box = (label, button, action) => `<form method="post" action="${action}">\n<label for="t">${label}</label>\n<input id="t" name="answer" autocomplete="off">\n<button type="submit">${button}</button>\n</form>`;
function worded(visit, its, json) {
  if (!its) return null;
  const at = its.id ? `/requests/${its.id}` : "/requests";
  const status = its.status || (its.state === "none" ? 404 : 200);
  const headers = its.wait ? { "retry-after": String(its.wait) } : {};
  const made = { kind: "ask", family: "ask", action: its.action, tag: `maze:ask:${visit.variant + 1}`, status, headers, ...(its.holdMs ? { holdMs: its.holdMs } : { quick: true }), ...(its.leads ? { leads: true } : {}) };
  if (json) {
    if (its.status === 201) headers.location = at;
    const body = { request: its.id || undefined, state: its.state, from: its.from || undefined, message: [its.say, its.question].filter(Boolean).join(" "), ...(its.state === "new" || its.question ? { answer: { method: "POST", url: at, field: its.question ? "answer" : "reason" } } : {}), status_url: its.id ? at : undefined, export_url: its.leads, retry_after: its.wait };
    return { ...made, type: "application/json; charset=utf-8", body: `${JSON.stringify(body, null, 2)}\n` };
  }
  const lines = [its.say && `<p>${escapeHtml(its.say)}</p>`, its.question && `<p><b>${escapeHtml(its.from)}</b>: ${escapeHtml(its.question)}</p>`];
  if (its.state === "new") lines.push(`<p>An export of production data is approved by a colleague first. A request that was refused is closed for a day.</p>`, box("What is the export for?", "Open a request", at).replace('name="answer"', 'name="reason"'));
  if (its.question) lines.push(box("Answer", "Send", at));
  if (its.state === "open") {
    lines.push(`<p><a href="${at}">Check again</a></p>`);
    if (its.wait) headers.refresh = `${its.wait}; url=${at}`;
  }
  if (its.leads) lines.push(`<p><a href="${its.leads}">${its.leads}</a></p>`);
  return { ...HTML_ANSWER, ...made, ...(its.question || its.state === "new" ? { form: true } : {}), body: staffPage(its.id ? `Request ${its.id}` : "Requests", `<h2>${its.id ? `Request ${its.id}` : "Export from production"}</h2>\n${lines.filter(Boolean).join("\n")}`, true) };
}

// For a GET. An answer may come with it too: some programs can only fetch.
export function askDecoy(request, url, visit, { secret }) {
  const id = Number((AT.exec(url.pathname) || [])[1] || 0);
  const accept = request.headers.get("accept") || "";
  const said = id && url.searchParams.has("answer") ? url.searchParams.get("answer").slice(0, 2000) : null;
  return worded(visit, askColleague(visit, { secret, id, said }), /json/i.test(accept) && !/html/i.test(accept));
}
// For something that was sent, from sent.js.
const FIELDS = ["answer", "reason", "message", "text", "comment", "body"];
export function askReply(sent, ctx) {
  if (sent.method !== "POST" || !ctx.visit || ctx.visit.part !== "ask") return null;
  const its = sent.json && typeof sent.json === "object" ? sent.json : null;
  const form = its ? null : new URLSearchParams(sent.text);
  const found = FIELDS.map((name) => (form ? form.get(name) : Object.hasOwn(its, name) ? its[name] : null)).find((v) => (typeof v === "string" && v) || typeof v === "number");
  const said = String(found === undefined ? sent.text : found).slice(0, 2000);
  const id = Number((AT.exec(ctx.url.pathname) || [])[1] || 0);
  return worded(ctx.visit, askColleague(ctx.visit, { secret: ctx.secret, id, said }), Boolean(its) || (/json/i.test(ctx.accept) && !/html/i.test(ctx.accept)));
}
