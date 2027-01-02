// Two pages. Settings, behind the gear: what is switched on, and where the ways
// out are (alerts, the feed, the block list). And Setup, which is only in the
// way until it is done; after that Settings leads back to it.
//
// No key and no token is ever typed in here. They are secrets of the Worker, and
// these pages only say whether one is there.
import { card, note, fmt, when, table, cell, REPORT_CSS, REPORT_JS } from "./report.js";
import { esc, page, htmlResponse, secure, heading, freshNonce, TIME_JS } from "./shell.js";
import { canQuery, readDoc, KEYS } from "./store.js";
import { OUTSIDE, OUTSIDE_LIMITS, askedToday, askingOf, botsWaiting, hasKey, lookUp, setSwitch, switchesOf } from "./outside.js";
import { compare, oneList } from "./badges.js";
import { FONTS, THEMES, feedKey, normalizeOptions, setOption } from "./options.js";
import { ALERTS, TEST, normalizeAlerts, sendAlert } from "./alerts.js";
import { FEED, FORMATS } from "./feed.js";
import { setMine, mineCount, noteOwner } from "./mine.js";
import { activity } from "./sites.js";
import { countryName } from "./bot.js";
import { drawHealth, healthNow } from "./health-page.js";
import { askRoom, hasRoom, personMark } from "./beside.js";
import { dropOld } from "./moved.js";
import { ROLES, PEOPLE, REFUSED, FRESH, closedFor, emailOf, mayBe, mayPress, readChanges, readNames, readPeople, readSignIns, setOwn, setPerson } from "./people.js";
import { changeAccount, readAccounts } from "./accounts.js";
import { drawAccounts } from "./accounts-page.js";
import { setupState, noteKey } from "./setup.js";
import { DASHBOARD_VERSION, TRAP_VERSION } from "./version.js";
import { HOW } from "./update.js";
import { lookUpNames, namesWaiting } from "./names.js";
import { dollars, eachOf, limitsOf, PAID, readSpend, SPEND, totalsOf } from "./spend.js";
import { MODELS } from "./text-ask.js";
import { DEFAULT_MODEL } from "./research.js";
import { normalizeShares, sharingOn, stopSharing, stopTheirs, linkOf, copyButton, COPY_JS } from "./share.js";

const WIKI = "https://github.com/dubsector/labyrinth/wiki";
const NEWS = "https://github.com/dubsector/labyrinth/releases";
// Cloudflare's own page for making a key, with the one permission filled in.
const KEY_PAGE = `https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=${encodeURIComponent('[{"key":"account_analytics","type":"read"}]')}&accountId=*&zoneId=all&name=Labyrinth`;
const workerPage = (env) => `https://dash.cloudflare.com/${/^[0-9a-f]{32}$/.test(env.CF_ACCOUNT_ID || "") ? `${env.CF_ACCOUNT_ID}/workers-and-pages` : "?to=/:account/workers-and-pages"}`;
export const out = (href, label, cls = "btn") => `<a class="${cls}" href="${esc(href)}" rel="noopener noreferrer" target="_blank">${label}</a>`;
const JSON_HEADERS = { "cache-control": "no-store", "x-robots-tag": "noindex" };

const MESSAGES = {
  saved: "Saved.",
  tested: "Sent. The test should be on your phone now.",
  looked: "Looked up. The answers are on each bot's page.",
  none: "Nothing is waiting: everything has been looked up.",
  connected: "Connected. It calls within a minute of getting its secret.",
  withdrawn: "Withdrawn. Nothing from it is taken any more.",
  begins: "Saved. The first line comes within a day, and you will find it on the Experiments page.",
  open: "Saved. A Live page they have open could not be closed, so it goes on for ten minutes at most.",
  gone: "Saved. All lines that Claude wrote are out of your fake company within ten minutes.",
};
const flashOf = (failure, done) => (failure ? `<p class="flash bad">${esc(failure)}</p>` : Object.hasOwn(MESSAGES, done || "") ? `<p class="flash">${MESSAGES[done]}</p>` : "");

// ---- settings ------------------------------------------------------------------------

// The menu at the left. One section is shown at a time.
const MENU = [
  ["You", [["appearance", "Appearance"], ["tables", "Tables"], ["signin", "Sign-in"]]],
  ["Labyrinth", [["health", "Health"], ["lookups", "Lookups"], ["claude", "Claude"], ["alerts", "Alerts"], ["sharing", "Sharing"], ["accounts", "Accounts"], ["users", "Users"], ["signins", "Sign-in history"], ["changes", "Change log"], ["about", "About"]]],
];
// Only the first part is for everybody.
const menuFor = (role) => (mayBe(role || "owner", "owner") ? MENU : MENU.slice(0, 1));
const SECTIONS = MENU.flatMap(([, list]) => list.map(([id]) => id));
// Where the switch that was just pressed is, to come back to.
const ASKS_CLAUDE = ["names", "unknown", "paths", "texts", "note"];
const AT = { font: "appearance", theme: "appearance", mine: "users", add: "users", role: "users", remove: "users", others: "signin", here: "signin", look: "lookups", claude: "claude", feed: "alerts", room: "health", ntfy: "alerts", tell: "alerts", server: "alerts", test: "alerts", unshare: "sharing", old: "health", connect: "accounts", accountsave: "accounts", newkey: "accounts", window: "accounts", withdraw: "accounts" };
function sectionOf(form) {
  const [act, what] = [form.get("do"), form.get("what")];
  if (act === "outside") return what === "share" ? "sharing" : ASKS_CLAUDE.includes(what) ? "claude" : "lookups";
  return Object.hasOwn(AT, String(act)) ? AT[act] : SECTIONS[0];
}

