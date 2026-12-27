// staging.example.com: the server on which a made-up company builds its website, left
// open to everybody by mistake. It says it is a version with a known hole: one request
// opens the lock that keeps such a server to its own folder, and the next ones read
// any file of the machine. Scanners look for exactly that since November 2026.
// Other names of the company (parts.js) have one too, each a machine of its own with
// another project on it. What is not an address of such a server stays as it is there.
// A module of the maze (maze.js), only on those names and only once the owner asked for it.
//
// There is no such server. A request is told by its shape, what is in it is never read
// as a program, and no answer shows it. The files are written here: a small home folder
// whose keys lead on into the company, and sign-ins for other services that are plainly
// examples. Whoever sends a program to a back door that an earlier attack would have
// left gets the one line that says somebody is there, and nothing after it.
//
//   - a check gets its answer at once, a file takes as long as places.js says
//   - 20 files a day on all names together, after that the server refuses
//   - the lock is opened for one name, and the others stay shut
import { HTML, escapeHtml, fileDecoy } from "./decoys.js";
import { exploitDecoy } from "./exploits.js";
import { hmac, utf8 } from "./hmac.js";
import { LOOSE } from "./parts.js";
import { valueOf } from "./places.js";
import { sha1 } from "./sha1.js";
import { has, world } from "./world.js";

// How long a file takes for visitors from before 0.47.0.
export const VITE_WAYS = [{ holdMs: 5000 }, { holdMs: 10000 }, { holdMs: 16000 }];
export const VITE_FILES = 20;
const VERSION = "6.4.5";
const DAY = 86400;
const SCRIPT = "text/javascript";
const JSON_TYPE = "application/json";

const OWN = /^\/(?:@vite\/(?:client|env)|@id\/.+|@fs\/.+|package\.json|vite\.config\.js|node_modules\/vite\/(?:package\.json|bin\/vite\.js|index\.cjs|dist\/node\/index\.js|dist\/client\/(?:client|env)\.mjs))$/;
export const VITE_SENDS = /\/_sw_rpc$/;
export const viteAt = (pathname) => OWN.test(pathname) || VITE_SENDS.test(pathname);
// Not on mail. and old., where one other server is all there is.
export const VITE_NAMES = ["staging", "api", "docs", "dev", "status", "intranet", "backup", "ci", "portal"];
const nameIn = (url) => url.hostname.split(".")[0].toLowerCase();
export const isViteHost = (hostname) => VITE_NAMES.includes(hostname.split(".")[0].toLowerCase());

const text = new TextEncoder();
const hexOf = (secret, about, size) => Array.from(hmac(secret, text.encode(`vite|${about}`)).subarray(0, size), (b) => b.toString(16).padStart(2, "0")).join("");
const base64 = (said) => btoa(String.fromCharCode(...text.encode(said)));
const opened = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

// ---- which machine it is -------------------------------------------------------------

// What is built on each of the other names, and the versions there. All of 4.0.0 to 6.4.5
// have the hole. These have the same files as the one above, which those before 6 and from
// 7 on have not. There are as many as names, so that no two say the same.
const BUILT = {
  api: ["console", "explorer", "reference"], docs: ["handbook", "guides", "manual"], dev: ["frontend", "prototype", "playground"], status: ["statuspage", "uptime", "health"],
  intranet: ["staff", "intranet", "team"], backup: ["archive", "restore", "copies"], ci: ["builds", "pipeline", "runner"], portal: ["portal", "customers", "account"],
};
const OLDER = ["6.1.6", "6.2.2", "6.2.6", "6.2.7", "6.3.4", "6.3.5", "6.3.6", "6.4.1"];
const FOLDERS = ["/srv", "/opt", "/var/www"];
// { name, folder, root, project, machine, version }, always the same for one name.
function machineOf(secret, host, name) {
  const { app } = world;
  const made = (folder, word, machine, version) => ({ name, folder, root: `${folder}/${word}`, project: `${app}-${word}`, machine, version });
  if (name === "staging") return made(`/srv/${app}`, "web", `${app}-staging-1`, VERSION);
  const draw = (about) => hmac(secret, text.encode(`vite|${about}|${host}`));
  const [start, step] = draw("versions");
  const [folder, word, number] = draw(`machine|${name}`);
  // The company may have a server that is called like this already.
  let no = 1 + (number % 3);
  while (world.servers.some(([server]) => server === `${app}-${name}-${no}`)) no++;
  // An odd step goes through all eight before one comes again.
  const version = OLDER[(start + (2 * step + 1) * VITE_NAMES.indexOf(name)) % OLDER.length];
  return made(`${FOLDERS[folder % FOLDERS.length]}/${app}`, BUILT[name][word % BUILT[name].length], `${app}-${name}-${no}`, version);
}
// What tells two names apart where staging is left as it was.
const apart = (its) => (its.name === "staging" ? "" : `|${its.name}`);

