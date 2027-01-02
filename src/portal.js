// The made-up company's portal for its customers: a sign-in, and behind it one
// customer's orders, invoices, tickets and a page with a key. Only on a host that
// is all made up, like the sign-in of the staff (signin.js), and what is said there
// holds here: guessing never works, what is typed is only compared with the
// planted login, and every failure reads the same.
//
// The one login that works lies in a settings file. The orders and invoices are
// the API's own records, so the two never differ. Everything is of a fixed size:
// 20 orders, 12 invoices, 6 tickets, one page for each of them, and one key.
import { dayOf, escapeHtml } from "./decoys.js";
import { placeNumber, plant, dig } from "./planted.js";
import { busiest } from "./api.js";
import { FRAME_MARK, has, numbers, world } from "./world.js";
import { PORTAL_BOX, addressIn, boxDecoy, inBox } from "./fetch-box.js";
import { inLine, lineDecoy } from "./line.js";
import { PORTAL_SCRIPT } from "./portal-map.js";
import { CUSTOMER, HTML_ANSWER, fieldsOf, firstStep, lockedOut, pass, readPass, secondStep, sortOf, staffPage, wasWrong } from "./signin.js";
import { waitOf } from "./waits.js";

const DOOR = /^\/portal\/?$/;
const ROOM = /^\/portal\/(home|orders|invoices|tickets|keys)(?:\/([1-9]\d{0,7}))?\/?$/;
// All invoices at once, for which there is a line (line.js).
const LINE = /^\/portal\/export(?:\/([1-9]\d{3}))?\/?$/;
// The chat, for which nobody has to sign in (assist.js).
const ASSIST = /^\/portal\/assist\/?$/;
export const ASSIST_SENDS = ASSIST;
export const PORTAL_SENDS = DOOR;
export const isPortal = (pathname) => DOOR.test(pathname) || ROOM.test(pathname) || LINE.test(pathname) || PORTAL_BOX.test(pathname) || ASSIST.test(pathname);

const COOKIE = "portal_session";
// For the settings file (trap.js), marked like every planted key.
export const customerLogin = (secret, host, tag, now) => ({ test_customer: String(busiest(now).customer.id), test_password: `cust-${plant(secret, { ...CUSTOMER(host), place: placeNumber("json"), tag })}` });
const readLogin = (secret, host, { username = "", password = "" }, id) => (username.trim() === String(id) && /^cust-/.test(password) ? dig(secret, CUSTOMER(host), password.slice(5)) : null);

// Whether somebody is signed in.
export const inPortal = (request, secret, home, now) => Boolean(readPass(secret, home.toLowerCase().replace(/^www\./, ""), "portal", (new RegExp(`(?:^|;\\s*)${COOKIE}=([^;\\s]{1,80})`).exec(request.headers.get("cookie") || "") || [])[1], Math.floor(now / 1000)));

// In the frame of the site's own pages where the story has one.
const drawn = (title, body) => {
  const { frame } = world.story;
  return frame ? frame.replace(FRAME_MARK, () => body) : staffPage(title, body, true);
};
const answer = (body, more = {}) => ({ ...HTML_ANSWER, kind: "login", family: "portal", framed: true, body, ...more });
const goTo = (status, where, action, headers = {}) => answer(drawn("Moved", `<p><a href="${where}">Continue</a></p>`), { status, quick: true, action, headers: { location: where, ...headers } });
const table = (head, rows) => `<table>\n<thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead>\n<tbody>\n${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("\n")}\n</tbody>\n</table>`;
const money = (n) => n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

const door = (line = "") =>
  drawn(
    "Customer sign-in",
    `<div class="two">\n<form class="card" method="post" action="/portal">\n<h1>Customer sign-in</h1>\n<p>Orders, invoices, tickets and your API keys.</p>\n${line ? `<p class="bad">${line}</p>\n` : ""}<label for="u">Customer number</label>\n<input id="u" name="username" autocomplete="off">\n<label for="p">Password</label>\n<input id="p" name="password" type="password" autocomplete="off">\n<button type="submit">Sign in</button>\n<p class="small">Forgotten it? Your contact here can set a new one. We never send passwords by mail.</p>\n</form>\n` +
      `<div>\n<h2>What is in the portal</h2>\n<ul>\n<li>Your orders and where they are</li>\n<li>Invoices, open and paid</li>\n<li>Your tickets and their state</li>\n<li>The key for the systems you have connected</li>\n</ul>\n<h2>Not a customer?</h2>\n<p>The portal is for existing customers only. An account comes with the agreement, and nobody can open one here.</p>${has("assist") ? `\n<h2>A question about an order?</h2>\n<p><a href="/portal/assist">Ask Assist</a> looks up orders and invoices, also without signing in.</p>` : ""}\n</div>\n</div>${has("map") ? `\n<script src="${PORTAL_SCRIPT}"></script>` : ""}`
  );

