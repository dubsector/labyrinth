// What the made-up company left readable by mistake: the list of its container
// images, the settings page of its application, and the folder index files that a
// desktop leaves behind. Only where the whole company is made up (signin.js says
// where that is), and nowhere does anything here pretend to have a hole.
//
// Each of them ends, and each leads on. An image's settings and the settings page
// hold a key of ours that opens the made-up API (api.js), an image names the code
// repository, and a folder index names decoys that are all there.
//
// The formats are open ones that many programs write. What is said in them is the
// company's own: no program is named and no version of one, so nothing here can be
// matched to a known hole. The rules at the top of decoys.js hold here too.
import { apiRoutes } from "./api.js";
import { listing } from "./decoys.js";
import { hmac, sha256, utf8 } from "./hmac.js";
import { SHARED } from "./inside.js";
import { lastVersions, repositoryPath } from "./repository.js";
import { has, numbers, world } from "./world.js";

const DAY = 86400;
const JSON_TYPE = "application/json";
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const seeded = (secret, said) => numbers(hmac(secret, utf8(`leftover|${said}`)).reduce((h, b) => Math.imul(h ^ b, 0x01000193) >>> 0, 0x811c9dc5));
const stamp = (seconds) => new Date(seconds * 1000).toISOString().replace(/\.\d+Z$/, "Z");

const REGISTRY = /^\/v2(?:\/.{0,300})?$/;
const SETTINGS = /^\/actuator(?:\/.{0,300})?$/;
const NAMED = /^\/(backup|old|deploy|config|private|archive)\/?$/;
const FOLDER_INDEX = /^\/(?:([a-z]{1,20})\/)?\.ds_store$/;
// The lists of an API that some programs keep under the same start are not ours.
export const isLeftover = (pathname) => {
  const lower = pathname.toLowerCase();
  return (REGISTRY.test(lower) && !lower.startsWith("/v2/api-docs")) || SETTINGS.test(lower) || FOLDER_INDEX.test(lower) || NAMED.test(lower);
};

// The server that a word in its use speaks of, or the first one.
const serverFor = (use) => (world.servers.find(([, about]) => use.test(about)) || world.servers[0])[0];
const DATABASE = /database/i;
// A key for the API, marked with the place it lies in, or "" where there are none.
const keyFrom = (planting, place) => (planting && planting.lures.password(null, planting.who, place)) || "";
const planted = (key, place) => (key ? { lure: { shown: ["P1"], note: "", place } } : {});

// ---- the images -------------------------------------------------------------------------

const MORE = ["worker", "reports", "proxy", "mailer", "importer", "scheduler", "labels", "backup", "gateway", "archive"];
const INDEX_TYPE = "application/vnd.oci.image.manifest.v1+json";
const CONFIG_TYPE = "application/vnd.oci.image.config.v1+json";
const LAYER_TYPE = "application/vnd.oci.image.layer.v1.tar+gzip";

function images(secret, host) {
  const n = seeded(secret, `images|${host}`);
  const names = n.some(MORE, n.between(4, 7)).sort();
  const [major, minor] = world.version.split(".").map(Number);
  const older = (count) => {
    const out = [];
    for (let i = 0, [a, b, c] = [major, minor, n.between(0, 4)]; i < count; i++) {
      out.push(`${a}.${b}.${c}`);
      if (c > 0) c--;
      else if (b > 0) [b, c] = [b - 1, n.between(1, 4)];
      else if (a > 1) [a, b, c] = [a - 1, n.between(1, 5), n.between(0, 3)];
      else break;
    }
    return out.reverse();
  };
  return [{ name: world.app, tags: [...lastVersions().slice(1), "latest"] }, ...names.map((name) => ({ name: `${world.app}-${name}`, tags: [...older(n.between(3, 6)), "latest"] }))];
}

