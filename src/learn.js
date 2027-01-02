// The Learning page of the dashboard: what Labyrinth suggests, what the owner
// has taught it, how it is pacing each kind of bot, and how the daily job is
// doing. Every change is a plain form posted back to this page; dashboard.js
// has already checked the session, the origin and the form's token by the time
// learn() sees it.
//
// Almost everything shown here began as text a scanner sent, or as text a
// model wrote after reading such text, so all of it goes through esc().
import { kindLabel } from "./classify.js";
import { esc, escField, page, htmlResponse, secure, heading, freshNonce, views, BUSY_JS, TIME_JS, SEG_CSS, VIEWS_CSS } from "./shell.js";
import { EXPORT_LIB, TABLE_JS, tableTools } from "./tables.js";
import { sql, readDoc, readDocForChange, writeDoc, canQuery, ignoredIps, withoutIgnored, datasetOf, KEYS } from "./store.js";
import { targetFor } from "./classify.js";
import { normalizeRules, applyAction, TARGETS } from "./rules.js";
import { forOwner, LIMITS } from "./suggest.js";
import { standing, withDecisions, LIMITS as DECIDE, caughtOf } from "./decide.js";
import { normalizePolicy, DOORS, FILES, VOICES, ANY, wayName } from "./pacing.js";
import { kitId, kitInWords, kitName, kitsIn } from "./kits.js";
import { normalizeJob, tick, STEPS } from "./daily.js";
import { bounds, forget } from "./index.js";
import { when, dayOf } from "./report.js";
import { mayBe } from "./people.js";
import { wordsOf } from "./memory.js";
import { ASKERS, asksPaths, normalizeLooked, PATH_LIMITS } from "./looked.js";
import { answerFor } from "./known-paths.js";
import { allowed } from "./unknown.js";
import { companiesIn } from "./way.js";
import { unwanted } from "./wanted.js";
import { gangName } from "./gangs.js";

const seconds = (ms) => `${(Number(ms) / 1000).toFixed(Number(ms) < 10000 ? 1 : 0)} s`;
const date = (ms) => (Number(ms) > 0 ? when(Math.floor(Number(ms) / 1000), "minute") : "never");
// Only an owner has the buttons, so only an owner reads about them.
const isOwner = (ctx) => mayBe(ctx.session.role || "owner", "owner");
const percent = (share) => `${Math.round(Number(share) * 100)}%`;
const plural = (n, word) => `${Number(n).toLocaleString("en-US")} ${word}${Number(n) === 1 ? "" : word.endsWith("s") ? "es" : "s"}`;

// Paths waiting for the owner that are laid out at once; the rest fold away.
const SHOWN = 15;
const MESSAGES = {
  saved: "Saved. It takes effect within a few minutes.",
  ran: "Checked. Anything new is listed below.",
};
// What "Check for new patterns now" did, from the numbers in the address.
// Numbers and nothing else are taken from there.
const DID = ["looked", "trapped", "named", "left"];
function ranText(asked) {
  const [looked, trapped, named, left] = DID.map((name) => (/^\d{1,5}$/.test(asked.get(name) || "") ? Number(asked.get(name)) : NaN));
  if (![looked, trapped, named, left].every(Number.isFinite)) return MESSAGES.ran;
  return `Checked ${plural(looked, "path")}. ${trapped ? `Trapped ${trapped} of them by itself` : "None was clear enough to trap by itself"}${named ? `, and named ${plural(named, "client")}` : ""}. ${left ? `${left} ${left === 1 ? "is" : "are"} left for you.` : "Nothing is left for you."}`;
}

function form(ctx, fields, inner) {
  const hidden = Object.entries({ token: ctx.token, ...fields })
    .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
    .join("");
  return `<form method="post" action="${ctx.base}/learn">${hidden}${inner}</form>`;
}
// busy is what the button says once pressed, for the ones that take a while.
const button = (label, cls = "", busy = "") => `<button type="submit"${cls ? ` class="${cls}"` : ""}${busy ? ` data-busy="${esc(busy)}"` : ""}>${esc(label)}</button>`;
const fact = (label, value) => (value ? `<div><dt>${esc(label)}</dt><dd>${value}</dd></div>` : "");
const list = (items) => items.map((item) => `<code>${esc(item)}</code>`).join(" ");

