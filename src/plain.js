// What was sent, said in one plain line, how bad it is, and which of many are the same
// thing. The words are all written here: what a bot sent only fills in a name or a file,
// and whoever shows it has to escape it. Nothing is looked up and nobody is asked.
import { opened } from "./attacks.js";

// ---- MCP, the language AI programs use with their tools -------------------------

// Each message there is, by its name: what the sender did, and whether it only looks.
const TALK = {
  initialize: ["Said hello, and asked who answers", true],
  "notifications/initialized": ["Said that it is ready", true],
  ping: ["Asked whether anybody is there", true],
  "tools/list": ["Asked for the list of tools", true],
  "resources/list": ["Asked for the list of files", true],
  "resources/templates/list": ["Asked which files there can be", true],
  "prompts/list": ["Asked for the list of ready-made questions", true],
  "tools/call": ["Used the tool", false],
  "resources/read": ["Asked to read the file", false],
  "prompts/get": ["Asked for the ready-made question", false],
};
const short = (value, max = 60) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

// What a request says in that language, or null: { did, name, looks, method, client }. Of several
// messages in one, the first that does more than look stands for all.
export function mcpIn(text) {
  const body = String(text || "").trim();
  if (!/^[[{]/.test(body) || !body.includes('"jsonrpc"')) return null;
  let all;
  try {
    all = [].concat(JSON.parse(body)).filter((one) => one && typeof one === "object" && typeof one.method === "string").slice(0, 50);
  } catch {
    return null;
  }
  if (!all.length) return null;
  const known = (one) => (Object.hasOwn(TALK, one.method) ? TALK[one.method] : null);
  const one = all.find((m) => known(m) && !known(m)[1]) || all.find((m) => !known(m)) || all[0];
  const params = one.params && typeof one.params === "object" ? one.params : {};
  const hello = all.map((m) => m.params && m.params.clientInfo).find((c) => c && typeof c === "object");
  const words = known(one);
  return {
    did: words ? words[0] : "Sent a message that is not in the standard:",
    name: words ? (words[1] ? "" : short(params.name) || short(params.uri, 120)) : short(one.method),
    looks: words ? words[1] : false,
    method: one.method,
    client: hello ? [short(hello.name), short(hello.version, 20)].filter(Boolean).join(" ") : "",
  };
}

// ---- how bad --------------------------------------------------------------------

// The worst first. What is not clear comes before what is known to be harmless.
export const LEVELS = [["Attack", 5], ["Not clear", 4], ["Password", 3], ["Test", 2], ["Message", 1], ["Looking", 0]];
const LEVEL_OF = { test: "Test", look: "Looking", guess: "Password", other: "Not clear" };
export function levelOf({ kind, outcome }) {
  if (kind === "pair" || kind === "guess") return "Password";
  if (kind === "prompt") return "Message";
  return LEVEL_OF[outcome] || "Attack";
}
// Among attacks: what takes the machine over before what reads one file of it.
const WEIGHT = { load: 9, call: 8, door: 8, admin: 7, command: 6, tool: 6, inside: 5, database: 5, read: 4, visitors: 3, model: 1 };
export const rankOf = (one) => new Map(LEVELS).get(levelOf(one)) * 10 + (WEIGHT[one.outcome] || 0);

// ---- one line -------------------------------------------------------------------

// The file a way out of the folder leads to: its name, which is what is after the steps.
export function wantedFile(text) {
  const line = opened(String(text || "").split("\n")[0]).slice(0, 2000);
  const found = /(?:\.\.[/\\]){1,40}([^\s&?;\x00]{1,200})/.exec(line) || /(\/etc\/(?:passwd|shadow|hosts)|\/proc\/self\/[\w/]{1,40}|win\.ini)/i.exec(line);
  return found ? found[1].split(/[/\\]/).filter((part) => part && part !== "..").at(-1) || "" : "";
}
const FILES = { ".env": "where a site keeps its passwords", passwd: "the list of users", shadow: "the passwords of its users", "win.ini": "a file every Windows has", hosts: "the names it knows", environ: "its settings and passwords" };
const lead = (goes) => goes.split(/, | on a | with | without /)[0];

// one: { kind, outcome, goes, title, text, said }. title is what a rule says itself.
export function sentence({ kind, outcome, goes = "", title = "", text = "", said = null, pairs = 0 }) {
  const aim = goes ? lead(goes) : "";
  if (said) return said.looks ? `Looked for AI tools to use${said.client ? `, as ${said.client}` : ""}` : `${said.did}${said.name ? ` ${said.name}` : ""}${/^Used/.test(said.did) ? " of an AI tool server" : ""}`;
  if (title) return title;
  if (kind === "guess") return pairs > 1 ? `Tried ${pairs} passwords` : "Tried a password";
  if (kind === "pair") return "Tried a factory password";
  if (kind === "prompt") return "Wrote to the support chat";
  if (kind === "folder" || outcome === "read") {
    const file = wantedFile(text);
    const what = Object.hasOwn(FILES, file) ? FILES[file] : "";
    return file ? `Tried to read ${file}${what ? `, ${what}` : ""}` : `Tried to read a file${aim ? ` through ${aim}` : ""}`;
  }
  const at = aim ? ` through ${aim}` : "";
  if (outcome === "load") return `Tried to install a program${at}`;
  if (outcome === "call") return `Tried to open a line back to itself${at}`;
  if (outcome === "command") return `Tried to run commands${at}`;
  if (outcome === "test") return aim ? `Tested ${aim} for a known hole` : "Tested for a way in";
  if (outcome === "door") return `Tried to leave a back door${at}`;
  if (outcome === "admin") return `Tried to become administrator${at}`;
  if (outcome === "database") return `Tried to get at the database${at}`;
  if (outcome === "inside") return `Tried to reach inside the network${at}`;
  if (outcome === "visitors") return "Tried to attack the next visitors";
  if (outcome === "tool") return "Used a tool of an AI tool server";
  if (outcome === "model") return "Tried to use an AI model for free";
  if (outcome === "look") return "Looked at what there is";
  return "Sent something no rule here knows";
}

// ---- the same thing -------------------------------------------------------------

// The part that matters, without the address it was sent to: the body, else what stands
// after the question mark.
const essence = (one) => {
  if (one.file) return one.file.print;
  if (one.kind === "folder" && wantedFile(one.text)) return `file ${wantedFile(one.text)}`;
  const [line, ...rest] = String(one.core || "").split("\n");
  const more = rest.join("\n").trim();
  return more || (/\?[^ ]+/.exec(line) || [line])[0];
};
// Groups that differ only in where they went, put together. Each is one of groupPayloads,
// with it: what explain() says, and said: what mcpIn() does. What is not explained by
// anything stays by itself, since a guess about it belongs to that one alone.
export function gather(groups) {
  const out = new Map();
  for (const g of groups) {
    const { it, said } = g;
    const key = said && said.looks ? `mcp ${g.agent}` : it.outcome === "look" || it.outcome === "test" ? [g.kind, it.goes, it.is].join("\n") : it.outcome === "other" ? `${g.skeleton}` : [g.kind, it.goes, it.outcome, essence(g)].join("\n");
    const had = out.get(key);
    if (!had) {
      out.set(key, { ...g, ips: new Map(g.ips), sentAt: new Map(g.sentAt), pairs: new Map(g.pairs), fetches: [...g.fetches], all: [g] });
      continue;
    }
    had.all.push(g);
    // Only the greeting says who is asking.
    if (said && !had.said.client && said.client) had.said = { ...had.said, client: said.client };
    had.n += g.n;
    had.ms += g.ms;
    had.first = Math.min(had.first, g.first);
    had.last = Math.max(had.last, g.last);
    had.variants += g.variants;
    for (const [ip, n] of g.ips) had.ips.set(ip, (had.ips.get(ip) || 0) + n);
    for (const [ip, at] of g.sentAt) had.sentAt.set(ip, Math.max(had.sentAt.get(ip) || 0, at));
    for (const [name, pair] of g.pairs) had.pairs.set(name, pair);
    for (const f of g.fetches) if (!had.fetches.some((x) => x.host === f.host && x.path === f.path)) had.fetches.push(f);
  }
  return [...out.values()].sort((a, b) => rankOf({ kind: b.kind, outcome: b.it.outcome }) - rankOf({ kind: a.kind, outcome: a.it.outcome }) || b.last - a.last);
}
