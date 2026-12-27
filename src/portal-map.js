// The source map a made-up company left with its customer portal. The portal's page
// names a script, the script names its map, and the map holds the files the script was
// made from: the list of addresses, the settings with a key in them, and a note
// about the old tools. Bots put ".map" behind any script they find a name of.
//
// A module of the maze (maze.js). The map is a real one: readers take it apart
// without a complaint. Nothing in it leads out of the company, and the script does
// nothing at all: no browser may run it either, as the page that names it allows
// none. After ten answers in a day the maps are switched off until tomorrow.
import { valueOf } from "./places.js";
import { has, world } from "./world.js";

const DAY = 86400;
const SCRIPT_TYPE = "text/javascript; charset=utf-8";
export const MAP_PER_DAY = 10;
export const PORTAL_SCRIPT = "/portal/app.js";
// For visitors from before 0.47.0: they differ in what the list of addresses begins with, and
// in how long the map takes. For all others it begins as the first of these, and places.js
// says how long.
export const MAP_WAYS = [
  { first: "line", holdMs: 5000 },
  { first: "api", holdMs: 7500 },
  { first: "names", holdMs: 10000 },
];
const FOLDER = "^\\/(?:[a-z0-9_-]{1,24}\\/){0,3}";
const AT = {
  script: /^\/portal\/app\.js$/,
  map: new RegExp(`${FOLDER}(?:app|main|index|bundle|config|env|env-config|runtime-config|script|scripts|settings|vendor|shell)(?:\\.min)?\\.js\\.map$`),
  // Settings that the pages of many sites load as a script of its own.
  settings: new RegExp("^\\/(?:(?:js|static|static\\/js|assets|assets\\/js|public|dist|build|app|portal|api)\\/)?(?:env|env-config|runtime-config|runtime-env|app-config)\\.js$"),
};
export const mapAt = (pathname) => Object.keys(AT).find((id) => AT[id].test(pathname.toLowerCase())) || "";
// What an address in the map carries, so that the record can say where it was read.
const MARK = "app=portal";
export const readInMap = (url) => url.search === `?${MARK}`;

const js = (value) => JSON.stringify(value);

// The addresses, each only where there is something at it.
function routes(first, host, names) {
  const at = (path, on = host) => `https://${on}${path}?${MARK}`;
  const line = has("line") ? [["exportInvoices", at("/api/v1/export/invoices.csv"), "all of them at once, can take a while"], ["exportPage", at("/portal/export"), ""]] : [];
  const api = has("api") ? [["customers", at("/api/v1/customers"), ""], ["invoices", at("/api/v1/invoices"), "a page at a time"], ["users", at("/api/v1/users"), "staff only"], ["description", at("/swagger/"), ""]] : [];
  const box = has("import") ? [...(has("api") ? [["importOrders", at("/api/v1/import/orders"), "takes an address"]] : []), ...(has("portal") ? [["importPage", at("/portal/import"), ""]] : [])] : [];
  const others = [["backups", names.backup, "the nightly copies"], ["builds", names.ci, ""]].filter(([, on]) => on).map(([name, on, note]) => [name, at("/", on), note]);
  if (names.backup && has("cloud")) others.push(["storage", at(`/${world.app}-files`, names.backup), "read only"]);
  if (has("signin")) others.push(["files", at("/files/"), "after the staff sign-in"]);
  const lists = { line: [...line, ...box], api, names: others };
  return [...lists[first], ...Object.keys(lists).filter((k) => k !== first).flatMap((k) => lists[k])];
}

// The files it was made from, by their names.
function sources(way, { host, names, key }) {
  const list = routes(way.first, host, names);
  const files = {
    "src/main.js": `import { config } from "./config.js";\nimport { routes } from "./routes.js";\nimport { start } from "./pages.js";\n\nstart(document.querySelector("main"), { config, routes });\n`,
    "src/routes.js": `// Every address the portal and the staff pages ask.\nexport const routes = {\n${list.map(([name, url, note]) => `  ${name}: ${js(url)},${note ? ` // ${note}` : ""}`).join("\n")}\n};\n`,
    "src/config.js": `export const config = {\n  app: ${js(world.app)},\n  version: ${js(world.version)},\n${has("api") ? `  api: ${js(`https://${host}/api/v1`)},\n` : ""}${key ? `  // Until customers have keys of their own. Goes into the header X-API-Key.\n  apiKey: ${js(key)},\n` : ""}  timeout: 30000,\n  retries: 3,\n};\n`,
  };
  if (names.old) files["src/admin/README.md"] = `# Staff pages\n\nNot moved yet. The old tools still run on\nhttps://${names.old}/?${MARK}\nuntil the nightly export has moved as well.\n`;
  return files;
}
const mapOf = (files) => `${JSON.stringify({ version: 3, file: "app.js", sourceRoot: "", sources: Object.keys(files), sourcesContent: Object.values(files), names: [], mappings: "AAAA" })}\n`;

const SCRIPT = () => `/* ${world.app} portal ${world.version} */\n(function () {\n  "use strict";\n  var page = document.querySelector("main");\n  if (page) page.setAttribute("data-ready", "1");\n})();\n//# sourceMappingURL=app.js.map\n`;
const settings = (host) => `window.__env = ${JSON.stringify({ APP: world.app, VERSION: world.version, API_URL: `https://${host}/api/v1`, PORTAL: "/portal" })};\n//# sourceMappingURL=app.js.map\n`;

const given = (visit, body, action, more = {}) => ({ kind: "map", family: "map", type: SCRIPT_TYPE, body, action, tag: `maze:map:${visit.variant + 1}`, trial: { part: "map", shows: [] }, ...more });
//   visit: from maze.js. planting as in trap.js, or null. names: { backup: "backup.example.com", ... }
export function mapDecoy(pathname, visit, { host, names, planting }) {
  const what = mapAt(pathname);
  if (!what || !has("map") || !visit || visit.closed) return null;
  const { now, old = null, choice = {} } = visit;
  const had = visit.row ? visit.row.state : {};
  const ended = Number(had.end) > now - DAY ? Number(had.end) : visit.over ? now : 0;
  if (ended) {
    visit.next = { end: ended };
    return given(visit, "Source maps are switched off until tomorrow.\n", "the source maps are off until tomorrow", { type: "text/plain; charset=utf-8", status: 403, quick: true, headers: { "retry-after": String(Math.max(60, ended + DAY - now)) } });
  }
  const read = Math.min(99, Math.max(0, Math.floor(Number(had.read) || 0)));
  visit.next = { read: read + (what === "map" ? 1 : 0) };
  if (what === "script") return given(visit, SCRIPT(), "read the portal's script", { holdMs: 3000 });
  if (what === "settings") return given(visit, settings(host), "read the portal's settings script", { holdMs: 3000 });
  const way = old === null ? { ...MAP_WAYS[0], holdMs: valueOf("map", "wait", choice.wait) } : MAP_WAYS[old];
  const key = (planting && planting.lures.password(null, planting.who, "map")) || "";
  return given(visit, mapOf(sources(way, { host, names, key })), read ? "read the source map again" : "read the portal's source map", { type: "application/json; charset=utf-8", holdMs: way.holdMs, trial: { part: "map", shows: ["wait", "lead"] }, upto: [key], ...(key ? { lure: { shown: ["P1"], note: "", place: "map" } } : {}) });
}