// One image as a tag has it: its settings, and the list that names them and the layers.
function imageAt(secret, host, image, tag, key) {
  // "latest" is the newest of the others under a second name.
  const at = Math.min(image.tags.indexOf(tag), image.tags.length - 2);
  const n = seeded(secret, `image|${host}|${image.name}|${at}`);
  const base = seeded(secret, `base|${host}|${image.name}`);
  const count = base.between(3, 6);
  // The lower layers are the same in every version, and the last two are its own.
  const layers = Array.from({ length: count }, (_, i) => {
    const from = i < count - 2 ? base : n;
    return { mediaType: LAYER_TYPE, digest: `sha256:${hex(hmac(secret, utf8(`layer|${host}|${image.name}|${i < count - 2 ? "" : at}|${i}`)))}`, size: from.between(i ? 90000 : 24000000, i ? 38000000 : 58000000) };
  });
  const created = stamp(world.cloned - (image.tags.length - 1 - at) * 9 * DAY - n.between(0, 6 * 3600));
  const start = image.name === world.app ? "app.main" : `app.${image.name.slice(world.app.length + 1)}`;
  const settings = {
    created,
    architecture: "amd64",
    os: "linux",
    config: {
      User: "app",
      WorkingDir: "/srv/app",
      Env: ["PATH=/usr/local/bin:/usr/bin:/bin", `APP_NAME=${world.app}`, `APP_VERSION=${image.tags[at]}`, `DB_HOST=${serverFor(DATABASE)}`, "API_URL=/api/v1", ...(key ? [`API_KEY=${key}`] : []), `SOURCE=https://${host}${repositoryPath()}`],
      Cmd: ["start", start],
      Labels: { source: `https://${host}${repositoryPath()}`, version: image.tags[at] },
    },
    rootfs: { type: "layers", diff_ids: layers.map((layer, i) => `sha256:${hex(hmac(secret, utf8(`unpacked|${layer.digest}|${i}`)))}`) },
    history: layers.map((_, i) => ({ created, created_by: i ? (i === layers.length - 1 ? "COPY app /srv/app" : `RUN step ${i}`) : "ADD base" })),
  };
  const config = utf8(JSON.stringify(settings));
  const configDigest = `sha256:${hex(sha256(config))}`;
  const manifest = utf8(JSON.stringify({ schemaVersion: 2, mediaType: INDEX_TYPE, config: { mediaType: CONFIG_TYPE, digest: configDigest, size: config.length }, layers }));
  return { config, configDigest, manifest, digest: `sha256:${hex(sha256(manifest))}`, layers };
}

const FORMAT = { "docker-distribution-api-version": "registry/2.0" };
const registry = (body, action, more = {}) => ({ kind: "registry", type: JSON_TYPE, family: "registry", action, body: typeof body === "string" || body instanceof Uint8Array ? body : `${JSON.stringify(body)}\n`, ...more, headers: { ...FORMAT, ...more.headers } });
const refused = (status, code, message, action, more = {}) => registry({ errors: [{ code, message }] }, action, { status, quick: true, ...more });

function registryDecoy(pathname, { secret, host, planting }) {
  if (/^\/v2\/?$/i.test(pathname)) return registry("{}", "found the image registry", { leads: true });
  const all = images(secret, host);
  if (/^\/v2\/_catalog\/?$/i.test(pathname)) return registry({ repositories: all.map((i) => i.name).sort() }, "read the list of images", { leads: true });
  const m = /^\/v2\/([a-z0-9-]{1,60})\/(tags\/list|manifests\/([A-Za-z0-9._:-]{1,80})|blobs\/(sha256:[0-9a-f]{64}))\/?$/.exec(pathname);
  if (!m) return refused(404, "NAME_UNKNOWN", "repository name not known to registry", "asked for an image that is not there");
  const image = all.find((i) => i.name === m[1]);
  if (!image) return refused(404, "NAME_UNKNOWN", "repository name not known to registry", "asked for an image that is not there");
  if (m[2] === "tags/list") return registry({ name: image.name, tags: image.tags }, "read the versions of an image", { leads: true });
  const key = keyFrom(planting, "image");
  const versions = () => image.tags.slice(0, -1).map((tag) => imageAt(secret, host, image, tag, key));
  if (m[3]) {
    const one = image.tags.includes(m[3]) ? imageAt(secret, host, image, m[3], key) : m[3].startsWith("sha256:") ? versions().find((v) => v.digest === m[3]) : null;
    if (!one) return refused(404, "MANIFEST_UNKNOWN", "manifest unknown", "asked for a version that is not there");
    return registry(one.manifest, "read what an image is made of", { type: INDEX_TYPE, leads: true, headers: { "docker-content-digest": one.digest } });
  }
  const found = versions();
  const its = found.find((v) => v.configDigest === m[4]);
  if (its) return registry(its.config, "took the settings of an image", { long: true, headers: { "docker-content-digest": m[4] }, ...planted(key, "image") });
  // The layers are the large part, and they are never sent.
  if (found.some((v) => v.layers.some((layer) => layer.digest === m[4]))) return refused(401, "UNAUTHORIZED", "authentication required", "wanted a layer of an image", { offers: ['Basic realm="Registry"'] });
  return refused(404, "BLOB_UNKNOWN", "blob unknown to registry", "asked for a layer that is not there");
}