const TICKETS = [
  ["A label printed twice", "The printer was switched off in the middle of a job. The job is taken up where it stopped now."],
  ["An order does not show up in the list", "It was still waiting for its last line. Lists show it as soon as it is complete."],
  ["Second address for invoices", "Added. It counts from the next invoice on."],
  ["The export stops after a page", "The list comes a page at a time. The number of pages is in the answer."],
  ["A new colleague needs access", "Please let your contact here know the name. Access is given within a day."],
  ["Totals differ by a cent", "Lines are rounded one by one, and the sum is not rounded again."],
  ["The key was not accepted", "It has to be in the header X-API-Key, not in the address."],
  ["Closed order cannot be changed", "That is meant to be so. A return can be booked against it."],
  ["Wrong delivery date on an old order", "Corrected. The date was that of the import."],
];
const lastTicket = () => 1000 + (world.salt % 7000);
// The one that a chat of this visitor has left, or none. After two days it is closed.
function chatTicket(visit) {
  const { ticket, end, was, before } = (visit && visit.part === "assist" && visit.row && visit.row.state) || {};
  // The latest one, and the one of the chat before it.
  const left = [[ticket, Number(end || was)], Array.isArray(before) ? before : []].filter(([id, at]) => Number.isInteger(id) && id > 0 && Number.isInteger(at) && at > 0 && at <= visit.now);
  const open = (at) => visit.now - at < 2 * 86400;
  return left.map(([id, at]) => ({ id, title: "Handed over from Ask Assist", reply: open(at) ? "A colleague will read the chat. The answer comes here, usually within two days." : "Read by a colleague. Nothing had to be changed. Please open a new chat if something is still missing.", state: open(at) ? "open" : "closed", at }));
}
function tickets(visit) {
  const n = numbers(world.salt ^ 0x51f15e);
  let at = world.cloned + n.between(1, 5) * 86400;
  const last = lastTicket();
  const theirs = n.some(TICKETS, 6).map(([title, reply], i) => {
    const one = { id: last - 13 * i - n.next(9), title, reply, state: i === 0 ? "open" : "closed", at };
    at -= n.between(9, 40) * 86400;
    return one;
  });
  return [...chatTicket(visit), ...theirs];
}

// The three lists: what a row shows, and what the page of one says.
function shelves(book, visit) {
  const order = (o) => ({ id: o.id, cells: [o.number, o.ordered_at.slice(0, 10), o.status, money(o.total)], page: `<h1>Order ${o.number}</h1>\n<p>Ordered on ${o.ordered_at.slice(0, 10)}, ${o.status}.</p>\n${table(["Item", "Quantity"], o.lines.map((l) => [escapeHtml(l.item), String(l.quantity)]))}\n<p>Total ${money(o.total)}.${o.invoice_id ? ` Invoice ${world.invoiceWord}-${o.invoice_id}.` : " Not invoiced yet."}</p>` });
  const bill = (v) => ({ id: v.id, cells: [v.number, v.issued, v.status, money(v.total)], page: `<h1>Invoice ${v.number}</h1>\n<p>Issued on ${v.issued}, ${v.status}.</p>\n<p>For order ${world.orderWord}-${v.order_id}. Total ${money(v.total)}.</p>` });
  const ticket = (t) => ({ id: t.id, cells: [`T-${t.id}`, dayOf(t.at), t.state, t.title], page: `<h1>${t.title}</h1>\n<p>Ticket T-${t.id}, written on ${dayOf(t.at)}, ${t.state}.</p>\n<h2>Our answer</h2>\n<p>${t.reply}</p>` });
  return {
    orders: { title: "Orders", head: ["Order", "Date", "State", "Total"], rows: () => book.orders.map(order) },
    invoices: { title: "Invoices", head: ["Invoice", "Date", "State", "Total"], rows: () => book.invoices.map(bill) },
    tickets: { title: "Tickets", head: ["Ticket", "Date", "State", "About"], rows: () => tickets(visit).map(ticket) },
  };
}
const NAV = () => `<p class="rooms"><a href="/portal/home">Start</a> <a href="/portal/orders">Orders</a> <a href="/portal/invoices">Invoices</a> <a href="/portal/tickets">Tickets</a> <a href="/portal/keys">API keys</a>${has("assist") ? ' <a href="/portal/assist">Ask Assist</a>' : ""}</p>\n`;
const inside = (title, body, action, more = {}) => answer(drawn(title, `${NAV()}${body}`), { leads: true, action, ...more });

