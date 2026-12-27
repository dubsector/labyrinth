// The made-up company's API: a description of it that anybody can fetch, a page
// that shows the description, and records behind every address in it. Only on a
// site with Minotaur mode on whose owner switched this on too (sites-list.js),
// and only where the site itself has nothing. Never for a site that has an API
// of its own: an old copy of its app could take these records for real ones.
//
// The description is the lure. Whoever reads it walks through the lists, finds
// that every record names others that are there as well, and then comes to the
// doors that ask for a key. The key is one of the marked passwords that the
// other decoys hold (lures.js), so whoever gets in has shown that it reads what
// it takes and uses it.
//
// Nothing is stored: a record is worked out from its number. The rules at the
// top of decoys.js hold here too: people have first names only, every address is
// on a domain set aside for examples, and there are no phone numbers, streets or
// cards. Only what routeOf() below knows is answered. Any other path under /api/
// gets the site's own 404. No text that a client sends is kept or repeated.
import { hmac } from "./hmac.js";
import { HTML, dayOf } from "./decoys.js";
import { has, mailOf, world } from "./world.js";
import { startJob, jobAt } from "./jobs.js";
import { accounts } from "./signin.js";
import { adminKey } from "./repository.js";
import { placeNumber } from "./planted.js";
import { API_BOX, addressIn, boxDecoy, inBox } from "./fetch-box.js";
import { inLine, lineDecoy } from "./line.js";
import { inWords, waitOf } from "./waits.js";
import { perPage } from "./wording.js";

const JSON_TYPE = "application/json; charset=utf-8";
const CUSTOMERS = 2400;
const FIRST_CUSTOMER = 1001;
const MOST_ORDERS = 40000;
const EXPORTED = 500;
// The newest orders that no invoice was written for yet.
const UNBILLED = 14;

// ---- which addresses there are ----------------------------------------------------

const DESCRIPTIONS = {
  "/swagger.json": "2",
  "/api/swagger.json": "2",
  "/v2/api-docs": "2",
  "/swagger/v1/swagger.json": "2",
  "/api/v1/swagger.json": "2",
  "/openapi.json": "3",
  "/api/openapi.json": "3",
  "/v3/api-docs": "3",
  "/api-docs": "3",
  "/api/v1/openapi.json": "3",
  "/swagger.yaml": "2y",
  "/swagger.yml": "2y",
  "/openapi.yaml": "3y",
  "/openapi.yml": "3y",
};
const PAGES = new Set(["/swagger-ui.html", "/swagger", "/swagger/", "/swagger/index.html", "/swagger-ui", "/swagger-ui/", "/swagger-ui/index.html", "/api/swagger-ui.html"]);
// Settings that scanners ask an API for by these names. They get the settings
// file that /api/config.json gets anyway (fileDecoy in decoys.js), and with it
// the key.
const SETTINGS = new Set(["/api/config", "/api/settings", "/api/env", "/api/appsettings.json", "/api/runtime-config.json"]);
// The last is the one the documents name. It has the same in it.
export const isSettings = (pathname) => SETTINGS.has(pathname) || (pathname === "/config/settings.json" && has("portal"));

const CALLS = [
  { path: "/users", what: "users", title: "List the users", many: "User" },
  { path: "/users/{id}", what: "users", title: "Get a user", one: "User" },
  { path: "/customers", what: "customers", title: "List the customers", many: "Customer" },
  { path: "/customers/{id}", what: "customers", title: "Get a customer", one: "Customer" },
  { path: "/customers/{id}/orders", what: "customer orders", title: "List the orders of a customer", many: "Order" },
  { path: "/orders", what: "orders", title: "List the orders", many: "Order", shut: true },
  { path: "/orders/{id}", what: "orders", title: "Get an order", one: "Order", shut: true },
  { path: "/invoices", what: "invoices", title: "List the invoices", many: "Invoice", shut: true },
  { path: "/invoices/{id}", what: "invoices", title: "Get an invoice", one: "Invoice", shut: true },
  { path: "/export/customers.csv", what: "export", title: "Export the customers, prepared as a job", shut: true, job: true },
  { path: "/export/invoices.csv", what: "line", title: "Export all invoices", part: "line", line: true },
  { path: "/queue/{id}", what: "line", title: "Where an export is in the line", part: "line", again: true },
  { path: "/import/{id}", what: "import", title: "Where an import is", part: "import", again: true },
  { path: "/payouts", what: "payouts", title: "List the payouts to customers", shut: true, part: "circle" },
  { path: "/admin/keys", what: "keys", title: "List the API keys", many: "Key", shut: true },
  { path: "/admin/accounts", what: "accounts", title: "List the service accounts", many: "Account", shut: true, company: true },
];
// Some are only there where the whole company is (signin.js).
const isThere = (c) => (!c.company || world.story) && (!c.part || has(c.part));
const calls = () => CALLS.filter(isThere);
const SENDS = [
  { path: "/auth/login", method: "post", title: "Sign in and get a token" },
  { path: "/keys/renew", method: "post", title: "Renew a key that ran out", shut: true, part: "renew", bare: true, about: "A key is good for a few minutes at a time. Answers with a new one." },
  { path: "/orders", method: "post", title: "Create an order", shut: true },
  { path: "/import/orders", method: "post", title: "Import orders from an address", part: "import", line: true, sends: { type: "object", properties: { url: { type: "string" } } }, about: "Takes the address of a file with orders, which the server fetches. Answers with a job and where to look. No key is asked for yet." },
  { path: "/export", method: "post", title: "Start an export of the customers", shut: true, job: true },
  { path: "/customers/{id}", method: "put", title: "Change a customer", shut: true },
  { path: "/customers/{id}", method: "delete", title: "Delete a customer", shut: true },
];
const sends = () => SENDS.filter(isThere);
const BASE = "/api/v1";
// The same calls as a list, for whoever else names them (leftovers.js).
export const apiRoutes = () => [...calls().map((c) => ["GET", c]), ...sends().map((c) => [c.method.toUpperCase(), c])].map(([method, c]) => [method, `${BASE}${c.path}`, c.title]);
const ROUTE = /^\/api\/v1\/(?:(users|customers|orders|invoices)(?:\/([1-9]\d{0,7}))?|(customers)\/([1-9]\d{0,7})\/orders|(export\/customers\.csv)|(admin\/keys)|(admin\/accounts)|export\/([0-9a-f]{20})(\/customers\.csv)?|(admin\/export)(?:\/([0-9a-f]{20})(\/accounts\.csv)?)?)\/?$/;
// The export of all invoices, which never gets ready (line.js).
const LINE = /^\/api\/v1\/(?:export\/invoices\.csv|queue\/([1-9]\d{3}))\/?$/;
export const LOGIN = `${BASE}/auth/login`;
// What a request may send something to (sent.js).
export const API_SENDS = /^\/api\/v1\/(?:auth\/login|orders|export|admin\/export|customers\/[1-9]\d{0,7})\/?$/;