// What Claude found for a suggestion, if it was asked.
function researchNote(r) {
  if (!r) return "";
  const lines = [];
  if (r.tool) lines.push(`Looks like <b>${esc(r.tool)}</b> (${esc(r.confidence)} confidence).`);
  else lines.push("No public tool matched.");
  if (r.evidence) lines.push(esc(r.evidence));
  // The link is only ever one the search itself returned, on a known code host.
  if (r.repo) lines.push(`Repository: <a href="${esc(r.repo)}" rel="noopener noreferrer" target="_blank">${esc(r.repo)}</a>`);
  if (r.repoDropped) lines.push("It named a repository that could not be confirmed, so the link is not shown.");
  if (Array.isArray(r.sources) && r.sources.length) lines.push(`Read: ${r.sources.map((s) => esc(s)).join(", ")}`);
  if (Array.isArray(r.alsoProbes) && r.alsoProbes.length) lines.push(`This tool is also known to ask for: ${list(r.alsoProbes)}`);
  if (r.suspect) lines.push("Careful: the traffic contained text that read like instructions to the model.");
  return `<div class="research"><h3>Claude's research</h3><p>${lines.join("<br>")}</p></div>`;
}

// Why Labyrinth left this one to the owner.
const heldNote = (ctx, s) => (s.held ? `<p class="note">Left to ${isOwner(ctx) ? "you" : "an owner"}: ${esc(s.held)}</p>` : "");

function labelCard(ctx, s) {
  const stack = s.kind === "stack";
  // What the bot says it is: shown as text, never as a link to follow.
  const says = s.kind === "says" && typeof s.says === "string" ? s.says.slice(0, 60) : "";
  const several = says && Number(s.clients) > 1;
  const facts =
    (says ? fact("Says it is", `<code>${esc(says)}</code> (its own claim, from the link in its user agent)`) : "") +
    fact("Seen", `${plural(s.probes, "probe")} from ${several ? "at least " : ""}${plural(s.ips, "address")}`) +
    (stack
      ? fact("User agents", `${plural(s.userAgents, "different one")}, for example ${list(s.samples || [])}`)
      : several
        ? fact("User agents", list((Array.isArray(s.samples) ? s.samples : []).slice(0, 3)))
        : fact("User agent", s.ua ? `<code>${esc(s.ua)}</code>` : "none sent") + fact("Reads as", esc(s.family))) +
    fact("Asks for", Array.isArray(s.paths) && s.paths.length ? list(s.paths) : "") +
    fact("Comes from", Array.isArray(s.networks) && s.networks.length ? esc(s.networks.join(", ")) : "") +
    fact("Sends headers", s.headers ? `<code>${esc(s.headers)}</code>` : "") +
    fact("Speaks", esc(s.transport || ""));
  const name = (s.research && s.research.label) || s.name;
  // A bot that names itself is matched by that name wherever it turns up;
  // any other client by exactly how it presents itself.
  const match = stack
    ? `<input type="hidden" name="match" value="stack">`
    : `<label><input type="radio" name="match" value="sig"${says ? "" : " checked"}> exactly this client</label>` +
      `<label><input type="radio" name="match" value="ua"${says ? " checked" : ""}> any client whose user agent contains <input name="ua" value="${escField(says || String(s.ua || "").slice(0, 60))}" maxlength="120"></label>`;
  return (
    `<article class="card"><h2>${stack ? "One client behind many names" : says ? "A bot that says who it is" : "A client without a name"}</h2><dl>${facts}</dl>${heldNote(ctx, s)}${researchNote(s.research)}` +
    form(ctx, { do: "label", sig: s.sig || "", stack: s.stack || "" }, `<p><label>Call it <input name="name" value="${esc(name)}" maxlength="40" required></label></p><p class="choice">${match}</p>${button("Approve")}`) +
    form(ctx, { do: "dismiss", id: s.id }, button("Dismiss", "quiet")) +
    `</article>`
  );
}

// What Claude found out about a path, or why there is nothing yet (looked.js).
function lookedNote(one, asking) {
  if (!one && !asking) return "";
  if (one && one.rule) return `<div class="research"><h3>What it is</h3><p><b>${esc(one.goes)}.</b> ${esc(one.what)}<br>Known by its name, so nobody was asked.</p></div>`;
  const again = one && num(one.tries) < PATH_LIMITS.tries;
  const lines = [];
  if (!one) lines.push("Waiting. It is looked up within the hour, as long as your limits allow.");
  else if (one.state === "asking" && again) lines.push("Being looked up.");
  else if (one.state === "asking" || one.state === "failed") lines.push(again ? "Waiting: the first try got no answer, so it is asked once more." : "Two tries got no answer.");
  else if (one.state === "steered") lines.push("The path tried to steer the lookup. Nothing it led to is kept.");
  else if (one.state === "nothing") lines.push("It found nothing certain.");
  else {
    lines.push(`${one.goes ? `<b>${esc(one.goes)}.</b> ` : ""}${esc(one.what)}`);
    lines.push(`${ASKERS[one.who] ? `${ASKERS[one.who]}. ` : ""}How sure: ${one.sure}. ${one.sources.length ? `Read: ${one.sources.map((url) => (allowed(url) ? `<a href="${esc(url)}" rel="noopener noreferrer" target="_blank">${esc(new URL(url).hostname)}</a>` : esc(new URL(url).hostname))).join(", ")}.` : "No source was found for it."}`);
  }
  return `<div class="research"><h3>Claude's research</h3><p>${lines.join("<br>")}</p></div>`;
}
const num = (value) => (Number(value) > 0 ? Number(value) : 0);

