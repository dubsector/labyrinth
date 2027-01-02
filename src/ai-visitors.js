// @ts-check
// How many of the visitors were an AI, and how sure that is. Three kinds are kept apart,
// because one number for all of them would say more than is known:
//   proven  a bot of a company that makes AI, and its address proves it (known.js)
//   likely  it works like an AI agent, or uses a tool made for one (signs.js), or it went
//           where only a sentence led (lures.js)
//   says    it gives the name of such a bot, which anybody can
// One that gives such a name and is not it is counted apart, as a fake.
import { esc, grouped } from "./shell.js";
import { aiBot } from "./makers.js";

const text = (/** @type {any} */ v) => (v == null ? "" : String(v));
const AGENTS = { artex: "Artex", openhack: "OpenHack", "openhack-like": "looks like OpenHack", "agent-like": "looks like an AI pentest agent" };
const NETWORK = /^Probably somebody using /;
const KINDS = ["proven", "likely", "fake", "says"];

// Each address counts once, as what is surest about it.
//   clients   rows { ip, tool, ua }
//   verdicts  what was found out about an address (verdictsOf in known.js), or null
//   signs     { ip: { tool } }, who behaves like a tool (gangs.js)
//   followed  rows { ip, flags }, who came through a lure
// Gives { proven, likely, fake, says }, each a Map of a name to how many addresses.
/** @param {{ clients?: any[], verdicts?: Map<string, any> | null, signs?: Record<string, any>, followed?: any[] }} from */
export function aiVisitors({ clients = [], verdicts = null, signs = {}, followed = [] }) {
  /** @type {Map<string, [number, string]>} */
  const best = new Map();
  const note = (/** @type {string} */ ip, /** @type {string} */ kind, /** @type {string} */ name) => {
    const rank = KINDS.indexOf(kind);
    const had = best.get(ip);
    if (!had || rank < had[0]) best.set(ip, [rank, name]);
  };
  // A program that read a note. One in an ordinary browser is probably a person.
  for (const r of followed) if (Number(r.flags) & 2 && !(Number(r.flags) & 8)) note(text(r.ip), "likely", "followed a written hint");
  for (const r of clients) {
    const ip = text(r.ip);
    const all = (verdicts && (verdicts.get(ip) || {}).all) || [];
    const sign = Object.hasOwn(signs, ip) ? text(signs[ip].tool) : "";
    for (const tool of [text(r.tool), sign]) if (Object.hasOwn(AGENTS, tool)) note(ip, "likely", AGENTS[/** @type {keyof typeof AGENTS} */ (tool)]);
    const network = all.find((/** @type {any} */ v) => v.role === "network" && NETWORK.test(v.name));
    if (network) note(ip, "likely", `from ${network.name.replace(NETWORK, "").replace(/'s AI$/, "")}'s own network`);
    const bot = aiBot(text(r.ua));
    if (!bot) continue;
    const found = all.find((/** @type {any} */ v) => v.claim === bot.name);
    const verdict = found ? found.verdict : "";
    note(ip, verdict === "real" ? "proven" : verdict === "fake" ? "fake" : "says", verdict === "real" ? found.name : verdict === "fake" ? bot.given : bot.name);
  }
  /** @type {Record<string, Map<string, number>>} */
  const out = Object.fromEntries(KINDS.map((kind) => [kind, new Map()]));
  for (const [rank, name] of best.values()) out[KINDS[rank]].set(name, (out[KINDS[rank]].get(name) || 0) + 1);
  return out;
}

const SHOWN = 6;
const LINES = [
  ["proven", "Proven", "A bot of an AI company. Its address proves it."],
  ["likely", "Likely", "Acts like an AI agent. A person with good tools can look the same."],
  ["says", "Only says so", "Gives the name of an AI bot, and nothing proves it."],
  ["fake", "Fakes, not counted", "Gave the name of an AI bot from an address that is not the company's."],
];
/** @param {Record<string, Map<string, number>>} found */
export function drawAi(found, { hiding = false, cut = false } = {}) {
  const line = (/** @type {string[]} */ [kind, label, about]) => {
    const names = [...found[kind]].sort((a, b) => b[1] - a[1]);
    const n = names.reduce((sum, [, one]) => sum + one, 0);
    if (kind === "fake" && !n) return "";
    const who = names.slice(0, SHOWN).map(([name, one]) => `${esc(name)} ${grouped(one)}`).join("; ") + (names.length > SHOWN ? `; and ${names.length - SHOWN} more` : "");
    return `<div class="ai${kind === "fake" ? " off" : ""}"><b class="n">${grouped(n)}</b><div><b>${label}</b><p>${about}</p>${who ? `<p class="who">${who}</p>` : ""}</div></div>`;
  };
  return (
    LINES.map(line).join("") +
    `<p class="note">Counted in IPs, each one once.${hiding ? " Known bots are hidden now, so most of the proven ones are missing here." : ""}${cut ? " The likely ones are looked for among the busiest bots only." : ""} ` +
    "An AI that uses ordinary tools and gives no name can't be told from any other bot, so there may be more. Google and Meta are left out, because the same bots of theirs also work for search and link previews.</p>"
  );
}

export const AI_CSS = `.ai{display:flex;gap:1rem;padding:.7rem 0;border-top:1px solid var(--line)}.ai:first-of-type{border-top:0;padding-top:0}.ai>.n{min-width:2.5rem;text-align:right;font-size:1.25rem;line-height:1.3;font-variant-numeric:tabular-nums}.ai p{margin:.1rem 0 0;color:var(--dim);font-size:14.5px}.ai p.who{color:var(--text);overflow-wrap:anywhere}.ai.off>.n,.ai.off b{color:var(--dim)}`;