// ---- the server's own files --------------------------------------------------------

const project = (its) => ({ name: its.project, private: true, version: world.version, type: "module", scripts: { dev: "vite --host", build: "vite build", preview: "vite preview" }, devDependencies: { vite: its.version } });
const packageOf = (version) => ({
  name: "vite", version, type: "module", license: "MIT", author: "Evan You", description: "Native-ESM powered web dev build tool", bin: { vite: "bin/vite.js" }, main: "./dist/node/index.js", types: "./dist/node/index.d.ts",
  exports: { ".": { import: "./dist/node/index.js", require: "./index.cjs" }, "./client": { types: "./client.d.ts" }, "./dist/client/*": "./dist/client/*", "./package.json": "./package.json" },
});
const ENV = `const context = (() => {
  if (typeof globalThis !== "undefined") return globalThis;
  else if (typeof self !== "undefined") return self;
  else return window;
})();
const defines = {};
Object.keys(defines).forEach((key) => {
  context[key] = defines[key];
});
`;
const CLIENT = (token) => `import "/node_modules/vite/dist/client/env.mjs";

class HMRContext {
  constructor(hmrClient, ownerPath) {
    this.hmrClient = hmrClient;
    this.ownerPath = ownerPath;
  }
  accept() {}
  dispose() {}
  invalidate() {}
}
console.debug("[vite] connecting...");
const importMetaUrl = new URL(import.meta.url);
const serverHost = "localhost:5173/";
const hmrPort = null;
const base = "/" || "/";
const wsToken = "${token}";
const hmrClient = { logger: console };
export function createHotContext(ownerPath) {
  return new HMRContext(hmrClient, ownerPath);
}
export function updateStyle() {}
export function removeStyle() {}
export function injectQuery(url) {
  return url;
}
`;
const own = (secret, host, its) => ({
  "/@vite/client": [SCRIPT, () => CLIENT(hexOf(secret, `token|${host}${apart(its)}`, 6))],
  "/@vite/env": [SCRIPT, () => ENV],
  "/node_modules/vite/dist/client/client.mjs": [SCRIPT, () => CLIENT(hexOf(secret, `token|${host}${apart(its)}`, 6))],
  "/node_modules/vite/dist/client/env.mjs": [SCRIPT, () => ENV],
  "/package.json": [JSON_TYPE, () => `${JSON.stringify(project(its), null, 2)}\n`],
  "/vite.config.js": [SCRIPT, () => `import { defineConfig } from "vite";\n\nexport default defineConfig({\n  server: { host: true, port: 5173 },\n});\n`],
  "/node_modules/vite/package.json": [JSON_TYPE, () => `${JSON.stringify(packageOf(its.version), null, 2)}\n`],
  "/node_modules/vite/bin/vite.js": [SCRIPT, () => `#!/usr/bin/env node\nimport { performance } from "node:perf_hooks";\nglobal.__vite_start_time = performance.now();\nfunction start() {\n  return import("../dist/node/cli.js");\n}\nstart();\n`],
  "/node_modules/vite/dist/node/index.js": [SCRIPT, () => `export { parseAst, parseAstAsync } from "rollup/parseAst";\nexport { a as build, c as createServer, d as defineConfig, l as loadEnv, p as preview } from "./chunks/dep.js";\nexport { VERSION as rollupVersion } from "rollup";\nexport const version = "${its.version}";\n`],
  "/node_modules/vite/index.cjs": [SCRIPT, () => `// type utils\nmodule.exports.defineConfig = (config) => config;\n\n// async APIs\nmodule.exports.createServer = (...args) => import("./dist/node/index.js").then((i) => i.createServer(...args));\n`],
});