function baitCard(ctx, s, looked = {}, asking = false) {
  const { caught, ips, needed } = caughtOf(s);
  const clients = (s.clients || []).map((c) => `${esc(kindLabel(c.name))} (${Number(c.n)})`).join(", ");
  const options = TARGETS.map((t) => `<option${t === s.target ? " selected" : ""}>${esc(t)}</option>`).join("");
  return (
    `<article class="card"><h2>A path worth trapping</h2><dl>` +
    fact("Path", `<code>${esc(s.path)}</code>`) +
    fact("Asked for by", `${plural(s.ips, "address")}, ${plural(s.probes, "time")}`) +
    fact("Caught in other traps", `${caught} of ${ips}${needed ? `, ${needed} needed to trap it by itself` : ""}`) +
    fact("Clients", clients) +
    `</dl>` +
    heldNote(ctx, s) +
    lookedNote(answerFor(s.path, looked), asking) +
    (s.careful ? `<p class="warn">Most of these looked like browsers. Check that no page links here before trapping it.</p>` : "") +
    form(
      ctx,
      { do: "bait" },
      `<p><label>Trap <input name="path" value="${esc(s.path)}" maxlength="200" required></label> <span class="note">end with * to trap everything that starts with it</span></p>` +
        `<div class="after"><span>It is ${s.guess ? "probably " : ""}after <b>${esc(s.target)}</b>${s.guess ? ", like most of what these bots asked for" : ""}</span><details><summary>Change</summary><select name="target" aria-label="What it is after">${options}</select></details></div>${button("Approve")}`
    ) +
    form(ctx, { do: "dismiss", id: s.id }, button("Dismiss", "quiet")) +
    `</article>`
  );
}

// What Labyrinth decided by itself, newest first, each with a way back; and
// what it is about to decide or still watching.
function decidedSection(ctx, decided, handled, rules, bound, caught, kits = []) {
  if (!bound) return "";
  const owner = isOwner(ctx);
  const items = [
    ...decided.bait.map((b) => ({ ...b, what: `<code>${esc(b.path)}</code>`, did: "Trapped", n: caught ? caught.get(b.path) || 0 : null })),
    ...decided.labels.map((l) => ({ ...l, what: `${esc(l.name)}${l.url ? ` <a href="${esc(l.url)}" rel="noopener noreferrer" target="_blank">Source</a>` : ""}`, did: "Named" })),
    ...decided.sorts.map((s) => ({ ...s, what: `<code>${esc(s.path)}</code> under ${esc(s.target)}`, did: "Sorted" })),
    ...kits.map((k) => ({ id: kitId(k.id), at: k.first * 1000, what: esc(kitName(k, rules)), did: "Kit", why: kitInWords(k) })),
  ].sort((a, b) => b.at - a.at);
  const undo = (id) => form(ctx, { do: "dismiss", id }, button("Undo", "quiet"));
  const rows = items
    .map((i) => `<tr><td data-v="${Math.floor(Number(i.at) / 1000)}">${date(i.at)}</td><td>${i.did}</td><td>${i.what}</td><td>${esc(i.why)}</td><td class="num" data-v="${i.n === null || i.n === undefined ? "" : i.n}">${i.n === null || i.n === undefined ? "" : i.n.toLocaleString("en-US")}</td>${owner ? `<td>${undo(i.id)}</td>` : ""}</tr>`)
    .join("");
  const next = handled
    .map((h) => `<tr><td>${h.clear ? "Next run" : h.alone ? "Left alone" : "Watching"}</td><td>${h.bait ? `<code>${esc(h.what)}</code>` : esc(h.what)}</td><td>${esc(h.why)}</td>${owner ? `<td>${form(ctx, { do: "dismiss", id: h.id }, button("Dismiss", "quiet"))}</td>` : ""}</tr>`)
    .join("");
  const table = (id, file, head, body, n) =>
    tableTools(id, n, { filter: false }) +
    `<div class="scroll" tabindex="0" role="group" aria-label="Table, scrolls sideways"><table id="${id}" data-file="${file}"><thead><tr>${head}${owner ? '<th data-x="skip"><span class="sr">Change</span></th>' : ""}</tr></thead><tbody>${body}</tbody></table></div>`;
  return (
    `<section class="card full"><h2>Decided by itself</h2>` +
    `<p>Labyrinth acts on the clear suggestions by itself, up to ${DECIDE.baitPerDay} paths and ${DECIDE.labelsPerDay} names a day, and more in its first weeks. It only traps paths your site has answered with "not found".${owner ? " Undo takes one back for good." : ""}</p>` +
    (rules.paused.deciding ? `<p class="warn">This is switched off: every suggestion waits for ${owner ? "you" : "an owner"}. What was decided before still stands.</p>` : "") +
    (rows ? table("decided", "labyrinth-decided", `<th data-x="t" data-key="When (UTC)">When</th><th>Did</th><th>What</th><th>Why</th><th class="num" data-x="n" data-key="Caught in 30 days">Caught</th>`, rows, items.length) : `<p class="empty">Nothing yet.</p>`) +
    (next ? `<h3>Being handled</h3><p>Nothing to do here. What is watched is settled by who asks for it, and a path that is left alone is never trapped by itself.${owner ? " To trap a path yourself, add it under Added bait." : ""}</p><details${handled.length > SHOWN ? "" : " open"}><summary>${plural(handled.length, "suggestion")}</summary>${table("handled", "labyrinth-being-handled", "<th>State</th><th>What</th><th>Why</th>", next, handled.length)}</details>` : "") +
    `<div class="actions">${form(ctx, { do: "pause", what: "deciding", on: rules.paused.deciding ? "0" : "1" }, button(rules.paused.deciding ? "Let it decide again" : "Stop deciding by itself", "quiet"))}</div>` +
    `</section>`
  );
}

