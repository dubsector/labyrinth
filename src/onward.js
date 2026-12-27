// Names that send on. A bot that walks a fixed list of names reads nothing, so no
// sentence can lead it anywhere. But most of the programs it is written with follow a
// redirect without being told to. So a few names that bots ask for everywhere do not
// answer in place on a made-up company: they send on to the door of one of its modules.
//
// Which names those are is settled by the installation's secret and the host, two or
// three of them on each, and always the same ones. All others answer as they always
// did. It is one step and no more: a door answers by itself and sends nobody on, and
// one that is switched off, or whose address was not added, is not sent to.
//
// The address says where somebody came from, as a sign-in says where to go afterwards.
// It is a 302 and never a 301: a browser would keep that one after the switch is off.
//
// The maze tries out (places.js) whether a name leads further when it sends on to the
// staff sign-in and not to its own door. Which names send on is the same for everybody.
import { hmac, utf8 } from "./hmac.js";
import { showsPages } from "./parts.js";
import { isAdded } from "./sites-list.js";
import { oneFor } from "./wording.js";
import { has, numbers } from "./world.js";

// Where each leads: the switches it needs, the name in front of the domain, if it has one
// of its own, and what it is called in the record.
const DOORS = {
  signin: { needs: ["signin"], at: "/login", back: true, said: "the staff sign-in" },
  portal: { needs: ["portal"], at: "/portal", back: true, said: "the customer portal" },
  api: { needs: ["api"], at: "/swagger/", said: "the API" },
  line: { needs: ["line", "api"], at: "/api/v1/export/invoices.csv", said: "the waiting line" },
  ask: { needs: ["ask"], at: "/requests", said: "the approvals" },
  backup: { needs: ["backup"], part: "backup", at: "/", said: "the backups" },
  ci: { needs: ["ci"], part: "ci", at: "/builds", said: "the builds" },
  docs: { needs: ["docs"], part: "docs", at: "/", said: "the documents" },
  old: { needs: ["old"], part: "old", at: "/", said: "the old server" },
  status: { needs: ["status"], part: "status", at: "/", said: "the status page" },
};
// None of these is a name that something else here answers to or links to: without this
// they are not found, or a bare listing.
export const NAMES = {
  "/admin": "signin", "/administrator": "signin", "/dashboard": "signin", "/panel": "signin",
  "/account": "portal", "/client": "portal",
  "/api/v2": "api", "/v1": "api",
  "/queue": "line", "/jobs": "line",
  "/export": "ask", "/approvals": "ask",
  "/backups": "backup", "/dump": "backup",
  "/ci": "ci", "/pipelines": "ci",
  "/wiki": "docs", "/doc": "docs",
  "/legacy": "old", "/old-site": "old",
  "/status": "status",
};
// A page of the company itself may have this name.
const OWN_PAGE = "/status";
export const MOST = 3;

const nameIn = (pathname) => pathname.replace(/(?<=.)\/$/, "");
export const isOnward = (pathname) => Object.hasOwn(NAMES, nameIn(pathname));
// What the address calls it. Each company has a word of its own.
const wordFor = (door) => oneFor(`onward ${door.back ? "back" : "from"}`, door.back ? ["next", "return_to", "continue"] : ["from", "ref", "src"]);
const isThere = (door, host) => door.needs.every(has) && (!door.part || isAdded(`${door.part}.${host}`));

// The names that send on at one host, each with its door.
//   host: the domain. part: the name in front of it (sites-list.js)
export function namesAt(secret, host, part) {
  const b = hmac(secret, utf8(`onward|${part}|${host}`));
  const n = numbers(((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0);
  const most = n.between(2, MOST);
  const out = new Map();
  // All of them in this host's own order, so that one more door moves few of the names.
  for (const name of n.some(Object.keys(NAMES), Infinity)) {
    const door = DOORS[NAMES[name]];
    if (out.size >= most) break;
    if (isThere(door, host) && ![...out.values()].includes(door) && !(name === OWN_PAGE && showsPages(part))) out.set(name, door);
  }
  return out;
}

// The answer to one of them, or null for any other address. The mail server has nothing
// but mail (exchange.js), and what it says of all else stays as it is.
//   to: "own" for the door of its own, "signin" for the staff sign-in (places.js)
export function onwardDecoy(pathname, { secret, host, part, to = "own" }) {
  if (!isOnward(pathname) || part === "mail" || !has("onward")) return null;
  const name = nameIn(pathname);
  const its = namesAt(secret, host, part).get(name);
  if (!its) return null;
  const door = to === "signin" ? DOORS.signin : its;
  const location = `${door.part ? `https://${door.part}.${host}` : ""}${door.at}?${wordFor(door)}=${name}`;
  return { kind: "onward", family: "onward", type: "text/plain; charset=utf-8", status: 302, body: "Moved\n", quick: true, action: `sent on from ${name} to ${door.said}`, headers: { location }, ...(its !== DOORS.signin && { trial: { part: "onward", shows: ["door"] } }) };
}

// At a door: the name that somebody was sent on from, or "". Any of them may lead to the sign-in.
export function sentFrom(url, part) {
  if (!url.search || !has("onward")) return "";
  const id = Object.keys(DOORS).find((one) => DOORS[one].at === url.pathname && (!DOORS[one].part || DOORS[one].part === part));
  const name = id ? url.searchParams.get(wordFor(DOORS[id])) : "";
  return name && Object.hasOwn(NAMES, name) && (id === "signin" || NAMES[name] === id) ? name : "";
}
// The words for it in the record, by which way.js counts them.
export const BY_REDIRECT = "by a redirect from /";
export const withFrom = (said, name) => (name ? `${said ? `${said}, ` : ""}${BY_REDIRECT}${name.slice(1)}` : said);