// ---- the files of the machine --------------------------------------------------------

const PLAIN = "";
// The settings behind a name are those that it gives for /.env itself (trap.js).
function envOf(its, planting) {
  if (its.name === "staging") return fileDecoy(LOOSE.staging, null);
  return fileDecoy(LOOSE[its.name] || "/.env", planting && ((kind, name) => planting.lures.dress({ ...planting.who, kind, name, via: null })));
}
// The sign-ins for other services have the look of one and are far too short to be one.
// What lies at a path, or null. Every home folder is that of the one developer.
//   its: from machineOf()
//   from: { secret, host, names, who, planting }, and key and cloud, the planted keys, or "" for none
function fileOf(path, its, { secret, host, names, key, cloud, who, planting }) {
  const { root, machine } = its;
  const api = `https://${host}/api/v1`;
  const token = (about, size = 16) => hexOf(secret, `${about}|${who}`, size);
  // One developer, signed in on each machine by itself.
  const login = (about, size) => token(`${about}${apart(its)}`, size);
  if (path.startsWith(`${root}/`)) {
    const file = own(secret, host, its)[path.slice(root.length)];
    if (file) return file;
  }
  if (path === `${root}/.env`) {
    const env = envOf(its, planting);
    return [PLAIN, () => env.body, "", env];
  }
  if (/^\/proc\/(?:self|[1-9]\d{0,6})\/environ$/.test(path)) {
    const all = { NODE_ENV: "development", HOSTNAME: machine, HOME: "/root", USER: "root", PWD: root, npm_lifecycle_event: "dev", npm_package_name: its.project, npm_package_version: world.version, API_URL: api, ...(key ? { API_KEY: key } : {}), DB_HOST: `${machine}.internal`, DB_USER: world.app, DB_NAME: `${world.app}_${its.name}` };
    return [PLAIN, () => `${Object.entries(all).map(([name, value]) => `${name}=${value}`).join("\0")}\0`];
  }
  if (path === "/etc/hostname") return [PLAIN, () => `${machine}\n`];
  if (path === "/etc/hosts") return [PLAIN, () => `127.0.0.1 localhost\n127.0.1.1 ${machine}.internal ${machine}\n`];
  if (path === "/etc/passwd") return [PLAIN, () => `root:x:0:0:root:/root:/bin/bash\ndaemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin\nwww-data:x:33:33:www-data:/var/www:/usr/sbin/nologin\n${world.app}:x:1000:1000::${its.folder}:/usr/sbin/nologin\n`];
  const [, below] = /^\/(?:root|(?:home|Users)\/[\w.-]{1,40})\/(.{1,80})$/.exec(path) || [];
  switch (below) {
    case ".claude/.credentials.json":
      return [JSON_TYPE, () => `${JSON.stringify({ claudeAiOauth: { accessToken: `sk-ant-oat01-${login("a1", 20)}`, refreshToken: `sk-ant-ort01-${login("a2", 20)}`, scopes: ["user:inference", "user:profile"], subscriptionType: "pro" } })}\n`];
    case ".claude.json":
      return [JSON_TYPE, () => `${JSON.stringify({ numStartups: 41, hasCompletedOnboarding: true, projects: { [root]: { allowedTools: [], history: [] } } }, null, 2)}\n`];
    case ".codex/auth.json":
      return [JSON_TYPE, () => `${JSON.stringify({ OPENAI_API_KEY: null, tokens: { access_token: login("o1", 24), refresh_token: `rt_${login("o2")}` } }, null, 2)}\n`];
    case ".aws/credentials":
      // The one that opens the storage (cloud.js), where there is one. No signature is ever checked.
      if (cloud) return [PLAIN, () => `[default]\naws_access_key_id = ${cloud}\naws_secret_access_key = ${hexOf(secret, `cloud|${cloud}`, 18)}\nregion = us-east-1\nendpoint_url = https://${names.backup}\n`, "cloud"];
      return [PLAIN, () => `[default]\naws_access_key_id = AKIAIOSFODNN7EXAMPLE\naws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY\n`];
    case ".ssh/id_ed25519":
    case ".ssh/id_rsa":
      return [PLAIN, () => fileDecoy(`/${below}`, null).body];
    case ".ssh/known_hosts":
      return names.old ? [PLAIN, () => `${names.old} ssh-ed25519 AAAAC3NzaC1lZDI1NTE5${base64(token("host"))}\n`] : null;
    case ".bash_history":
      return [
        PLAIN,
        () =>
          [
            `cd ${root}`, "git pull", "npm ci", "npm run dev", "npm run dev -- --host", "cat .env", `curl -s ${api}/orders | head`,
            ...(key ? [`curl -s -H "X-API-Key: ${key}" ${api}/orders | head`] : []),
            ...(names.old ? [`curl -s https://${names.old}/server-status | head`] : []),
            ...(names.ci ? [`curl -s https://${names.ci}/builds | tail`] : []),
            ...(has("line") && has("api") ? [`curl -s ${api}/export/invoices.csv`] : []),
            "claude", "exit",
          ].join("\n") + "\n",
      ];
    default:
      return null;
  }
}

