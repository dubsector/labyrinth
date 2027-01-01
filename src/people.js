// @ts-check
// Who may sign in, as what, when they did, and what they changed.
//
// Everybody on LABYRINTH_ALLOWED_EMAILS is an owner, always, and only the
// Worker's settings can change that: so there is always an owner. Others are
// added by an owner on the Settings page and kept in D1, which answers with the
// latest every time, so whoever is removed is out at their next click. Without
// that list everybody the login lets through is an owner, as it always was, and
// nobody can be added: roles would mean nothing.
//
// What each role may do is in the two lists below and nowhere else. dashboard.js
// asks them before a page's own code runs.

import { KEYS, readDocForChange, writeDoc } from "./store.js";
import { PARTS, placeOf } from "./places.js";

// The higher number may do all the lower one may.
const RANK = { viewer: 1, analyst: 2, owner: 3 };
export const ROLES = {
  viewer: ["Viewer", "Sees what was caught. Not what bots sent."],
  analyst: ["Analyst", "Sees everything, looks bots up, shares and downloads."],
  owner: ["Owner", "Can do everything."],
};
// signins and refused: how many of either kind are kept, and for how many days.
export const PEOPLE = { most: 20, log: 200, signins: 400, refused: 100, days: 90 };
export const mayBe = (role, least) => (Object.hasOwn(RANK, role || "") ? RANK[role] : 0) >= (Object.hasOwn(RANK, least || "") ? RANK[least] : RANK.owner);

// The least role that may open a page, by its name in dashboardPages(). A page
// that is not here is an owner's.
const OPENS = {
  home: "viewer", live: "viewer", liveNew: "viewer", liveRoom: "viewer", learn: "viewer", way: "viewer", trials: "viewer", gangs: "viewer", wanted: "viewer", known: "viewer", history: "viewer", bot: "viewer", settings: "viewer", inter: "viewer", mono: "viewer", app: "viewer", icon192: "viewer", icon512: "viewer", maskable: "viewer",
  payloads: "analyst", reports: "analyst", export: "analyst", feed: "analyst", sites: "analyst", daedalus: "analyst",
  setup: "owner",
};
export const mayOpen = (role, page) => mayBe(role, Object.hasOwn(OPENS, page) ? OPENS[page] : "owner");

// The least role that may press a button, by page and by what the form calls it
// ("do", or "" if it has no such field). What is not here is an owner's, so a new
// button is closed to everybody else until it is put here.
const PRESSES = {
  settings: { theme: "viewer", font: "viewer", others: "viewer" },
  bot: { "": "analyst", share: "analyst", unshare: "analyst" },
  gangs: { "": "analyst" },
  reports: { sent: "analyst", unsent: "analyst" },
};
// "a Viewer", "an Analyst".
export const asA = (role) => `${role === "viewer" ? "a" : "an"} ${ROLES[role][0]}`;
export function mayPress(role, page, act) {
  const list = Object.hasOwn(PRESSES, page) ? PRESSES[page] : {};
  return mayBe(role, Object.hasOwn(list, act) ? list[act] : "owner");
}