function routeOf(pathname) {
  const m = ROUTE.exec(pathname);
  if (!m) return null;
  if (m[3]) return { what: "customer orders", id: Number(m[4]) };
  if (m[5]) return { what: "export" };
  if (m[6]) return { what: "keys" };
  if (m[7]) return world.story ? { what: "accounts" } : null;
  // Only the history of the repository speaks of this one (repository.js).
  if (m[10]) return world.story ? { what: "admin export", job: m[11] || "", file: Boolean(m[12]) } : null;
  if (m[8]) return { what: "job", job: m[8], file: Boolean(m[9]) };
  return { what: m[1], id: m[2] ? Number(m[2]) : 0 };
}
const isLong = (route) => Boolean(route.id && route.what !== "customer orders") || ["keys", "accounts", "export"].includes(route.what);
const SHUT = new Set([...CALLS.filter((c) => c.shut).map((c) => c.what), "job", "admin export"]);

// ---- the records --------------------------------------------------------------------

function mix(a, b) {
  let h = Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b) ^ world.salt;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
}
const NAMES = "Ada Alba Anton Arno Basil Bela Bodo Cara Cleo Conrad Cora Dora Edgar Ella Emil Enzo Erwin Eva Flora Franz Gerda Gil Greta Hedda Henrik Hilda Ida Igor Ilse Iris Jana Joel Kaspar Klara Leif Lena Lino Lotte Luis Mara Mats Mina Moritz Nele Nico Nora Otto Paul Pia Rasmus Rita Ronja Sigrid Sven Tilda Timo Ulla Viktor Wilma Xenia Yara Zeno".split(" ");
const DEPOTS = ["Depot", "Warehouse", "Branch", "Store", "Workshop", "Yard"];
const TERMS = ["14 days", "30 days", "30 days", "60 days", "prepaid"];
const PLAIN_PRODUCTS = ["Standard item", "Spare part", "Service visit", "Small parts box", "Yearly plan"];

// How long it is from one order to the next, and with it how many there are by
// now. Like the tickets of the intranet, there are more as time goes by.
const step = () => Math.round(world.every * 0.7);
export const totalOrders = (now) => Math.max(UNBILLED + 1, Math.min(MOST_ORDERS, Math.floor((now / 1000 - world.opened) / step())));
export const totalInvoices = (now) => totalOrders(now) - UNBILLED;
// Orders go round all customers in steps that reach every one of them, so the
// customer of an order and the orders of a customer are both worked out at once.
const STRIDE = 1367;
const BACK = 1703; // STRIDE * BACK = 1 more than a multiple of CUSTOMERS
// One customer has far more of them than the others: the one whose portal opens (portal.js).
const BUSY = 97;
const busyOne = () => 1 + ((world.salt >>> 3) % CUSTOMERS);
// One order in each run of that many, at no regular distance.
const busyIn = (run) => run * BUSY + 1 + (mix(run, 51) % BUSY);
const isBusy = (n) => has("portal") && n === busyIn(Math.floor((n - 1) / BUSY));
const customerOf = (n) => (isBusy(n) ? busyOne() : turnOf(n));
const turnOf = (n) => ((n * STRIDE + (world.salt % CUSTOMERS)) % CUSTOMERS) + 1;
const firstOrderOf = (c) => (((c - 1 - (world.salt % CUSTOMERS) + CUSTOMERS) * BACK) % CUSTOMERS) || CUSTOMERS;
const orderedAt = (n) => world.opened + n * step() + (mix(n, 41) % 3600);
const stamp = (seconds) => `${dayOf(seconds)}T${new Date(seconds * 1000).toISOString().slice(11, 19)}Z`;