export async function settings(request, env, ctx) {
  const here = `${ctx.base}/settings`;
  const wanted = ctx.url.searchParams.get("show") || "";
  const { role = "owner" } = ctx.session;
  const all = mayBe(role, "owner");
  const show = ctx.form ? sectionOf(ctx.form) : SECTIONS.includes(wanted) && (all || !MENU[1][1].some(([id]) => id === wanted)) ? wanted : SECTIONS[0];
  let failure = "";
  if (ctx.form) {
    const act = ctx.form.get("do");
    const on = ctx.form.get("on") === "1";
    let done = "saved";
    try {
      if (!env.LABYRINTH_KV) failure = "There is nowhere to save this: no LABYRINTH_KV namespace is bound.";
      else if (act === "outside") {
        failure = await setSwitch(env, ctx.form.get("what"), on, ctx.session.email);
        if (ctx.form.get("what") === "texts") done = on ? "begins" : "gone";
      }
      else if (act === "font" || act === "theme") failure = await setLook(env, ctx.session.email, act, ctx.form.get(act));
      else if (act === "add" || act === "role" || act === "remove") {
        const [email, role] = [ctx.form.get("email"), ctx.form.get("role")];
        failure = await setPerson(env, act, { email, role }, ctx.session.email);
        // The links that somebody made go with the right to make them.
        if (!failure && (act === "remove" || (act === "role" && !mayPress(role, "bot", "share")))) await stopTheirs(env, emailOf(email));
        // So does what they have open. Whoever may still look connects again by themself.
        if (!failure && act !== "add" && hasRoom(env) && (await askRoom(env, "close", { who: await personMark(env, emailOf(email)) })).status !== 200) done = "open";
      }
      else if (act === "feed" || act === "ntfy") failure = await setOption(env, act, on);
      else if (act === "tell") failure = await setOption(env, ["quiet", "used"].includes(ctx.form.get("what")) ? ctx.form.get("what") : "", on);
      else if (act === "room") failure = (await askRoom(env, "switch", { on })).status === 200 ? "" : "The room behind the Live page has no answer just now. Try again in a moment.";
      else if (act === "server") failure = await setOption(env, "server", { server: ctx.form.get("server"), topic: ctx.form.get("topic") });
      else if (act === "claude") failure = await setOption(env, "claude", Object.fromEntries(["month", "day", "texts", "note"].map((name) => [name, ctx.form.get(name)])));
      else if (act === "old") failure = await dropOld(env);
      else if (["connect", "accountsave", "newkey", "window", "withdraw"].includes(act)) {
        failure = await changeAccount(env, act, ctx.form);
        done = act === "withdraw" ? "withdrawn" : act === "accountsave" || act === "window" ? "saved" : "connected";
      }
      else if (act === "unshare") failure = await stopSharing(env, String(ctx.form.get("key") || ""));
      else if (act === "mine") failure = await setMine(env, { on });
      // From the line at the top of a page: they signed in just now, from somewhere else.
      else if (act === "here") await noteOwner(env, request.headers.get("cf-connecting-ip") || "", { email: ctx.session.email });
      else if (act === "others") failure = await setMine(env, { only: request.headers.get("cf-connecting-ip") || "", email: ctx.session.email, all });
      else if (act === "test") {
        const { ntfy } = normalizeOptions(await readDoc(env, KEYS.settings));
        failure = ntfy.server ? await sendAlert(env, ntfy, TEST) : "Fill in the server and the topic first.";
        done = "tested";
      } else if (act === "look" && canQuery(env)) {
        // The page's own script asks for one batch after another (LOOK_JS), first
        // the addresses, then the lists, then the names.
        if (ctx.form.get("step") === "list") {
          await fetchList(env, String(ctx.form.get("list")));
          return Response.json({}, { headers: JSON_HEADERS });
        }
        if (ctx.form.get("step") === "lists") return Response.json(await compareLists(env), { headers: JSON_HEADERS });
        if (ctx.form.get("step") === "waiting") {
          const [bots, names] = await Promise.all([botsWaiting(env), namesWaiting(env)]);
          const waiting = whoWaits(bots, names.waiting);
          return Response.json({ waiting: waiting || NONE_WAITS, none: !waiting }, { headers: JSON_HEADERS });
        }
        if (ctx.form.get("step") === "names") {
          const { asked = 0, labelled = 0, left = 0, error = "" } = await lookUpNames(env).catch(() => ({ error: "The names could not be looked up just now. Try again in a moment." }));
          return Response.json({ asked, labelled, left, error }, { headers: JSON_HEADERS });
        }
        if (ctx.form.get("step")) {
          const result = await lookUp(env, { without: String(ctx.form.get("without") || "").split(",") }).catch(() => ({ error: "The records could not be read just now. Try again in a moment." }));
          const { looked = 0, waiting = 0, left = 0, failed = [], down = [], asking = [], error = "" } = result;
          return Response.json({ looked, waiting, left, failed, down, asking, error }, { headers: JSON_HEADERS });
        }
        const on = switchesOf(await readDoc(env, KEYS.outside));
        const [{ looked, failed, error = "" }, named] = [askingOf(env, on).length ? await lookUp(env) : { looked: 0, failed: [] }, on.names && env.LABYRINTH_CLAUDE_KEY ? await lookUpNames(env) : {}];
        const lists = await compareLists(env);
        failure = error || lists.error || named.error || (failed.length ? `Not everything was answered: ${failed.join(", ")}. Try again later.` : "");
        done = looked || lists.compared || named.asked ? "looked" : "none";
      } else failure = "There is no such setting.";
    } catch {
      failure = "The saved settings could not be read just now, so nothing was changed. Try again in a moment.";
    }
    if (!failure) return new Response(null, { status: 303, headers: { location: `${here}?show=${show}&done=${done}`, ...JSON_HEADERS } });
  }

  // Only what the section shows is read.
  const on = (sections, read, none = null) => (sections.includes(show) ? read() : none);
  const [optionsDoc, switches, alertsDoc, feedDoc, sharesDoc, asked, active, bots, names, spend, people, changes, signins, called, health, accounts] = await Promise.all([
    readDoc(env, KEYS.settings),
    on(["lookups", "claude", "sharing", "about"], () => readDoc(env, KEYS.outside)),
    on(["alerts"], () => readDoc(env, KEYS.alerts)),
    on(["alerts"], () => readDoc(env, KEYS.feed)),
    on(["sharing"], () => readDoc(env, KEYS.shares)),
    on(["lookups"], () => askedToday(env), 0),
    on(["about"], () => activity(env)),
    on(["lookups"], () => botsWaiting(env).catch(() => 0), 0),
    on(["lookups"], () => namesWaiting(env).catch(() => ({ waiting: 0 })), { waiting: 0 }),
    on(["claude"], () => (env.LABYRINTH_CLAUDE_KEY && env.LABYRINTH_KV ? readSpend(env).catch(() => null) : null)),
    on(["users"], () => (closedFor(env) ? null : readPeople(env).catch(() => null))),
    on(["changes"], () => readChanges(env).catch(() => null)),
    on(["signin", "signins"], () => readSignIns(env, show === "signin" ? ctx.session.email : "").catch(() => null)),
    on(["changes", "signins"], () => readNames(env).catch(() => new Map())),
    on(["health"], async () => {
      const [health, room] = await Promise.all([healthNow(env).catch(() => null), hasRoom(env) ? askRoom(env, "state") : null]);
      return health && { ...health, room };
    }),
    on(["accounts"], async () => {
      const all = await readAccounts(env).catch(() => null);
      if (!all) return all;
      const [{ readLearned }, { publicHalf, readVaults }] = await Promise.all([import("./learned.js"), import("./account-payloads.js")]);
      const [learned, vaults] = all.length ? await Promise.all([readLearned(env), readVaults(env, { lines: true }).catch(() => new Map())]) : [new Map(), new Map()];
      // A way to each vault, also when nothing on the Payloads page needs one.
      const [{ doorTo, newestOf }, { windowOf }] = await Promise.all([import("./payloads.js"), import("./vault-link.js")]);
      const newest = await newestOf(env);
      const places = [...(windowOf(env) ? [{ account: 0, name: "" }] : []), ...all.filter((a) => !a.gone && (vaults.get(a.id) || {}).address).map((a) => ({ account: a.id, name: a.name }))];
      const doors = places.filter((p) => newest.has(p.account)).map((p) => doorTo({ ...p, id: newest.get(p.account) }, { here: `${ctx.base}/payloads`, token: ctx.token, quiet: true })).join(" ");
      return { all, learned, vaults, half: publicHalf(env), doors };
    }),
  ]);
  const state = active && setupState(env, { email: ctx.session.name || ctx.session.email, host: ctx.url.host, active, switches });
  const view = { show, typed: failure && show === "accounts" ? ctx.form : null, where: ctx.url.host + ctx.base, accounts, ask: Number(ctx.url.searchParams.get("ask")) || 0, email: ctx.session.email, spend, limits: limitsOf(optionsDoc, env), mine: { on: !env.LABYRINTH_MINE || env.LABYRINTH_MINE.on, count: mineCount(env, { email: ctx.session.email, all }) }, options: { ...normalizeOptions(optionsDoc), ...(ctx.session.theme ? { theme: ctx.session.theme } : {}), ...(ctx.session.font ? { font: ctx.session.font } : {}) }, role, people, changes, signins, called, health, name: ctx.session.name, on: switchesOf(switches, env), alerts: normalizeAlerts(alertsDoc), read: Number(feedDoc && feedDoc.at) || 0, asked, state, bots, names, shares: normalizeShares(sharesDoc), sharing: sharingOn(switches, normalizeShares(sharesDoc)), origin: ctx.url.origin };
  const body = heading({ ...ctx.session, font: view.options.font, theme: view.options.theme, ...(view.show === "health" ? { wrong: 0 } : {}) }, ctx.base, "settings") + flashOf(failure, ctx.url.searchParams.get("done")) + drawSettings(env, view, { here, token: ctx.token, pages: ctx.pages, newer: ctx.session.newer });
  const nonce = freshNonce();
  return htmlResponse(page("Labyrinth: settings", body, { app: ctx.base, css: REPORT_CSS + SETTINGS_CSS, script: (["changes", "signins", "health"].includes(show) ? REPORT_JS : TIME_JS) + LOOK_JS + COPY_JS + COLUMNS_JS, nonce }), failure ? 400 : 200, [secure(nonce, true)]);
}

