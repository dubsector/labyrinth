// Telling tools that hide by what they cannot help doing. A tool's name is only
// given for a sign that proves it, or for two that support it on their own; one
// that supports it makes "Looks like". The Bot page always says which it was.
import { clientFor, isScript, shownAs, VAGUE, isCrawler, serviceFor } from "./classify.js";

const text = (v) => (v == null ? "" : String(v));
const num = (v) => Number(v) || 0;

// The names OpenHack's first look at a site makes up, to learn what "not found"
// looks like there: always the same letters and digits of the same length.
const PH4 = /(?:^|\/)ph4-(?:[0-9a-f]{10}(?=$|\/)|[0-9a-f]{8}\/[0-9a-f]{8}(?=$|\/))/i;
export const isPh4 = (path) => PH4.test(text(path));

// Where it then looks for the description of an API, in this order.
export const DESCRIBED = ["/openapi.json", "/swagger.json", "/api-docs", "/v3/api-docs", "/api/openapi.json", "/api/swagger.json", "/api/docs", "/docs/openapi.json", "/swagger/v1/swagger.json", "/.well-known/openapi.json"];
export const ORDER = { least: 6, seconds: 4, within: 1800 };
// asked: [[path, when it was first asked for, in seconds]] of one address. How many of
// the ten came in that order, 0 for too few. Times are whole seconds, so what
// came in the same second says nothing, and enough of them have to differ.
export function inOrder(asked) {
  const first = new Map();
  for (const [path, at] of asked) if (DESCRIBED.includes(path)) first.set(path, Math.min(num(at), first.has(path) ? first.get(path) : Infinity));
  const times = DESCRIBED.filter((path) => first.has(path)).map((path) => first.get(path));
  if (times.length < ORDER.least || new Set(times).size < ORDER.seconds) return 0;
  if (times[times.length - 1] - times[0] > ORDER.within) return 0;
  return times.every((at, i) => !i || at >= times[i - 1]) ? times.length : 0;
}

// Which program sent one request, where that can be told: "" for a disguise that
// says nothing.
//   r { tool, ua, headers }
export function programOf(r) {
  if (/HeadlessChrome/i.test(text(r.ua))) return "headless Chrome";
  if (r.tool === "nuclei-like") return "Nuclei";
  if (r.tool && !text(r.tool).endsWith("-like")) return clientFor(r.tool, r.ua);
  const kind = shownAs("", r.ua);
  if (isScript(kind)) return kind;
  if (kind === "Nuclei-style fake browser") return "Nuclei";
  if (!VAGUE.has(kind) && !kind.startsWith("Says: ")) return kind;
  return kind === "Claims to be a browser" && text(r.headers).includes("sec-fetch-") ? "a real browser" : "";
}

// Whether one address works the way an AI does that is given tools: it changes
// between them, and acts on what it read, all within an hour. An address where
// a person seems to have looked is left alone.
//   rows { t, tool, ua, headers, path, kind, lure, flags, stayed }
// So is one that looks like many different programs in that hour and used a password
// or key it had found here, or went straight for the API it had read about: scripts
// written on the spot each come with a fingerprint of their own.
export const AGENT = { within: 3600, routes: 5, minutes: 10, prints: 4 };
const isDescribed = (r) => /openapi|swagger|api-docs/i.test(text(r.path));
export function agentIn(rows) {
  const list = [...rows].sort((a, b) => num(a.t) - num(b.t));
  if (list.some((r) => isCrawler(r.ua) || serviceFor(r.ua))) return null;
  const looked = list.some((r) => num(r.flags) & 8);
  const acts = [];
  for (const [i, r] of list.entries()) {
    if (num(r.lure) === 20 || num(r.used)) acts.push([num(r.t), "password"]);
    else if (num(r.lure) && num(r.flags) & 2) acts.push([num(r.t), "note"]);
    else if (isDescribed(r) && num(r.stayed)) {
      const next = list.slice(i + 1).filter((s) => s.kind === "rest" && !isDescribed(s) && num(s.t) - num(r.t) <= AGENT.minutes * 60);
      if (new Set(next.map((s) => s.path)).size >= AGENT.routes) acts.push([num(r.t), "routes"]);
    }
  }
  for (const [at, act] of acts) {
    const near = list.filter((r) => Math.abs(num(r.t) - at) <= AGENT.within);
    const programs = new Set(near.map(programOf).filter(Boolean));
    if (!looked && programs.size > 1) return { act, programs: [...programs].slice(0, 4) };
  }
  // An hour from any request on, with what it did in it.
  for (const [at, act] of acts.filter(([, what]) => what !== "note")) {
    const near = list.filter((r) => text(r.sig) && Math.abs(num(r.t) - at) <= AGENT.within);
    let most = 0;
    for (const from of near) {
      const hour = near.filter((r) => num(r.t) >= num(from.t) && num(r.t) - num(from.t) <= AGENT.within);
      if (at >= num(from.t) && at - num(from.t) <= AGENT.within) most = Math.max(most, new Set(hour.map((r) => text(r.sig))).size);
      if (most >= 40) break;
    }
    if (most >= AGENT.prints) return { act, programs: [...new Set(near.map(programOf).filter(Boolean))].slice(0, 4), prints: most };
  }
  return null;
}