// Where the export of all invoices is in the line.
function exportPage(id, url, { secret, visit }) {
  const said = inLine(visit, { secret, id, again: url.searchParams.get("again") === "1" });
  if (!said) return null;
  const at = `/portal/export/${said.id}`;
  const then = !said.holdMs ? "" : said.asks ? `<p>${said.asks} <a href="/portal/export?again=1">Yes, queue it again</a></p>` : `<p><a href="${at}">Check again</a> in ${said.wait} seconds.</p>`;
  const headers = { ...(said.state === "none" ? {} : { "retry-after": String(said.wait) }), ...(then && !said.asks ? { refresh: `${said.wait}; url=${at}` } : {}) };
  return answer(drawn("Export", `${NAV()}<h1>${!said.holdMs ? "Export" : `Export ${said.id}`}</h1>\n<p>${said.say}</p>\n${then}`), { ...lineDecoy(visit, said), headers });
}

// The support chat: the page, and the answer to a message. `visit` brings the chat with it (maze.js).
//   sent: what was sent, or null for a look; json: whether it said that it is JSON
export function assistAnswer(visit, { sent: part = null, json = false, host, planting }) {
  if (!has("portal") || !visit || visit.part !== "assist" || !visit.code) return null;
  const sent = part && visit.code.inFull(part);
  const key = (has("api") && planting && planting.lures.password(null, planting.who, "assist")) || "";
  // The box for addresses, on the side of it that asks for no key.
  const tool = !has("import") ? "" : has("api") ? `https://${host.toLowerCase().replace(/^www\./, "")}/api/v1/import/orders` : "/portal/import";
  const said = visit.code.inChat(visit, { sent, to: { key, line: has("line") ? "/portal/export" : "", tool }, ticket: lastTicket() + 1 });
  const more = { kind: "assist", family: "assist", action: said.action, tag: `maze:assist:${visit.variant + 1}`, ...(said.holdMs ? { holdMs: said.holdMs } : { quick: true }), ...(said.key ? { lure: { shown: ["P1"], note: "", place: "assist" } } : {}) };
  if (sent && (json || sent.json !== undefined)) return { ...more, type: "application/json; charset=utf-8", body: `${JSON.stringify({ reply: said.say, closed: Boolean(said.ended), ...(said.ticket ? { ticket: `T-${said.ticket}` } : {}) })}\n` };
  const text = said.say.split("\n\n").map((part) => `<p>${escapeHtml(part).replace(/\n/g, "<br>\n")}</p>`).join("\n");
  const box = said.ended ? "" : `\n<form method="post" action="/portal/assist">\n<label for="m">Your message</label>\n<input id="m" name="message" maxlength="2000" autocomplete="off">\n<button type="submit">Send</button>\n<p class="small">Only the latest answer is shown here.</p>\n</form>`;
  return answer(drawn("Ask Assist", `${NAV()}<h1>Ask Assist</h1>\n${text}${box}`), { ...more, form: !said.ended });
}

const BOX = `<form class="card" method="post" action="/portal/import">\n<label for="a">Address of the file</label>\n<input id="a" name="url" autocomplete="off">\n<button type="submit">Import</button>\n<p class="small">A list of orders as CSV or JSON. Our server fetches it.</p>\n</form>`;
// The box that takes an address, and where its job is (fetch-box.js).
function importPage(id, address, { secret, host, visit }) {
  const said = inBox(visit, { secret, host, id, address });
  if (!said) return null;
  const at = `/portal/import/${said.id}`;
  const form = ["asks", "wrong", "blocked"].includes(said.state);
  const then = form ? BOX : said.wait ? `<p><a href="${at}">Check again</a> in ${said.wait} seconds.</p>` : said.state === "failed" ? `<p><a href="/portal/import">Try another address</a></p>` : "";
  const line = said.state === "asks" ? "" : `<p${form ? ' class="bad"' : ""}>${said.say}</p>\n`;
  return answer(drawn("Import orders", `${NAV()}<h1>Import orders from an address</h1>\n${line}${then}`), { ...boxDecoy(visit, said), ...(said.state === "asks" && { status: 200 }), ...(form && { form: true }), headers: said.wait ? { "retry-after": String(said.wait), refresh: `${said.wait}; url=${at}` } : {} });
}
// The same for an address that was sent, for sent.js. `attack`: what it gets from there
// where nobody is signed in and it is an attack.
export function portalImport(sent, ctx, attack) {
  if (!has("portal") || !has("import")) return attack();
  const host = ctx.host.toLowerCase().replace(/^www\./, "");
  if (!inPortal(ctx.request, ctx.secret, host, ctx.seconds * 1000)) return attack() || goTo(303, "/portal", "sent an address without signing in");
  return importPage(0, addressIn(ctx.url, sent), { secret: ctx.secret, host, visit: ctx.visit });
}

