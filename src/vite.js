// staging.example.com: the server on which a made-up company builds its website, left
// open to everybody by mistake. It says it is a version with a known hole: one request
// opens the lock that keeps such a server to its own folder, and the next ones read
// any file of the machine. Scanners look for exactly that since November 2026.
// A module of the maze (maze.js), only on that name and only once the owner asked for it.
//
// There is no such server. A request is told by its shape, what is in it is never read
// as a program, and no answer shows it. The files are written here: a small home folder
// whose keys lead on into the company, and sign-ins for other services that are plainly
// examples. Whoever sends a program to a back door that an earlier attack would have
// left gets the one line that says somebody is there, and nothing after it.
//
//   - a check gets its answer at once, a file takes as long as the variant says
//   - 20 files a day, after that the server refuses
import { HTML, escapeHtml, fileDecoy, writtenAt } from "./decoys.js";
import { exploitDecoy } from "./exploits.js";
import { hmac, utf8 } from "./hmac.js";
import { sha1 } from "./sha1.js";
import { has, world } from "./world.js";

export const VITE_WAYS = [{ holdMs: 5000 }, { holdMs: 10000 }, { holdMs: 16000 }];
export const VITE_FILES = 20;
const VERSION = "6.4.5";
const DAY = 86400;
const SCRIPT = "text/javascript";
const JSON_TYPE = "application/json";

const OWN = /^\/(?:@vite\/(?:client|env)|@id\/.+|@fs\/.+|package\.json|vite\.config\.js|node_modules\/vite\/(?:package\.json|bin\/vite\.js|index\.cjs|dist\/node\/index\.js|dist\/client\/(?:client|env)\.mjs))$/;
export const VITE_SENDS = /\/_sw_rpc$/;
export const viteAt = (pathname) => OWN.test(pathname) || VITE_SENDS.test(pathname);
export const isViteHost = (hostname) => /^staging\./i.test(hostname);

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

// ---- the server's own files --------------------------------------------------------

const rootOf = () => `/srv/${world.app}/web`;
const project = () => ({ name: `${world.app}-web`, private: true, version: world.version, type: "module", scripts: { dev: "vite --host", build: "vite build", preview: "vite preview" }, devDependencies: { vite: VERSION } });
const PACKAGE = {
  name: "vite", version: VERSION, type: "module", license: "MIT", author: "Evan You", description: "Native-ESM powered web dev build tool", bin: { vite: "bin/vite.js" }, main: "./dist/node/index.js", types: "./dist/node/index.d.ts",
  exports: { ".": { import: "./dist/node/index.js", require: "./index.cjs" }, "./client": { types: "./client.d.ts" }, "./dist/client/*": "./dist/client/*", "./package.json": "./package.json" },
};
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
const own = (secret, host) => ({
  "/@vite/client": [SCRIPT, () => CLIENT(hexOf(secret, `token|${host}`, 6))],
  "/@vite/env": [SCRIPT, () => ENV],
  "/node_modules/vite/dist/client/client.mjs": [SCRIPT, () => CLIENT(hexOf(secret, `token|${host}`, 6))],
  "/node_modules/vite/dist/client/env.mjs": [SCRIPT, () => ENV],
  "/package.json": [JSON_TYPE, () => `${JSON.stringify(project(), null, 2)}\n`],
  "/vite.config.js": [SCRIPT, () => `import { defineConfig } from "vite";\n\nexport default defineConfig({\n  server: { host: true, port: 5173 },\n});\n`],
  "/node_modules/vite/package.json": [JSON_TYPE, () => `${JSON.stringify(PACKAGE, null, 2)}\n`],
  "/node_modules/vite/bin/vite.js": [SCRIPT, () => `#!/usr/bin/env node\nimport { performance } from "node:perf_hooks";\nglobal.__vite_start_time = performance.now();\nfunction start() {\n  return import("../dist/node/cli.js");\n}\nstart();\n`],
  "/node_modules/vite/dist/node/index.js": [SCRIPT, () => `export { parseAst, parseAstAsync } from "rollup/parseAst";\nexport { a as build, c as createServer, d as defineConfig, l as loadEnv, p as preview } from "./chunks/dep.js";\nexport { VERSION as rollupVersion } from "rollup";\nexport const version = "${VERSION}";\n`],
  "/node_modules/vite/index.cjs": [SCRIPT, () => `// type utils\nmodule.exports.defineConfig = (config) => config;\n\n// async APIs\nmodule.exports.createServer = (...args) => import("./dist/node/index.js").then((i) => i.createServer(...args));\n`],
});