// ---- the settings page -------------------------------------------------------------------

const FEATURES = ["orders", "invoices", "customers", "export", "import", "mail", "search", "session", "reports", "queue", "cache", "audit", "archive", "labels"];
const SWITCHES = [["enabled", (n) => n.one(["true", "true", "false"])], ["timeout-ms", (n) => String(500 * n.between(2, 60))], ["page-size", (n) => n.one(["20", "25", "50", "100"])], ["retries", (n) => String(n.between(1, 6))], ["threads", (n) => String(n.between(2, 24))], ["keep-days", (n) => n.one(["7", "14", "30", "90"])], ["starts-at", (n) => `0${n.between(1, 5)}:${n.between(10, 59)}`]];
const HIDDEN = "******";

function settingsPage(n, host, key) {
  const [db, web] = [serverFor(DATABASE), serverFor(/web|applic|order/i)];
  const values = (rows) => Object.fromEntries(rows.map(([name, value]) => [name, { value }]));
  const its = FEATURES.flatMap((f) => SWITCHES.map(([name, make]) => [`${world.app}.${f}.${name}`, make(n)]));
  return {
    activeProfiles: ["production"],
    propertySources: [
      { name: "server.ports", properties: values([["local.server.port", "8080"]]) },
      { name: "environment", properties: values([["HOSTNAME", web], ["LANG", "en_US.UTF-8"], ["TZ", "UTC"], ["HOME", "/srv/app"], ["DB_PASSWORD", HIDDEN], ["MAIL_PASSWORD", HIDDEN], ["SESSION_SECRET", HIDDEN], ["STAFF_LOGIN_URL", `https://${host}/login`], ...(key ? [["API_CLIENT", key]] : [])]) },
      { name: "application settings", properties: values([["database.host", `${db}.internal`], ["database.port", "3306"], ["database.name", world.app], ["database.username", world.app], ["database.password", HIDDEN], ["database.pool.max", String(n.between(8, 40))], ...n.some(its, n.between(46, 72)).sort(([a], [b]) => (a < b ? -1 : 1))]) },
    ],
  };
}

const settings = (body, action, more = {}) => ({ kind: "health", type: JSON_TYPE, family: "settings", action, body: `${JSON.stringify(body)}\n`, ...more });
function settingsDecoy(pathname, { secret, host, planting }) {
  const n = seeded(secret, `settings|${host}`);
  const at = pathname.toLowerCase().replace(/\/$/, "").slice("/actuator".length);
  const link = (name) => ({ href: `https://${host}/actuator${name && `/${name}`}`, templated: false });
  if (at === "") return settings({ _links: Object.fromEntries([["self", link("")], ...["health", "info", "env", "mappings"].map((name) => [name, link(name)])]) }, "found the settings page", { leads: true });
  if (at === "/health") {
    const total = n.between(80, 480) * 1e9;
    return settings({ status: "UP", components: { database: { status: "UP" }, disk: { status: "UP", details: { total, free: Math.floor((total * n.between(18, 71)) / 100) } }, queue: { status: "UP" } } }, "asked how the application is", { leads: true });
  }
  if (at === "/info") return settings({ app: { name: world.app, description: `${world.name}, orders and invoices`, version: world.version } }, "asked which version runs", { leads: true });
  if (at === "/mappings") return settings({ contexts: { [world.app]: { mappings: { routes: (has("api") ? apiRoutes() : []).map(([method, path, name]) => ({ predicate: `{${method} [${path}]}`, handler: name })) } } } }, "read the list of addresses", { leads: true });
  if (at === "/env") {
    const key = keyFrom(planting, "health");
    return settings(settingsPage(n, host, key), "read the settings", { long: true, ...planted(key, "health") });
  }
  return settings({ status: 404, error: "Not Found" }, "wanted more than the settings page has", { status: 404, quick: true });
}

// ---- the folder index files ----------------------------------------------------------------