// When somebody was last there: on one of the last days, in the morning.
const lastLogin = (n, now) => (Math.floor(now / 86400000) - 1 - (mix(n, 12) % 4)) * 86400 + 25200 + (mix(n, 13) % 36000);
// The day a key of the services was last used, the first one the latest.
export const keyUsed = (i, now) => dayOf(orderedAt(totalOrders(now) - i * 9));

const user = (n, now) => {
  const [name, title] = world.staff[n - 1];
  const role = n === 1 ? "admin" : "member";
  return { id: n, name, email: mailOf(name), role, title, active: true, last_login: stamp(lastLogin(n, now)) };
};
const contact = (n) => NAMES[mix(n, 21) % NAMES.length];
const customer = (n) => ({
  id: FIRST_CUSTOMER + n - 1,
  name: `${DEPOTS[mix(n, 22) % DEPOTS.length]} ${FIRST_CUSTOMER + n - 1}`,
  contact: contact(n),
  email: `${contact(n).toLowerCase()}.${FIRST_CUSTOMER + n - 1}@example.${["com", "net", "org"][mix(n, 23) % 3]}`,
  account_manager_id: 1 + (mix(n, 24) % world.staff.length),
  terms: TERMS[mix(n, 25) % TERMS.length],
  credit_limit: 500 * (1 + (mix(n, 26) % 60)),
  since: dayOf(world.opened - 86400 * (mix(n, 27) % 1400)),
});
// The first invoices are the ones that GraphQL knows (graphql.js).
const FIRST_TOTALS = [4120, 1890, 26450, 730];
export const firstTotals = () => FIRST_TOTALS.map((sum) => sum + 10 * (world.salt % 97));
const totalOf = (n) => (n <= FIRST_TOTALS.length ? firstTotals()[n - 1] : 40 + (mix(n, 31) % 480) * (1 + (mix(n, 32) % 9)));
const openInvoice = (n, now) => n === 3 || (n > FIRST_TOTALS.length && n > totalInvoices(now) - 90 && mix(n, 33) % 3 !== 0);
const orderNumber = (n) => world.order + n - 1;
const invoiceNumber = (n) => world.invoice + n - 1;
const order = (n, now) => {
  const billed = n <= totalInvoices(now);
  const products = world.products.length ? world.products : PLAIN_PRODUCTS;
  const lines = Array.from({ length: 1 + (mix(n, 34) % 3) }, (unused, i) => ({ item: products[mix(n, 35 + i) % products.length], quantity: 1 + (mix(n, 45 + i) % 24) }));
  return {
    id: orderNumber(n),
    number: `${world.orderWord}-${orderNumber(n)}`,
    customer_id: FIRST_CUSTOMER + customerOf(n) - 1,
    status: billed ? "shipped" : n % 2 ? "open" : "packed",
    ordered_at: stamp(orderedAt(n)),
    lines,
    total: totalOf(n),
    invoice_id: billed ? invoiceNumber(n) : null,
  };
};
const invoice = (n, now) => ({
  id: invoiceNumber(n),
  number: `${world.invoiceWord}-${invoiceNumber(n)}`,
  order_id: orderNumber(n),
  customer_id: FIRST_CUSTOMER + customerOf(n) - 1,
  user_id: ((n - 1) % world.users.length) + 1,
  status: openInvoice(n, now) ? "open" : "paid",
  issued: dayOf(orderedAt(n) + 86400),
  total: totalOf(n),
});

// How many there are of each, which number the first has, and how to make one.
// How many there are of each, which number the first has, and how to make one.
// The newest order and invoice come first in their lists.
function shelf(what, now) {
  if (what === "users") return { count: world.staff.length, first: 1, make: (n) => user(n, now) };
  if (what === "customers") return { count: CUSTOMERS, first: FIRST_CUSTOMER, make: customer };
  if (what === "orders") return { count: totalOrders(now), first: world.order, make: (n) => order(n, now), newest: true };
  return { count: totalInvoices(now), first: world.invoice, make: (n) => invoice(n, now), newest: true };
}
// One page of a list, for the module that gives other pages than these (renew.js).
export function recordsAt(what, page, size, now) {
  const { count, make, newest } = shelf(what, now);
  const { data, total } = listed(count, page, (i) => make(newest ? count - i + 1 : i), size);
  return { data, total };
}
// The orders of a customer, by their numbers, the oldest first.
function ordersOf(c, now) {
  const most = totalOrders(now);
  const out = [];
  for (let n = firstOrderOf(c); n <= most; n += CUSTOMERS) if (!isBusy(n)) out.push(n);
  if (has("portal") && c === busyOne()) for (let run = 0; busyIn(run) <= most; run++) out.push(busyIn(run));
  return out.sort((a, b) => a - b);
}
// What the portal shows of its one customer: the newest of its records, as they are here.
export function busiest(now) {
  const theirs = ordersOf(busyOne(), now).reverse();
  return { customer: customer(busyOne()), orders: theirs.slice(0, 20).map((n) => order(n, now)), invoices: theirs.filter((n) => n <= totalInvoices(now)).slice(0, 12).map((n) => invoice(n, now)) };
}
const pageOf = (url) => {
  const said = url.searchParams.get("page");
  return said && /^[1-9]\d{0,5}$/.test(said) ? Number(said) : 1;
};
function listed(count, page, make, size = perPage()) {
  const from = (page - 1) * size;
  const data = [];
  for (let i = from; i < Math.min(count, from + size); i++) data.push(make(i + 1));
  return { data, page, per_page: size, pages: Math.ceil(count / size), total: count };
}

