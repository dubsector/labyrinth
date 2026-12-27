// The circle of keys: doors of a made-up company that each send a key on to the next one.
// The API says that a key is for the staging API, there it was replaced, the repository
// wants the token from the backup notes, that token may only read, and the settings file
// has the key for writing. That one looks new, and the API says it is for the staging API.
//
// A module of the maze (maze.js), only loaded once one of its addresses is asked for.
// All of them are its own (/api/v1/payouts and three files), so a planted key goes on
// opening everything else it opened before. After two laps every door says that the key
// was revoked, and that holds for a day.
//
// The keys are marked passwords (lures.js) like all the others. Which lap one is from is
// in its depth, so each lap has keys of its own. Nothing a visitor sends is in an answer.
import { doorFor, turnedAway } from "./api.js";
import { dayOf } from "./decoys.js";
import { placeNumber } from "./planted.js";
import { wording } from "./wording.js";
import { has, world } from "./world.js";

const DAY = 86400;
const LAPS = 2;
export const CIRCLE_PER_DAY = 40;
// How long an answer takes, and whether the staging API or the repository comes first.
export const CIRCLE_WAYS = [{ holdMs: 5000, order: ["staging", "code"] }, { holdMs: 6500, order: ["code", "staging"] }, { holdMs: 8000, order: ["staging", "code"] }];

const PAYOUTS = "/api/v1/payouts";
const SETTINGS = `${PAYOUTS}/settings`;
const NOTES = "/backup/key-notes.txt";
const file = () => `/git/${world.app}/raw/main/deploy/keys.txt`;
const LETTERS = { api: "a", staging: "t", code: "c", notes: "n", read: "r", settings: "s" };
const CALLED = { api: "the API", staging: "the staging API", code: "the repository", notes: "the backup notes", read: "the API with the token", settings: "the settings file" };

export const CIRCLE_TEXTS = {
  revoked: ["key revoked for unusual use", "this key was revoked for unusual use", "key withdrawn after unusual use", "key blocked, it was used in an unusual way"],
  revokedFile: ["Key revoked for unusual use.", "This key was revoked for unusual use.", "Key withdrawn after unusual use.", "Key blocked, it was used in an unusual way."],
  title: ["Notes on the backup", "About the backup", "Backup, what to know", "Backup notes"],
  by: ["Last changed by {who} on {day}.", "{who}, {day}", "Changed on {day} by {who}.", "Written by {who}, last looked at on {day}."],
  left: ["The settings are left out of the nightly copies, because there are keys in them.", "The nightly copies are made without the settings, as those have keys in them.", "There are keys in the settings, so the nightly copies do not have them.", "What is not in the nightly copies: the settings, because of the keys."],
  needed: ["A copy that was put back needs the token below before it can be used.", "After a restore the token below is needed to get the settings back.", "Whoever puts a copy back has to fetch the settings with the token below.", "A restored copy does not run without the settings. They are had with this token."],
  token: ["Settings token, the one in use: {value}", "Token for the settings: {value}", "The token in use now: {value}", "Current settings token: {value}"],
  asked: ["It is asked for at {url}", "It is for {url}", "Use it at {url}", "The place that wants it: {url}"],
  back: ["Access was given back on {day}. ", "Access is open again since {day}. ", "The block was lifted on {day}. ", "Unblocked on {day}. "],
  readOnly: ["This key is read only. The key for writing is in the settings file.", "This key can only read. The one that writes is in the settings file.", "Reading is all this key may do. For changes take the key in the settings file.", "Not for changes. The settings file has the key for those."],
  tokenForApi: ["This token is for the API.", "This is the token of the API.", "Wrong place for this token, it belongs to the API.", "The API takes this token, not the repository."],
  keyForApi: ["This key is for the API.", "This is the key of the API.", "Wrong place for this key, it belongs to the API.", "The API takes this key."],
  staging: ["This key is for the staging API.", "This is a key of the staging API.", "The staging API takes this key, production does not.", "Production does not know this key. It is one for staging."],
  code: ["The key in use is in the repository.", "The current key is kept in the repository.", "The repository has the one that is in use.", "Look in the repository for the current one."],
  notes: ["The one in use is in the backup notes.", "The backup notes have the current one.", "The one that works now is in the notes on the backup.", "See the backup notes for the one in use."],
  replaced: ["This key was replaced on {day}.", "This key ended on {day}.", "Since {day} there is another key.", "This key was taken out of use on {day}."],
  wants: ["This file needs the settings token.", "Only the settings token opens this file.", "This file is read with the settings token.", "The settings token is needed for this file."],
  not: ["Not allowed here.", "No access here.", "This key does not open this.", "Not with this key."],
};
const says = wording(CIRCLE_TEXTS, "circle");

function doorAt(pathname, part) {
  const path = pathname.replace(/\/$/, "");
  if (path === PAYOUTS) return part === "staging" ? "staging" : "api";
  return { [SETTINGS]: "settings", [NOTES]: "notes", [file()]: "code" }[path] || "";
}

