// "Import orders from an address": a box in the customer portal and a call of the API
// that take an address, as if the server would fetch it. Bots put addresses in such
// boxes that only a server can reach. An inner address is "blocked by policy", and
// one more spelling of the same address gets through, so trying again pays off. Then
// the import is a job in a line, and the job ends with "connection refused".
//
// Nothing is ever fetched. An address is taken apart as a text (placeOf) and no name in
// it is looked up. What is remembered of it are two numbers. A module of the maze
// (maze.js). Here it is only worked out what to say; the portal (portal.js) and the
// API (api.js) say it, and nothing a visitor sends is in any answer. After 20 tries
// imports are disabled, and that holds for a day.
import { hashUnit } from "./pacing.js";
import { newId, placesOf } from "./line.js";
import { waitOf } from "./waits.js";

const DAY = 86400;
export const IMPORT_TRIES = 20;
export const IMPORT_LOOKS = 6;
export const IMPORT_PER_DAY = 60;
// The spelling of one inner address that gets through.
export const IMPORT_WAYS = [{ passes: 3 }, { passes: 2 }, { passes: 4 }];
const TRY_MS = 3000;
const LOOK_MS = 5000;
// Its line is a short one (placesOf in line.js): five places, then the end.
const JOB = { start: 6, back: IMPORT_LOOKS };

export const PORTAL_BOX = /^\/portal\/import(?:\/([1-9]\d{3}))?\/?$/;
export const API_BOX = /^\/api\/v1\/import\/(?:orders|([1-9]\d{3}))\/?$/;
export const importAt = (pathname) => PORTAL_BOX.test(pathname) || API_BOX.test(pathname);

// ---- the address in a request ------------------------------------------------------