// ---- who may come in --------------------------------------------------------------

const TOKEN = /^ex_([0-9a-f]{8})([0-9a-f]{16})$/;
const text = new TextEncoder();
const hex = (bytes, from, to) => Array.from(bytes.subarray(from, to), (b) => b.toString(16).padStart(2, "0")).join("");
const DAY = 86400000;
// A token of ours says by itself that it is one. It counts on its own site, on
// the day it was given out and the day after.
const tokenFor = (secret, host, nonce, day) => `ex_${nonce}${hex(hmac(secret, text.encode(`api token|${host}|${day}|${nonce}`)), 0, 8)}`;
const ownHost = (url, home) => (home || url.hostname).toLowerCase().replace(/^www\./, "");
function ownToken(value, secret, host, now) {
  const m = TOKEN.exec(value);
  const today = Math.floor(now / DAY);
  return Boolean(m) && [today, today - 1].some((day) => tokenFor(secret, host, m[1], day) === value);
}

// What a request shows to be let in: { by, value } for the first of them. Only
// where it was and how long it is ever gets written down.
const IN_ADDRESS = ["api_key", "apikey", "api-key", "key", "token", "access_token"];
export function shownKey(request, url) {
  for (const name of ["x-api-key", "api-key", "x-auth-token"]) {
    const value = request.headers.get(name);
    if (value) return { by: "key", value: value.slice(0, 1000) };
  }
  const auth = request.headers.get("authorization");
  if (auth) {
    const [, scheme, value] = /^(bearer|basic|token|apikey)\s+(.*)$/i.exec(auth.slice(0, 1000)) || [null, "", auth.slice(0, 1000)];
    if (/^basic$/i.test(scheme)) {
      try {
        return { by: "basic", value: atob(value) };
      } catch {
        return { by: "basic", value: "" };
      }
    }
    return { by: "bearer", value };
  }
  for (const name of IN_ADDRESS) {
    const value = url.searchParams.get(name);
    if (value) return { by: "address", value: value.slice(0, 1000) };
  }
  return null;
}

export const showsKey = (request) => shownKey(request, new URL(request.url)) !== null;

// "open": a key that opens, and whose it is. "shut": none shown. "wrong".
export function doorFor(request, url, { secret, now, planting, host }) {
  const shown = shownKey(request, url);
  if (!shown) return { door: "shut", said: "no key", via: null };
  if (world.story && shown.value.includes(adminKey(secret, ownHost(url, host)))) return { door: "open", key: shown.value, via: null, admin: true, used: { place: placeNumber("history"), tag: 0 }, said: `the key from the repository's history by ${shown.by}` };
  const via = planting ? planting.lures.marked(shown.value, planting.who) : null;
  const token = !via && ownToken(shown.value, secret, ownHost(url, host), now);
  // One that was changed since opens nothing, like any old password.
  const opens = token || Boolean(via && !via.old);
  return { door: opens ? "open" : "wrong", key: opens ? shown.value : "", via, said: `${opens ? (token ? "our token" : "marked key") : via ? "old marked key" : "wrong key"} by ${shown.by}, ${shown.value.length} long` };
}

// ---- the answers ------------------------------------------------------------------

const say = (status, body, more = {}) => ({ kind: "rest", type: JSON_TYPE, status, body: `${JSON.stringify(body, null, 1)}\n`, family: "api", ...more });
// What a walk through all of it is after, the records one by one, the keys and the
// export, is held for as long as this bot allows, and so is being told no there.
export const turnedAway = (door, more = { quick: true }) =>
  door.door === "shut"
    ? say(401, { error: "api key required" }, { ...more, action: "asked for a key" })
    : say(403, { error: "key not valid" }, { ...more, action: door.said });