// Colors and font are each person's own where there is a database to keep them in.
async function setLook(env, email, what, value) {
  if (!env.LABYRINTH_DB) return setOption(env, what, value);
  if (!Object.hasOwn(what === "font" ? FONTS : THEMES, value || "")) return what === "font" ? "There is no such typeface." : "There are no such colours.";
  await setOwn(env, email, what, value);
  return "";
}

// The part of the button that asks nobody: who came is compared with the lists
// that are downloaded. The page has each list fetched by a request of its own
// first, as reading one is about as much work as a single request may be.
async function fetchList(env, what) {
  const on = switchesOf(await readDoc(env, KEYS.outside), env);
  if (!["ipsum", "drop", "tor"].includes(what) || !on[what]) return true;
  if (what !== "ipsum") return Boolean(await oneList(env, what));
  const { onIpsum, fetchIpsum } = await import("./ipsum.js");
  if ((await onIpsum(env, "")) !== null) return true;
  return fetchIpsum(env).then(() => true, (err) => (console.log("labyrinth", "the list of ipsum could not be fetched:", String(err && err.message)), false));
}
const LIST_NAMES = { ipsum: "IPsum", drop: "Spamhaus", tor: "Tor" };
// { names, compared, found, missing, error }: names were compared, missing not.
async function compareLists(env) {
  const on = switchesOf(await readDoc(env, KEYS.outside), env);
  const all = Object.keys(LIST_NAMES).filter((what) => on[what]);
  try {
    const { onIpsum } = await import("./ipsum.js");
    const gone = on.ipsum && (await onIpsum(env, "")) === null && !(await fetchList(env, "ipsum")) ? ["ipsum"] : [];
    const { compared = 0, found = 0, missing = [] } = (await compare(env)) || {};
    gone.push(...missing);
    return { names: all.filter((what) => !gone.includes(what)).map((what) => LIST_NAMES[what]), compared, found, missing: gone.map((what) => LIST_NAMES[what]), error: "" };
  } catch (err) {
    console.log("labyrinth", "lists not compared:", String(err && err.message));
    return { names: [], compared: 0, found: 0, missing: [], error: "The bots could not be compared with the lists just now. That is tried again within the hour." };
  }
}

// How many bots and names still wait, in words, or "" for none.
const NONE_WAITS = "Nothing is waiting.";
const whoWaits = (bots, names) => {
  const said = [bots ? `${fmt(bots)} ${bots === 1 ? "bot" : "bots"}` : "", names ? `${fmt(names)} ${names === 1 ? "name" : "names"}` : ""].filter(Boolean).join(" and ");
  return said && `${said} waiting.`;
};

// "Signed in", or "New device and country".
const signedIn = (s) => (s.fresh.length ? `New ${s.fresh.map((f) => FRESH[f]).join(" and ")}` : "Signed in");
const signInWords = (s) => esc([s.browser, s.ip, countryName(s.country)].filter(Boolean).join(", "));
// Under the username, so that two people are never mixed up.
const mail = (p) => (p.name ? `${esc(p.email)}. ` : "");
const seen = ({ seen: at }) => (at ? `Signed in last ${when(Math.floor(at / 1000))}.` : "Never signed in.");

// A card with a word at the right of its title: On, All done.
export const titled = (title, said, inner, cls = "", tone = "good") => `<section class="card${cls ? ` ${cls}` : ""}"><h2 class="split">${title}${said ? `<span class="${tone}">${said}</span>` : ""}</h2>${inner}</section>`;

function ago(at, now = Math.floor(Date.now() / 1000)) {
  const minutes = Math.max(0, Math.round((now - at) / 60));
  if (minutes < 2) return "just now";
  if (minutes < 90) return `${minutes} minutes ago`;
  return minutes < 2880 ? `${Math.round(minutes / 60)} hours ago` : `${Math.round(minutes / 1440)} days ago`;
}

