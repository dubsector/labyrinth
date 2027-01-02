// @ts-check
// Which attackers were probably an AI, and how sure that is. Two things have to come
// together for an address to count: it attacked, and something about it points to an AI.
// A company's crawler that only reads pages is on the Known bots page, not here.
//   proven  it followed a hint that is only described in a sentence (lures.js), so it
//           understood text, and it worked like a program
//   likely  it works like an AI agent (signs.js), uses a tool made for one, or comes from
//           where a company's AI works
// An attacker that only gives the name of an AI bot is counted apart. Anybody can do that.
import { REACH_SQL } from "./aims.js";
import { esc, grouped } from "./shell.js";
import { AI_NAMES, aiBot } from "./makers.js";

const text = (/** @type {any} */ v) => (v == null ? "" : String(v));
const num = (/** @type {any} */ v) => Number(v) || 0;
const TOOLS = { artex: "uses Artex, an AI pentest tool", openhack: "uses OpenHack, an AI pentest tool", "openhack-like": "looks like OpenHack, an AI pentest tool" };
const NETWORK = /^Probably somebody using (.+)'s AI$/;
const ADDRESS = /^[0-9a-f:.]{3,45}$/;
// How many addresses one question names, which has to stay well below what it may be long.
const MOST = 80;
const LIMIT = 500;
// Came through a note (2 in double7, see lureText in report.js), and not in a browser (8).
// Analytics Engine refuses these numbers as a list.
const HINT = "double6 > 0 AND (double7 = 2 OR double7 = 3 OR double7 = 6 OR double7 = 7)";

const networkOf = (/** @type {any} */ known) => {
  const one = ((known && known.all) || []).find((/** @type {any} */ v) => v.role === "network" && NETWORK.test(v.name));
  return one ? /** @type {RegExpExecArray} */ (NETWORK.exec(one.name))[1] : "";
};

// Everybody who could be one, with what they did. Most of them ask for little, so they are
// asked for by what points to an AI and not looked for among the busiest.
/** @param {{ from: string, signs?: Record<string, any>, verdicts?: Map<string, any> | null }} about */
export function suspectsSql({ from, signs = {}, verdicts = null }) {
  const ips = [...new Set([...Object.keys(signs), ...[...(verdicts || [])].filter(([, known]) => networkOf(known)).map(([ip]) => ip)])].filter((ip) => ADDRESS.test(ip)).slice(0, MOST);
  const who = [
    ...AI_NAMES.map((name) => `blob4 LIKE '%${name}%'`),
    `blob3 IN (${Object.keys(TOOLS).map((tool) => `'${tool}'`).join(", ")})`,
    `(${HINT})`,
    ...(ips.length ? [`index1 IN (${ips.map((ip) => `'${ip}'`).join(", ")})`] : []),
  ];
  return (
    `SELECT index1 AS ip, blob3 AS tool, blob4 AS ua, blob6 AS org, SUM(_sample_interval) AS n, ${REACH_SQL}, ` +
    `max(if(double6 = 20, 1, 0)) AS password, max(if(${HINT}, 1, 0)) AS hint ` +
    `${from} AND (${who.join(" OR ")}) GROUP BY ip, tool, ua, org ORDER BY n DESC LIMIT ${LIMIT}`
  );
}