function pacingSection(ctx, policy, rules, bound) {
  if (!bound) return "";
  const head = `<tr><th>Kind of bot</th><th class="num" data-x="n">Bots</th><th>Doors</th><th>Files</th><th>Answers</th><th class="num" data-x="n" data-key="Just under their patience (ms)">Just under their patience</th></tr>`;
  // The same mix as one line of text, for a saved copy of the table.
  const mixText = (weights, names) => names.slice().sort((a, b) => weights[b] - weights[a]).map((n) => `${percent(weights[n])} ${wayName(n)}`).join("; ");
  const mix = (weights, stats, names) =>
    names
      .slice()
      .sort((a, b) => weights[b] - weights[a])
      .map((n) => {
        const s = stats && stats[n];
        const result = s && s.bots ? `, ${seconds(s.avgMs)} on average, ${plural(s.bots, "bot")}` : "";
        return `<div>${percent(weights[n])} ${esc(wayName(n))}<span class="note-inline">${result}</span></div>`;
      })
      .join("");
  const rows = Object.entries(policy.types)
    .sort((a, b) => (a[0] === ANY ? -1 : b[0] === ANY ? 1 : b[1].bots - a[1].bots))
    .map(
      ([type, e]) =>
        `<tr><td>${type === ANY ? "Everyone else" : esc(kindLabel(type))}</td><td class="num" data-v="${Number(e.bots)}">${Number(e.bots)}</td>` +
        `<td class="mix" data-v="${esc(mixText(e.door, DOORS))}">${mix(e.door, e.stats && e.stats.door, DOORS)}</td>` +
        `<td class="mix" data-v="${esc(mixText(e.file, FILES))}">${mix(e.file, e.stats && e.stats.file, FILES)}</td>` +
        `<td class="mix" data-v="${esc(mixText(e.voice, VOICES))}">${mix(e.voice, e.stats && e.stats.voice, VOICES)}</td>` +
        `<td class="num" data-v="${Number(e.underMs)}">${seconds(e.underMs)}${e.patience && e.patience.known ? "" : ` <span class="note-inline">(a guess so far)</span>`}</td></tr>`
    )
    .join("");
  const log = (policy.log || []).slice(0, 8).map((l) => `<li>${date(Number(l.at) * 1000)}: ${esc(String(l.text).replace(/^Generic script(?=:)/, kindLabel))}</li>`).join("");
  return (
    `<section class="card full"><h2>Pacing</h2>` +
    `<p>Each bot is given one way of pacing doors (fake folders), one for files, and one kind of answer to what it sends, and the time it stays is measured. ` +
    `The share of bots each way gets follows how much bot time it wastes. Every delay stays between ${seconds(policy.minMs)} and ${seconds(policy.maxMs)}; steady is ${seconds(policy.baseMs)}.</p>` +
    (rules.paused.pacing ? `<p class="warn">Pacing is switched off: every decoy takes the steady delay, and answers are the long kind.</p>` : "") +
    tableTools("pacing", Object.keys(policy.types).length, { filter: false }) +
    `<div class="scroll" tabindex="0" role="group" aria-label="Table, scrolls sideways"><table id="pacing" data-file="labyrinth-pacing"><thead>${head}</thead><tbody>${rows}</tbody></table></div>` +
    (log ? `<h3>What changed</h3><ul>${log}</ul>` : `<p class="note">Nothing has changed yet. The first update comes with the next daily run.</p>`) +
    form(ctx, { do: "pause", what: "pacing", on: rules.paused.pacing ? "0" : "1" }, button(rules.paused.pacing ? "Switch pacing back on" : "Switch pacing off", "quiet")) +
    `</section>`
  );
}