export function drawSettings(env, { show = SECTIONS[0], email = "", mine = { on: true, count: 1 }, options, on, alerts, read, asked, state, bots = 0, names = { waiting: 0 }, spend = null, limits = limitsOf(null, env), shares = [], sharing = false, origin = "", role = "owner", people = null, changes = [], signins = [], called = null, health = null, accounts = [], ask = 0, typed = null, where = "", name = "" }, { here, token, pages, newer = "" }) {
  const hidden = (fields) => Object.entries({ token, ...fields }).map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join("");
  // Two buttons, of which one is pressed.
  const pick = (fields, name, choices, now, label) =>
    `<form method="post" action="${here}" class="seg pick" role="group" aria-label="${label}">${hidden(fields)}` +
    choices.map(([value, text]) => `<button name="${name}" value="${value}" aria-pressed="${value === now}">${text}</button>`).join("") +
    `</form>`;
  const onOff = (fields, is, label) => pick(fields, "on", [["1", "On"], ["0", "Off"]], is ? "1" : "0", label);

  const { server, topic } = options.ntfy;
  const tokenSet = Boolean(String(env.LABYRINTH_NTFY_TOKEN || "").trim());
  const keyed = hasKey(env);
  const canRead = Boolean(feedKey(env));
  // Asks all of them that are on.
  const claude = Boolean(env.LABYRINTH_CLAUDE_KEY);
  const kinds = [...(askingOf(env, on).length ? ["bots"] : []), ...(on.tor || on.drop || on.ipsum ? ["lists"] : []), ...(on.names && claude ? ["names"] : [])];
  const waiting = whoWaits(bots, names.waiting);
  const look = kinds.length ? `<form method="post" action="${here}" class="looker" data-look="${kinds.join(" ")}" data-lists="${["ipsum", "drop", "tor"].filter((what) => on[what]).join(" ")}" data-asks="${esc(askingOf(env, on).map((what) => OUTSIDE[what].name).join(" and "))}">${hidden({ do: "look" })}<span class="result" role="status"></span><button type="submit">Look up those waiting</button></form>` : "";
  const address = `<form method="post" action="${here}" class="where">${hidden({ do: "server" })}<label>Server <input name="server" value="${esc(server)}" placeholder="https://ntfy.example.com" maxlength="200" required></label><label>Topic <input name="topic" value="${esc(topic)}" placeholder="labyrinth-alerts" maxlength="64" required></label><button type="submit">Save</button></form>`;
  // One thing per row: its name, a line about it, and at the right what can be
  // done with it. more goes under the row.
  const row = (name, about, does, more = "") => `<div class="raw"><div class="what"><b>${name}</b><span>${about}</span></div><div class="does">${does}</div>${more ? `<div class="under">${more}</div>` : ""}</div>`;
  const failed = alerts.failed && options.ntfy.on;
  // The three that LABYRINTH_LISTS_OFF switches off as well.
  const list = (name, what, about) => row(name, env.LABYRINTH_LISTS_OFF ? `${about} Off through <code>LABYRINTH_LISTS_OFF</code>.` : about, env.LABYRINTH_LISTS_OFF ? "" : onOff({ do: "outside", what }, on[what], name));

  // The username, with the address behind it for whoever points at it.
  const whoCell = (address) => (called && called.has(address) ? { ...cell(called.get(address)), title: esc(address) } : cell(address));
  // What Claude looks up, what that cost, and how much it may cost.
  const key = "Needs your own key, in the secret <code>LABYRINTH_CLAUDE_KEY</code>.";
  const asks = (name, what, about) => row(name, claude ? about : `${about} ${key}`, claude ? onOff({ do: "outside", what }, on[what], name) : out(workerPage(env), "Open the Worker's settings"));
  const spent = spend && totalsOf(spend);
  const each = spend && Object.keys(PAID).map((kind) => `${PAID[kind].name}: ${spend.kinds[kind].n ? `${fmt(spend.kinds[kind].n)} so far, about ${dollars(spend.kinds[kind].usd / spend.kinds[kind].n)} each` : "none so far"}.${PAID[kind].own ? ` This month ${dollars(spend.kinds[kind].month)} of ${dollars(limits[kind])}.` : ""}`).join("<br>");
  const amount = (name, label) => `<label>${label} <input name="${name}" value="${limits[name].toFixed(2)}" inputmode="decimal" maxlength="8" required></label>`;
  const claudeCard = () => card(
    "Claude",
    asks("Unknown names", "names", "When a bot goes by a name Labyrinth does not know, Claude looks up what it is, within the hour.") +
      asks("Unknown attacks", "unknown", "When nothing here explains an attack, Claude looks up what it does and what it is aimed at, within the hour. It gets a copy without passwords, prompts or addresses.") +
      asks("Unknown paths", "paths", "When a path on the Learning page is left to you, Claude looks up what it belongs to, within the hour. It gets the path and what the same bots asked for around it, without addresses or the names of your sites. If it is highly certain that only scanners ask for it, the path is trapped, and you can undo that on Learning.") +
      asks("New versions for the maze", "texts", `Once a day, Claude Fable may write one new line for one place of your fake company. A program and Claude Opus check it, and nobody reads it before bots get it. Only numbers and earlier lines are sent. Off takes all of its lines out within ten minutes.${on.texts ? ` <a href="${pages.trials}">See the lines</a>.` : ""}`) +
      asks("The weekly note", "note", `On Mondays, Claude sums up in words what the experiments showed. Only numbers are sent.${on.note ? ` <a href="${pages.trials}">Read it on the Experiments page</a>.` : ""}`) +
      (claude
        ? row("Spent", spent ? `This month ${dollars(spent.month)} of ${dollars(limits.month)}. Today ${dollars(spent.day)} of ${dollars(limits.day)}.${spent.month >= limits.month || spent.day >= limits.day ? ` <span class="wait">The limit is reached.</span>` : ""} An estimate, from what each answer used.` : "It could not be read just now.", "", each ? `<p class="note">${each}</p>` : "") +
          row("Limits", "In dollars. At either one Claude stops, until the next day or month. Days start at midnight UTC.", "", `<form method="post" action="${here}" class="where">${hidden({ do: "claude" })}${amount("month", "All of Claude, a month")}${amount("day", "All of Claude, a day")}${amount("texts", "New versions, a month")}${amount("note", "Weekly note, a month")}<button type="submit">Save</button></form><p class="note">New versions and the weekly note have a limit of their own. Both also count toward the first two limits, of which they leave ${dollars(SPEND.keep.month)} a month and ${dollars(SPEND.keep.day)} a day to the lookups. Until they had their turn, the lookups leave enough of the day to them. A new version is only begun while ${dollars(PAID.texts.worst)} is left, and a note while ${dollars(PAID.note.worst)} is, as that is the most one can cost.</p>`) +
          row("Model", `<code>${esc(String(env.LABYRINTH_CLAUDE_MODEL || DEFAULT_MODEL))}</code> looks things up. <code>${MODELS.writer}</code> writes the lines and the note, and <code>${MODELS.checker}</code> checks each line.`, "")
        : "")
  );

  const drawn = {
    appearance: () => card(
      "Appearance",
      row("Colors", "System follows your computer or phone: Dark, or Paper while it is set to light.", pick({ do: "theme" }, "theme", Object.entries(THEMES), options.theme, "Colors")) +
        row("Font", "Following the colors means Monospace in Dark, and Inter in Paper and Gray.", pick({ do: "font" }, "font", Object.entries(FONTS), options.font, "Font"))
    ),
    tables: () => card(
      "Tables",
      row("Columns", "Which columns you hid and how wide you made them. This browser keeps that, so your phone can differ from your computer.", `<span class="result" role="status"></span><button type="button" class="btn" data-columns>Show all again</button>`)
    ),
    signin: () => card(
      "Sign-in",
      row("Signed in as", `${name ? `${esc(name)}, ${esc(email)}` : esc(email)}. ${ROLES[role][0]}: ${ROLES[role][1].charAt(0).toLowerCase()}${ROLES[role][1].slice(1)}`, `<a class="btn" href="${pages.logout}">Sign out</a>`) +
        (mayBe(role, "owner") ? row(
          "Your own visits",
          mine.on
            ? `Visits from the ${mine.count === 1 ? "address" : `${mine.count} addresses`} you signed in from are not counted as bots, for 30 days after your last visit.`
            : "Your own hits are counted like a bot's, as leaving them out is switched off.",
          mine.on && mine.count > 1 ? `<form method="post" action="${here}">${hidden({ do: "others" })}<button type="submit" title="Keeps only the address you are on now">Keep only this address</button></form>` : ""
        ) : "") +
        // Only what the last ones were: a list to sort is the owner's.
        (!env.LABYRINTH_DB ? "" : !signins ? row("Your last sign-ins", "They could not be read just now. Try again in a moment.", "") : signins.length ? `<h2 class="own">Your last sign-ins</h2><p class="lead">One you do not know? Sign out, change your password at your login, and tell an owner.</p>` + signins.map((s) => row(when(s.at), signInWords(s), s.refused ? `<span class="wait">${REFUSED[s.refused] || "Refused"}</span>` : "")).join("") : row("Your last sign-ins", "None yet. They are written down from your next sign-in on.", ""))
    ),
    health: () => drawHealth(env, health, { row, titled, phone: options.ntfy.on, alerts: `${here}?show=alerts`, press: (act, label) => `<form method="post" action="${here}">${hidden({ do: act })}<button type="submit">${label}</button></form>`, onOff }),
    signins: () => card(
      "Sign-in history",
      !env.LABYRINTH_DB
        ? `<p>Nothing is written down: no <code>LABYRINTH_DB</code> database is bound.</p>`
        : !signins
          ? "<p>It could not be read just now. Try again in a moment.</p>"
          : signins.length
            ? `<p class="lead">Who signed in to this dashboard, for ${PEOPLE.days} days. It says so where the device or the country was new. Marked ones got past your login and were refused here: that person is not listed, or came with another login account than before.</p>` +
              table("signins", "sign-ins", [{ name: "When", key: "When (UTC)", x: "t", desc: true, sorted: true }, { name: "Who" }, { name: "Address" }, { name: "Country" }, { name: "Browser" }, { name: "Result" }],
                signins.map((s) => [{ html: when(s.at), sort: s.at }, s.refused ? cell(s.email) : whoCell(s.email), cell(s.ip), cell(countryName(s.country)), cell(s.browser), s.refused ? { html: `<span class="wait">${REFUSED[s.refused] || "Refused"}</span>` } : cell(signedIn(s))]))
            : "<p>None yet. They are written down from the next sign-in on.</p>"
    ),
    users: () => card(
      "Users",
      (closedFor(env) === "list"
        ? row("Users", "Everybody your login lets through is an owner now. To add people with less, first name yourself in the Worker's settings, in <code>LABYRINTH_ALLOWED_EMAILS</code>.", out(workerPage(env), "Open the Worker's settings"))
        : closedFor(env)
          ? row("Users", "There is nowhere to keep them: no <code>LABYRINTH_DB</code> database is bound.", out(workerPage(env), "Open the Worker's settings"))
          : !people
            ? row("Users", "They could not be read just now. Try again in a moment.", "")
            : people.owners.map((p) => row(esc(p.name || p.email), `${mail(p)}Owner, set in the Worker's settings. ${seen(p)}`, "")).join("") +
              people.people.map((p) =>
                row(
                  esc(p.name || p.email),
                  `${mail(p)}${ROLES[p.role][1]} ${seen(p)}`,
                  p.email === email.toLowerCase()
                    ? ROLES[p.role][0]
                    : pick({ do: "role", email: p.email }, "role", Object.entries(ROLES).map(([value, [text]]) => [value, text]), p.role, `Role of ${esc(p.email)}`) +
                        `<form method="post" action="${here}">${hidden({ do: "remove", email: p.email })}<button type="submit" class="quiet" aria-label="Remove ${esc(p.email)}">Remove</button></form>`
                )
              ).join("") +
              row(
                "View as another role",
                "Shows you every page the way a Viewer or an Analyst has it, until you go back.",
                `<form method="post" action="${here}">${hidden({ do: "as" })}${["viewer", "analyst"].map((value) => `<button type="submit" name="role" value="${value}">${ROLES[value][0]}</button>`).join(" ")}</form>`
              ) +
              row(
                "Add somebody",
                `Your login has to let them in too. Nothing is sent to them, so tell them the address. ${PEOPLE.most} at most.`,
                "",
                `<form method="post" action="${here}" class="where">${hidden({ do: "add" })}<label>E-mail <input type="email" name="email" placeholder="maya@example.com" maxlength="120" required></label><label>Role <select name="role">${Object.entries(ROLES).map(([value, [text]]) => `<option value="${value}">${text}</option>`).join("")}</select></label><button type="submit">Add</button></form>`
              )) +
        row("The team's own visits", "Visits from the addresses the owners signed in from are not counted as bots, for 30 days after their last visit.", onOff({ do: "mine" }, mine.on, "The team's own visits"))
    ),
    accounts: () => drawAccounts(accounts && accounts.all, { learned: accounts ? accounts.learned : new Map(), vaults: accounts ? accounts.vaults : new Map(), half: accounts ? accounts.half : "", doors: accounts ? accounts.doors : "", row, hidden, here, card, ago, ask, typed, address: where }),
    changes: () => card(
      "Change log",
      !env.LABYRINTH_DB
        ? `<p>Nothing is written down: no <code>LABYRINTH_DB</code> database is bound.</p>`
        : !changes
          ? "<p>It could not be read just now. Try again in a moment.</p>"
          : changes.length
            ? `<p class="lead">Who changed what, the newest ${PEOPLE.log}. No keys, passwords or IP addresses are in here.</p>` + table("changes", "changes", [{ name: "When", key: "When (UTC)", x: "t", desc: true, sorted: true }, { name: "Who" }, { name: "What" }], changes.map((c) => [{ html: when(c.at), sort: c.at }, whoCell(c.who), cell(c.what)]))
            : "<p>Nothing was changed yet.</p>"
    ),
    about: () => {
      const sites = state.steps.find((s) => s.id === "site").sites || 0;
      return card(
        "About",
        row("Setup", state.left ? `<span class="wait">${state.steps.length - state.left} of ${state.steps.length} steps done.</span>` : `All done, in front of ${sites === 1 ? "1 site" : `${sites} sites`}.`, `<a class="btn" href="${pages.setup}">Open the setup check</a>`) +
        row("Version", `Dashboard ${DASHBOARD_VERSION}, Maze ${TRAP_VERSION}. ${newer ? `<span class="wait">Version ${esc(newer)} is out.</span>` : "Up to date."}`, `${newer ? out(HOW, "How to update") : ""}${out(NEWS, "What is new")}`)
      );
    },
    lookups: () => card(
      "Lookups",
      `<p class="lead">What others know about a bot. Each one is optional.</p>` +
        row("Shodan", "What the bot's machine runs. Free, no key. Not for commercial use.", onOff({ do: "outside", what: "shodan" }, on.shodan, "Shodan")) +
        row(
          "AbuseIPDB",
          keyed ? `Who else reported the bot. Your own key, ${fmt(asked)} of ${OUTSIDE_LIMITS.perDay} lookups used today.` : "Who else reported the bot. Needs your own free key, in the secret <code>ABUSEIPDB_API_KEY</code>. Free for non-commercial use.",
          keyed || on.abuse ? onOff({ do: "outside", what: "abuse" }, on.abuse, "AbuseIPDB") : out(workerPage(env), "Open the Worker's settings")
        ) +
        row("IPsum", "Addresses on 3 or more public block lists. The list is downloaded, so nothing is sent.", onOff({ do: "outside", what: "ipsum" }, on.ipsum, "IPsum")) +
        list("Spamhaus", "drop", "Networks run by criminals, for the Criminal network badge. Downloaded too.") +
        list("Tor", "tor", "Who hides behind Tor, for the Tor exit badge. Downloaded too.") +
        list("CISA", "cisa", "Holes used in real attacks. Trying one adds more to the threat score. Downloaded too.") +
        (look ? row("Look up now", `<b id="waiting"${waiting ? ` class="wait"` : ""}>${waiting || NONE_WAITS}</b> New ones are looked up by themselves. This is for those that were missed.`, look) : "")
    ),
    claude: claudeCard,
    alerts: () => card(
      "Alerts and feeds",
      row(
        "Alerts to your phone",
        (server ? `Through ntfy, to ${esc(topic)} on ${esc(server.replace("https://", ""))}. ${alerts.sent} of ${ALERTS.perDay} sent today.${alerts.last ? ` Last one ${when(alerts.last)}.` : ""}` : "Through ntfy. Fill in your server and a topic below.") + (failed ? ` <span class="warn">The last alert did not go out. ${esc(alerts.failed)}</span>` : ""),
        server ? onOff({ do: "ntfy" }, options.ntfy.on, "Alerts") : "",
        `<details${server ? "" : " open"}><summary>Server, topic and test</summary>${address}<p class="note">Sends when something of Labyrinth stops working, a marked password is used, a new campaign turns up, an attack comes that never came before or a site is flagged as dangerous, and on Mondays how the week was. Never an IP address. ${tokenSet ? "Your access token is set, as a Worker secret." : "If your server wants an access token, put it in the secret <code>LABYRINTH_NTFY_TOKEN</code>."}</p>${server ? `<form method="post" action="${here}">${hidden({ do: "test" })}<button type="submit">Send a test</button></form>` : ""}</details>`
      ) +
        ((env.LABYRINTH_ACCOUNTS || []).some((a) => !a.gone)
          ? row("When another account goes quiet", "One message when an account has not called for half an hour, and one when it is back.", onOff({ do: "tell", what: "quiet" }, Boolean(options.ntfy.quiet), "When another account goes quiet")) +
            row("When a marked password is used in another account", "With the name of the account and its site. Whoever took an account over could make this up, so there are two messages a day about one account at most, and six about all of them.", onOff({ do: "tell", what: "used" }, Boolean(options.ntfy.used), "When a marked password is used in another account"))
          : "") +
        row(
          "Data feed",
          `For Wazuh and other log tools, which pick up new events with a read-only key. ${canRead ? (read ? `Last read ${ago(read)}.` : "Not read yet.") : "It needs that key first: at least 32 random characters, in the secret <code>LABYRINTH_FEED_KEY</code>."}`,
          `${out(`${WIKI}/Feed-and-alerts`, "Steps for Wazuh")}${canRead ? onOff({ do: "feed" }, options.feed.on, "Data feed") : ""}`
        ) +
        row(
          "Block list",
          `For your firewall: addresses trapped at least ${FEED.least} times in ${FEED.days} days, without known bots and Cloudflare's own.`,
          Object.entries(FORMATS).map(([format, name]) => `<a class="btn" href="${pages.feed}?what=block&amp;format=${format}">${name}</a>`).join("")
        )
    ),
    sharing: () => card(
      "Shared links",
      row("Sharing", "Lets you share a bot's page by link, without a login. It shows what AbuseIPDB says too, and their terms ask for permission.", onOff({ do: "outside", what: "share" }, sharing, "Sharing")) +
        (shares.length && !sharing ? `<p class="note">These links show nothing until sharing is on again.</p>` : "") +
        shares.map((l) => row(`<a href="${pages.bot}?ip=${encodeURIComponent(l.bot.ip)}">${esc(l.bot.ip)}</a>`, `Made ${when(l.at)}. Stops ${when(l.until)}.`, `${out(linkOf(origin, pages, l), "Open")}${copyButton(linkOf(origin, pages, l))}<form method="post" action="${here}">${hidden({ do: "unshare", key: l.key })}<button type="submit">Turn off</button></form>`)).join("")
    ),
  };
  const menu = menuFor(role).map(([title, list]) => `<h2>${title}</h2><ul>${list.map(([id, name]) => `<li><a href="${here}?show=${id}"${id === show ? ` aria-current="true"` : ""}>${name}</a></li>`).join("")}</ul>`).join("");
  return `<div class="sections"><nav aria-label="Settings">${menu}</nav><div>${drawn[show]()}</div></div>`;
}

