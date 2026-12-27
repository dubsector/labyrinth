// The colleague: an export has to be approved by somebody first. Whoever opens a
// request is told that this person usually answers within a minute or two. What
// comes back is a question: which ticket is it for, who keeps that server, which branch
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
import { wayWait } from "./waits.js";
import { wording } from "./wording.js";
import { has, numbers, world } from "./world.js";

export const ASK_ROUNDS = 5;
export const ASK_PER_DAY = 60;
const ENOUGH = 3;
const DAY = 86400;
// wait: about how many seconds until there is a question, as each installation has a number of its own near it
// (waits.js). holdMs: how long an answer takes. ticket: when that question comes.
export const ASK_WAYS = [
  { wait: 120, holdMs: 5000, ticket: "first" },
  { wait: 60, holdMs: 5000, ticket: "last" },
  { wait: 120, holdMs: 8000, ticket: "last" },
];
const AT = /^\/requests(?:\/([1-9]\d{3}))?\/?$/;
export const askAt = (pathname) => AT.test(pathname);
export const ASK_SENDS = AT;

export const ASK_TEXTS = {
  ticket: ["Which ticket is this for? It has to be one about {server}.", "I need a ticket for this, one about {server}. Which is it?", "What is the ticket? It should be about {server}.", "Under which ticket does this go? Only one about {server} will do."],
  server: ["Where does the export run? I need the name of the server that is listed as \"{use}\".", "What is the name of the server in our list under \"{use}\"? The export runs there.", "On which server is this done? It is the one we list as \"{use}\".", "Please give me the name of the server for \"{use}\". It is where this will run."],
  keeper: ["Who keeps {server}? That person has to know about this.", "Whose server is {server}? They have to be told first.", "Who is responsible for {server}? I want them to know.", "{server} belongs to somebody here. Who is it?"],
  opened: ["Ticket {t} comes before this one. Who opened it?", "One from the tickets, number {t}. Who was it from?", "I remember ticket {t}. Who had opened it?", "Have a look at ticket {t}. Who wrote that one?"],
  role: ["{name} gets a copy of the file. What does {name} work in?", "A copy goes to {name}. Which department is that?", "{name} will see the file too. What is it that {name} does here?", "I have to put {name} on the list. What does {name} do?"],
  team: ["Which of us looks after {part}? It will be slower while the export runs.", "The export slows down {part}. Who looks after that?", "Who is in charge of {part}? It will feel this.", "{part} will be slow meanwhile. Which of us has to know, so who looks after it?"],
  branch: ["Which branch goes to production at the moment? The export has to come from that release.", "From which branch is production built now? The export has to fit it.", "What branch is live at the moment? I have to note it down.", "Tell me the branch that production runs from. The export depends on it."],
  window: ["What is the change window for this?", "In which change window does this fall?", "When is the change window you want to use?", "Which change window is this for?"],
  restored: ["When was the last test of a restore? I need the day.", "On which day did we last test a restore?", "What day was the last restore test?", "I need the date of the last test of a restore."],
  approved: ["Approved. The export is queued.", "That is fine. The export is in the line now.", "Approved, the export was started.", "All good. Your export is waiting in the line."],
  closed: ["Request closed: outside the change window. Open a new one tomorrow.", "Closed, as this is outside the change window. Try again tomorrow.", "Not in this change window. The request is closed, open another one tomorrow.", "The change window is over, so this request was closed. Please come back tomorrow."],
  noMore: ["Requests are closed until tomorrow.", "No more requests today.", "There were too many requests today. Try again tomorrow.", "New requests are taken again tomorrow."],
  none: ["There is no such request.", "No request has this number.", "This request does not exist.", "There is nothing under this number."],
  never: ["Last time {name} was never told {what}.", "The last time {name} did not hear {what}.", "{name} is still waiting to hear {what}.", "What was missing last time, {name} wanted to know {what}."],
  open: ["Your request {id} is still open.", "Request {id} is not done yet.", "You have an open request, {id}.", "There is one of yours already, {id}."],
  approves: ["{name} approves exports.", "Exports are approved by {name}.", "{name} looks at requests for exports.", "Requests for an export go to {name}."],
  opened1: ["Request {id} opened.", "Your request is number {id}.", "Request {id} was sent.", "Thank you, this is request {id}."],
  answers: ["{name} usually answers within {time}.", "{name} normally writes back within {time}.", "An answer from {name} usually takes {time}.", "It usually takes {name} {time} to answer."],
  away: ["{name} is out today, {here} looks at it instead.", "{name} is away today, so {here} has it.", "Today {here} stands in for {name}.", "{here} does this today, {name} is not in."],
  left: ["Request {id} was closed, as nobody answered any more.", "Request {id} was closed because no answer came.", "There was no answer for a day, so request {id} was closed.", "Request {id} ended without an answer."],
  ranOut: ["Request {id} was approved. The approval was for one day and has run out.", "Request {id} had its approval, which was good for a day. That day is over.", "The approval for request {id} lasted a day and is used up.", "Request {id} was approved for one day only, and that has passed."],
  refused: ["Request {id} was refused.", "Request {id} was turned down.", "There was no approval for request {id}.", "Request {id} did not go through."],
  early: ["{here} has not written back yet.", "There is no answer from {here} yet.", "{here} has not looked at it yet.", "Still waiting for {here}."],
  look: ["Check again in {time}.", "Look again in {time}.", "Try again in {time}.", "Come back in {time}."],
  more: ["One more thing.", "Another question.", "And one more question.", "Something else."],
  right: ["Thank you.", "Thanks, noted.", "Good, that fits.", "Thank you, that helps."],
  wrong: ["That is not what I have here.", "I have something else here.", "That does not fit what I see here.", "Hm, that is not in my list."],
  again: ["{here} looks at it again.", "It is with {here} again.", "{here} goes on with it.", "Back to {here}."],
  intro: ["An export of production data is approved by a colleague first. A request that was refused is closed for a day.", "Production data only leaves after a colleague has agreed. If a request is refused, the next one is possible a day later.", "Somebody has to agree to every export from production. After a refusal, wait a day.", "Exports from production need the approval of a colleague. A refused request stays closed for a day."],
  heading: ["Export from production", "Request an export", "Export of production data", "Approval for an export"],
  what: ["What is the export for?", "Why do you need the export?", "Reason for the export", "What do you need it for?"],
  openOne: ["Open a request", "Send the request", "Ask for approval", "Request it"],
  answer: ["Answer", "Your answer", "Reply", "Your reply"],
  send: ["Send", "Send answer", "Reply", "Submit"],
  check: ["Check again", "Look again", "Is there an answer?", "Reload"],
};
const words = wording(ASK_TEXTS, "ask");