function taughtSection(ctx, rules) {
  const owner = isOwner(ctx);
  const last = owner ? '<th data-x="skip"><span class="sr">Remove</span></th>' : "";
  const how = (l) => (l.sig ? "this exact client" : l.stack ? "this software, whatever it calls itself" : `user agent contains "${l.ua}"`);
  const labels = rules.labels
    .map((l, i) => `<tr><td>${esc(l.name)}</td><td>${esc(how(l))}</td>${owner ? `<td>${form(ctx, { do: "unlabel", index: i, name: l.name }, button("Remove", "quiet"))}</td>` : ""}</tr>`)
    .join("");
  const bait = rules.bait
    .map((b, i) => `<tr><td><code>${esc(b.path)}${b.prefix ? "*" : ""}</code></td><td>${esc(b.target === "Other" ? targetFor(b.path) : b.target)}</td>${owner ? `<td>${form(ctx, { do: "unbait", index: i, path: b.path }, button("Remove", "quiet"))}</td>` : ""}</tr>`)
    .join("");
  const options = TARGETS.map((t) => `<option${t === "Other" ? " selected" : ""}>${esc(t)}</option>`).join("");
  return (
    `<section class="card"><h2>Approved names</h2>` +
    (labels
      ? tableTools("names", rules.labels.length, { filter: false }) +
        `<div class="scroll" tabindex="0" role="group" aria-label="Table, scrolls sideways"><table id="names" data-file="labyrinth-approved-names"><thead><tr><th>Name</th><th>Matches</th>${last}</tr></thead><tbody>${labels}</tbody></table></div>`
      : `<p class="empty">None yet.</p>`) +
    `</section><section class="card"><h2>Added bait</h2>` +
    (bait
      ? tableTools("bait", rules.bait.length, { filter: false }) +
        `<div class="scroll" tabindex="0" role="group" aria-label="Table, scrolls sideways"><table id="bait" data-file="labyrinth-added-bait"><thead><tr><th>Path</th><th>After</th>${last}</tr></thead><tbody>${bait}</tbody></table></div>`
      : `<p class="empty">None yet. The built-in bait is always on.</p>`) +
    form(ctx, { do: "bait" }, `<p class="line"><label>Add <input name="path" placeholder="/path or /folder/*" maxlength="200" required></label> <select name="target" aria-label="What it is after">${options}</select> ${button("Add")}</p>`) +
    `</section>`
  );
}

// Who the owner took off the Most wanted list (wanted.js), each with a way back.
function unwantedSection(ctx, rules, gangs) {
  const rows = unwanted(rules)
    .map(({ decision, gang, ip }) => {
      const one = gang && (Array.isArray(gangs) ? gangs : []).find((g) => g && Number(g.id) === gang);
      return `<tr><td>${esc(ip || (one ? gangName(one) : `Campaign ${gang}`))}</td><td>${form(ctx, { do: "restore", id: decision }, button("Undo", "quiet"))}</td></tr>`;
    });
  if (!rows.length) return "";
  return (
    `<section class="card"><h2>Not wanted</h2><p>Taken off the Most wanted list.${isOwner(ctx) ? " After Undo they can be on it again, within three hours." : ""}</p>` +
    `<div class="scroll" tabindex="0" role="group" aria-label="Table, scrolls sideways"><table id="unwanted"><thead><tr><th>Who</th><th><span class="sr">Undo</span></th></tr></thead><tbody>${rows.join("")}</tbody></table></div></section>`
  );
}