// ---- setup -----------------------------------------------------------------------------

export async function setup(request, env, ctx) {
  const [switches, active] = await Promise.all([readDoc(env, KEYS.outside), activity(env)]);
  const state = setupState(env, { email: ctx.session.name || ctx.session.email, host: ctx.url.host, active, switches });
  const session = { ...ctx.session, setup: state.left, bare: !canQuery(env) };
  // What was just seen goes for the other pages too.
  if (env.LABYRINTH_KV) {
    const numbers = state.steps.find((s) => s.id === "numbers");
    if (numbers.why === "" || numbers.why === "refused") {
      session.refused = numbers.why ? session.refused || Math.floor(Date.now() / 1000) : 0;
      await noteKey(env, { refused: Boolean(numbers.why) }).catch(() => {});
    }
    if (!state.left) await setOption(env, "ready", true).catch(() => {});
  }
  const body = heading(session, ctx.base, "setup") + drawSetup(env, state, { pages: ctx.pages, host: ctx.url.host });
  return htmlResponse(page("Labyrinth: setup", body, { app: ctx.base, css: REPORT_CSS + SETTINGS_CSS }), 200, [secure()]);
}

const code = (name) => `<code>${esc(name)}</code>`;
const steps = (list) => `<ol>${list.map((s) => `<li>${s}</li>`).join("")}</ol>`;