// What the first of them names. All of it is there: test/leftovers.test.mjs asks for each.
const FOLDERS = ["backup", "files", "intranet", "old", "deploy", "config", "private", "archive"];
const FILES = [".env.bak", "backup.sql", "config.json", "backup.zip", "users.sql", "settings.json", "credentials.json", "site.tar.gz", "dump.sql.gz"];
const topOf = (secret, host) => {
  const n = seeded(secret, `folder index|${host}`);
  return { folders: ["backup", "files", ...n.some(FOLDERS.slice(2), n.between(2, 4))], files: n.some(FILES, n.between(4, 6)) };
};

export const isFolder = (pathname) => NAMED.test(pathname.toLowerCase());
// Whether a folder is one that the index file names. Those are decoys like any other,
// and show the listing that trap.js makes.
export function isNamed(pathname, secret, host) {
  const m = NAMED.exec(pathname.toLowerCase());
  return Boolean(m) && topOf(secret, host).folders.includes(m[1]);
}

// The file as a desktop writes it: a header, a table of blocks, and in one block the
// names, sorted, each with the place of its icon. 6148 bytes, as an empty one has.
export function folderIndex(names, n = numbers(7)) {
  const out = new Uint8Array(6148);
  const view = new DataView(out.buffer);
  // Every place in the file is counted from the fourth byte on.
  let at = 0;
  const u32 = (value) => (view.setUint32(at, value), (at += 4));
  const ascii = (text) => { for (const c of text) out[at++] = c.charCodeAt(0); };
  u32(1);
  ascii("Bud1");
  u32(0x1000);
  u32(0x800);
  u32(0x1000);
  // What the names are in: one block, one level, and how many there are.
  at = 4 + 0x40;
  for (const value of [2, 0, names.length, 1, 0x1000]) u32(value);
  // The names.
  at = 4 + 0x800;
  u32(0);
  u32(names.length);
  [...names].sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1)).forEach((name, i) => {
    u32(name.length);
    for (const c of name) (view.setUint16(at, c.charCodeAt(0)), (at += 2));
    ascii("Ilocblob");
    for (const value of [16, 90 + 130 * (i % 5) + n.between(0, 9), 60 + 110 * Math.floor(i / 5) + n.between(0, 9), 0xffffffff, 0xffff0000]) u32(value);
  });
  // The table of blocks: this one, the one at 0x40 and the names, each with its size as a power of two.
  at = 4 + 0x1000;
  u32(3);
  u32(0);
  for (const value of [0x1000 | 11, 0x40 | 5, 0x800 | 11]) u32(value);
  at = 4 + 0x1000 + 8 + 1024;
  u32(1);
  out[at++] = 4;
  ascii("DSDB");
  u32(1);
  // And what is free, by size.
  const free = { 5: [0x20, 0x60], 7: [0x80], 8: [0x100], 9: [0x200], 10: [0x400], 11: [0x1800] };
  for (let power = 0; power < 32; power++) {
    const list = free[power] || (power > 12 && power < 31 ? [2 ** power] : []);
    u32(list.length);
    list.forEach(u32);
  }
  return out;
}

function folderDecoy(pathname, { secret, host, ip, offered }) {
  const folder = (FOLDER_INDEX.exec(pathname.toLowerCase()) || [])[1] || "";
  const top = topOf(secret, host);
  // One level further, and only for the folders the first one names.
  if (folder && !top.folders.includes(folder)) return null;
  const inside = () => [...new Set([...listing(`/${folder}/`, { client: ip, level: 1, offered }).matchAll(/<a href="([^"?/]{1,60})\/?"/g)].map((m) => m[1]))].filter((name) => /^[\w.-]+$/.test(name) && !/^\.{1,2}$/.test(name));
  const names = folder === "files" ? Object.keys(SHARED) : folder ? inside().slice(0, 14) : [...top.folders, ...top.files];
  if (!names.length) return null;
  return { kind: "folder", type: "application/octet-stream", family: "folder index", action: folder ? "read what is in a folder" : "read what is on the server", leads: true, body: folderIndex(names, seeded(secret, `icons|${host}|${folder}`)) };
}

// Whether the part an address belongs to is there, as the owner may switch it off.
export const isOn = (pathname) => has(REGISTRY.test(pathname.toLowerCase()) ? "registry" : SETTINGS.test(pathname.toLowerCase()) ? "settings" : "folders");

// The answer to a GET, or null where there is nothing.
export function leftoverDecoy(pathname, its) {
  const lower = pathname.toLowerCase();
  if (FOLDER_INDEX.test(lower)) return folderDecoy(pathname, its);
  return SETTINGS.test(lower) ? settingsDecoy(pathname, its) : registryDecoy(pathname, its);
}