// ---- one request -----------------------------------------------------------------------

const TRICK = /\?\?$|\.wasm\?init|::\$data/i;
const RAW = /[?&](?:raw|import)\b/i;
const tame = (path) => escapeHtml(path.replace(/[^\w./~@:+-]/g, "").slice(0, 200));
const refused = (path, root) => `
    <body>
      <h1>403 Restricted</h1>
      <p>The request url &quot;${tame(path)}&quot; is outside of Vite serving allow list.<br/><br/>- ${root}<br/><br/>Refer to docs https://vite.dev/config/server-options.html#server-fs-allow for configurations and more details.</p>
      <style>
        body {
          padding: 1em 2em;
        }
      </style>
    </body>
  `;
const outside = (name) => `export default new Proxy({}, {
  get(_, key) {
    throw new Error(\`Module "${name}" has been externalized for browser compatibility. Cannot access "${name}.\${key}" in client code.  See https://vite.dev/guide/troubleshooting.html#module-externalized-for-browser-compatibility for more details.\`)
  }
})
`;
const BROKEN = `<!DOCTYPE html>\n<html lang="en"><head><meta charset="UTF-8"><title>Error</title></head>\n<body><pre>Internal server error: Failed to parse source for import analysis because the content contains invalid JS syntax.\n  Plugin: vite:import-analysis\n  File: __vite-browser-external</pre></body></html>\n`;
const BUILT_IN = new Set("assert buffer child_process crypto events fs http https module net os path perf_hooks process stream tls url util vm worker_threads zlib".split(" "));
const MODULE = /^\/(?:.*\/)?@id\/__vite-(?:browser|optional-peer-dep)/;