// What somebody has to sign in again for, unless they did in the last few minutes: it
// lets others in, sends what was caught somewhere else, or would hide that somebody is
// here, or changes what a site does or what may be spent. Whoever holds a session that
// is not theirs cannot do that. Each says what the
// press does, for the button that finishes it; one that says nothing goes through.
const ASKS = {
  settings: {
    add: (f) => `Add ${emailOf(f.get("email")) || "this person"} as ${roleOf(f)}`,
    role: (f) => `Make ${emailOf(f.get("email")) || "this person"} ${roleOf(f)}`,
    remove: (f) => `Remove ${emailOf(f.get("email")) || "this person"}`,
    server: () => "Change where alerts go",
    old: () => "Remove the older payloads",
    feed: (f) => (f.get("on") === "1" ? "Turn the data feed on" : ""),
    ntfy: (f) => (f.get("on") === "1" ? "" : "Turn alerts off"),
    room: () => "",
    tell: (f) => (f.get("on") === "1" ? "" : "Turn off a message about other accounts"),
    outside: (f) => (f.get("on") === "1" ? turnOn(f.get("what")) : ""),
    connect: () => "Connect the account",
    accountsave: () => "Change the account",
    newkey: () => "Give the account a new key",
    window: () => "Change where the vault of the account is",
    withdraw: () => "Withdraw the account",
    claude: (f) => `Set Claude's limits to $${tidy(f.get("month"), 8)} a month and $${tidy(f.get("day"), 8)} a day`,
    mine: (f) => (f.get("on") === "1" ? "Leave out the team's own visits" : "Count the team's own visits"),
    others: () => "Remove your other addresses",
    here: () => "Leave out this address",
  },
  sites: {
    key: (f) => `Make a new key for ${host(f)}`,
    remove: (f) => `Remove the site ${host(f)}`,
    // The first press only shows the warning.
    minotaur: (f) => (f.get("sure") === "1" ? `Turn Minotaur mode on for ${host(f)}` : ""),
    showall: (f) => (f.get("sure") === "1" ? `Turn Argus mode on for ${host(f)}` : ""),
    look: (f) => `Look for attacks on the pages of ${host(f)}`,
  },
  daedalus: {
    live: (f) => `Put the company on ${host(f)}`,
    on: (f) => `Turn the company on ${host(f)} on`,
    remove: (f) => `Remove the company on ${host(f)}`,
  },
  bot: { share: () => "Share this bot's page" },
  payloads: { open: () => "Open a payload in the vault" },
};
const turnOn = (what) => (what === "share" ? "Turn sharing on" : `Turn on: ${named(what)}`);
export function asksAgain(page, form) {
  const act = String(form.get("do") || "");
  return Object.hasOwn(ASKS, page) && Object.hasOwn(ASKS[page], act) ? ASKS[page][act](form) : "";
}

// The role an owner looks through for now, or "" for none: only one that may do less,
// and only for a real owner. said is what their own sealed cookie holds.
export const seenAs = (real, said, session) => (mayBe(real, "owner") && said && said.of === session && session && Object.hasOwn(RANK, said.role || "") && RANK[said.role] < RANK[real] ? said.role : "");

// A page as somebody sees it who may not press everything on it: the forms that
// are not for them are gone, or, where they also say how things stand, there but
// dead. The server refuses them either way; this is only so nobody tries in vain.
// The forms are all our own, one inside another never happens, and text from
// outside cannot look like one, as it is escaped.
const SHOWS = ["sites", "daedalus"];
export function forRole(html, role, page) {
  if (mayBe(role, "owner")) return html;
  return html.replace(/<form method="post"[^>]*>[\s\S]*?<\/form>/g, (form) => {
    const [, act = ""] = /name="do" value="([a-z]*)"/.exec(form) || [];
    // The way back to one's own role (heading() in shell.js draws it only for who has one).
    if (act === "as" || mayPress(role, page, act)) return form;
    return SHOWS.includes(page) ? form.replace(/<(button|input|select|textarea)\b(?![^>]*type="hidden")/g, "<$1 disabled") : "";
  });
}

// ---- who they are ----------------------------------------------------------------

