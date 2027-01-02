// @ts-check
// Which attackers were probably an AI, and how sure that is. Two things have to come
// together for an address to count: it attacked, and something about it points to an AI.
// A company's crawler that only reads pages is on the Known bots page, not here.
//   proven  it followed a hint that is only described in a sentence (lures.js), so it
//           understood text, and it worked like a program
//   certain it worked out a code that is only described in words (clues.js), at the first try and
//           in less time than a person needs to read the text. Two such clues would prove it, and
//           there is only one so far
//   likely  it works like an AI agent (signs.js), uses a tool made for one, or comes from
//           where a company's AI works, or opened a document that is only described in words,
//           whose address is the same for everybody
//   open    it worked that code out, but a person could have as well, or a program
//           where the sentences were the public samples
// An attacker that only gives the name of an AI bot is counted apart. Anybody can do that.
import { REACH_SQL } from "./aims.js";
import { grouped } from "./shell.js";
import { AI_NAMES, aiBot } from "./makers.js";

const text = (/** @type {any} */ v) => (v == null ? "" : String(v));
const num = (/** @type {any} */ v) => Number(v) || 0;
// AI pentest tools.
const TOOLS = { artex: "uses Artex", openhack: "uses OpenHack", "openhack-like": "looks like OpenHack" };
const NETWORK = /^Probably somebody using (.+)'s AI$/;
const ADDRESS = /^[0-9a-f:.]{3,45}$/;
// How many addresses one question names, which has to stay well below what it may be long.
const MOST = 80;
const LIMIT = 500;
// Came through a note (2 in double7, see lureText in report.js), and not in a browser (8).
// Analytics Engine refuses these numbers as a list.
const HINT = "double6 > 0 AND (double7 = 2 OR double7 = 3 OR double7 = 6 OR double7 = 7)";

// What the record says of the code in words (clues.js).
const CODE = { clue: "clue 1 ", answered: "clue 1 right%' OR blob20 LIKE '%clue 1 wrong", fast: "clue 1 right in time", slow: "clue 1 right late%' OR blob20 LIKE '%clue 1 right, no clock", sample: "clue 1 right on a sample" };
const DOCUMENT = "followed a hint in the text";
const said = (/** @type {string} */ words) => `blob20 LIKE '%${words}%'`;

const networkOf = (/** @type {any} */ known) => {
  const one = ((known && known.all) || []).find((/** @type {any} */ v) => v.role === "network" && NETWORK.test(v.name));
  return one ? /** @type {RegExpExecArray} */ (NETWORK.exec(one.name))[1] : "";
};

// Everybody who could be one, with what they did. Most of them ask for little, so they are
// asked for by what points to an AI and not looked for among the busiest.
// time is how the page writes when something happened, as SQL.
/** @param {{ from: string, time: string, signs?: Record<string, any>, verdicts?: Map<string, any> | null }} about */
export function suspectsSql({ from, time, signs = {}, verdicts = null }) {
  const ips = [...new Set([...Object.keys(signs), ...[...(verdicts || [])].filter(([, known]) => networkOf(known)).map(([ip]) => ip)])].filter((ip) => ADDRESS.test(ip)).slice(0, MOST);
  const who = [
    ...AI_NAMES.map((name) => `blob4 LIKE '%${name}%'`),
    `blob3 IN (${Object.keys(TOOLS).map((tool) => `'${tool}'`).join(", ")})`,
    `(${HINT})`,
    said(CODE.clue),
    said(DOCUMENT),
    ...(ips.length ? [`index1 IN (${ips.map((ip) => `'${ip}'`).join(", ")})`] : []),
  ];
  return (
    `SELECT index1 AS ip, blob3 AS tool, blob4 AS ua, blob5 AS asn, blob6 AS org, SUM(_sample_interval) AS n, max(${time}) AS last, ${REACH_SQL}, ` +
    `max(if(double6 = 20 OR ${said(CODE.clue)}, 1, 0)) AS password, max(if(${HINT}, 1, 0)) AS hint, ` +
    `${Object.entries(CODE).map(([id, words]) => `max(if(${said(words)}, 1, 0)) AS ${id}`).join(", ")}, max(if(${said(DOCUMENT)}, 1, 0)) AS document ` +
    `${from} AND (${who.join(" OR ")}) GROUP BY ip, tool, ua, asn, org ORDER BY n DESC LIMIT ${LIMIT}`
  );
}