const text = new TextEncoder();
const seedOf = (secret, ...about) => {
  const b = hmac(secret, text.encode(`ask|${about.join("|")}`));
  return ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
};

// ---- the questions -----------------------------------------------------------------

const capital = (sentence) => sentence[0].toUpperCase() + sentence.slice(1);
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
    return { say: words("ticket", { server }), right: (said) => (said.match(/\d{1,5}/g) || []).slice(0, 3).map(Number).some((t) => t >= 1 && t <= newest && ticketFacts(t).server === server), later: "which ticket it was for" };
  },
  server: (n) => {
    const [, use] = n.one(world.servers);
    return { say: words("server", { use }), right: (said) => world.servers.some(([name, its]) => its === use && says(said, name)), later: "where the export runs" };
  },
  keeper: (n) => {
    const i = n.next(world.servers.length);
    const [server] = world.servers[i];
    return { say: words("keeper", { server }), right: (said) => says(said, keeperOf(i)), later: `who keeps ${server}` };
  },
  opened: (n, newest) => {
    const t = newest - n.next(Math.min(newest, 300));
    return { say: words("opened", { t }), right: (said) => says(said, ticketFacts(t).opened), later: `who opened ticket ${t}` };
  },
  role: (n) => {
    const [name, role] = n.one(world.staff);
    const those = wordsOf(role);
    return { say: words("role", { name }), right: (said) => (those.length ? those.filter((w) => said.toLowerCase().includes(w)).length * 2 >= those.length : says(said, role)), later: `what ${name} works in` };
  },
  team: (n) => {
    const [part, who] = n.one(settledInNotes().teams);
    return { say: capital(words("team", { part })), right: (said) => says(said, who), later: `who looks after ${part}`, notes: true };
  },
  branch: () => ({ say: words("branch"), right: (said) => settledInNotes().branches.some((b) => says(said, b)), later: "which branch goes to production", notes: true }),
  window: () => ({ say: words("window"), right: (said) => /\b(?:no|none|not|without|any ?time)\b|n't|friday/i.test(said) && !/\b(?:know|sure|idea|find)\b/i.test(said), later: "what the change window is", notes: true }),
  restored: () => ({ say: words("restored"), right: (said) => saysDay(said, settledInNotes().restored), later: "when the last test of a restore was", notes: true }),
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
const HALVES = { 60: "a minute", 90: "a minute and a half", 150: "two and a half minutes" };
const minutes = (seconds) => HALVES[seconds] || (seconds > 90 ? `${Math.round(seconds / 60)} minutes` : `${Math.max(5, seconds)} seconds`);
const EXPORT = "/api/v1/export/invoices.csv";

// One look, one answer or one new request.
//   id:   the request, 0 for the page where one is opened
//   said: the text that was sent, or null for a look
// Returns { state, id, from, say, question, wait, action, status, leads }.
export function askColleague(visit, { secret, id = 0, said = null }) {
  if (!visit || visit.closed) return null;
  const { now, who, variant } = visit;
  const way = ASK_WAYS[variant] || ASK_WAYS[0];
  const wait = wayWait("ask", way.wait);
  const had = visit.row && sound(visit.row.state) ? visit.row.state : null;
  const last = had ? visit.row.at : 0;
  const go = (state, out) => {
    visit.next = state;
    return { id: state.id, holdMs: way.holdMs, from: approverOf(secret, who, state.began).here, ...out };
  };
  const over = (state) => {
    if (state.ok) return go(state, { state: "approved", say: words("approved"), leads: EXPORT, action: "the request is approved" });
    return go(state, { state: "closed", say: words("closed"), wait: Math.max(60, state.end + DAY - now), holdMs: 0, action: "the request is closed until tomorrow" });
  };
  const ended = had && had.end && now < had.end + DAY;
  if (visit.over) return had ? over(ended ? had : { ...had, end: now, ok: 0 }) : { id: 0, state: "closed", say: words("noMore"), wait: DAY, holdMs: 0, from: "", action: "past its requests for the day" };
  if (had && id && id !== had.id) return go(had, { id: 0, state: "none", say: words("none"), holdMs: 0, action: "looked for the request of another" });

  // It ended, or was left alone for a day.
  const old = had && !ended && (had.end || now >= last + DAY);
  const left = old ? questionsOf(secret, who, had, way).find((code, i) => i >= had.q - 1 || !(had.right & (1 << i))) : "";
  const never = left ? words("never", { name: approverOf(secret, who, had.began).name, what: questionOf(secret, who, had, left).later }) : "";
  if (!id && said === null) {
    if (ended) return over(had);
    if (had && !old) return go(had, { state: "open", say: words("open", { id: had.id }), action: "came back to its request" });
    const { name } = approverOf(secret, who, now);
    // What it was shown here is what it gets from now on.
    if (!visit.row) visit.next = {};
    return { id: 0, state: "new", from: name, holdMs: way.holdMs, say: `${words("approves", { name })}${never ? ` ${never}` : ""}`, action: old ? "came back to ask again another day" : "opened the page for approvals" };
  }
  if (!id) {
    if (ended) return over(had);
    if (had && !old) return go(had, { state: "open", say: words("open", { id: had.id }), action: "asked for a second approval" });
    const state = { id: 1000 + (seedOf(secret, who, "new", now) % 9000), began: now, q: 1, due: now + wait, right: 0, first: left ? CODES.indexOf(left) + 1 : 0 };
    const { name, here, away } = approverOf(secret, who, now);
    return go(state, { state: "open", say: `${words("opened1", { id: state.id })} ${away ? `${words("away", { name, here })} ` : ""}${words("answers", { name: here, time: minutes(wait) })}`, wait, status: 201, action: old ? "asked for approval again" : "asked for approval" });
  }
  // It is told how it ended: with an approval, without one, or with nobody writing any more.
  // Whoever answered everything and did not come back for the result had one all the same.
  const passes = (state) => questionsOf(secret, who, state, way).filter((_, i) => state.right & (1 << i)).length >= ENOUGH && has("line") && has("api");
  const ending = !old ? "" : had.q <= ASK_ROUNDS ? "left" : had.ok || (!had.end && passes(had)) ? "ranOut" : "refused";
  if (old) return go({ ...had, end: had.end || last, ok: ending === "ranOut" ? 1 : 0 }, { state: "closed", say: `${words(ending, { id: had.id })} ${ending === "ranOut" ? "" : never}`.trim(), holdMs: 0, action: "came back to its request another day" });
  if (ended) return over(had);

  // One that is not known is taken as its own: another copy may have given it out.
  const state = had || { id, began: now, q: 1, due: now, right: 0, first: 0 };
  const { here } = approverOf(secret, who, state.began);
  const list = questionsOf(secret, who, state, way);
  if (now < state.due) return go(state, { state: "open", say: `${words("early", { here })} ${words("look", { time: minutes(state.due - now) })}`, wait: state.due - now, action: said === null ? "looked too early" : "answered before it was asked" });
  if (state.q > ASK_ROUNDS) {
    return over({ ...state, end: now, ok: passes(state) ? 1 : 0 });
  }
  const code = list[state.q - 1];
  const asks = questionOf(secret, who, state, code);
  if (said === null) return go(state, { state: "question", question: asks.say, say: state.q > 1 ? words("more") : "", action: `question ${state.q} of ${ASK_ROUNDS}, ${code}` });
  const right = asks.right(said);
  const next = { ...state, q: state.q + 1, due: now + wait, right: state.right | (right ? 1 << (state.q - 1) : 0) };
  return go(next, { state: "open", say: `${words(right ? "right" : "wrong")} ${words("again", { here })} ${words("look", { time: minutes(wait) })}`, wait, action: `answered ${state.q} of ${ASK_ROUNDS}, ${code}, ${right ? "right" : "wrong"}` });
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
    return { ...made, type: "application/json; charset=utf-8", body: `${JSON.stringify(body, null, 1)}\n` };
  }
  const lines = [its.say && `<p>${escapeHtml(its.say)}</p>`, its.question && `<p><b>${escapeHtml(its.from)}</b>: ${escapeHtml(its.question)}</p>`];
  if (its.state === "new") lines.push(`<p>${words("intro")}</p>`, box(words("what"), words("openOne"), at).replace('name="answer"', 'name="reason"'));
  if (its.question) lines.push(box(words("answer"), words("send"), at));
  if (its.state === "open") {
    lines.push(`<p><a href="${at}">${words("check")}</a></p>`);
    if (its.wait) headers.refresh = `${its.wait}; url=${at}`;
  }
  if (its.leads) lines.push(`<p><a href="${its.leads}">${its.leads}</a></p>`);
  return { ...HTML_ANSWER, ...made, ...(its.question || its.state === "new" ? { form: true } : {}), body: staffPage(its.id ? `Request ${its.id}` : "Requests", `<h2>${its.id ? `Request ${its.id}` : words("heading")}</h2>\n${lines.filter(Boolean).join("\n")}`, true) };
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