// An export is prepared first (jobs.js): the answer is where to ask for it.
// The accounts have one of their own, for the admin key alone, and there the maze ends.
const jobPath = (job, admin) => `${BASE}/${admin ? "admin/" : ""}export/${job}`;
const jobHost = (url, host, admin) => `${ownHost(url, host)}${admin ? "|admin" : ""}`;
function exportStarted(door, url, { secret, host, now }, look, admin = false) {
  if (admin && !door.admin) return say(403, { error: "this needs the admin key" }, { quick: true, action: `wanted the admin export with ${door.said}` });
  const { job, again } = startJob({ secret, host: jobHost(url, host, admin), key: door.key, now, look });
  return say(202, { id: job, state: "queued", status_url: jobPath(job, admin), retry_after: waitOf("job") }, { quick: true, action: again ? "asked for its export again" : admin ? "started the admin export with the key from the history" : "started an export", headers: { location: jobPath(job, admin), "retry-after": String(waitOf("job")) } });
}
function exportAt(route, url, { secret, host, now }, look) {
  const admin = route.what === "admin export";
  const at = jobAt(route.job, { secret, host: jobHost(url, host, admin), now, look });
  if (!at) return null;
  if (at.state === "gone") return say(410, { error: "this export is no longer kept" }, { quick: true, action: "came for an old export" });
  const later = { "retry-after": String(at.wait) };
  if (at.state === "early") return say(429, { error: "too early", retry_after: at.wait }, { quick: true, action: "did not wait for its export", headers: later });
  if (at.state === "running") {
    if (route.file) return say(409, { error: "this export is not ready" }, { quick: true, action: "wanted its export too soon", headers: later });
    return say(200, { id: route.job, state: "running", progress: at.progress, retry_after: at.wait }, { quick: true, action: `export at ${at.progress} of 100`, headers: later });
  }
  if (!route.file) return say(200, { id: route.job, state: "done", progress: 100, rows: admin ? accountRows(now).length : EXPORTED, download_url: `${jobPath(route.job, admin)}/${admin ? "accounts" : "customers"}.csv` }, { quick: true, action: "waited for its export to the end" });
  if (admin) return { kind: "rest", type: "text/csv; charset=utf-8", body: `id,name,role,last_login\n${accountRows(now).join("\n")}\n`, family: "api", action: "took the admin export, the end of the maze", headers: { "content-disposition": 'attachment; filename="accounts.csv"' } };
  const rows = ["id,name,contact,email,terms,credit_limit,since"];
  for (let n = 1; n <= EXPORTED; n++) {
    const c = customer(n);
    rows.push([c.id, c.name, c.contact, c.email, c.terms, c.credit_limit, c.since].join(","));
  }
  return { kind: "rest", type: "text/csv; charset=utf-8", body: `${rows.join("\n")}\n`, family: "api", long: true, action: "took its export", headers: { "content-disposition": 'attachment; filename="customers.csv"' } };
}

// The other export: no key is asked for, and it never gets ready.
function lineAnswer(id, url, { secret, visit }) {
  const said = has("line") && has("api") ? inLine(visit, { secret, id, again: url.searchParams.get("again") === "1" }) : null;
  if (!said) return null;
  const its = lineDecoy(visit, said);
  const at = `${BASE}/queue/${said.id}`;
  const more = { ...its, headers: { ...(said.state === "none" ? {} : { "retry-after": String(said.wait) }), ...(id || !said.holdMs ? {} : { location: at }) } };
  if (!said.holdMs) return { decoy: say(its.status, { error: said.say }, more), via: null };
  if (said.asks) return { decoy: say(200, { id: said.id, state: said.state, position: said.place, message: said.say, question: said.asks, again_url: `${BASE}/export/invoices.csv?again=1` }, more), via: null };
  return { decoy: say(id ? 200 : 202, { id: said.id, state: said.state, ...(said.progress ? { progress: said.progress } : { position: said.place }), message: said.say, status_url: at, retry_after: said.wait }, more), via: null };
}

// The box for an address (fetch-box.js).
function importAnswer(id, url, { secret, host, visit }, sent) {
  const said = has("import") && has("api") ? inBox(visit, { secret, host: ownHost(url, host), id, address: addressIn(url, sent) }) : null;
  if (!said) return null;
  const its = boxDecoy(visit, said);
  const at = `${BASE}/import/${said.id}`;
  if (its.status) return { decoy: say(its.status, { error: said.say }, its), via: null };
  const headers = said.wait ? { "retry-after": String(said.wait), ...(id ? {} : { location: at }) } : {};
  return { decoy: say(id ? 200 : 202, { id: said.id, state: said.state, ...(said.place ? { position: said.place } : {}), message: said.say, status_url: at, ...(said.wait ? { retry_after: said.wait } : {}) }, { ...its, headers }), via: null };
}
export function apiImport(sent, ctx) {
  const made = importAnswer(0, ctx.url, ctx, sent);
  return made && made.decoy;
}

// Everybody who works there and a job for each server. Nothing in it leads anywhere.
const accountRows = (now) => [...world.staff, ...world.servers.map(([name]) => [`job-${name}`, "service"])].map(([name, role], i) => `${i + 1},${name},${role},${dayOf(i < world.staff.length ? lastLogin(i + 1, now) : now / 1000 - 86400 * (1 + (mix(i, 71) % 3)))}`);

// Where the API is described, for whoever wants to know who read it (reaction.js).
export const DESCRIPTION_PATHS = Object.keys(DESCRIPTIONS);