// What bots typed on the fake command line that it has no answer for (command-line.js).
const wordsSection = (words) =>
  words.length
    ? `<section class="card full"><h2>Commands with no answer yet</h2><p>Typed on the fake command line, which said "Permission denied". The next release can answer them. The whole lines are on the Payloads page.</p><p>${words.map((w) => `<code>${esc(w.word)}</code> ${plural(w.n, "time")}`).join(" · ")}</p></section>`
    : "";

function jobSection(ctx, env, job, inbox, rules) {
  const r = inbox.research;
  const lines = job.log.slice(0, 6).map((e) => `<li>${date(e.at)}, ${esc(e.step)}: ${e.ok ? "" : "failed, "}${esc(e.note)}</li>`).join("");
  const research = !env.LABYRINTH_CLAUDE_KEY
    ? `<p>Claude research is off. To turn it on, set the <code>LABYRINTH_CLAUDE_KEY</code> secret to an Anthropic API key.</p>`
    : `<p>Claude research is on. A new name is looked up within the hour, and clients without one once a day. ${isOwner(ctx) ? `What it costs, and your limits, are in <a href="${ctx.base}/settings?show=claude">Settings</a>.` : ""}` +
      (r.last ? ` Last: ${date(r.last.at)}, ${esc(r.last.status)}${r.last.note ? `, ${esc(r.last.note)}` : ""}` : "") +
      `</p>` +
      form(ctx, { do: "research" }, `${button("Run the research now", "quiet", "Asking Claude. This takes a minute or two...")} <span class="note-inline">takes a minute or two and counts as today's run</span>`);
  return (
    `<section class="card full"><h2>Daily job</h2>` +
    `<p>Runs by itself, one step an hour: ${STEPS.map(esc).join(", ")}. Today (${/^\d{4}-\d\d-\d\d$/.test(job.day || "") ? dayOf(Date.parse(`${job.day}T00:00:00Z`) / 1000) : "not started"}): ${Math.min(job.step, STEPS.length)} of ${STEPS.length} steps done.</p>` +
    (rules.paused.learning ? `<p class="warn">Learning is switched off: nothing new is suggested and pacing stays as it is.</p>` : "") +
    (lines ? `<ul>${lines}</ul>` : "") +
    research +
    `<p class="note">${ignoredIps(env).length ? `Leaving out ${plural(ignoredIps(env).length, "address")} of your own.` : isOwner(ctx) ? "To keep your own tests out of the numbers, switch on Your own visits in the Settings." : ""}</p>` +
    `<div class="actions">` +
    form(ctx, { do: "pause", what: "learning", on: rules.paused.learning ? "0" : "1" }, button(rules.paused.learning ? "Switch learning back on" : "Switch learning off", "quiet")) +
    `</div></section>`
  );
}