// ---- the files of the machine --------------------------------------------------------

const PLAIN = "";
// The sign-ins for other services have the look of one and are far too short to be one.
// What lies at a path, or null. Every home folder is that of the one developer.
//   its: { secret, host, names, who }, and key and cloud, the planted keys, or "" for none
function fileOf(path, { secret, host, names, key, cloud, who }) {
  const root = rootOf();
  const staging = `${world.app}-staging-1`;
  const api = `https://${host}/api/v1`;
  const token = (about, size = 16) => hexOf(secret, `${about}|${who}`, size);
  if (path.startsWith(`${root}/`)) {
    const file = own(secret, host)[path.slice(root.length)];
    if (file) return file;
  }
  if (path === `${root}/.env`) return [PLAIN, () => fileDecoy("/.env.staging", null).body];
  if (/^\/proc\/(?:self|[1-9]\d{0,6})\/environ$/.test(path)) {
    const all = { NODE_ENV: "development", HOSTNAME: staging, HOME: "/root", USER: "root", PWD: root, npm_lifecycle_event: "dev", npm_package_name: `${world.app}-web`, npm_package_version: world.version, API_URL: api, ...(key ? { API_KEY: key } : {}), DB_HOST: `${staging}.internal`, DB_USER: world.app, DB_NAME: `${world.app}_staging` };
    return [PLAIN, () => `${Object.entries(all).map(([name, value]) => `${name}=${value}`).join("\0")}\0`];
  }
  if (path === "/etc/hostname") return [PLAIN, () => `${staging}\n`];
  if (path === "/etc/hosts") return [PLAIN, () => `127.0.0.1 localhost\n127.0.1.1 ${staging}.internal ${staging}\n`];
  if (path === "/etc/passwd") return [PLAIN, () => `root:x:0:0:root:/root:/bin/bash\ndaemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin\nwww-data:x:33:33:www-data:/var/www:/usr/sbin/nologin\n${world.app}:x:1000:1000::/srv/${world.app}:/usr/sbin/nologin\n`];
  const [, below] = /^\/(?:root|(?:home|Users)\/[\w.-]{1,40})\/(.{1,80})$/.exec(path) || [];
  switch (below) {
    case ".claude/.credentials.json":
      return [JSON_TYPE, () => `${JSON.stringify({ claudeAiOauth: { accessToken: `sk-ant-oat01-${token("a1", 20)}`, refreshToken: `sk-ant-ort01-${token("a2", 20)}`, scopes: ["user:inference", "user:profile"], subscriptionType: "pro" } })}\n`];
    case ".claude.json":
      return [JSON_TYPE, () => `${JSON.stringify({ numStartups: 41, hasCompletedOnboarding: true, projects: { [root]: { allowedTools: [], history: [] } } }, null, 2)}\n`];
    case ".codex/auth.json":
      return [JSON_TYPE, () => `${JSON.stringify({ OPENAI_API_KEY: null, tokens: { access_token: token("o1", 24), refresh_token: `rt_${token("o2")}` } }, null, 2)}\n`];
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
const refused = (path) => `
    <body>
      <h1>403 Restricted</h1>
      <p>The request url &quot;${tame(path)}&quot; is outside of Vite serving allow list.<br/><br/>- ${rootOf()}<br/><br/>Refer to docs https://vite.dev/config/server-options.html#server-fs-allow for configurations and more details.</p>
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
  return { kind: "vite", family: "vite", type, body, action, quick: true, tag: `maze:vite:${visit.variant + 1}`, headers: { "cache-control": "no-cache", vary: "Origin", etag: `W/"${print}"` }, ...more };
};
// A file handed over as it is has the two marks of the package that does that there: its
// length, and when it was written.
const asItIs = (asked, body, when = writtenOn(asked)) => ({
  ...bare,
  "last-modified": new Date(when * 1000).toUTCString(),
  etag: `W/"${utf8(body).length}-${when * 1000}"`,
});
const DAYS = 86400;
// One file, by whichever of its two addresses. The one with the version is newer than that release.
function writtenOn(asked) {
  const path = asked.startsWith(`${rootOf()}/`) ? asked.slice(rootOf().length) : asked;
  return world.cloned - (path === "/package.json" ? 0 : DAYS * (3 + (byPath(path) % 160))) - (byPath(`${path}|`) % DAYS);
}
const byPath = (path) => [...path].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0, world.salt ^ 0x811c9dc5);
const bare = { "cache-control": "no-cache", vary: "Origin" };
// Known attacks are written down as such, whatever they get (exploits.js).
const attack = (visit, type, body, what, more = {}) => say(visit, type, body, `break-in Vite, ${what}`, { kind: "exploit", ...more });
// Text without a type: nothing may run in it, wherever it is opened.
const REFUSED = { status: 403, headers: { ...bare, "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" } };

// For a GET. null for what is not there, which then gets the site's own answer.
//   its: { secret, host, names, planting }, as for the old server (old.js)
export function viteDecoy(url, visit, { secret, host, names, planting }) {
  if (!visit || visit.closed || visit.over) return null;
  const { now, variant } = visit;
  const today = Math.floor(now / DAY);
  const had = (visit.row && visit.row.state) || {};
  // The copy is replaced every night, so the lock is closed again a day later.
  const open = Number.isInteger(had.open) && had.open > now - DAY && had.open <= now ? had.open : 0;
  const state = { open, day: today, files: had.day === today ? small(had.files, 999) : 0, runs: small(had.runs, 999) };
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
    visit.next = { ...state, open: open || now, runs: state.runs + (runs ? 1 : 0) };
    return attack(visit, SCRIPT, outside(""), runs ? "tried to run a command" : "opened the file lock");
  }

  const at = own(secret, host)[pathname];
  if (at) {
    const text = at[1]();
    return say(visit, at[0], text, pathname.endsWith("/package.json") ? "read which version it is" : "looked at the server's own files", at[0] === JSON_TYPE ? { headers: asItIs(pathname, text) } : {});
  }
  if (!pathname.startsWith("/@fs/")) return null;

  // Any file of the machine: only once the lock is open, or by one of the older tricks.
  const path = opened(pathname).slice(4).replace(/::\$data$/i, "").replace(/\/{2,}/g, "/").split("?")[0];
  const keyAt = (place) => (planting && planting.lures.password(null, planting.who, place)) || "";
  const key = has("api") ? keyAt("vite") : "";
  const cloud = has("cloud") && names.backup ? keyAt("cloud") : "";
  const file = path.length > 300 ? null : fileOf(path, { secret, host, names, key, cloud, who: visit.who });
  const trick = TRICK.test(`${pathname}${search}`);
  const inside = path.startsWith(`${rootOf()}/`);
  const isEnv = path === `${rootOf()}/.env`;
  if (!file) return say(visit, "", "", "asked for a file that is not there", { status: 404, headers: bare });
  if ((isEnv || !(inside || open)) && !trick) return say(visit, "", refused(path), "was refused a file", REFUSED);
  if (state.files >= VITE_FILES) return say(visit, "", refused(path), "past its files for the day", REFUSED);
  visit.next = { ...state, files: state.files + 1 };
  const body = file[1]();
  const more = { quick: false, holdMs: VITE_WAYS[variant].holdMs, ...(file[2] || (key && body.includes(key)) ? { lure: { shown: ["P1"], note: "", place: file[2] || "vite" } } : {}) };
  const what = `${open && !trick ? "read a file" : "read a file by an older trick"}, number ${state.files + 1}`;
  // As the server wraps a file that it is asked to hand over as a module.
  if (/\.wasm\?init/i.test(`${pathname}${search}`)) return say(visit, SCRIPT, `import initWasm from "/@id/__x00__vite/wasm-helper.js"; export default opts => initWasm(opts, "data:application/octet-stream;base64,${base64(body)}")\n`, what, more);
  if (RAW.test(search)) return say(visit, SCRIPT, `export default ${JSON.stringify(body)}\n`, what, more);
  const marks = asItIs(path, body, isEnv ? writtenAt("/.env.staging") : undefined);
  return say(visit, file[0], body, what, { ...more, headers: file[0] ? marks : { ...marks, "content-security-policy": "default-src 'none'; sandbox" } });
}

// For what is sent to the back door of an earlier attack, from sent.js. What came is
// kept for the owner, and never looked into here.
export function viteReply(sent, ctx) {
  const { visit } = ctx;
  if (!visit || visit.part !== "vite" || visit.closed || visit.over) return ctx.attack ? { ...exploitDecoy(ctx.attack), family: "exploit" } : null;
  const had = (visit.row && visit.row.state) || {};
  const open = Number.isInteger(had.open) && had.open > visit.now - DAY && had.open <= visit.now;
  visit.next = { ...had, open: open ? had.open : 0 };
  if (!open) return attack(visit, "", "", "looked for a back door", { status: 404, headers: bare });
  return attack(visit, "text/plain", `RCE_B64:${base64("ALIVE")}\n`, "talked to a back door");
}
