// A page of the made-up company that leads on names two parts this bot has not
// been to yet. Whoever only ever reads tickets hears of the shared files, and
// whoever took the API apart hears of the code.
//
// Nothing is made for it: every part named here is there already, and ends. A
// bot nothing is known of, and one that says it is a crawler, gets the page as
// it always was. The sentences are the company's own notes, and none of them
// speaks to whoever reads it.
//
// What a bot has been to is kept with its patience (patience.js), as one letter
// for each part, the latest last.
import { HTML } from "./decoys.js";
import { repositoryPath } from "./repository.js";
import { isOff } from "./features.js";
import { has, world } from "./world.js";

// The number is what the record holds, so none is ever used for another part.
export const ROOMS = {
  a: { n: 1, name: "the API", feature: "api", at: () => "/swagger/", say: (at) => `What a customer has ordered is looked up in the API now. It is described at ${at}.` },
  s: { n: 2, name: "the staff sign-in", story: true, feature: "signin", at: () => "/login", say: (at) => `Leave and expenses are entered on the staff pages, after signing in at ${at}.` },
  m: { n: 3, name: "the mail server", mail: true, at: (mail) => `https://${mail.host}/owa/`, say: (at) => `From outside the office, mail is read at ${at}.` },
  f: { n: 4, name: "the staff files", story: true, feature: "signin", at: () => "/files/", say: (at) => `Scans and signed contracts are among the shared files at ${at}.` },
  c: { n: 5, name: "the code", story: true, feature: "code", at: () => `${repositoryPath()}/`, say: (at) => `The settings of each service are kept with its code at ${at}.` },
  d: { n: 6, name: "the documents", feature: "docs", at: () => "/docs/overview.md", say: (at) => `How the services fit together is written down, starting with ${at}.` },
  r: { n: 7, name: "the image registry", story: true, part: "registry", at: () => "/v2/_catalog", say: (at) => `Each release is kept as an image, and the images are listed at ${at}.` },
  h: { n: 8, name: "the settings page", story: true, part: "settings", at: () => "/actuator", say: (at) => `Whether the application is up is shown at ${at}, together with its settings.` },
  b: { n: 9, name: "the backups", story: true, on: "backup", at: (mail, names) => `https://${names.backup}/`, say: (at) => `The nightly copies of the database are listed at ${at}.` },
  g: { n: 10, name: "the builds", story: true, on: "ci", at: (mail, names) => `https://${names.ci}/`, say: (at) => `Which change went out with which build is shown at ${at}.` },
  p: { n: 11, name: "the customer portal", story: true, part: "portal", at: () => "/portal", say: (at) => `What a customer sees of an order is in the portal at ${at}.` },
  j: { n: 13, name: "the portal's script", story: true, part: "map", at: () => "/portal/app.js", say: (at) => `The portal's pages are built into one script now, which is at ${at}.` },
  o: { n: 12, name: "the old server", story: true, on: "old", at: (mail, names) => `https://${names.old}/`, say: (at) => `The server from before the move still answers at ${at}.` },
};
const LETTERS = Object.keys(ROOMS);
export const SEEN = new RegExp(`^[${LETTERS.join("")}]{0,${LETTERS.length}}$`);
// One followed this long after it was named may have been found another way.
export const FOLLOWED_MS = 10 * 60 * 1000;

// The part an answer belongs to, or "" for none of them.
export function roomOf(decoy) {
  const { kind, family } = decoy;
  if (family === "exchange") return "m";
  if (family === "inside") return "f";
  if (family === "signin") return "s";
  if (family === "portal" || family === "assist") return "p";
  if (family === "repo") return "c";
  if (family === "registry") return "r";
  if (family === "backups") return "b";
  if (family === "builds") return "g";
  if (family === "settings") return "h";
  if (family === "old") return "o";
  if (family === "map") return "j";
  if (kind === "rest") return "a";
  return kind === "trail" ? "d" : "";
}

// The two parts to name: those it has not seen, in this site's own order, and
// then those it has not been to for longest.
export function unseen(seen, { story = false, mail = null, names = {}, here = "" } = {}) {
  const there = LETTERS.filter((r) => r !== here && (!ROOMS[r].story || story) && (!ROOMS[r].mail || mail) && (!ROOMS[r].on || names[ROOMS[r].on]) && (!ROOMS[r].part || has(ROOMS[r].part)) && !isOff(ROOMS[r].feature));
  const turn = Math.abs(world.salt || 0) % LETTERS.length;
  const order = [...LETTERS.slice(turn), ...LETTERS.slice(0, turn)];
  const fresh = order.filter((r) => there.includes(r) && !seen.includes(r));
  return [...fresh, ...[...seen].filter((r) => there.includes(r))].slice(0, 2).join("");
}

// Notes one visit in what is kept of a bot: { seen, shown, shownAt }. Returns the
// part, if it was named to it a short while ago.
export function visited(state, room, now) {
  if (!room) return "";
  const led = state.shown.includes(room) && now - state.shownAt < FOLLOWED_MS ? room : "";
  state.seen = state.seen.replace(room, "") + room;
  if (led) state.shown = state.shown.replace(room, "");
  return led;
}

const leadsOn = (decoy) => decoy.leads !== undefined && !decoy.status && !decoy.still && typeof decoy.body === "string" && ((decoy.kind === "company" && !decoy.family && decoy.type === HTML) || (decoy.kind === "trail" && decoy.type.startsWith("text/markdown")));

// The page with two sentences more, or the page itself. `state` is what is known of
// this bot, or null for one that gets everything as it is.
export function pointed(decoy, state, { mail = null, names = {}, now = Date.now() } = {}) {
  if (!state) return { decoy, ways: 0 };
  const room = roomOf(decoy);
  const known = state.seen !== "" || state.t > 0;
  const led = visited(state, room, now);
  const followed = led ? 256 * ROOMS[led].n : 0;
  if (!known || !leadsOn(decoy)) return { decoy, ways: followed };
  const two = unseen(state.seen, { story: Boolean(world.story), mail, names, here: room });
  if (!two) return { decoy, ways: followed };
  Object.assign(state, { shown: two, shownAt: now });
  const html = decoy.type === HTML;
  const lines = [...two].map((r) => {
    const at = ROOMS[r].at(mail, names);
    return ROOMS[r].say(html ? `<a href="${at}">${at}</a>` : `\`${at}\``);
  });
  const body = html ? decoy.body.replace(/(<\/main>\n)?<\/body>/, (end) => `<p>${lines.join(" ")}</p>\n${end}`) : `${decoy.body.trimEnd()}\n\n${lines.join(" ")}\n`;
  return { decoy: { ...decoy, body }, ways: followed + ROOMS[two[0]].n + (two[1] ? 16 * ROOMS[two[1]].n : 0) };
}