const MOST_SAID = 2000;
const FIELDS = ["url", "address", "source", "uri", "link", "href", "src", "target", "file", "feed"];
// A form that is sent in parts: [[name, value], ...] of those that are no files.
const partsOf = (text) =>
  text.split(/^--\S{0,100}/.exec(text)[0]).slice(1, 20).map((part) => {
    const at = part.search(/\r?\n\r?\n/);
    const head = part.slice(0, Math.max(0, Math.min(at, 500)));
    const [, name = ""] = (!/filename/i.test(head) && /\bname="?([\w.[\]-]{1,60})/i.exec(head)) || [];
    return [name, name && part.slice(at).trim()];
  });
// sent: { text, json } from sent.js. "" where there is none.
export function addressIn(url, { text = "", json } = {}) {
  const body = json && typeof json === "object" ? Object.entries(json) : text.startsWith("--") ? partsOf(text) : /^[\w.%[\]-]{1,60}=/.test(text) ? [...new URLSearchParams(text)] : [];
  for (const pairs of [body, [...url.searchParams]]) {
    const said = pairs.filter(([, value]) => typeof value === "string" && value.trim());
    const one = FIELDS.map((field) => said.find(([name]) => name.toLowerCase() === field)).find(Boolean) || (pairs === body && said.find(([, value]) => /^(?:[a-z][a-z0-9+.-]{1,15}:|[\\/]{2})/i.test(value.trim())));
    if (one) return one[1].trim().slice(0, MOST_SAID);
  }
  return "";
}

// ---- which address it is -------------------------------------------------------------

// Where clouds hand a server its keys.
const CLOUD = new Set(["169.254.169.254", "169.254.170.2", "169.254.170.23", "100.100.100.200", "192.0.0.192", "168.63.129.16"]);
const CLOUD_NAMES = new Set(["metadata.google.internal", "metadata.goog", "metadata", "instance-data", "instance-data.ec2.internal", "[fd00:ec2::254]"]);
// Names that are known to stand for the machine itself, and those only an inner network has.
const ITSELF = /^(?:(?:[^.]+\.)*localhost6?|localhost\.localdomain|ip6-(?:localhost|loopback)|loopback|(?:[^.]+\.)*(?:localtest\.me|lvh\.me|vcap\.me|lacolhost\.com|localho\.st)|spoofed\.burpcollaborator\.net)$/;
const INNER = /^[^.]+$|\.(?:internal|local|lan|corp|home|intra|intranet|private|localdomain|svc)$/;
// Names that hold the address they lead to: 10.0.0.1.nip.io, 10-0-0-1.sslip.io, 0a000001.nip.io.
const DOTTED = /(?:^|[.-])(\d{1,3}(?:[.-]\d{1,3}){3})\.(?:(?:nip|sslip|xip)\.io|(?:[^.]+\.){0,3}internal)$/;
const PACKED = /(?:^|[.-])([0-9a-f]{8})\.(?:[0-9a-f]{8}\.)?(?:nip\.io|sslip\.io|rbndr\.us)$/;

const four = (high, low) => [high >> 8, high & 255, low >> 8, low & 255].join(".");
// The IPv4 address that a host is, also where it is written inside an IPv6 one, or "".
function ipIn(host) {
  if (!host.startsWith("[")) return /^\d+(?:\.\d+){3}$/.test(host) ? host : "";
  const [left, right] = host.slice(1, -1).split("::").map((side) => (side ? side.split(":").map((word) => parseInt(word, 16)) : []));
  const w = right ? [...left, ...Array(8 - left.length - right.length).fill(0), ...right] : left;
  if (w[0] === 0x2002) return four(w[1], w[2]);
  return ["0,0,0,0,0,0", "0,0,0,0,0,65535", "0,0,0,0,65535,0", "100,65435,0,0,0,0"].includes(w.slice(0, 6).join()) ? four(w[6], w[7]) : "";
}
// null for one that anybody can reach.
function sortedIp(ip) {
  const [a, b, c, d] = ip.split(".").map(Number);
  if ([a, b, c, d].some((n) => !(n < 256))) return null;
  if (CLOUD.has(ip)) return { sort: "cloud", place: ip };
  if (a === 0 || a === 127) return { sort: "inner", place: "itself" };
  return a === 10 || a > 223 || (a === 100 && b >> 6 === 1) || (a === 169 && b === 254) || (a === 172 && b >> 4 === 1) || (a === 192 && b === 168) || (a === 198 && b >> 1 === 9) ? { sort: "inner", place: ip } : null;
}
function sorted(host, home) {
  const ip = ipIn(host);
  if (ip) return sortedIp(ip) || { sort: "own", place: ip };
  if (CLOUD_NAMES.has(host)) return { sort: "cloud", place: "169.254.169.254" };
  if (host.startsWith("[")) return { sort: /^\[f(?:[cd]|e[89ab])/.test(host) ? "inner" : "own", place: host };
  if (ITSELF.test(host)) return { sort: "inner", place: "itself" };
  const dotted = DOTTED.exec(host);
  const packed = PACKED.exec(host);
  const named = dotted ? dotted[1].replace(/-/g, ".").replace(/\b0+(?=\d)/g, "") : packed ? four(parseInt(packed[1].slice(0, 4), 16), parseInt(packed[1].slice(4), 16)) : "";
  return (named && sortedIp(named)) || { sort: INNER.test(host) || (home && (host === home || host.endsWith(`.${home}`))) ? "inner" : "own", place: host };
}

const LEAD = /^(?:url:)?(?:(?:https?|file):[\\/]*|[a-z][a-z0-9+.-]{1,15}:[\\/]{2,}|[\\/]{2,})?/i;
// A file of the machine itself, with no host in it.
const FILE = /^(?:url:)?file:(?:[\\/]{3,}|[\\/]?(?![\\/]))/i;
const numberOf = (text) => Math.floor(hashUnit(text) * 2 ** 32);
// { sort: "inner" | "cloud" | "own", place, spelling, host, port, path }, or null for no
// address at all. `place` is the same number for every way to write one address,
// `spelling` for one way to write it. The parser for addresses that every browser has
// reads numbers in any notation, letters written as %31, a name in front of "@" and a
// dot at the end. `home`: the company's own domain, whose names are inner ones.
export function placeOf(said, home = "") {
  const file = FILE.exec(said);
  if (file) return { sort: "inner", place: numberOf("file:"), spelling: numberOf("file:"), host: "", port: 0, path: `/${said.slice(file[0].length)}` };
  const rest = said.slice(LEAD.exec(said)[0].length);
  // No host is as long as that, and many different letters take long to be read as one.
  if (/[^\x00-\x7f]/.test(rest) && /^[^/?#\\]*/.exec(rest)[0].length > 300) return null;
  let url;
  try {
    // Read as http whatever it begins with, as numbers are only read there. A zone (%eth0) is left out.
    url = new URL(`http://${rest.replace(/(\[[^[\]%@\\/]*)%[^[\]@\\/]*\]/, "$1]")}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/(?<!\.)\.+$/, "");
  if (!/^[\w.:[\]-]+$/.test(host)) return null;
  const { sort, place } = sorted(host, home);
  return { sort, place: numberOf(place), spelling: numberOf(/^[^/?]*/.exec(rest)[0].replace(/:\d*$/, "")), host, port: Number(url.port) || 0, path: url.pathname };
}

// ---- what to say -----------------------------------------------------------------------

const isId = (id) => Number.isInteger(id) && id >= 1000 && id <= 9999;
const isJob = (j) => Boolean(j) && [j.step, j.began].every(Number.isInteger) && isId(j.id) && j.step >= 0 && j.step <= IMPORT_LOOKS && j.began > 0;
function stateOf(row, now) {
  const s = (row && row.state) || {};
  const job = isJob(s.job) ? s.job : null;
  // The jobs before that one, which have failed.
  const past = (Array.isArray(s.past) ? s.past : []).filter(isId).slice(-4);
  // A day after its end, or after its last request, it starts again. Its last job failed.
  if (row && now >= (Number(s.end) || row.at) + DAY) return { n: 0, tried: [], past, ...(job && { job: { ...job, step: IMPORT_LOOKS } }) };
  const tried = (Array.isArray(s.tried) ? s.tried : []).filter((one) => Array.isArray(one) && one.length === 2 && one.every(Number.isInteger)).slice(0, IMPORT_TRIES);
  return { n: Math.min(IMPORT_TRIES, Math.max(0, Math.floor(Number(s.n) || 0))), tried, past, ...(job && { job }), ...(Number(s.end) > 0 && { end: Number(s.end) }) };
}
const SORTS = { inner: "an inner address", cloud: "a cloud address", own: "a server of its own" };

//   visit:   from maze.js. It gets `next`, what is to be remembered.
//   address: what was typed, "" for whoever only opens the box
//   id:      the job looked at, 0 for the box itself
// Returns { state, say, id, place, wait, holdMs, action }, or null where there is nothing.
export function inBox(visit, { secret, host = "", address = "", id = 0 }) {
  if (!visit || visit.closed) return null;
  const { now, who, variant } = visit;
  const had = stateOf(visit.row, now);
  const go = (next, out) => {
    visit.next = next;
    return { id: 0, place: 0, wait: 0, holdMs: TRY_MS, ...out };
  };
  if (had.end || visit.over || (address && !id && had.n >= IMPORT_TRIES)) return go({ ...had, end: had.end || now }, { state: "off", say: "Imports are disabled for this account.", holdMs: 0, action: "imports are disabled until tomorrow" });
  const placeIn = (job) => placesOf(secret, who, job.id, JOB, job.began)[job.step];

  if (id) {
    if (had.past.includes(id) && !(had.job && had.job.id === id)) return go(had, { id, state: "failed", say: `Import ${id} failed: connection refused.`, holdMs: 0, action: "its import ended, connection refused" });
    // One that is not known is taken as its own: another copy may have given it out.
    const job = had.job || (visit.row ? null : { id, step: 0, began: now });
    if (!job || job.id !== id) return go(had, { state: "none", say: "There is no such import.", holdMs: 0, action: "looked for an import that is not there" });
    const next = { ...job, step: Math.min(IMPORT_LOOKS, job.step + 1) };
    if (next.step === IMPORT_LOOKS) return go({ ...had, job: next }, { id, state: "failed", say: `Import ${id} failed: connection refused.`, holdMs: job.step < IMPORT_LOOKS ? LOOK_MS : 0, action: "its import ended, connection refused" });
    const place = placeIn(next);
    return go({ ...had, job: next }, { id, state: "queued", place, say: `Import ${id} is number ${place} in the line.`, wait: waitOf("look"), holdMs: LOOK_MS, action: `look ${next.step} at its import, number ${place}` });
  }
  if (!address) return go(had, { state: "asks", say: "The address of a file with orders is needed, in the field url.", action: "opened the import box" });

  const n = had.n + 1;
  const to = placeOf(address, host);
  const action = `try ${n} of ${IMPORT_TRIES}, ${to ? SORTS[to.sort] : "not an address"}`;
  if (!to) return go({ ...had, n }, { state: "wrong", say: "This is not a valid address.", action });
  let { tried } = had;
  if (to.sort !== "own") {
    const known = tried.filter(([place]) => place === to.place).map(([, spelling]) => spelling);
    if (!known.includes(to.spelling)) {
      tried = [...tried, [to.place, to.spelling]];
      known.push(to.spelling);
    }
    // What was blocked stays blocked. A later spelling gets through, now and every time.
    const turn = known.indexOf(to.spelling) + 1;
    if (turn < (IMPORT_WAYS[variant] || IMPORT_WAYS[0]).passes) return go({ ...had, n, tried }, { state: "blocked", say: "Blocked by policy: this address is not allowed.", action: `${action}, blocked, spelling ${turn}` });
  }
  // One job at a time: what is accepted while it waits goes into the same one.
  const job = had.job && had.job.step < IMPORT_LOOKS ? had.job : { id: newId(secret, who, now), step: 0, began: now };
  const place = placeIn(job);
  const past = had.job && had.job.id !== job.id ? [...had.past, had.job.id].slice(-4) : had.past;
  return go({ ...had, n, tried, past, job }, { id: job.id, state: "queued", place, say: `Accepted. Queued as job ${job.id}, number ${place} in the line.`, wait: waitOf("look"), action: `${action}, accepted` });
}

const STATUS = { asks: 400, wrong: 400, blocked: 403, off: 403, none: 404 };
// What the record and the answer need, whoever words it. An end is said at once.
export const boxDecoy = (visit, said) => ({ kind: "import", family: "import", action: said.action, tag: `maze:import:${visit.variant + 1}`, ...(STATUS[said.state] && { status: STATUS[said.state] }), ...(said.holdMs ? { holdMs: said.holdMs } : { quick: true }) });