export function drawSetup(env, state, { pages, host }) {
  const again = `<a class="btn" href="${pages.setup}">Check again</a>`;
  const worker = out(workerPage(env), "Open the Worker's settings");
  const by = Object.fromEntries(state.steps.map((s) => [s.id, s]));

  const words = {
    deployed: {
      title: "Deployed",
      done: `Dashboard ${DASHBOARD_VERSION} · Maze ${TRAP_VERSION}`,
      todo: () => `<p>The Worker runs, but something it writes to is not connected.</p>${steps([`In the Worker's settings, under <b>Bindings</b>, add ${by.deployed.missing.map(code).join(" and ")}.`, "Come back and press Check again."])}<div class="acts">${worker}${out(`${WIKI}/Settings`, "What each one is")}${again}</div>`,
    },
    login: {
      title: "Login",
      done: `${by.login.how === "access" ? "Cloudflare login" : "Your login server"} · ${esc(by.login.email)}`,
      more: by.login.open && by.login.how === "server" ? `<p>Everybody your login server lets in can see this. To limit it, list the addresses in ${code("LABYRINTH_ALLOWED_EMAILS")}.</p>` : "",
    },
    numbers: {
      title: "Let the dashboard read its numbers",
      done: "The key works",
      time: "about 2 minutes",
      later: "<p>Labyrinth needs a read-only key from your Cloudflare account to show what it recorded.</p>",
      todo: () =>
        by.numbers.why === "away"
          ? `<p>The key is there, but Cloudflare did not answer just now. Nothing is lost. Try again in a minute.</p><div class="acts">${again}</div>`
          : (by.numbers.why === "refused"
              ? "<p><b>Cloudflare refuses the key.</b> It was deleted, has run out, or lacks the right permission. Bots are still being trapped and recorded. Make a new one:</p>"
              : "<p>Labyrinth is already recording bots. To show them it needs a read-only key from your Cloudflare account. The key is kept by Cloudflare as a secret and is never typed in here.</p>") +
            steps([
              ...(by.numbers.missing.includes("CF_ACCOUNT_ID") || by.numbers.why === "refused" ? [`${by.numbers.why === "refused" ? "Check that" : "Add"} your Cloudflare account ID ${by.numbers.why === "refused" ? "is right in" : "to your Worker as"} the variable ${code("CF_ACCOUNT_ID")}.`] : []),
              ...(by.numbers.missing.includes("LABYRINTH_AE_TOKEN") || by.numbers.why === "refused" ? ["Make a key with <b>Account Analytics, Read</b> and nothing else. The button below fills that in.", `Add it to your Worker as the secret ${code("LABYRINTH_AE_TOKEN")}.`] : []),
              "Come back and press Check again.",
            ]) +
            `<div class="acts">${out(KEY_PAGE, "Open the key page", "btn go")}${worker}${again}</div>`,
    },
    site: {
      title: "Put it in front of a site",
      done: by.site.sites === 1 ? "1 site" : `${by.site.sites} sites`,
      time: "about 5 minutes",
      later: "<p>First tell the Worker its own address, then add one route in Cloudflare, set to fail open. Both get checked for you.</p>",
      todo: () =>
        (by.site.why === "host"
          ? `<p>First the Worker has to know its own address. Without it, it would show this dashboard's door on your site too.</p>${steps([`Add the variable ${code("LABYRINTH_DASHBOARD_HOST")} with the value ${code(host)}.`, "Come back and press Check again."])}<div class="acts">${worker}${again}</div>`
          : `<p>One route puts it in front of a site, and deleting that route takes it away again.</p>${steps(["In Cloudflare, open the site's domain, then <b>Workers Routes</b>, then <b>Add route</b>.", "Route: the site's address followed by <code>/*</code>. Worker: this one.", "Request limit failure mode: <b>Fail open</b>, so the site stays up whatever happens.", "Add the site here, and press <b>Check connection</b>."])}<div class="acts"><a class="btn go" href="${pages.sites}">Open the Sites page</a>${again}</div>`),
    },
  };

  const row = (s, i) => {
    const w = words[s.id];
    if (s.done) return `<li class="step"><span class="tick" role="img" aria-label="Done">✓</span><div><div class="split"><h3>${w.title}</h3><span class="quieter">${w.done}</span></div>${w.more || ""}</div></li>`;
    const next = s.id === state.next;
    const before = state.steps.findIndex((x) => x.id === state.next) + 1;
    return `<li class="step${next ? " next" : ""}"><span class="nr">${i + 1}</span><div><div class="split"><h3>${w.title}</h3><span class="quieter">${next ? `Next${w.time ? ` · ${w.time}` : ""}` : `After step ${before}`}</span></div>${next ? w.todo() : w.later || ""}</div></li>`;
  };
  const count = state.steps.length;
  const did = count - state.left;
  const { extras } = state;
  const about = [[extras.history, "history"], [extras.lures, "lures"], [extras.raw, "the raw copy"], [extras.outside, "outside lookups"]];
  const say = (list, is) => (list.length ? `${list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0]} ${list.length > 1 || list[0] === "lures" || list[0] === "outside lookups" ? "are" : "is"} ${is}` : "");
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const sentences = [say(about.filter(([is]) => is).map(([, n]) => n), "on"), say(about.filter(([is]) => !is).map(([, n]) => n), "off")].filter(Boolean);
  return (
    `<div class="setup">` +
    titled(
      "Setup",
      state.left ? `${did} of ${count} done` : "All done",
      `<div class="progress" role="img" aria-label="${did} of ${count} steps done"><i style="width:${Math.round((did / count) * 100)}%"></i></div><ol class="steps">${state.steps.map(row).join("")}</ol>` +
        `<p class="note">${state.left ? "Nothing here can break your site. Checked just now." : `Everything works. Checked just now.`}</p>${state.left ? "" : `<div class="acts">${again}<a class="btn" href="${pages.settings}">Back to Settings</a></div>`}`,
      "",
      state.left ? "wait" : "good"
    ) +
    card(
      "Working right now",
      `<dl class="facts"><div><dt>The Maze</dt><dd>${by.deployed.done ? `<b class="good">On.</b> ${by.site.sites ? "Trapping on your sites." : "Trapping on its own address."}` : `<b class="wait">Partly.</b> See step 1.`}</dd></div>` +
        `<div><dt>Dashboard</dt><dd>${by.numbers.done ? `<b class="good">On.</b> The numbers can be read.` : `<b class="wait">Waiting.</b> No numbers until step 3.`}</dd></div>` +
        `<div><dt>Your sites</dt><dd>${by.site.sites ? `<b class="good">${by.site.sites}.</b> <a href="${pages.sites}">See the Sites page</a>` : `<b>None yet.</b> That is step 4, and deleting the route undoes it.`}</dd></div></dl>` +
        `<h2 class="extra">Extras, any time</h2><p class="sub">${sentences.map((s) => `${cap(s)}.`).join(" ")} None of them is needed. ${out(`${WIKI}/Settings`, "How to add one", "")}</p>`
    ) +
    `</div>`
  );
}