// On top of the shared look (shell.js): the facts of a suggestion as a list
// of label and value, the forms under it, and the one button on each card
// that changes something, filled so it reads as the thing to press.
const CSS =
  SEG_CSS + VIEWS_CSS +
  `.after{display:flex;flex-wrap:wrap;align-items:center;gap:0 1rem;margin:0 0 .75rem}.after summary{min-height:40px;display:inline-flex;align-items:center;cursor:pointer;color:var(--link)}` +
  `.lead{margin:0 0 1.25rem}dl{margin:0 0 .75rem}dl div{display:flex;gap:.75rem;padding:.3rem 0;border-bottom:1px solid var(--line)}dl div:last-child{border-bottom:0}` +
  `dt{flex:0 0 7.5rem;color:var(--dim)}dd{margin:0;min-width:0;overflow-wrap:anywhere}` +
  `code{background:var(--bg);border:1px solid var(--line);border-radius:4px;padding:0 .3em;overflow-wrap:anywhere;-webkit-box-decoration-break:clone;box-decoration-break:clone}` +
  `h3{font-size:14px;font-weight:600;text-transform:uppercase;letter-spacing:.05em;color:var(--text);margin:1.25rem 0 .5rem}` +
  `form{display:inline-block;margin:.25rem .5rem .25rem 0;max-width:100%}form p{margin:.5rem 0}form .note{display:block;margin:.25rem 0 0}` +
  // On a suggestion, Approve and Dismiss sit side by side though they are two
  // forms: the first form's box is dissolved, so its button flows next to the second.
  `article>form:first-of-type{display:contents}article>form:first-of-type>button{margin:.25rem .5rem .25rem 0}` +
  `form button{background:var(--go);border-color:var(--go);color:var(--bg);font-weight:600}form button:hover{background:var(--green);border-color:var(--green);color:var(--bg)}` +
  `form button.quiet{background:var(--raised);border-color:var(--edge);color:var(--text);font-weight:400}form button.quiet:hover{background:var(--raised);border-color:var(--green);color:var(--green)}` +
  `.choice label{display:block;padding:.35rem 0;min-height:40px}.choice input[type=radio]{accent-color:var(--mark);width:1.1em;height:1.1em;vertical-align:-.15em}` +
  `.warn{color:var(--warn)}.flash{border:1px solid var(--mark);border-left-width:3px;border-radius:4px;background:var(--panel);padding:.6rem .9rem;margin:0 0 1.25rem}` +
  `.flash.bad{border-color:var(--bad)}.research{border-left:3px solid var(--mark);background:var(--raised);border-radius:0 4px 4px 0;padding:.75rem .9rem;margin:.75rem 0}` +
  `.research h3{margin-top:0}.research p{margin:0}.note-inline{color:var(--dim)}` +
  `td{white-space:normal;overflow-wrap:break-word;vertical-align:top}#decided td:nth-child(4),#handled td:nth-child(3){min-width:14rem}#decided td:nth-child(3),#handled td:nth-child(2){min-width:9rem}form p.line{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem}#names td:nth-child(2),#bait td:nth-child(2){min-width:8rem}td.mix{min-width:15rem;vertical-align:top}td.mix div{white-space:nowrap}td form{margin:0}#decided td:first-child,#handled td:first-child,#names td:first-child,#bait td:first-child,#pacing td:first-child{white-space:nowrap}td:last-child:has(form){text-align:right;width:1%}` +
  `.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}` +
  `ul{margin:.25rem 0 .75rem;padding-left:1.2rem}li{margin:.2rem 0}.actions{margin-top:.75rem}` +
  `@media (min-width:900px){.grid{grid-template-columns:1fr 1fr}}` +
  `@media (max-width:640px){dt{flex-basis:6rem}.grid{gap:.75rem}}`;

async function act(env, ctx, form) {
  const action = Object.fromEntries(form);
  if (action.do === "run" || action.do === "research") {
    const result = await tick(env, action.do === "run" ? { all: true } : { only: "research" });
    return result.ok ? { done: result.did ? `ran&${DID.map((name) => `${name}=${Number(result.did[name]) || 0}`).join("&")}` : "ran" } : { error: result.note };
  }
  if (!env.LABYRINTH_KV) return { error: "There is nowhere to save this: no LABYRINTH_KV namespace is bound." };
  // If what is saved cannot be read right now, stop: a change built on nothing
  // would replace every decision made so far.
  let current;
  try {
    current = await readDocForChange(env, KEYS.rules);
  } catch {
    return { error: "The saved decisions could not be read just now, so nothing was changed. Try again in a moment." };
  }
  const { rules, error } = applyAction(current, action, Date.now());
  if (error) return { error };
  await writeDoc(env, KEYS.rules, rules);
  forget();
  return { done: "saved" };
}

// How often each path was caught in the last 30 days, or null when that cannot
// be asked. Every path is asked for at once and matched up here, because a
// path is text a scanner sent and never becomes part of a query.
async function caughtByPath(env) {
  if (!canQuery(env)) return null;
  try {
    const rows = await sql(env, `SELECT blob1 AS path, sum(_sample_interval) AS n FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '30' DAY${withoutIgnored(env)} GROUP BY path ORDER BY n DESC LIMIT 1000`);
    const out = new Map();
    for (const r of rows) {
      const path = String(r.path || "").toLowerCase();
      out.set(path, (out.get(path) || 0) + Number(r.n));
    }
    return out;
  } catch (err) {
    console.log("labyrinth", "could not count what the new bait caught:", String(err && err.message));
    return null;
  }
}