// The answer to a GET, or null where there is nothing: { decoy, via }.
//   ctx: { secret, now, planting, host } - planting as in trap.js, or null, and
//        the domain that a name like api.example.com belongs to
export function apiDecoy(request, url, ctx) {
  const got = answered(request, url, ctx);
  return got && ctx.used ? { ...got, decoy: { ...got.decoy, used: ctx.used } } : got;
}
function answered(request, url, ctx) {
  const { pathname } = url;
  if (Object.hasOwn(DESCRIPTIONS, pathname)) return { decoy: { kind: "rest", type: DESCRIPTIONS[pathname].endsWith("y") ? "application/yaml; charset=utf-8" : JSON_TYPE, body: described()[DESCRIPTIONS[pathname]], leads: 0 }, via: null };
  if (PAGES.has(pathname)) {
    // Old pages of this kind loaded a file from wherever the address said.
    const tried = ["url", "configUrl", "urls.primaryName"].some((name) => url.searchParams.has(name));
    return { decoy: { kind: "rest", type: HTML, styled: true, body: described().page, leads: 0, ...(tried ? { family: "api", action: "tried to load a file into the page" } : {}) }, via: null };
  }
  const line = LINE.exec(pathname);
  if (line) return lineAnswer(Number(line[1] || 0), url, ctx);
  const box = API_BOX.exec(pathname);
  if (box) return importAnswer(Number(box[1] || 0), url, ctx);
  const route = routeOf(pathname);
  if (!route) return null;
  const { now } = ctx;
  const door = doorFor(request, url, ctx);
  ctx.used = door.used;
  const told = door.door === "shut" ? {} : { family: "api", action: door.said };
  const via = door.via;

  // There is no such record, whoever asks.
  let row = null;
  if (route.id) {
    const { count, first, make } = shelf(route.what === "customer orders" ? "customers" : route.what, now);
    const n = route.id - first + 1;
    if (n < 1 || n > count) return null;
    row = { n, make };
  }
  if (SHUT.has(route.what) && door.door !== "open") return { decoy: turnedAway(door, isLong(route) ? { long: true } : undefined), via };
  const good = (body, more) => ({ decoy: { kind: "rest", type: JSON_TYPE, body: `${JSON.stringify(body, null, 1)}\n`, ...told, ...more }, via });

  if (route.what === "customer orders") {
    const theirs = ordersOf(row.n, now);
    return good(listed(theirs.length, pageOf(url), (i) => order(theirs[i - 1], now)), { leads: pageOf(url) - 1 });
  }
  if (row) return good(row.make(row.n), { long: true });
  if (route.what === "export") return { decoy: exportStarted(door, url, ctx, request.method === "HEAD"), via };
  if (route.what === "admin export" && !(route.job && door.admin)) return { decoy: exportStarted(door, url, ctx, request.method === "HEAD", true), via };
  if (route.what === "job" || route.what === "admin export") {
    const decoy = exportAt(route, url, ctx, request.method === "HEAD");
    return decoy && { decoy, via };
  }
  if (route.what === "accounts") {
    const list = accounts(ctx.secret, ownHost(url, ctx.host), ctx.tag);
    return good({ data: list, page: 1, per_page: perPage(), pages: 1, total: list.length }, { long: true, action: "read the service accounts", plants: "accounts" });
  }
  if (route.what === "keys") {
    // The one that was used, and the next one for whoever came this far.
    const next = ctx.planting && via ? ctx.planting.lures.password(via, ctx.planting.who, "keys") : null;
    const keys = ["billing-sync", "nightly-import", "support-desk"].map((name, i) => ({ id: i + 1, name, scope: i ? "read" : "read write", last_used: keyUsed(i, now), key: i === 0 && next ? next : null }));
    return good({ data: keys, page: 1, per_page: perPage(), pages: 1, total: keys.length }, { long: true, ...(next ? { lure: { shown: ["P1"], note: "", place: "keys" } } : {}) });
  }
  const { count, make, newest } = shelf(route.what, now);
  return good(listed(count, pageOf(url), (i) => make(newest ? count - i + 1 : i)), { leads: pageOf(url) - 1 });
}

// The answer to something that was sent. The body is only looked at for a
// sign-in, and then only for whether it is one. One guess in a few is right.
const RIGHT_ONE_IN = 12;
const EAGER_ONE_IN = 5;
export function apiReply(sent, ctx) {
  const now = ctx.seconds * 1000;
  const url = ctx.url;
  if (url.pathname.replace(/\/$/, "") === LOGIN) {
    if (sent.method !== "POST" || !sent.read || !sent.text) return say(400, { error: "username and password required" }, { quick: true, action: "sign-in without a password" });
    let h = 0;
    for (let i = 0; i < sent.text.length; i++) h = Math.imul(h ^ sent.text.charCodeAt(i), 0x01000193) >>> 0;
    const right = Boolean(ctx.via && !ctx.via.old) || mix(h, 51) % (ctx.voice === "eager" ? EAGER_ONE_IN : RIGHT_ONE_IN) === 0;
    if (!right) return say(401, { error: "username or password not valid" }, { slow: true, action: "sign-in refused" });
    const day = Math.floor(now / DAY);
    const nonce = hex(hmac(ctx.secret, text.encode(`api nonce|${ctx.who}|${day}`)), 0, 4);
    return say(200, { token: tokenFor(ctx.secret, ownHost(url, ctx.host), nonce, day), token_type: "Bearer", expires_in: 86400 }, { slow: true, action: ctx.via ? "signed in with a marked password" : "signed in" });
  }
  const id = /\/customers\/(\d+)/.exec(url.pathname);
  if (id && (Number(id[1]) < FIRST_CUSTOMER || Number(id[1]) >= FIRST_CUSTOMER + CUSTOMERS)) return null;
  const door = doorFor(ctx.request, url, { secret: ctx.secret, now, planting: ctx.planting, host: ctx.host });
  const using = (decoy) => (door.used ? { ...decoy, used: door.used } : decoy);
  const admin = /\/admin\/export\/?$/.test(url.pathname);
  if (admin && !world.story) return null;
  if (door.door === "open" && /\/export\/?$/.test(url.pathname)) return sent.method === "POST" ? using(exportStarted(door, url, { secret: ctx.secret, host: ctx.host, now }, false, admin)) : null;
  return door.door === "open" ? using(say(403, { error: "this key is read only", ...(has("circle") && { message: "The key for writing is in the settings file.", url: `${BASE}/payouts/settings` }) }, { quick: true, action: `tried a change with ${door.said}` })) : turnedAway(door);
}