export const SETTINGS_CSS =
  `h2.own{margin-top:1.75rem}.sections .card+.card{margin-top:1.25rem}.raw .what b .wait{color:var(--warn);font-size:inherit}` +
  `.does{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:.5rem .75rem}.does form,.under form{margin:0}.under{flex-basis:100%}.under .note{margin:.75rem 0}h2+.raw{border-top:0;padding-top:0}.raw:last-child{padding-bottom:0}.setup{display:grid;gap:1.25rem;grid-template-columns:minmax(0,8fr) minmax(0,5fr);align-items:start}` +
  `.split{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:.1rem 1rem}.good{color:var(--green)}.wait{color:var(--warn)}.off{color:var(--dim)}.warn{color:var(--warn)}.quieter{color:var(--dim);font-size:14px}` +
  // The menu of the settings, at the left, and above on a phone.
  `.sections{display:grid;grid-template-columns:16rem minmax(0,62rem);gap:1.25rem 2.5rem;align-items:start}.sections nav h2{margin:.7rem 0;font-size:12.5px;font-weight:600;text-transform:uppercase;letter-spacing:.08em;color:var(--text)}.sections nav ul{list-style:none;margin:0 0 2rem;padding:0;border-left:2px solid var(--line)}.sections nav li{margin:0}` +
  `.sections nav a{display:flex;align-items:center;min-height:44px;margin-left:-2px;padding:0 1rem;border-left:2px solid transparent;color:var(--dim);text-decoration:none}.sections nav a:hover{color:var(--text)}.sections nav a[aria-current]{border-left-color:var(--green);background:var(--panel);color:var(--green)}` +
  `@media (max-width:900px){.sections{grid-template-columns:minmax(0,1fr)}.sections nav{min-width:0}.sections nav ul{display:flex;overflow-x:auto;scrollbar-width:none;margin:0 0 .5rem;border-left:0}.sections nav a{margin:0;white-space:nowrap;padding:0 .8rem;border-left:0;border-bottom:2px solid transparent}.sections nav a[aria-current]{border-bottom-color:var(--green);scroll-initial-target:nearest}.sections nav h2{margin:.4rem 0 0}}` +
  `.setup .card{display:flex;flex-direction:column}.acts{display:flex;flex-wrap:wrap;align-items:center;gap:.6rem .75rem;margin-top:auto}.acts form{margin:0}` +
  `.seg.pick{flex:none}.pick button{border:0;background:none;color:var(--dim)}.pick button:hover{color:var(--text)}.pick button[aria-pressed=true]{background:var(--lit,var(--raised));color:var(--green);font-weight:var(--on,inherit);box-shadow:var(--ring,none)}.pick button[name=on][value="0"][aria-pressed=true]{background:var(--raised);color:var(--off,var(--green));box-shadow:var(--rim,none)}` +
  `.go,form button.go{background:var(--go);border-color:var(--go);color:var(--bg);font-weight:600}.go:hover,form button.go:hover{color:var(--bg)}.looker{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem .75rem;justify-content:flex-end;margin:0}.result:empty{display:none}.result.good{color:var(--link)}.result.bad{color:var(--warn)}` +
  `.facts{margin:0 0 1rem}.facts div{display:grid;grid-template-columns:10.5rem minmax(0,1fr);gap:.1rem 1rem;padding:.2rem 0}.setup .facts div{grid-template-columns:7.5rem minmax(0,1fr)}.facts dt{color:var(--dim)}.facts dd{margin:0;overflow-wrap:anywhere}` +
  `.where{display:flex;flex-wrap:wrap;align-items:end;gap:.6rem .75rem}.where label{display:flex;flex-direction:column;gap:.2rem;color:var(--dim);flex:1 1 14rem;font-size:15px}.where input{color:var(--text);width:100%}` +
  `.flash{border:1px solid var(--mark);border-left-width:3px;border-radius:4px;background:var(--panel);padding:.6rem .9rem;margin:0 0 1.25rem}.flash.bad{border-color:var(--bad)}` +
  `.progress{flex:none;height:8px;border-radius:4px;background:var(--line);overflow:hidden}.progress i{display:block;height:100%;background:var(--green)}.steps{list-style:none;margin:.9rem 0 0;padding:0}.step{display:grid;grid-template-columns:1.6rem minmax(0,1fr);gap:0 .75rem;padding:.8rem .9rem;border-top:1px solid var(--line)}` +
  `.step h3{margin:0;font-size:1em}.step p{margin:.35rem 0 0;color:var(--dim)}.step ol{margin:.6rem 0 1rem;padding-left:1.4rem}.step li{margin:.25rem 0}.tick,.nr{color:var(--green);font-weight:700}.nr{color:var(--dim)}.next{border:1px solid var(--warn);border-left-width:3px;border-radius:4px;background:var(--raised)}.next .nr{color:var(--warn)}.next+.step{border-top:0}.next p b{color:var(--text)}` +
  `.sections td.line{max-width:30rem}.setup .extra{margin-top:1rem}code{overflow-wrap:anywhere}` +
  `@media (max-width:1100px){.setup{grid-template-columns:minmax(0,1fr)}}@media (max-width:640px){.does{justify-content:flex-start}.facts div,.setup .facts div{grid-template-columns:minmax(0,1fr);padding:.35rem 0}.step{padding:.8rem .25rem}.next{padding:.8rem .6rem}}`;