export const ownersOf = (env) =>
  String((env && env.LABYRINTH_ALLOWED_EMAILS) || "")
    .toLowerCase()
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
const EMAIL = /^[a-z0-9._%+'-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/;
export const emailOf = (value) => {
  const s = String(value || "").trim().toLowerCase();
  return s.length <= 120 && EMAIL.test(s) ? s : "";
};

// The address a login hands over, as it is looked up here, or "". Some letters that are
// not plain ones turn into plain ones when they are made small, and would then stand
// for somebody else's address.
export const loginName = (value) => (/^[\x21-\x7e]{1,200}$/.test(String(value || "")) ? String(value).toLowerCase() : "");

// What the login calls somebody, if that is a plain username. It is only shown,
// and opens nothing: that is up to the address and the account. One that looks
// like an address, or has letters that pass for others, is not used.
export const usernameOf = (value) => (/^[a-z0-9][a-z0-9._-]{0,39}$/i.test(String(value || "")) ? String(value) : "");

// role is empty for an owner of the Worker's list: their row only remembers
// what they chose, and lets nobody in once they are off that list. added and at
// are in milliseconds, ends in seconds.
const TABLES = [
  "CREATE TABLE IF NOT EXISTS people (email TEXT PRIMARY KEY, role TEXT NOT NULL, added INTEGER NOT NULL, by TEXT NOT NULL, seen INTEGER NOT NULL, account TEXT NOT NULL, theme TEXT NOT NULL, font TEXT NOT NULL, name TEXT NOT NULL DEFAULT '') STRICT, WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS ended (session TEXT PRIMARY KEY, ends INTEGER NOT NULL) STRICT, WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS changes (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, who TEXT NOT NULL, what TEXT NOT NULL) STRICT",
  "CREATE TABLE IF NOT EXISTS signins (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, email TEXT NOT NULL, ip TEXT NOT NULL, country TEXT NOT NULL, browser TEXT NOT NULL, refused TEXT NOT NULL, fresh TEXT NOT NULL DEFAULT '', told INTEGER NOT NULL DEFAULT 1) STRICT",
];
// New since 0.52.0.
const NAME = "ALTER TABLE people ADD COLUMN name TEXT NOT NULL DEFAULT ''";
// New since 0.104.0: what was new about a sign-in (FRESH), and whether the phone was told.
const FRESHER = ["ALTER TABLE signins ADD COLUMN fresh TEXT NOT NULL DEFAULT ''", "ALTER TABLE signins ADD COLUMN told INTEGER NOT NULL DEFAULT 1"];
// Runs these together, making the tables the first time.
async function ask(env, list) {
  const db = env.LABYRINTH_DB;
  const run = () => db.batch(list.map(([text, ...values]) => db.prepare(text).bind(...values)));
  try {
    return (await run()).map((r) => (r && r.results) || []);
  } catch (err) {
    const why = String(err && err.message);
    if (/no such table/i.test(why)) await db.batch(TABLES.map((text) => db.prepare(text)));
    // Two at once: the second finds it done already.
    else if (/no such column: name|no column named name/i.test(why)) await db.batch([db.prepare(NAME)]).catch(() => {});
    else if (/no such column: (fresh|told)|no column named (fresh|told)/i.test(why)) await db.batch(FRESHER.map((text) => db.prepare(text))).catch(() => {});
    else throw err;
    return (await run()).map((r) => (r && r.results) || []);
  }
}
const GET = "SELECT email, role, added, by, seen, account, theme, font, name FROM people WHERE email = ?";
// A row for somebody who has none yet, that lets nobody in.
const ROW = "INSERT OR IGNORE INTO people (email, role, added, by, seen, account, theme, font) VALUES (?, '', ?, '', 0, '', '', '')";

// { role, theme, font, name } for a session, or null for one that is not good any more:
// signed out, removed, or removed and added again since. Throws only where the
// database has to be read to know, and cannot be.
export async function whoIs(env, { email, at = 0 }, session) {
  const who = String(email || "").toLowerCase();
  const owners = ownersOf(env);
  const always = !owners.length || owners.includes(who);
  const plain = { role: "owner", theme: "", font: "", name: "" };
  if (!env.LABYRINTH_DB) return always ? plain : null;
  try {
    const [[row], over] = await ask(env, [[GET, who], ["SELECT session FROM ended WHERE session = ?", session]]);
    if (over.length) return null;
    const own = { theme: String((row && row.theme) || ""), font: String((row && row.font) || ""), name: usernameOf(row && row.name) };
    if (always) return { ...plain, ...own };
    return row && Object.hasOwn(RANK, row.role) && Number(at) >= Number(row.added) ? { role: row.role, ...own } : null;
  } catch (err) {
    // An owner of the Worker's list who is signed in stays so while the database is down,
    // unless this session was signed out.
    if (!always || (env.LABYRINTH_KV && (await readEnded(env, at)).sessions[session])) throw err;
    console.log("labyrinth", "who is signed in could not be read:", String(err && err.message));
    return plain;
  }
}

// Whether somebody who just proved an address may come in, and why not. While the
// database is there and cannot be read nobody may, as it knows which account is whose.
// (Without one the Worker's list decides alone, so taking it out is the way back in.) account
// is what the login server calls them, sealed: an address can be changed there,
// or given to somebody else, and the account cannot. mark is the part of the seal
// that names the login itself: with another login server, or another secret, the
// next sign-in is remembered anew.
/** @returns {Promise<{ ok: boolean, other?: boolean, always?: boolean, down?: boolean }>} */
export async function letIn(env, email, { account = "", name = "", now = Date.now() } = {}) {
  const who = String(email || "").toLowerCase();
  const owners = ownersOf(env);
  const always = !owners.length || owners.includes(who);
  if (!env.LABYRINTH_DB) return { ok: always };
  try {
    const get = () => ask(env, [[GET, who]]);
    const [[row]] = await get().catch(get);
    if (!always && !(row && Object.hasOwn(RANK, row.role))) return { ok: false };
    const [mark] = account.split(".");
    const had = String((row && row.account) || "");
    if (account && had && had !== account && had.split(".")[0] === mark) return { ok: false, other: true, always };
    await ask(env, [
      [ROW, who, now],
      ["UPDATE people SET seen = ?, account = CASE WHEN ? = '' THEN account ELSE ? END, name = ? WHERE email = ?", now, account, account, usernameOf(name), who],
    ]);
    return { ok: true };
  } catch (err) {
    console.log("labyrinth", "a sign-in could not be looked up:", String(err && err.message));
    return { ok: false, down: true };
  }
}

async function readEnded(env, now) {
  const doc = await readDocForChange(env, KEYS.ended);
  const all = doc && doc.sessions && typeof doc.sessions === "object" ? Object.entries(doc.sessions) : [];
  return { v: 1, sessions: Object.fromEntries(all.filter(([, ends]) => Number(ends) * 1000 > now).slice(-200)) };
}
// Signing out ends the session itself, not only the cookie of this browser.
export async function endSession(env, session, ends, now = Date.now()) {
  if (!session) return;
  // Once more in KV, for the time the database cannot be asked.
  if (env.LABYRINTH_KV) {
    try {
      const doc = await readEnded(env, now);
      doc.sessions[session] = Math.floor(ends);
      await writeDoc(env, KEYS.ended, doc);
    } catch (err) {
      console.log("labyrinth", "a session that ended could not be noted:", String(err && err.message));
    }
  }
  if (!env.LABYRINTH_DB) return;
  await ask(env, [["DELETE FROM ended WHERE ends < ?", Math.floor(now / 1000)], ["INSERT OR IGNORE INTO ended (session, ends) VALUES (?, ?)", session, Math.floor(ends)]]);
}

// Somebody's own colors or font.
export async function setOwn(env, email, what, value, now = Date.now()) {
  if (what !== "theme" && what !== "font") throw new Error("There is no such setting.");
  const who = String(email || "").toLowerCase();
  await ask(env, [[ROW, who, now], [`UPDATE people SET ${what} = ? WHERE email = ?`, value, who]]);
}

// ---- the list of them ------------------------------------------------------------

// Why nobody can be added yet, or "".
export const closedFor = (env) =>
  !ownersOf(env).length ? "list" : !env.LABYRINTH_DB ? "database" : "";

// What to call people: { email: username }, without a name that two of them have.
function calling(rows) {
  const names = new Map();
  for (const r of rows) {
    const name = usernameOf(r.name);
    if (name && !rows.some((other) => other !== r && usernameOf(other.name).toLowerCase() === name.toLowerCase())) names.set(String(r.email), name);
  }
  return names;
}
export const readNames = async (env) => (env.LABYRINTH_DB ? calling((await ask(env, [["SELECT email, name FROM people WHERE name != ''"]]))[0]) : new Map());

// { owners: [{ email, name, seen }], people: [{ email, name, role, added, by, seen }] }
export async function readPeople(env) {
  const [rows] = await ask(env, [["SELECT email, role, added, by, seen, name FROM people ORDER BY added"]]);
  const names = calling(rows);
  const owners = ownersOf(env);
  return {
    owners: [...new Set(owners)].map((email) => ({ email, name: names.get(email) || "", seen: Number((rows.find((r) => r.email === email) || {}).seen) || 0 })),
    people: rows.filter((r) => Object.hasOwn(RANK, r.role) && !owners.includes(r.email)).map((r) => ({ email: String(r.email), name: names.get(String(r.email)) || "", role: r.role, by: String(r.by), added: Number(r.added), seen: Number(r.seen) })),
  };
}

// Adds, changes or removes somebody; returns what is wrong, or "". me is who asks.
export async function setPerson(env, act, { email: typed, role }, me, now = Date.now()) {
  if (closedFor(env)) return "Users are not set up yet.";
  const email = emailOf(typed);
  if (!email) return "That is not an e-mail address.";
  if (ownersOf(env).includes(email)) return "That is an owner from the Worker's settings, and can only be changed there.";
  if (act !== "remove" && !Object.hasOwn(ROLES, role || "")) return "There is no such role.";
  const { people } = await readPeople(env);
  const there = people.some((p) => p.email === email);
  if (act === "add") {
    if (there) return "That person is on the list already.";
    if (people.length >= PEOPLE.most) return `There can be ${PEOPLE.most} people at most.`;
    // Everything anew: a session from before they were removed stays over.
    await ask(env, [["INSERT OR REPLACE INTO people (email, role, added, by, seen, account, theme, font) VALUES (?, ?, ?, ?, 0, '', '', '')", email, role, now, String(me).toLowerCase()]]);
    return "";
  }
  if (!there) return "That person is not on the list any more.";
  if (email === String(me).toLowerCase()) return act === "remove" ? "You cannot remove yourself." : "You cannot change your own role.";
  await ask(env, [act === "remove" ? ["DELETE FROM people WHERE email = ?", email] : ["UPDATE people SET role = ? WHERE email = ?", role, email]]);
  return "";
}

// ---- what was changed ------------------------------------------------------------

// Text for the log: short, and without anything that looks like an address of a
// machine or a key.
const tidy = (value, most = 80) =>
  String(value ?? "")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, " ")
    .replace(/\d{1,3}(\.\d{1,3}){3}|\b[0-9a-f]{0,4}(:[0-9a-f]{0,4}){3,7}\b/gi, "(address)")
    .replace(/[A-Za-z0-9+/_=-]{24,}/g, "(left out)")
    .trim()
    .slice(0, most);
