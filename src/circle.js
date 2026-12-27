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
    return made(403, { error: files ? "Key revoked for unusual use." : "key revoked for unusual use" }, "the key is revoked until tomorrow", { quick: true });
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
    return made(200, { title: "Notes on the backup", by: `Last changed by ${who} on ${day}.\n`, one: "The settings are left out of the nightly copies, because there are keys in them.", two: "A copy that was put back needs the token below before it can be used.", three: `Settings token, the one in use: ${value}`, four: `It is asked for at https://${host}${has("code") ? file() : PAYOUTS}` }, action, { holdMs, lure: { shown: ["P1"], note: "", place: "notes" } });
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
  const told = (why, url) => made(at === "code" ? 401 : 403, { error: `${back ? `Access was given back on ${dayOf(had.end + DAY)}. ` : ""}${why}`, url }, action, { holdMs });
  if (is === "read") return told("This key is read only. The key for writing is in the settings file.", `https://${host}${SETTINGS}`);
  if (token) return told(at === "code" ? "This token is for the API." : "This key is for the API.", `https://${host}${PAYOUTS}`);

  // Only what is there is named. The notes are always the last.
  const ways = {
    staging: names.staging && ["This key is for the staging API.", `https://${names.staging}${PAYOUTS}`],
    code: has("code") && ["The key in use is in the repository.", `https://${host}${file()}`],
    notes: ["The one in use is in the backup notes.", `https://${names.backup || host}${NOTES}`],
  };
  const there = [...order.filter((id) => ways[id] && (id !== "staging" || door.door === "open")), "notes"];
  const [where, to] = ways[there[there.indexOf(at) + 1]];
  return told(`${{ staging: `This key was replaced on ${day}.`, code: "This file needs the settings token." }[at] || "Not allowed here."} ${where}`, to);
}