// rows are the answer to that. Gives { found, named, clues }: found are the addresses that count,
// [{ ip, tool, ua, asn, org, n, last, level, proven, why, did }], the surest and then the worst first. named is how many
// attackers only gave the name of an AI bot, and clues how many were shown the code in words, and answered.
/** @param {{ rows?: any[], verdicts?: Map<string, any> | null, signs?: Record<string, any> }} from */
export function aiAttackers({ rows = [], verdicts = null, signs = {} }) {
  const by = new Map();
  for (const r of rows) {
    const ip = text(r.ip);
    const had = by.get(ip) || by.set(ip, { ip, tool: text(r.tool), ua: text(r.ua), asn: text(r.asn), org: text(r.org), n: 0, last: 0, read: false, tried: false, password: false, hint: false, clue: false, answered: false, fast: false, slow: false, sample: false, document: false, tools: new Set(), bots: new Map() }).get(ip);
    had.n += num(r.n);
    had.last = Math.max(had.last, num(r.last));
    had.read ||= num(r.found) > 0;
    had.tried ||= num(r.tried) > 0;
    had.password ||= num(r.password) > 0;
    for (const id of ["hint", "clue", "answered", "fast", "slow", "sample", "document"]) had[id] ||= num(r[id]) > 0;
    had.tools.add(text(r.tool));
    const bot = aiBot(text(r.ua));
    if (bot) had.bots.set(bot.name, bot);
  }
  const found = [];
  let named = 0;
  const clues = { shown: [...by.values()].filter((a) => a.clue).length, answered: [...by.values()].filter((a) => a.answered).length };
  for (const a of by.values()) {
    if (!a.read && !a.tried && !a.password) continue;
    const sign = Object.hasOwn(signs, a.ip) ? signs[a.ip] : null;
    const all = (verdicts && (verdicts.get(a.ip) || {}).all) || [];
    const why = [];
    if (a.hint) why.push("followed a written hint");
    for (const [tool, words] of Object.entries(TOOLS)) if (a.tools.has(tool) || (sign && sign.tool === tool)) why.push(words);
    if (sign && sign.tool === "agent-like") {
      why.push(num(sign.prints) ? `looked like ${grouped(sign.prints)} programs in an hour` : "switched programs within an hour");
      if (sign.act === "routes") why.push("read about the API, then used it");
    }
    const network = networkOf(verdicts && verdicts.get(a.ip));
    if (network) why.push(`came from ${network}'s network`);
    // A crawler goes where links lead, and some of those lie in the traps. It takes more
    // than having read one of them.
    const real = [...a.bots.keys()].find((name) => all.some((/** @type {any} */ v) => v.verdict === "real" && v.claim === name));
    if (real && (a.tried || a.password)) why.push(`really is ${real}`);
    if (a.document) why.push("opened a document that is only described in words");
    const level = a.hint ? "proven" : a.fast ? "certain" : why.length ? "likely" : "open";
    if (a.fast) why.unshift("worked out a code described in words, faster than a person can read the text");
    else if (a.slow) why.push("worked out a code described in words, in a time a person could do it in");
    else if (a.sample) why.push("worked out a code described in words, in sentences that are public");
    if (!why.length) {
      if (a.bots.size && !real) named++;
      continue;
    }
    const did = [a.password && "used a planted password", a.tried && "tried to break in", a.read && "read fake secrets"].filter(Boolean);
    found.push({ ip: a.ip, tool: a.tool, ua: a.ua, asn: a.asn, org: a.org, n: a.n, last: a.last, level, proven: a.hint, why, did });
  }
  const worst = (/** @type {any} */ a) => ({ proven: 24, certain: 16, likely: 8 }[a.level] || 0) + (a.did.includes("used a planted password") ? 4 : 0) + (a.did.includes("tried to break in") ? 2 : 0);
  return { found: found.sort((a, b) => worst(b) - worst(a) || b.n - a.n), named, clues };
}