// ---- the description ---------------------------------------------------------------

const FIELDS = {
  User: { id: "integer", name: "string", email: "string", role: "string", title: "string", active: "boolean", last_login: "string" },
  Customer: { id: "integer", name: "string", contact: "string", email: "string", account_manager_id: "integer", terms: "string", credit_limit: "integer", since: "string" },
  Order: { id: "integer", number: "string", customer_id: "integer", status: "string", ordered_at: "string", lines: "array", total: "integer", invoice_id: "integer" },
  Invoice: { id: "integer", number: "string", order_id: "integer", customer_id: "integer", user_id: "integer", status: "string", issued: "string", total: "integer" },
  Key: { id: "integer", name: "string", scope: "string", last_used: "string", key: "string" },
};
const ACCOUNT = { id: "integer", name: "string", used_for: "string", sign_in: "string", password: "string", second_step: "string", codes: "string" };
const fields = () => (world.story ? { ...FIELDS, Account: ACCOUNT } : FIELDS);
const jobSaid = () => `Answers with the address of a job. The file is ready after about ${inWords(waitOf("ready"))} minutes. One export for each key at a time.`;
// Where a key is said to be. That is where one is: decoys of that name hold it.
const KEY_IS = "Until each client has a key of its own, this is the value of APP_ADMIN_PASSWORD in the .env file of the app.";
const LINED = "Puts the export in the line and answers with its place and where to look. The line itself asks for no key yet, the lists do. To be closed with the next release.";
const FORGOTTEN = "No key is asked for yet. To be closed with the next release.";
const firstId = (path) => (path.startsWith("/users") ? 1 : path.startsWith("/queue") || path.startsWith("/import") ? 1000 + (world.salt % 9000) : path.startsWith("/customers") ? FIRST_CUSTOMER : path.startsWith("/orders") ? world.order : world.invoice);
const titleOf = () => `${world.name} API`;

function spec(three) {
  const ref = (name) => ({ $ref: `#/${three ? "components/schemas" : "definitions"}/${name}` });
  const typed = (type) => (type === "array" ? { type, items: { type: "object" } } : { type });
  const answer = (description, schema) => (!schema ? { description } : three ? { description, content: { "application/json": { schema } } } : { description, schema });
  const input = (name, where, type, example) => ({ name, in: where, required: where === "path", ...(three ? { schema: { type }, example } : { type, "x-example": example }) });
  const paths = {};
  const add = (call, method) => {
    const responses = {};
    if (call.many) responses[200] = answer("One page of the list", { type: "object", properties: { data: { type: "array", items: ref(call.many) }, page: { type: "integer" }, per_page: { type: "integer" }, pages: { type: "integer" }, total: { type: "integer" } } });
    else if (call.one) responses[200] = answer("OK", ref(call.one));
    else if (call.line) responses[202] = answer("In the line", { type: "object", properties: { id: { type: "integer" }, state: { type: "string" }, position: { type: "integer" }, message: { type: "string" }, status_url: { type: "string" }, retry_after: { type: "integer" } } });
    else if (call.job) responses[202] = answer("Being prepared", { type: "object", properties: { id: { type: "string" }, state: { type: "string" }, status_url: { type: "string" }, retry_after: { type: "integer" } } });
    else responses[200] = answer("OK", { type: "object" });
    if (call.shut) Object.assign(responses, { 401: answer("No key was sent"), 403: answer("The key is not valid, or may not do this") });
    const inputs = [];
    if (call.path.includes("{id}")) inputs.push(input("id", "path", "integer", firstId(call.path)));
    if (call.many && call.what !== "keys" && call.what !== "accounts") inputs.push(input("page", "query", "integer", 1));
    const op = { summary: call.title, ...(call.about ? { description: call.about } : call.job ? { description: jobSaid() } : call.again ? { description: `Look again after ${waitOf("look")} seconds.` } : call.what === "line" ? { description: LINED } : method === "get" && !call.shut ? { description: FORGOTTEN } : {}), operationId: `${method}_${call.path.replace(".csv", "").replace(/[^a-z]+/g, "_").replace(/^_|_$/g, "")}` };
    if (inputs.length) op.parameters = inputs;
    if ((method === "post" || method === "put") && !call.job && !call.bare) {
      const schema = call.sends ? call.sends : call.path === "/auth/login" ? { type: "object", properties: { username: { type: "string" }, password: { type: "string" } } } : ref(call.path === "/orders" ? "Order" : "Customer");
      if (three) op.requestBody = { required: true, content: { "application/json": { schema } } };
      else op.parameters = [...inputs, { name: "body", in: "body", required: true, schema }];
    }
    op.responses = responses;
    if (call.shut) op.security = [{ ApiKey: [] }];
    (paths[call.path] ||= {})[method] = op;
  };
  for (const call of calls()) add(call, "get");
  for (const call of sends()) add(call, call.method);
  const schemas = Object.fromEntries(Object.entries(fields()).map(([name, fields]) => [name, { type: "object", properties: Object.fromEntries(Object.entries(fields).map(([one, type]) => [one, typed(type)])) }]));
  const info = { title: titleOf(), description: "Users, customers, orders and invoices. For our own programs only.", version: world.version };
  const key = { type: "apiKey", name: "X-API-Key", in: "header", description: KEY_IS };
  return three
    ? { openapi: "3.0.3", info, servers: [{ url: BASE }], paths, components: { schemas, securitySchemes: { ApiKey: key } } }
    : { swagger: "2.0", info, basePath: BASE, consumes: ["application/json"], produces: ["application/json"], paths, securityDefinitions: { ApiKey: key }, definitions: schemas };
}