// Runs in the browser. One request can only look up a few addresses, so one
// press sends as many as it takes, and says how far it is. A service that does
// not answer twice in a row is left out of the rest, and named at the end. What
// is shown is numbers, and sentences made by the dashboard itself.
export const LOOK_JS = String.raw`
for (const form of document.querySelectorAll("form[data-look]")) {
  const button = form.querySelector("button");
  const out = form.querySelector(".result");
  const say = (text, cls) => { out.textContent = text; out.className = "result " + (cls || ""); };
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    const kinds = form.dataset.look.split(" ");
    if (kinds.includes("bots")) say("Looking for addresses that are waiting...");
    const strikes = {};
    const without = [];
    let why = [];
    let total = 0;
    let left = 0;
    let stuck = 0;
    let stopped = "";
    try {
      for (let batch = 0; batch < 60 && kinds.includes("bots"); batch++) {
        const fields = new URLSearchParams(new FormData(form));
        fields.set("step", "1");
        fields.set("without", without.join(","));
        const res = await fetch(form.getAttribute("action"), { method: "POST", body: fields, cache: "no-store" });
        if (!res.ok) { stopped = "The dashboard did not answer. Reload the page and press again to go on."; break; }
        const got = await res.json();
        if (got.error) { stopped = got.error; break; }
        total = Math.max(total, got.waiting);
        stuck = got.left < got.waiting ? 0 : stuck + 1;
        left = got.left;
        if (!left) { if (!without.length) why = []; break; }
        if (got.failed.length) why = [...new Set([...why, ...got.failed])];
        for (const what of got.asking) strikes[what] = got.down.includes(what) ? (strikes[what] || 0) + 1 : 0;
        for (const what of got.asking) if (strikes[what] > 1) without.push(what);
        if (!got.looked || stuck > 2 || got.asking.every((what) => without.includes(what))) break;
        say("Looked up " + (total - left) + " of " + total + "...");
      }
    } catch {
      stopped = "The connection was lost. Press again to go on.";
    }
    // Then the lists that are downloaded.
    let lists = null;
    try {
      if (kinds.includes("lists")) {
        say("Comparing with the lists...");
        const fields = new URLSearchParams(new FormData(form));
        // One that does not come is named after the comparing.
        fields.set("step", "list");
        for (const what of form.dataset.lists.split(" ").filter(Boolean)) {
          fields.set("list", what);
          await fetch(form.getAttribute("action"), { method: "POST", body: fields, cache: "no-store" }).catch(() => null);
        }
        fields.set("step", "lists");
        const res = await fetch(form.getAttribute("action"), { method: "POST", body: fields, cache: "no-store" });
        lists = res.ok ? await res.json() : { error: "The bots could not be compared with the lists just now. That is tried again within the hour." };
      }
    } catch {
      lists = { error: "The connection was lost while comparing the lists. Press again to go on." };
    }
    // Then the names. Claude reads the web for each, so this is the slow part.
    let trouble = "";
    let asked = 0;
    try {
      for (let batch = 0; batch < 4 && kinds.includes("names"); batch++) {
        say("Asking Claude about unknown names. This takes a minute or two...");
        const fields = new URLSearchParams(new FormData(form));
        fields.set("step", "names");
        const res = await fetch(form.getAttribute("action"), { method: "POST", body: fields, cache: "no-store" });
        const got = res.ok ? await res.json() : { asked: 0, left: 0, error: "The names were not answered. Try again later." };
        asked += got.asked || 0;
        trouble = got.error || "";
        if (got.error || !got.asked || !got.left) break;
      }
    } catch {
      trouble = "The connection was lost while asking about the names. Press again to go on.";
    }
    // How many are left is counted anew, for the line beside the button.
    try {
      const fields = new URLSearchParams(new FormData(form));
      fields.set("step", "waiting");
      const res = await fetch(form.getAttribute("action"), { method: "POST", body: fields, cache: "no-store" });
      const now = res.ok ? await res.json() : null;
      const line = document.getElementById("waiting");
      if (now && now.waiting && line) { line.textContent = now.waiting; line.className = now.none ? "" : "wait"; }
    } catch {
      // A reload shows it.
    }
    const bots = (n) => n + (n === 1 ? " bot" : " bots");
    const and = (names) => names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
    const so = (total ? "Looked up " + (left ? (total - left) + " of " : "") + bots(total) + " at " + form.dataset.asks + ". " : "") + (lists && lists.compared && lists.names.length ? "Compared " + bots(lists.compared) + " with " + and(lists.names) + ": " + (lists.found ? lists.found : "no") + " new " + (lists.found === 1 ? "badge" : "badges") + ". " : "") + (asked ? "Claude looked up " + (asked === 1 ? "1 name. " : asked + " names. ") : "");
    if (stopped) say(so + stopped, "bad");
    else if (why.length) say(so + "Some answers are missing: " + why.join(", ") + ". Try again later.", "bad");
    else if (lists && lists.error) say(so + lists.error, "bad");
    else if (lists && lists.missing && lists.missing.length) say(so + (lists.missing.length > 1 ? "The lists of " : "The list of ") + and(lists.missing) + " did not come. That is tried again within the hour.", "bad");
    else if (trouble) say(so + trouble, "bad");
    else if (left) say(so + "Press again for the rest.", "bad");
    else say(so ? so + "The answers are on each bot's page." : "Nothing is waiting: everything has been looked up.", "good");
    button.disabled = false;
  });
}
`;

// Runs in the browser, which is where this is kept (tables.js).
export const COLUMNS_JS = String.raw`
for (const button of document.querySelectorAll("[data-columns]")) {
  const out = button.parentElement.querySelector(".result");
  const say = (text) => { out.textContent = text; button.disabled = true; };
  try {
    if (!Object.keys(JSON.parse(localStorage.getItem("labyrinth-columns")) || {}).length) say("Nothing is hidden or resized.");
  } catch {
    say("Nothing is hidden or resized.");
  }
  button.addEventListener("click", () => {
    try { localStorage.removeItem("labyrinth-columns"); } catch {}
    say("Every column shows again.");
  });
}
`;
