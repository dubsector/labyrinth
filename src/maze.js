// The maze behind a made-up company: modules that keep a bot busy for as long as it
// goes on asking. Each has a switch in the feature list (features.js) and an entry
// in MODULES below, and all of them hold to the same limits:
//
//   - 150 requests a day for one visitor, over all modules together
//   - no new visitors once 60 in 100 of the day's free requests are gone (usage.js)
//   - every way ends in a plain message, and that holds for a day
//   - what is waited for is between 3 and 30 seconds
//
// This file looks up who asks before an answer is made (openMaze), since making
// one never waits for anything. Once a day it learns which variants hold bots
// longest, and switches itself off on a domain that is on a list of dangerous
// sites (maze-day.js).
import { IMPORT_PER_DAY, IMPORT_WAYS, importAt } from "./fetch-box.js";
import { showsKey } from "./api.js";
import { KEYS } from "./store.js";
import { MEMORY, whoIs, visitsOf, noteVisit, noteWord, turnOf, dayOf, forgetVisits } from "./memory.js";
import { pickVariant } from "./variants.js";
import { LINE_WAYS } from "./line.js";
import { OLD_PER_DAY, OLD_WAYS, leftAt } from "./old.js";
import { SHELL_COMMANDS, SHELL_WAYS, shellAt } from "./command-line.js";
import { MAP_PER_DAY, MAP_WAYS, mapAt } from "./portal-map.js";
import { ASK_PER_DAY, ASK_WAYS, askAt } from "./ask.js";
import { VITE_NAMES, VITE_WAYS, viteAt } from "./vite.js";
import { FULL_AT, shareToday } from "./usage.js";

const DAY = 86400;
const FRESH_MS = 5 * 60 * 1000;

// Where a cloud key lies, by what kind of file it is, and where the storage is that it opens
// (cloud.js): any signed request on the name backup., and the one folder without a key.
const KEY_FILE = /^\/(?:(?:root|home\/(?:ubuntu|ec2-user|admin|user|deploy)|app|api|www|web|admin|backend|var\/www(?:\/html)?)\/)?(?:\.?aws\/(credentials|config)|\.(s3cfg)|(?:\.boto|boto\.cfg))(?:\.(?:bak|old|backup|save|orig|txt))?$/;
const STORE = /^\/[a-z]{2,12}-files(?:\/.{0,200})?$/;
export const isSigned = (request) => /^AWS(?:4-[A-Z0-9-]{4,30})? /.test(request.headers.get("authorization") || "") || /[?&](?:X-Amz-Credential|AWSAccessKeyId)=/.test(request.url);
export function cloudAt(pathname, part, request) {
  const file = KEY_FILE.exec(pathname.toLowerCase());
  if (file) return file[1] || file[2] || "boto";
  return part === "backup" && (STORE.test(pathname) || isSigned(request)) ? "store" : "";
}

// By the name of its switch: which addresses it has, how many variants, and how many
// answers a visitor gets in a day where that is less than all of them together.
// `part` is for one that has a name of its own (parts.js), or several, and `load` for one whose code is
// only loaded when it is asked for: it gives { answer }, which trap.js calls. `together` is
// for one that a visitor goes through with more than one program: they count as one.
export const MODULES = {
  line: { at: (pathname) => /^\/(?:portal\/export|api\/v1\/(?:export\/invoices\.csv|queue))(?:\/[1-9]\d{3})?\/?$/.test(pathname), variants: LINE_WAYS.length },
  old: { part: "old", at: leftAt, variants: OLD_WAYS.length, perDay: OLD_PER_DAY },
  shell: { part: "old", at: shellAt, variants: SHELL_WAYS.length, perDay: 2 * SHELL_COMMANDS },
  map: { at: mapAt, variants: MAP_WAYS.length, perDay: MAP_PER_DAY },
  ask: { at: askAt, variants: ASK_WAYS.length, perDay: ASK_PER_DAY },
  // The storage on backup. (cloud.js) has every signed request there, whatever it asks for.
  vite: { part: VITE_NAMES, at: (pathname, part, request) => viteAt(pathname) && !(part === "backup" && request !== null && cloudAt(pathname, part, request)), variants: VITE_WAYS.length, together: true },
  cloud: { at: cloudAt, variants: 3, perDay: 30, together: true, load: () => import("./cloud.js") },
  // What it says of itself here is the same as in circle.js (test/circle.test.mjs).
  circle: { at: (pathname) => /^\/(?:api\/v1\/payouts(?:\/settings)?\/?|git\/[a-z]{2,12}\/raw\/main\/deploy\/keys\.txt|backup\/key-notes\.txt)$/.test(pathname), variants: 3, perDay: 40, together: true, load: () => import("./circle.js") },
  // The lists only for whoever shows a key, right or wrong: all others get the API's own answer.
  renew: { at: (pathname, part, request) => /^\/api\/v1\/(?:orders|invoices|keys\/renew)\/?$/.test(pathname) && (/renew/.test(pathname) || (request !== null && showsKey(request))), variants: 3, perDay: 100, together: true, load: () => import("./renew.js") },
  import: { at: importAt, variants: IMPORT_WAYS.length, perDay: IMPORT_PER_DAY, together: true },
  assist: { at: (pathname) => /^\/portal\/(?:assist|tickets(?:\/[1-9]\d{0,7})?)\/?$/.test(pathname), variants: 3, perDay: 50, together: true, load: () => import("./assist.js") },
};
export const MAZE = Object.keys(MODULES);
const isFor = (own, part) => !own || own === part || (Array.isArray(own) && own.includes(part));
export const moduleAt = (pathname, part = "", request = null) => MAZE.find((id) => isFor(MODULES[id].part, part) && MODULES[id].at(pathname, part, request)) || "";