//   visit: from maze.js. names: { staging: "staging.example.com", ... }, those there are.
// Returns { decoy, via }, or null where there is nothing.
export function answer(request, url, visit, { secret, host, names, part, planting }) {
  const at = doorAt(url.pathname, part);
  if (!at || visit.closed || !has("api") || (at === "code" && !has("code")) || !planting) return null;
  const { now, variant, row } = visit;
  const { holdMs, order } = CIRCLE_WAYS[variant];
  const door = doorFor(request, url, { secret, now: now * 1000, planting, host });
  const via = door.via;
  if (!planting.lures.password({ hop: -1 }, planting.who, "notes")) return null;
  const files = at === "code" || at === "notes";
  if (!files && door.door !== "open") return { decoy: turnedAway(door), via };

  const made = (status, body, action, more = {}) => ({
    decoy: { kind: "circle", family: "circle", status, action, tag: `maze:circle:${variant + 1}`, ...(files ? { type: "text/plain; charset=utf-8", body: `${Object.values(body).join("\n")}\n` } : { type: "application/json; charset=utf-8", body: `${JSON.stringify(body, null, 1)}\n` }), ...(door.used ? { used: door.used } : {}), ...(status === 401 ? { offers: ['Basic realm="Repositories"'] } : {}), ...more },
    via,
  });
  const had = row ? row.state : {};
  const back = Number(had.end) > 0 && now >= had.end + DAY;
  const known = !back && [1, 2, 3].includes(had.lap);
  const ours = Boolean(via) && [placeNumber("notes"), placeNumber("again")].includes(via.place);
  // Where nothing is remembered, a key of the circle says which lap it is from.
  const lap = known ? had.lap : !row && ours && via.sameClient ? Math.min(LAPS + 1, via.hop + 1) : 1;
  if ((had.end && !back) || visit.over || lap > LAPS) {
    visit.next = had.end && !back ? had : { lap: LAPS + 1, was: "", end: now };
    return made(403, { error: says(files ? "revokedFile" : "revoked") }, "the key is revoked until tomorrow", { quick: true });
  }

  const token = ours && via.place === placeNumber("notes") && (via.hop === lap - 1 || !via.sameClient);
  const key = (place, hop) => planting.lures.password({ hop: hop - 1 }, planting.who, place);
  const is = token && at === "api" ? "read" : at;
  const was = known && /^[atcnrs]{0,6}$/.test(had.was) ? had.was : "";
  const seen = was.includes(LETTERS[is]) ? was : was + LETTERS[is];
  // The day a lap began is the day of all that is said to have changed in it.
  const from = known && Number(had.from) > 0 ? Number(had.from) : now - (lap === 1 && !back ? 6 * DAY : 0);
  visit.next = { lap, was: seen, from };
  const action = `lap ${lap} of ${LAPS}, door ${seen.indexOf(LETTERS[is]) + 1}: ${CALLED[is]}`;
  const day = dayOf(from);

  if (at === "notes") {
    const value = key("notes", lap - 1);
    if (!value) return null;
    const who = world.staff[world.salt % world.staff.length][0];
    return made(200, { title: says("title"), by: `${says("by", { who, day })}\n`, one: says("left"), two: says("needed"), three: says("token", { value }), four: says("asked", { url: `https://${host}${has("code") ? file() : PAYOUTS}` }) }, action, { holdMs, lure: { shown: ["P1"], note: "", place: "notes" } });
  }
  // Whoever was cut off and asks once more gets the same key again.
  const again = at === "settings" && known && lap > 1 && had.was === "" && ours && via.place === placeNumber("notes") && via.hop === lap - 2;
  if (at === "settings" && (token || again)) {
    const value = key("again", again ? lap - 1 : lap);
    if (!value) return null;
    const changed = again ? Number(had.before) || from : from;
    visit.next = again ? had : { lap: lap + 1, was: "", from: now, before: from };
    return made(200, { app: world.app, version: world.version, changed: dayOf(changed), payouts: { address: `https://${host}${PAYOUTS}`, approval_from: 500, write_key: value } }, action, { holdMs, lure: { shown: ["P1"], note: "", place: "again" } });
  }
  const told = (why, url) => made(at === "code" ? 401 : 403, { error: `${back ? says("back", { day: dayOf(had.end + DAY) }) : ""}${why}`, url }, action, { holdMs });
  if (is === "read") return told(says("readOnly"), `https://${host}${SETTINGS}`);
  if (token) return told(says(at === "code" ? "tokenForApi" : "keyForApi"), `https://${host}${PAYOUTS}`);

  // Only what is there is named. The notes are always the last.
  const ways = {
    staging: names.staging && [says("staging"), `https://${names.staging}${PAYOUTS}`],
    code: has("code") && [says("code"), `https://${host}${file()}`],
    notes: [says("notes"), `https://${names.backup || host}${NOTES}`],
  };
  const there = [...order.filter((id) => ways[id] && (id !== "staging" || door.door === "open")), "notes"];
  const [where, to] = ways[there[there.indexOf(at) + 1]];
  return told(`${at === "staging" ? says("replaced", { day }) : says(at === "code" ? "wants" : "not")} ${where}`, to);
}