// rows are the answer to that. Gives { found, named }: found are the addresses that count,
// [{ ip, org, n, proven, why, did }], the surest and then the worst first. named is how many
// attackers only gave the name of an AI bot: { fake, open }.
/** @param {{ rows?: any[], verdicts?: Map<string, any> | null, signs?: Record<string, any> }} from */
export function aiAttackers({ rows = [], verdicts = null, signs = {} }) {
  const by = new Map();
  for (const r of rows) {
    const ip = text(r.ip);
    const had = by.get(ip) || by.set(ip, { ip, org: text(r.org), n: 0, read: false, tried: false, password: false, hint: false, tools: new Set(), bots: new Map() }).get(ip);
    had.n += num(r.n);
    had.read ||= num(r.found) > 0;
    had.tried ||= num(r.tried) > 0;
    had.password ||= num(r.password) > 0;
    had.hint ||= num(r.hint) > 0;
    had.tools.add(text(r.tool));
    const bot = aiBot(text(r.ua));
    if (bot) had.bots.set(bot.name, bot);
  }
  const found = [];
  const named = { fake: 0, open: 0 };
  for (const a of by.values()) {
    if (!a.read && !a.tried && !a.password) continue;
    const sign = Object.hasOwn(signs, a.ip) ? signs[a.ip] : null;
    const all = (verdicts && (verdicts.get(a.ip) || {}).all) || [];
    const why = [];
    if (a.hint) why.push("followed a hint that only a sentence describes");
    for (const [tool, words] of Object.entries(TOOLS)) if (a.tools.has(tool) || (sign && sign.tool === tool)) why.push(words);
    if (sign && sign.tool === "agent-like") {
      why.push(num(sign.prints) ? `looked like ${grouped(sign.prints)} different programs within an hour` : "switched between programs within an hour");
      if (sign.act === "routes") why.push("read the description of the API and asked for what it lists");
    }
    const network = networkOf(verdicts && verdicts.get(a.ip));
    if (network) why.push(`came from ${network}'s own network`);
    // A crawler goes where links lead, and some of those lie in the traps. It takes more
    // than having read one of them.
    const real = [...a.bots.keys()].find((name) => all.some((/** @type {any} */ v) => v.verdict === "real" && v.claim === name));
    if (real && (a.tried || a.password)) why.push(`really is ${real}`);
    if (!why.length) {
      if (a.bots.size && !real) named[all.some((/** @type {any} */ v) => v.verdict === "fake" && a.bots.has(v.claim)) ? "fake" : "open"]++;
      continue;
    }
    const did = [a.password && "used a planted password", a.tried && "tried to break in", a.read && "read fake secrets"].filter(Boolean);
    found.push({ ip: a.ip, org: a.org, n: a.n, proven: a.hint, why, did });
  }
  const worst = (/** @type {any} */ a) => (a.proven ? 8 : 0) + (a.did.includes("used a planted password") ? 4 : 0) + (a.did.includes("tried to break in") ? 2 : 0);
  return { found: found.sort((a, b) => worst(b) - worst(a) || b.n - a.n), named };
}

const SHOWN = 6;
const LINES = [
  ["Proven", "It attacked, and it understood a hint that is only described in a sentence. It worked like a program, so a person doing it by hand is unlikely."],
  ["Likely", "It attacked, and it acts like an AI agent. A person with good tools can look the same."],
];
// cellOf gives an address as a link to its own page.
/** @param {{ found: any[], named: { fake: number, open: number } }} what @param {(ip: string) => string} cellOf */
export function drawAi({ found, named }, cellOf) {
  const lines = LINES.map(([label, about], i) => {
    const those = found.filter((a) => a.proven === !i);
    const list = those.slice(0, SHOWN).map((a) =>
      `<li>${cellOf(a.ip)}${a.org ? ` <span class="org">${esc(a.org)}</span>` : ""}<p>${esc(`${a.did.join(", ")}`.replace(/^./, (c) => c.toUpperCase()))}. ${esc(`${a.why.join(", and ")}`.replace(/^./, (c) => c.toUpperCase()))}. ${grouped(a.n)} ${a.n === 1 ? "request" : "requests"}.</p></li>`);
    return `<div class="ai"><b class="n">${grouped(those.length)}</b><div><b>${label}</b><p>${about}</p>${list.length ? `<ul>${list.join("")}</ul>` : ""}${those.length > SHOWN ? `<p>And ${grouped(those.length - SHOWN)} more.</p>` : ""}</div></div>`;
  });
  const gave = named.fake + named.open;
  const checked = named.open ? (named.fake ? `${grouped(named.fake)} ${named.fake === 1 ? "is" : "are"} proven fakes, and nothing is proven about the rest.` : "Nothing proves that it was true.") : gave === 1 ? "It was a fake." : "All were fakes.";
  return (
    lines.join("") +
    `<p class="note">${gave ? `Not counted: ${grouped(gave)} ${gave === 1 ? "attacker" : "attackers"} only gave the name of an AI bot. ${checked} ` : ""}` +
    "Counted in IPs. An AI that uses ordinary tools looks like any other bot, so there may be more.</p>"
  );
}

export const AI_CSS = `.ai{display:flex;gap:1rem;padding:.7rem 0;border-top:1px solid var(--line)}.ai:first-of-type{border-top:0;padding-top:0}.ai>.n{min-width:2.5rem;text-align:right;font-size:1.25rem;line-height:1.3;font-variant-numeric:tabular-nums}.ai p{margin:.1rem 0 0;color:var(--dim);font-size:14.5px}.ai ul{list-style:none;margin:.5rem 0 0;padding:0}.ai li{padding:.35rem 0;overflow-wrap:anywhere}.ai li p{color:var(--text)}.ai .org{color:var(--dim)}`;