// ---- what is known for all visitors --------------------------------------------------

// { day, shares: { module: { bot: [share, ...] } }, groups: { address: campaign }, flagged: { host: at } }
export function normalizeMaze(doc) {
  const its = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  const d = its(doc);
  const numbers = (from) => Object.fromEntries(Object.entries(its(from)).filter(([k, v]) => k !== "__proto__" && Number.isInteger(v) && v > 0));
  return { v: 1, day: Number.isInteger(d.day) ? d.day : 0, shares: Object.fromEntries(Object.entries(its(d.shares)).filter(([id]) => MAZE.includes(id)).map(([id, kinds]) => [id, its(kinds)])), groups: numbers(d.groups), flagged: numbers(d.flagged) };
}

let held = { kv: null, at: 0, doc: normalizeMaze(null), usage: null };
export function forgetMaze() {
  held = { kv: null, at: 0, doc: normalizeMaze(null), usage: null };
  forgetVisits();
}
async function known(env) {
  const kv = env.LABYRINTH_KV;
  if (kv && (held.kv !== kv || Date.now() - held.at > FRESH_MS)) {
    try {
      const [doc, usage] = await Promise.all([KEYS.maze, KEYS.usage].map((key) => kv.get(key, { type: "json", cacheTtl: 300 })));
      held = { kv, at: Date.now(), doc: normalizeMaze(doc), usage };
    } catch (err) {
      console.log("labyrinth", "could not read what the maze learned:", String(err && err.message));
      held = { ...held, kv, at: Date.now() };
    }
  }
  return held;
}

// ---- one visitor ---------------------------------------------------------------------

// Who asks a module and what it did before:
//   { part, who, now, variant, row, over, closed, next, save() }
// row is null for one that is new. A module puts what is to be remembered in
// `next`, and save() writes it down. With `same` only the request is counted.
export async function openMaze(env, { part, secret, host, ip, client, bot = "", look = false, now = Date.now() }) {
  const seconds = Math.floor(now / 1000);
  const who = whoIs(secret, host, ip, MODULES[part].together ? {} : client);
  const [{ doc, usage }, rows] = await Promise.all([known(env), visitsOf(env, who)]);
  const row = rows.get(part) || null;
  const today = [...rows.values()].reduce((sum, r) => sum + (r.day === dayOf(seconds) ? r.today : 0), 0);
  const here = [...rows.values()].some((r) => r.at > seconds - DAY);
  const visit = { part, who, now: seconds, row, variant: 0, over: today >= MEMORY.perDay || (row !== null && row.day === dayOf(seconds) && row.today >= (MODULES[part].perDay || Infinity)), closed: !here && shareToday(usage, now) >= FULL_AT, code: null, next: null, save: async () => "nothing to save" };
  if (visit.closed) return visit;
  if (MODULES[part].load) visit.code = await MODULES[part].load();
  const count = MODULES[part].variants;
  const group = doc.groups[ip] || 0;
  visit.variant = row && row.variant < count ? row.variant : pickVariant({ part, count, who, bot, shares: doc.shares, group, turn: group && !look ? await turnOf(env, group, part, seconds) : null });
  // Asking on after the end is not counted, or that would make for the next one.
  const stays = () => visit.next.end > 0 && row !== null && JSON.stringify(row.state) === JSON.stringify(visit.next);
  visit.save = () => (visit.next && !stays() ? noteVisit(env, { who, part, bot, variant: visit.variant, state: visit.same ? null : visit.next, now: seconds, had: row, unseen: rows.unseen === true }).then((said) => (visit.word ? noteWord(env, visit.word, seconds).then(() => said) : said)) : "nothing to save");
  return visit;
}