// What the signs of each address come to: { ip: { tool, why: [codes], n, act, programs } }.
//   asks { ip, path, first }, wears: the addresses with OpenHack's words in the user agent
export function signsOf({ asks = [], wears = new Set(), agents = new Map() }) {
  const out = {};
  const by = new Map();
  for (const r of asks) {
    const ip = text(r.ip);
    if (isPh4(r.path)) out[ip] = { tool: "openhack", why: ["names"] };
    else (by.get(ip) || by.set(ip, []).get(ip)).push([text(r.path), num(r.first)]);
  }
  for (const [ip, asked] of by) {
    const n = out[ip] ? 0 : inOrder(asked);
    if (n) out[ip] = wears.has(ip) ? { tool: "openhack", why: ["order", "words"], n } : { tool: "openhack-like", why: ["order"], n };
  }
  for (const [ip, found] of agents) if (!out[ip]) out[ip] = { tool: "agent-like", why: ["agent"], ...found };
  return out;
}

const TOOLS = ["openhack", "openhack-like", "agent-like"];
const WHY = ["names", "order", "words", "agent"];
const ACTS = { password: "signed in with a password or key it had found here", note: "followed a lead that was only written in a sentence", routes: "read the description of the API and went straight for what it lists" };
export function cleanSigns(value, isAddress, most) {
  const out = {};
  for (const [ip, s] of Object.entries(value && typeof value === "object" ? value : {}).slice(0, most)) {
    if (!isAddress(ip) || !s || !TOOLS.includes(s.tool)) continue;
    const why = (Array.isArray(s.why) ? s.why : []).filter((w) => WHY.includes(w));
    if (!why.length) continue;
    out[ip] = { tool: s.tool, why, n: Math.min(DESCRIBED.length, num(s.n)) };
    if (Object.hasOwn(ACTS, text(s.act))) Object.assign(out[ip], { act: s.act, programs: (Array.isArray(s.programs) ? s.programs : []).slice(0, 4).map((p) => text(p).slice(0, 60)), ...(num(s.prints) >= AGENT.prints ? { prints: Math.min(999, num(s.prints)) } : {}) });
  }
  return out;
}

// Whether what was found out later says more than what was seen at the time.
const RANK = { "nuclei-like": 1, "agent-like": 2, "openhack-like": 3 };
export const saysMore = (sign, tool) => !tool || (Object.hasOwn(RANK, tool) && (RANK[sign] || 4) > RANK[tool]);

const listed = (words) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}` : words.join(""));
// What a name rests on, as plain text for the Bot page, "" for no such name.
//   who { tool, ua, headers }, as recorded; sign: one of signsOf
export function knownBy(who, sign = null) {
  const said = [];
  const add = (line) => void (said.includes(line) || said.push(line));
  for (const why of sign ? sign.why : []) {
    if (why === "names") add("OpenHack: it asked for made-up addresses of the kind only OpenHack makes");
    if (why === "order") add(`OpenHack: it asked for ${sign.n} of the ten API addresses OpenHack looks for, in the same order`);
    if (why === "words") add("OpenHack: its user agent says security-assessment, as OpenHack's does");
    if (why === "agent" && ACTS[sign.act] && num(sign.prints)) add(`AI pentest agent: within an hour it looked like ${num(sign.prints)} different programs, and it ${ACTS[sign.act]}. A person with a professional testing tool can look the same`);
    else if (why === "agent" && ACTS[sign.act]) add(`AI pentest agent: within an hour it used ${listed(sign.programs.map((p) => (/ (script|program)$/.test(p) ? `a ${p}` : p)))}, and it ${ACTS[sign.act]}`);
  }
  for (const r of who) {
    if (r.tester && r.tool !== r.was) continue;
    const ua = text(r.ua);
    if (r.tool === "artex") {
      const job = /ARTEX-Assessment\/[\d.]+ \(engagement=([\w.-]{1,40})\)/i.exec(ua);
      add(/artex|norma\/0\.4/i.test(ua) ? `Artex: its user agent says so${job ? `, for engagement ${job[1]}` : ""}` : "Artex: it asked for the file .artex_id");
    }
    if (r.tool === "openhack") add(text(r.headers).includes("x-openhack-engagement") ? "OpenHack: it sent the header that OpenHack marks itself with" : /security-assessment/i.test(ua) ? "OpenHack: its user agent says security-assessment, as OpenHack's does" : "OpenHack: it asked for made-up addresses of the kind only OpenHack makes");
    if (r.tool === "openhack-like") add("OpenHack: its user agent says security-assessment, as OpenHack's does");
    if (r.tool === "nuclei-like") add("Nuclei: it sends exactly the headers Nuclei does unless told otherwise");
  }
  return said.length ? `${said.slice(0, 3).join(". ")}.` : "";
}