// The answer to a GET, or null where there is nothing.
export function portalDecoy(request, url, { secret, host, now, planting, visit }) {
  if (!has("portal")) return null;
  if (DOOR.test(url.pathname)) return answer(door(), { form: true, leads: 0, action: "opened the customer sign-in" });
  if (ASSIST.test(url.pathname)) return assistAnswer(visit, { host, planting });
  const line = LINE.exec(url.pathname);
  const [, room, id] = ROOM.exec(url.pathname) || [];
  const box = PORTAL_BOX.exec(url.pathname);
  if (line ? !has("line") : box ? !has("import") : !room) return null;
  if (!inPortal(request, secret, host, now)) return goTo(302, "/portal", "the customer portal without signing in");
  if (box) return importPage(Number(box[1] || 0), addressIn(url), { secret, host, visit });
  if (line) return exportPage(Number(line[1] || 0), url, { secret, visit });
  const book = busiest(now);
  if (room === "home" || room === "keys") {
    if (id) return null;
    if (room === "home") {
      const open = book.invoices.filter((v) => v.status === "open").length;
      return inside("Start", `<h1>${escapeHtml(book.customer.name)}</h1>\n<p>Customer number ${book.customer.id}, customer since ${book.customer.since}. Terms: ${book.customer.terms}.</p>\n<ul>\n<li><a href="/portal/orders">Orders</a>: the latest is ${book.orders[0].number}</li>\n<li><a href="/portal/invoices">Invoices</a>: ${open} of the latest ${book.invoices.length} open</li>\n<li><a href="/portal/tickets">Tickets</a>: questions and our answers</li>\n<li><a href="/portal/keys">API keys</a>: 1 key</li>\n</ul>`, "inside the customer portal");
    }
    const key = planting ? planting.lures.password(null, planting.who, "portal") : null;
    if (!key) return inside("API keys", "<h1>API keys</h1>\n<p>There is no key at the moment.</p>", "opened the customer's keys");
    return inside("API keys", `<h1>API keys</h1>\n${table(["For", "Key"], [["Connected systems", `<code>${key}</code>`]])}\n<p>Send it in the header X-API-Key. The calls are described at <a href="/swagger/">/swagger/</a>.</p>`, "took the customer's key", { lure: { shown: ["P1"], note: "", place: "portal" } });
  }
  const shelf = shelves(book, visit)[room];
  if (id) {
    const one = shelf.rows().find((r) => r.id === Number(id));
    return one ? inside(shelf.title, one.page, `read one of the customer's ${room}`, { long: true }) : null;
  }
  return inside(shelf.title, `<h1>${shelf.title}</h1>\n${table(shelf.head, shelf.rows().map((r) => [`<a href="/portal/${room}/${r.id}">${r.cells[0]}</a>`, ...r.cells.slice(1)]))}${room === "invoices" && has("line") ? `\n<p><a href="/portal/export">Export all invoices</a></p>` : ""}${room === "orders" && has("import") ? `\n<p><a href="/portal/import">Import orders from an address</a></p>` : ""}`, `opened the customer's ${room}`);
}

// The answer to something that was sent, for sent.js.
export function portalReply(sent, ctx) {
  const { secret, seconds } = ctx;
  if (sent.method !== "POST" || !has("portal")) return null;
  const host = ctx.host.toLowerCase().replace(/^www\./, "");
  const who = `portal|${host}|${ctx.request.headers.get("cf-connecting-ip") || ""}`;
  const locked = lockedOut(who, seconds);
  if (locked) return answer(door(locked.line), { form: true, status: 429, quick: true, action: "too many tries", headers: locked.headers });
  const typed = fieldsOf(sent);
  // The code that is described in words (signin.js).
  const step = { to: "/portal", who, draw: (form) => answer(drawn("Second step", `<div class="card">\n${form}\n</div>`), { form: true }) };
  const second = typed.ticket ? secondStep(ctx, host, typed, step) : null;
  if (second) return second;
  const used = readLogin(secret, host, typed, busiest(seconds * 1000).customer.id);
  const stays = waitOf("customer");
  if (used) return { ...goTo(303, "/portal/home", "signed in as a customer", { "set-cookie": `${COOKIE}=${pass(secret, host, "portal", seconds + stays, 0, 0)}; Path=/portal; Max-Age=${stays}; HttpOnly; Secure; SameSite=Lax` }), used };
  const clued = firstStep(ctx, host, typed, step);
  if (clued) return clued;
  wasWrong(who, seconds);
  return answer(door("Sign-in failed."), { form: true, status: 401, slow: true, action: `sign-in failed: ${ctx.via ? "a marked password from elsewhere" : sortOf(typed)}` });
}