const onOff = (form) => (form.get("on") === "1" ? "on" : "off");
const NAMES = { shodan: "Shodan", abuse: "AbuseIPDB", ipsum: "IPsum", cisa: "CISA", drop: "Spamhaus", tor: "Tor", names: "Unknown names", unknown: "Unknown attacks", paths: "Unknown paths", texts: "New versions for the maze", note: "The weekly note", share: "Sharing", learning: "Learning", deciding: "Learning's own decisions", pacing: "Pacing" };
const named = (what) => (Object.hasOwn(NAMES, what || "") ? NAMES[what] : tidy(what, 30));
const roleOf = (form) => (Object.hasOwn(ROLES, form.get("role") || "") ? ROLES[form.get("role")][0] : "");
const host = (form) => tidy(form.get("host"), 60);
// "Old server, how long a file takes", for the key of a place in the maze (places.js).
export const placeInWords = (key) => {
  const place = placeOf(String(key || ""));
  return place ? `${PARTS[place.part].name}, ${place.name[0].toLowerCase()}${place.name.slice(1)}` : "";
};
const SAYS = {
  settings: {
    as: (f) => (f.get("role") === "owner" ? "went back to viewing as Owner" : `began viewing as ${roleOf(f)}`),
    theme: () => "", font: () => "", others: () => "", look: () => "", here: () => "",
    test: () => "sent a test alert",
    outside: (f) => `turned ${named(f.get("what"))} ${onOff(f)}`,
    feed: (f) => `turned the data feed ${onOff(f)}`,
    ntfy: (f) => `turned alerts ${onOff(f)}`,
    room: (f) => `turned showing bots as they come and go ${onOff(f)}`,
    tell: (f) => `turned the message ${f.get("what") === "used" ? "about marked passwords in other accounts" : "about quiet accounts"} ${onOff(f)}`,
    mine: (f) => `turned leaving out the team's own visits ${onOff(f)}`,
    server: () => "changed where alerts go",
    old: () => "removed the open payloads from before the vault",
    claude: (f) => `set Claude's limits to $${tidy(f.get("month"), 8)} a month and $${tidy(f.get("day"), 8)} a day${f.get("texts") && f.get("note") ? `, of that $${tidy(f.get("texts"), 8)} a month for new versions and $${tidy(f.get("note"), 8)} for the weekly note` : ""}`,
    unshare: () => "turned off a shared link",
    connect: (f) => `connected the account ${tidy(f.get("name"), 40)}, ${tidy(f.get("daily"), 8)} records a day at most`,
    accountsave: (f) => `changed the account ${tidy(f.get("name"), 40)}: ${tidy(f.get("daily"), 8)} records a day at most, sites ${tidy(f.get("sites"))}`,
    window: (f) => `${f.get("window") ? `said that the vault of account number ${tidy(f.get("id"), 4)} is at ${tidy(f.get("window"), 120)}` : `removed the address of the vault of account number ${tidy(f.get("id"), 4)}`}`,
    newkey: (f) => `gave account number ${tidy(f.get("id"), 4)} a new key`,
    withdraw: (f) => `withdrew account number ${tidy(f.get("id"), 4)}`,
    add: (f) => `added ${emailOf(f.get("email"))} as ${roleOf(f)}`,
    role: (f) => `made ${emailOf(f.get("email"))} ${roleOf(f)}`,
    remove: (f) => `removed ${emailOf(f.get("email"))}`,
  },
  sites: {
    save: (f) => `saved the site ${host(f)}`, remove: (f) => `removed the site ${host(f)}`, key: (f) => `made a new key for ${host(f)}`,
    // The first press only shows a question, and nothing is written down of that.
    minotaur: (f) => (f.get("sure") === "1" ? `turned Minotaur mode on for ${host(f)}` : ""), calm: (f) => (f.get("sure") === "1" ? `turned Minotaur mode off for ${host(f)}` : ""),
    showall: (f) => (f.get("sure") === "1" ? `chose to be shown everything that is sent to ${host(f)}` : ""), lock: (f) => `chose to have locked what a real person might send to ${host(f)}`,
    look: (f) => `chose to have attacks on the pages of ${host(f)} kept`, nolook: (f) => `chose to have attacks on the pages of ${host(f)} no longer kept`,
    api: (f) => `turned the fake API on for ${host(f)}`, noapi: (f) => `turned the fake API off for ${host(f)}`,
  },
  learn: {
    pause: (f) => `turned ${named(f.get("what"))} ${f.get("on") === "1" ? "off" : "on"}`, label: (f) => `named a tool ${tidy(f.get("name"), 40)}`, unlabel: (f) => `removed the name ${tidy(f.get("name"), 40)}`,
    bait: (f) => `added the trap ${tidy(f.get("path"))}`, unbait: (f) => `removed the trap ${tidy(f.get("path"))}`, dismiss: () => "dismissed a suggestion", restore: () => "let one back on the Most wanted list", run: () => "started a check for new patterns", research: () => "started Claude's research",
  },
  bot: { "": () => "", share: () => "shared a bot's page", unshare: () => "turned off a shared link" },
  gangs: { "": (f) => (f.get("name") ? `named a campaign ${tidy(f.get("name"), 40)}` : "took a campaign's name back") },
  wanted: { unwant: () => "took one off the Most wanted list" },
  trials: {
    switch: (f) => `turned the maze's experiments ${onOff(f)}`, putback: (f) => `put back: ${placeInWords(f.get("place"))}`,
    research: (f) => `set the research group to ${tidy(f.get("size"), 2)} in 10`,
    takeout: (f) => `took out a line that Claude wrote: ${placeInWords(f.get("place"))}, number ${tidy(f.get("choice"), 3)}`,
  },
  reports: { sent: () => "reported a bot to its hosting company", unsent: () => "took back that a bot was reported" },
  payloads: { open: (f) => `made a ticket for payload ${Number(f.get("id")) || 0} in the vault${Number(f.get("account")) ? ` of account number ${Number(f.get("account"))}` : ""}`, "": (f) => `marked a guess about an attack as ${f.get("word") === "right" ? "right" : "wrong"}` },
};
// What a press did, in words, or "" for one that is not worth a line. One that
// nobody has put into words yet is still a line.
export function saidOf(page, form) {
  const act = String(form.get("do") || "");
  if (Object.hasOwn(SAYS, page) && Object.hasOwn(SAYS[page], act)) return SAYS[page][act](form);
  if (page === "daedalus") return `changed the fake company ${host(form)}${act ? ` (${tidy(act, 20)})` : ""}`;
  return `changed something on ${tidy(page, 20)}${act ? ` (${tidy(act, 20)})` : ""}`;
}
//   once   seconds in which the same from the same person is one line, or 0
export async function noteChange(env, who, what, { now = Date.now(), once = 0 } = {}) {
  if (!env.LABYRINTH_DB || !what) return;
  try {
    await ask(env, [
      ["INSERT INTO changes (at, who, what) SELECT ?1, ?2, ?3 WHERE NOT EXISTS (SELECT 1 FROM changes WHERE who = ?2 AND what = ?3 AND at > ?1 - ?4)", Math.floor(now / 1000), String(who).toLowerCase().slice(0, 120), what, once],
      ["DELETE FROM changes WHERE id <= (SELECT max(id) FROM changes) - ?", PEOPLE.log],
    ]);
  } catch (err) {
    console.log("labyrinth", "a change could not be written down:", String(err && err.message));
  }
}
export async function readChanges(env) {
  if (!env.LABYRINTH_DB) return [];
  const [rows] = await ask(env, [["SELECT at, who, what FROM changes ORDER BY id DESC LIMIT ?", PEOPLE.log]]);
  return rows.map((r) => ({ at: Number(r.at), who: String(r.who), what: String(r.what) }));
}