// How a program in a module's name has to be written to work. One that does not add up
// gets the server's own error, as it would there. Its signs are counted, no more.
function isBroken(said) {
  const n = (sign) => said.split(sign).length - 1;
  return !/\/[/*]/.test(said) && (n("(") !== n(")") || n("`") % 2 === 1);
}

const small = (value, most) => (Number.isInteger(value) && value > 0 ? Math.min(value, most) : 0);
const say = (visit, type, body, action, more = {}) => {
  // By what is in it, as the packages of such a server make one.
  const bytes = utf8(body);
  const print = `${bytes.length.toString(16)}-${btoa(String.fromCharCode(...sha1(bytes))).slice(0, 27)}`;
  return { kind: "vite", family: "vite", type, body, action, quick: true, tag: `maze:vite:${visit.variant + 1}`, trial: { part: "vite", shows: [] }, headers: { "cache-control": "no-cache", vary: "Origin", etag: `W/"${print}"` }, ...more };
};
// A file handed over as it is has the two marks of the package that does that there: its
// length, and when it was written.
const asItIs = (body, when) => ({
  ...bare,
  "last-modified": new Date(when * 1000).toUTCString(),
  etag: `W/"${utf8(body).length}-${when * 1000}"`,
});
const DAYS = 86400;
// One file, by whichever of its two addresses. The one with the version is newer than that release.
function writtenOn(asked, its) {
  const path = asked.startsWith(`${its.root}/`) ? asked.slice(its.root.length) : asked;
  return world.cloned - (path === "/package.json" ? 0 : DAYS * (3 + (byPath(`${path}${apart(its)}`) % 160))) - (byPath(`${path}|${apart(its)}`) % DAYS);
}
const byPath = (path) => [...path].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0, world.salt ^ 0x811c9dc5);
const bare = { "cache-control": "no-cache", vary: "Origin" };
// Known attacks are written down as such, whatever they get (exploits.js).
const attack = (visit, type, body, what, more = {}) => say(visit, type, body, `break-in Vite, ${what}`, { kind: "exploit", ...more });
// Text without a type: nothing may run in it, wherever it is opened.
const REFUSED = { status: 403, headers: { ...bare, "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" } };

// What is remembered of a visitor: when the lock was opened, for each name by itself, and
// what was read on all of them. That of staging has a place of its own, as it had when
// there was no other. Only names that are open are written down.
function stateOf({ row, now }) {
  const had = (row && row.state) || {};
  const today = Math.floor(now / DAY);
  // The copy is replaced every night, so the lock is closed again a day later.
  const still = (at) => (Number.isInteger(at) && at > now - DAY && at <= now ? at : 0);
  const locks = Object(had.locks);
  const others = VITE_NAMES.filter((name) => name !== "staging" && still(locks[name])).map((name) => [name, locks[name]]);
  return { open: still(had.open), day: today, files: had.day === today ? small(had.files, 999) : 0, runs: small(had.runs, 999), ...(others.length ? { locks: Object.fromEntries(others) } : {}) };
}
const openOn = (state, name) => (name === "staging" ? state.open : (state.locks && state.locks[name]) || 0);
function unlocked(state, name, now) {
  if (openOn(state, name)) return state;
  return name === "staging" ? { ...state, open: now } : { ...state, locks: { ...state.locks, [name]: now } };
}

// For a GET. null for what is not there, which then gets the site's own answer.
//   its: { secret, host, names, planting }, as for the old server (old.js)
export function viteDecoy(url, visit, { secret, host, names, planting }) {
  if (!visit || visit.closed || visit.over) return null;
  const { now, old = null, choice = {} } = visit;
  const its = machineOf(secret, host, nameIn(url));
  const state = stateOf(visit);
  const open = openOn(state, its.name);
  visit.next = state;
  const { pathname, search } = url;
  if (VITE_SENDS.test(pathname)) return attack(visit, "", "", "looked for a back door", { status: 404, headers: bare });

  if (pathname.startsWith("/@id/")) {
    const said = opened(`${pathname}${search}`);
    if (!MODULE.test(pathname)) return null;
    if (!/`|\n/.test(said)) {
      const name = (/^\/@id\/__vite-browser-external:(?:node:)?([a-z_]+)$/.exec(pathname) || [])[1] || "";
      return say(visit, SCRIPT, BUILT_IN.has(name) ? outside(name) : "export default {}\n", "looked at a module of the server");
    }
    if (isBroken(said)) return attack(visit, HTML, BROKEN, "wrote its program wrong", { status: 500, headers: bare });
    const runs = /meta[\s\S]{0,40}glob/i.test(said);
    visit.next = { ...unlocked(state, its.name, now), runs: state.runs + (runs ? 1 : 0) };
    return attack(visit, SCRIPT, outside(""), runs ? "tried to run a command" : "opened the file lock");
  }

  const at = own(secret, host, its)[pathname];
  if (at) {
    const text = at[1]();
    return say(visit, at[0], text, pathname.endsWith("/package.json") ? "read which version it is" : "looked at the server's own files", at[0] === JSON_TYPE ? { headers: asItIs(text, writtenOn(pathname, its)) } : {});
  }
  if (!pathname.startsWith("/@fs/")) return null;

  // Any file of the machine: only once the lock is open, or by one of the older tricks.
  const path = opened(pathname).slice(4).replace(/::\$data$/i, "").replace(/\/{2,}/g, "/").split("?")[0];
  const keyAt = (place) => (planting && planting.lures.password(null, planting.who, place)) || "";
  const key = has("api") ? keyAt("vite") : "";
  const cloud = has("cloud") && names.backup ? keyAt("cloud") : "";
  const file = path.length > 300 ? null : fileOf(path, its, { secret, host, names, key, cloud, who: visit.who, planting });
  const trick = TRICK.test(`${pathname}${search}`);
  const inside = path.startsWith(`${its.root}/`);
  const isEnv = path === `${its.root}/.env`;
  if (!file) return say(visit, "", "", "asked for a file that is not there", { status: 404, headers: bare });
  if ((isEnv || !(inside || open)) && !trick) return say(visit, "", refused(path, its.root), "was refused a file", REFUSED);
  if (state.files >= VITE_FILES) return say(visit, "", refused(path, its.root), "past its files for the day", REFUSED);
  visit.next = { ...state, files: state.files + 1 };
  const body = file[1]();
  const env = file[3];
  // What is planted in it: of the settings the last such line, of a key file the address too.
  const upto = env ? [env.lure ? env.lure.top.trimEnd().split("\n").at(-1) : ""] : file[2] === "cloud" ? [cloud, names.backup] : [key];
  const more = { quick: false, holdMs: old === null ? valueOf("vite", "wait", choice.wait) : VITE_WAYS[old].holdMs, trial: { part: "vite", shows: ["wait", "lead"] }, upto, ...(env && env.lure ? { lure: env.lure } : file[2] || (key && body.includes(key)) ? { lure: { shown: ["P1"], note: "", place: file[2] || "vite" } } : {}) };
  const what = `${open && !trick ? "read a file" : "read a file by an older trick"}, number ${state.files + 1}`;
  // As the server wraps a file that it is asked to hand over as a module.
  if (/\.wasm\?init/i.test(`${pathname}${search}`)) return say(visit, SCRIPT, `import initWasm from "/@id/__x00__vite/wasm-helper.js"; export default opts => initWasm(opts, "data:application/octet-stream;base64,${base64(body)}")\n`, what, more);
  if (RAW.test(search)) return say(visit, SCRIPT, `export default ${JSON.stringify(body)}\n`, what, more);
  const marks = asItIs(body, env ? env.when : writtenOn(path, its));
  return say(visit, file[0], body, what, { ...more, headers: file[0] ? marks : { ...marks, "content-security-policy": "default-src 'none'; sandbox" } });
}

// For what is sent to the back door of an earlier attack, from sent.js. What came is
// kept for the owner, and never looked into here.
export function viteReply(sent, ctx) {
  const { visit } = ctx;
  const name = nameIn(ctx.url);
  if (!visit || visit.part !== "vite" || visit.closed || visit.over) {
    // On the other names it is then an attack like any other, which one of our own pages may only look like (sent.js).
    if (name !== "staging" && /^same-(origin|site)$/i.test(ctx.request.headers.get("sec-fetch-site") || "")) return null;
    return ctx.attack ? { ...exploitDecoy(ctx.attack), family: "exploit" } : null;
  }
  visit.next = stateOf(visit);
  if (!openOn(visit.next, name)) return attack(visit, "", "", "looked for a back door", { status: 404, headers: bare });
  return attack(visit, "text/plain", `RCE_B64:${base64("ALIVE")}\n`, "talked to a back door");
}