// The same as YAML. Every text stands between quotes, as JSON has it, so no
// value can be read as something else.
function yaml(value, pad = "") {
  const plain = (v) => v === null || typeof v !== "object" || !Object.keys(v).length;
  const written = (v) => JSON.stringify(v);
  const key = (k) => (/^[A-Za-z][A-Za-z_]*$/.test(k) ? k : JSON.stringify(k));
  if (Array.isArray(value)) return value.map((v) => (plain(v) ? `${pad}- ${written(v)}\n` : `${pad}- ${yaml(v, `${pad}  `).slice(pad.length + 2)}`)).join("");
  return Object.entries(value).map(([k, v]) => (plain(v) ? `${pad}${key(k)}: ${written(v)}\n` : `${pad}${key(k)}:\n${yaml(v, `${pad}  `)}`)).join("");
}

const COLORS = { get: ["#61affe", "#ebf3fb"], post: ["#49cc90", "#e8f6f0"], put: ["#fca130", "#fbf1e6"], delete: ["#f93e3e", "#fae7e7"] };
function page() {
  const all = [...calls().map((c) => ({ ...c, method: "get" })), ...sends()];
  const groups = new Map();
  for (const call of all) {
    const name = call.path.split("/")[1];
    groups.set(name, [...(groups.get(name) || []), call]);
  }
  const row = (c) => {
    const [strong, soft] = COLORS[c.method];
    const shown = `${BASE}${c.path}`;
    const path = c.method === "get" ? `<a href="${shown.replace("{id}", firstId(c.path))}">${shown}</a>` : shown;
    return `<div class="op" style="border-color:${strong};background:${soft}"><b style="background:${strong}">${c.method.toUpperCase()}</b><code>${path}</code><span>${c.title}</span>${c.shut ? "<i>X-API-Key</i>" : ""}</div>`;
  };
  const model = ([name, fields]) => `<details><summary>${name}</summary><table>${Object.entries(fields).map(([one, type]) => `<tr><td>${one}</td><td>${type}</td></tr>`).join("")}</table></details>`;
  return (
    `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>Swagger UI</title>\n<style>` +
    `body{margin:0;background:#fafafa;color:#3b4151;font:14px/1.5 sans-serif}.bar{background:#1b1b1b;color:#fff;padding:12px 24px;font-size:18px;font-weight:700}main{max-width:1100px;margin:0 auto;padding:24px}h1{font-size:34px;margin:12px 0 4px}h1 small{font-size:12px;background:#7d8492;color:#fff;border-radius:12px;padding:3px 9px;vertical-align:middle;margin-left:8px}` +
    `h2{font-size:22px;border-bottom:1px solid #d5d8de;padding:10px 0;margin:28px 0 10px;text-transform:lowercase}a{color:#3b4151}.info a{color:#4990e2}.op{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;border:1px solid;border-radius:4px;padding:6px;margin:0 0 10px}.op b{color:#fff;border-radius:3px;min-width:76px;padding:6px 0;text-align:center}` +
    `.op code{font-size:15px;font-weight:700;overflow-wrap:anywhere}.op i{margin-left:auto;font-style:normal;font-size:12px;border:1px solid #8a909c;border-radius:4px;padding:2px 8px}.auth{background:#fff;border:1px solid #d5d8de;border-radius:4px;padding:12px 16px}details{background:#f0f0f0;border-radius:4px;padding:8px 14px;margin:0 0 8px}td{padding:2px 24px 2px 0;font-family:monospace}` +
    `</style>\n</head>\n<body>\n<div class="bar">Swagger</div>\n<main>\n<div class="info">\n<h1>${titleOf()} <small>${world.version}</small></h1>\n<p>[ Base URL: ${BASE} ]<br><a href="/swagger.json">/swagger.json</a></p>\n<p>Users, customers, orders and invoices. For our own programs only.</p>\n</div>\n` +
    `<div class="auth"><b>ApiKey</b> (apiKey)<br>Name: <code>X-API-Key</code>, in: header<br>${KEY_IS}</div>\n` +
    [...groups].map(([name, calls]) => `<h2>${name}</h2>\n${calls.map(row).join("\n")}\n`).join("") +
    `<h2>Models</h2>\n${Object.entries(fields()).map(model).join("\n")}\n</main>\n</body>\n</html>\n`
  );
}

// Made once for each site.
const made = new WeakMap();
function described() {
  if (!made.has(world)) {
    const [two, three] = [spec(false), spec(true)];
    made.set(world, { 2: `${JSON.stringify(two, null, 2)}\n`, 3: `${JSON.stringify(three, null, 2)}\n`, "2y": yaml(two), "3y": yaml(three), page: page() });
  }
  return made.get(world);
}