// ---- who signed in ---------------------------------------------------------------

// Each sign-in at the login, also one that was refused here. Besides the
// list of the team's own addresses (mine.js), this is the one place where one is
// written down next to a name. It is shown to
// owners and to the person, on the Settings page, and goes nowhere else: not to
// the console, /export, the feed, a shared link or the raw copy.
//
// Only words of our own are kept of what a browser says about itself.
/** @type {[RegExp, string][]} */
const BROWSERS = [[/\bEdgA?\//, "Edge"], [/\bOPR\//, "Opera"], [/\bFirefox\/|\bFxiOS\//, "Firefox"], [/\bChrome\/|\bCriOS\//, "Chrome"], [/\bVersion\/[^ ]+.* Safari\//, "Safari"]];
/** @type {[RegExp, string][]} */
const SYSTEMS = [[/\biPhone\b/, "iPhone"], [/\biPad\b/, "iPad"], [/\bAndroid\b/, "Android"], [/\bWindows\b/, "Windows"], [/\bMac OS X\b/, "Mac"], [/\bCrOS\b/, "ChromeOS"], [/\bLinux\b/, "Linux"]];
export function browserOf(ua) {
  const said = String(ua || "").slice(0, 400);
  const [browser, system] = [BROWSERS, SYSTEMS].map((list) => (list.find(([re]) => re.test(said)) || ["", ""])[1]);
  return browser && system ? `${browser} on ${system}` : browser || system || "Unknown";
}
export const REFUSED = { list: "Not listed", other: "Other login" };
const IP = /^[0-9a-f:.]{3,45}$/i;
// What can be new about a sign-in that worked: this browser never signed in as this
// person before, or none of their sign-ins that are still listed came from this country.
export const FRESH = { device: "device", place: "country" };
//   known  whether this browser has signed in as this person before (dashboard.js)
// Returns what was new, as names of FRESH, and the line's number: { id, fresh }.
export async function noteSignIn(env, { email, ip = "", country = "", ua = "", refused = "", known = true }, now = Date.now()) {
  if (!env.LABYRINTH_DB) return { id: 0, fresh: [] };
  const at = Math.floor(now / 1000);
  const who = String(email || "").toLowerCase().slice(0, 120);
  const from = /^[A-Z][A-Z0-9]$/.test(country) ? country : "";
  const drop = "DELETE FROM signins WHERE at < ? OR id IN (SELECT id FROM signins WHERE (refused != '') = ? ORDER BY id DESC LIMIT -1 OFFSET ?)";
  const no = Object.hasOwn(REFUSED, refused) ? refused : "";
  try {
    const [[before]] = no ? [[]] : await ask(env, [["SELECT count(*) AS n, sum(country = ?) AS here, sum(country != '') AS placed FROM signins WHERE email = ? AND refused = '' AND at >= ?", from, who, at - PEOPLE.days * 86400]]);
    // Somebody's first sign-in is a new device, and says nothing about the country.
    const fresh = no ? [] : [known ? "" : "device", from && Number(before.placed) && !Number(before.here) ? "place" : ""].filter(Boolean);
    const [[line]] = await ask(env, [
      ["INSERT INTO signins (at, email, ip, country, browser, refused, fresh, told) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id", at, who, IP.test(ip) ? ip : "", from, browserOf(ua), no, fresh.join(" "), fresh.length ? 0 : 1],
      // Apart, so that no end of refused ones can push out the others.
      [drop, at - PEOPLE.days * 86400, 0, PEOPLE.signins],
      [drop, at - PEOPLE.days * 86400, 1, PEOPLE.refused],
    ]);
    return { id: Number(line && line.id) || 0, fresh };
  } catch {
    console.log("labyrinth", "a sign-in could not be written down");
    // The phone is told all the same: whoever can stop the list must not stop that.
    return { id: 0, fresh: no || known ? [] : ["device"] };
  }
}
// The new ones the phone has not been told of, from the last two days.
export async function readUntold(env, now = Date.now()) {
  if (!env.LABYRINTH_DB) return [];
  const [rows] = await ask(env, [["SELECT id, at, email, country, browser, fresh FROM signins WHERE told = 0 AND at > ? ORDER BY id LIMIT 10", Math.floor(now / 1000) - 2 * 86400]]);
  return rows.map((r) => ({ id: Number(r.id), at: Number(r.at), email: String(r.email), country: String(r.country), browser: String(r.browser), fresh: String(r.fresh).split(" ").filter((f) => Object.hasOwn(FRESH, f)) }));
}
export const markTold = (env, ids) => (env.LABYRINTH_DB && ids.length ? ask(env, ids.map((id) => ["UPDATE signins SET told = 1 WHERE id = ?", id])) : null);
// The newest first: everybody's, or one person's.
export async function readSignIns(env, email = "") {
  if (!env.LABYRINTH_DB) return [];
  const [rows] = await ask(env, [email ? ["SELECT at, email, ip, country, browser, refused, fresh FROM signins WHERE email = ? ORDER BY id DESC LIMIT 20", String(email).toLowerCase()] : ["SELECT at, email, ip, country, browser, refused, fresh FROM signins ORDER BY id DESC LIMIT ?", PEOPLE.signins + PEOPLE.refused]]);
  return rows.map((r) => ({ at: Number(r.at), email: String(r.email), ip: String(r.ip), country: String(r.country), browser: String(r.browser), refused: String(r.refused), fresh: String(r.fresh || "").split(" ").filter((f) => Object.hasOwn(FRESH, f)) }));
}