export async function learn(request, env, ctx) {
  const here = `${ctx.base}/learn`;
  let failure = "";
  if (ctx.form) {
    let outcome;
    try {
      outcome = await act(env, ctx, ctx.form);
    } catch (err) {
      outcome = { error: `That did not work: ${String(err && err.message).slice(0, 200)}` };
    }
    // Back to the page with a plain GET, so a reload never repeats the action.
    // A failure changed nothing, so it is shown right here instead: the page
    // never repeats a message taken from its own address.
    if (!outcome.error) return new Response(null, { status: 303, headers: { location: `${here}?done=${outcome.done}`, "cache-control": "no-store", "x-robots-tag": "noindex" } });
    failure = outcome.error;
  }

  const unread = [];
  const [rulesDoc, inboxDoc, pacingDoc, jobDoc, decisionsDoc, gangsDoc, lookedDoc, switches, sitesDoc] = await Promise.all([KEYS.rules, KEYS.inbox, KEYS.pacing, KEYS.job, KEYS.decisions, KEYS.gangs, KEYS.looked, KEYS.outside, KEYS.sites].map((key) => readDoc(env, key, unread)));
  const rules = normalizeRules(rulesDoc);
  const { labels, bait, handled, total, inbox } = forOwner(inboxDoc, withDecisions(rules, decisionsDoc), { research: Boolean(env.LABYRINTH_CLAUDE_KEY), paths: lookedDoc });
  const looked = normalizeLooked(lookedDoc).paths;
  const asking = asksPaths(env, switches) && !rules.paused.learning;
  const decided = standing(decisionsDoc, rules);
  const caught = decided.bait.length ? await caughtByPath(env) : null;
  const policy = normalizePolicy(pacingDoc, bounds(env));
  const job = normalizeJob(jobDoc);
  const bound = Boolean(env.LABYRINTH_KV);

  const done = ctx.url.searchParams.get("done");
  const flash = failure
    ? `<p class="flash bad">${esc(failure.slice(0, 300))}</p>`
    : Object.hasOwn(MESSAGES, done || "")
      ? `<p class="flash" role="status">${esc(done === "ran" ? ranText(ctx.url.searchParams) : MESSAGES[done])}</p>`
      : "";
  const setup = [
    bound ? "" : "Bind a KV namespace as <code>LABYRINTH_KV</code> so Labyrinth has somewhere to keep what it learns.",
    canQuery(env) ? "" : "Set <code>CF_ACCOUNT_ID</code> and the <code>LABYRINTH_AE_TOKEN</code> secret so it can read the recorded probes.",
    env.LABYRINTH_MISS_AE ? "" : "Bind an Analytics Engine dataset as <code>LABYRINTH_MISS_AE</code> so it can spot new bait.",
  ].filter(Boolean);

  const owner = mayBe(ctx.session.role || "owner", "owner");
  const body =
    heading(ctx.session, ctx.base, "learn", { learn: owner ? total : 0 }) +
    (companiesIn(sitesDoc).length ? views(ctx.base, "learn") : "") +
    flash +
    (unread.length ? `<p class="flash bad">What is saved could not be read just now, so this page may be missing things. Nothing will be changed until it can be read again.</p>` : "") +
    (setup.length ? `<section class="card lead"><h2>Still to set up</h2><ul>${setup.map((s) => `<li>${s}</li>`).join("")}</ul></section>` : "") +
    `<p class="lead">${total ? `${plural(total, "suggestion")} ${total === 1 ? "needs" : "need"} ${owner ? "you" : "an owner"}. ${rules.paused.deciding ? "Nothing takes effect until you approve it." : "Labyrinth settles the clear ones by itself; these it was not sure about."}${inbox.more && rules.paused.deciding ? ` ${inbox.more} more ${inbox.more === 1 ? "waits" : "wait"} behind these: the list holds ${LIMITS.bait} paths at a time.` : ""}` : "Nothing needs you. Labyrinth settles what is clear by itself and keeps watching the rest."}</p>` +
    `<div class="actions lead">${form(ctx, { do: "run" }, button("Check for new patterns now", "", "Checking. This takes a few seconds..."))}</div>` +
    `<div class="grid">${labels.map((s) => labelCard(ctx, s)).join("")}${bait.slice(0, SHOWN).map((s) => baitCard(ctx, s, looked, asking)).join("")}` +
    (bait.length > SHOWN ? `<details class="full"><summary>Show the other ${bait.length - SHOWN}</summary><div class="grid">${bait.slice(SHOWN).map((s) => baitCard(ctx, s, looked, asking)).join("")}</div></details>` : "") +
    decidedSection(ctx, decided, handled, rules, bound, caught, kitsIn(gangsDoc && gangsDoc.kits, rules)) +
    pacingSection(ctx, policy, rules, bound) +
    taughtSection(ctx, rules) +
    unwantedSection(ctx, rules, gangsDoc && gangsDoc.gangs) +
    wordsSection(await wordsOf(env)) +
    jobSection(ctx, env, job, inbox, rules) +
    `</div>`;
  // The page's only script sorts nothing and sends nothing: it saves the
  // tables above as files (tables.js).
  const nonce = freshNonce();
  return htmlResponse(page("Labyrinth: learning", body, { app: ctx.base, css: CSS, script: EXPORT_LIB + TABLE_JS + TIME_JS + BUSY_JS, nonce }), failure ? 400 : 200, [secure(nonce)]);
}
