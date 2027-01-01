// @ts-check
// The window of the vault: the one place where every payload can be read, also one that is locked
// for its owner alone. It has an address of its own, on another domain than the dashboard and
// all the sites.
//
// It takes two proofs. A ticket (tickets.js), which the dashboard gives its owner after
// signing in again, and a passkey that was made for this address alone (passkey.js),
// which the dashboard knows nothing of. Whoever has only the one gets nowhere.
//
// What is shown is plain text and nothing else: no page of ours stands around it that it
// could break out of, and there is no way to download it. Every opening is written down
// here before it is shown, and told to the dashboard, which knows what tickets it gave.
import { vaultOf } from "./vault.js";
import { unframed } from "./frame.js";
import { fromBase64, lock, macOf, openRow, secretFor, toBase64, unlock, unwrapAsOwner } from "./seal.js";
import { PASSKEY_JS, addPasskey, askFor, passkeysOf, proved, readSetup, setupLeft } from "./passkey.js";
import { TICKET, readTicket } from "./tickets.js";

// visit: how long a ticket that was let in may be used, and the passkey with it.
// apart: of a vault in another account than the dashboard's, where everything is read here
// (account-payloads.js).
export const WINDOW = { visit: 600, perHour: 30, apart: 300, form: 200000, late: 5 };
const text = new TextEncoder();
const HOUR = 3600;

const same = (a, b) => {
  let off = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) off |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1));
  return off === 0;
};

// ---- what is written down ---------------------------------------------------------------------

// what: "came" a ticket was let in, "opened" one was shown, "key" the locked keys of some
// were given out, "hot" one was made readable, "wrong" a passkey that did not fit, "added"
// a new passkey, "all" one of an older time may be shown now (vault-move.js), "refused" a real ticket that was used already, too late or somebody else's.
const note = (env, db, { what, id = 0, who = "", ticket = "" }, seconds) => noteAll(db, { what, ids: [id], who, ticket }, seconds);
// The same for several payloads, a line for each.
async function noteAll(db, { what, ids, who = "", ticket = "" }, seconds) {
  await db.prepare("INSERT INTO opened (at, what, id, who, ticket) SELECT ?1, ?2, value, ?4, ?5 FROM json_each(?3)").bind(seconds, what, JSON.stringify(ids), who, ticket).run();
}
let asked = 0;
// Tells the dashboard what it has not been told yet (told.js). That binding can only add too.
export async function tellAgain(env, { now = false } = {}) {
  if (!env.LABYRINTH_TOLD || (!now && Date.now() - asked < 600e3)) return;
  asked = Date.now();
  const db = await vaultOf(env);
  const { results } = await db.prepare("SELECT n, at, what, id, who, ticket FROM opened WHERE told = 0 ORDER BY n LIMIT 50").all();
  if (!results.length) return;
  // It says how many of them it got done, and the rest goes in the next call.
  for (let from = 0, calls = 0; from < results.length && calls < 8; calls++) {
    const answer = await env.LABYRINTH_TOLD.fetch("https://told/", { method: "POST", body: JSON.stringify(results.slice(from)) });
    const done = answer.ok ? Math.min(Number((await answer.json()).done) || 0, results.length - from) : 0;
    if (done < 1) return;
    from += done;
    await db.prepare("UPDATE opened SET told = 1 WHERE told = 0 AND n <= ?").bind(results[from - 1].n).run();
  }
}

// ---- answers --------------------------------------------------------------------------------------

// Pages with a form cannot say "no-referrer": a browser would not say where the form comes
// from, and every form here asks for that.
const SHUT = { "cache-control": "no-store", "referrer-policy": "same-origin", "x-content-type-options": "nosniff", "x-robots-tag": "noindex", "x-frame-options": "DENY", "cross-origin-resource-policy": "same-origin", "cross-origin-opener-policy": "same-origin" };
const asText = (body, status = 200, more = {}) =>
  new Response(body, { status, headers: { ...SHUT, "referrer-policy": "no-referrer", "content-type": "text/plain; charset=utf-8", "content-security-policy": "default-src 'none'; sandbox; frame-ancestors 'none'", ...more } });
const esc = (said) => String(said).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const CSS =
  "iframe{display:block;box-sizing:border-box;width:min(70rem,calc(100vw - 2.4rem));margin-left:50%;transform:translateX(-50%);height:72vh;border:1px solid #2b3a32;border-radius:4px;background:#fff}.nav{display:flex;gap:1.5rem}.nav .off{opacity:.4}" +
  "body{margin:0;background:#0b0f0d;color:#d6e2da;font:16px/1.5 ui-monospace,Menlo,Consolas,monospace}main{max-width:40rem;margin:12vh auto;padding:0 1.2rem}h1{font-size:1.3rem;color:#5fd38d;margin:0 0 1rem}p{margin:0 0 1rem}" +
  "input,textarea,button{font:inherit;color:inherit;background:#111815;border:1px solid #2b3a32;border-radius:4px;padding:.55rem .7rem;box-sizing:border-box}input{width:100%}a{color:#5fd38d}button:disabled{opacity:.5}textarea{width:100%;height:7rem;font-size:13px}button{color:#5fd38d;border-color:#5fd38d;cursor:pointer}:focus-visible{outline:2px solid #5fd38d;outline-offset:2px}label{display:block;margin:0 0 .4rem}form{margin:0 0 1.6rem}.bad{color:#f0a35e}";
// Pages of ours, for the passkey and for keys. Nothing that a bot sent is ever on one.
const asPage = (body, status = 200, script = "", nonce = "", frames = false) =>
  new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>The vault</title><style>${CSS}</style></head><body><main><h1>The vault</h1>${body}</main>${script ? `<script nonce="${nonce}">${script}</script>` : ""}</body></html>`, {
    status,
    headers: { ...SHUT, "content-type": "text/html; charset=utf-8", "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; ${script ? `script-src 'nonce-${nonce}'; ` : ""}${frames ? "frame-src 'self'; " : ""}form-action 'self'; base-uri 'none'; frame-ancestors 'none'` },
  });
const go = (to, cookies = []) => {
  const headers = new Headers({ ...SHUT, location: to });
  for (const one of cookies) headers.append("set-cookie", one);
  return new Response(null, { status: 303, headers });
};
const NO = "This needs a fresh ticket. Go back to the Payloads page of the dashboard and press the button again.";

// Which account's vault this is, as the dashboard numbers them. 0 is the dashboard's own.
const accountOf = (env) => Math.floor(Number(env.LABYRINTH_VAULT_ACCOUNT)) || 0;
// What its pages call it: LABYRINTH_VAULT_NAME, or else by its account.
const nameOf = (env) => (env.LABYRINTH_VAULT_NAME ? `the vault of ${esc(String(env.LABYRINTH_VAULT_NAME).slice(0, 60))}` : accountOf(env) ? `the vault of account ${accountOf(env)}` : "the main vault");
// What a page of ours may have in a frame: the plain text of one payload, in a sandbox.
const FRAMED = { "x-frame-options": "SAMEORIGIN", "content-security-policy": "default-src 'none'; sandbox; frame-ancestors 'self'" };

// What a cookie holds is locked, and says until when it counts.
const cookie = async (env, name, said, seconds, now) => `__Host-${name}=${toBase64(await lock(await secretFor(env.LABYRINTH_VAULT_SECRET, "cookies"), text.encode(JSON.stringify({ ...said, ends: now + seconds })), name))}; Path=/; Max-Age=${seconds}; Secure; HttpOnly; SameSite=Lax`;
async function readCookie(env, request, name, now) {
  const [, said] = new RegExp(`(?:^|;\\s*)__Host-${name}=([\\w-]{1,4000})(?:;|$)`).exec(request.headers.get("cookie") || "") || [];
  if (!said) return null;
  try {
    const it = JSON.parse(new TextDecoder().decode(await unlock(await secretFor(env.LABYRINTH_VAULT_SECRET, "cookies"), fromBase64(said), name)));
    return it.ends > now ? it : null;
  } catch {
    return null;
  }
}

// Characters that hide or turn around what follows are spelled out. The rest is as it came.
const visible = (said) =>
  said
    .replace(/\r\n/g, "\n")
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`)
    .replace(/[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufffb]|\udb40[\udc00-\udfff]/g, (c) => [...c].map((one) => `\\u{${/** @type {number} */ (one.codePointAt(0)).toString(16)}}`).join(""));
function hexOf(bytes) {
  const lines = [];
  for (let i = 0; i < bytes.length; i += 16) {
    const part = bytes.subarray(i, i + 16);
    let [hex, plain] = ["", ""];
    for (const b of part) {
      hex += (b < 16 ? "0" : "") + b.toString(16) + " ";
      plain += b > 31 && b < 127 ? String.fromCharCode(b) : ".";
    }
    lines.push(`${i.toString(16).padStart(6, "0")}  ${hex.padEnd(48)} ${plain}`);
  }
  return lines.join("\n");
}
// The request as it came, as text that hides nothing: a file as the numbers of its bytes.
export function sentAsText({ meta, body }) {
  const said = new TextDecoder().decode(body);
  const odd = (said.slice(0, 12000).match(/[\ufffd\x00-\x08\x0e-\x1f]/g) || []).length;
  const file = odd > 2 && odd > Math.min(said.length, 12000) / 50;
  return [visible(meta.head), ...(body.length ? ["", file ? hexOf(body) : visible(said)] : []), ""].join("\n");
}
export function shownRaw(row, { meta, body }) {
  const day = (t) => new Date(t * 1000).toISOString().replace("T", " ").slice(0, 16);
  const missing = Number(meta.length) - body.length;
  return [
    `THE VAULT. What a bot sent, as it came. Do not run or open any of it.`,
    `Number ${row.id}. First ${day(row.first)}, last ${day(row.last)} UTC. ${body.length.toLocaleString("en-US")} bytes after the headers${missing > 0 ? `, and ${missing.toLocaleString("en-US")} more that were not kept` : ""}.`,
    "-".repeat(72),
    "",
    sentAsText({ meta, body }),
  ].join("\n");
}

// ---- the keys of rows that only the owner can open ----------------------------------------------------

// To the owner's tool: { v, to, rows: [[id, locked key]] }. And back, with the same keys
// locked for the vault (tools/vault-open.mjs). Neither holds anything of a payload.
const ASKED = "keys1.";
const GIVEN = "given1.";
const coldRows = async (db, ids) => (await db.prepare("SELECT id, owner FROM rows WHERE box IS NULL AND id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids)).all()).results.map((r) => [Number(r.id), Uint8Array.from(r.owner)]);
const pairOf = (env) => {
  const [, open, shut] = /^(open1\.[\w-]+) (box1\.[\w-]+)$/.exec(String(env.LABYRINTH_VAULT_PAIR || "").trim()) || [];
  if (!open) throw new Error("the vault has no pair of its own");
  return { open, shut };
};
export const packKeys = (kind, said) => (kind === "asked" ? ASKED : GIVEN) + toBase64(text.encode(JSON.stringify(said)));
export function unpackKeys(kind, value) {
  const start = kind === "asked" ? ASKED : GIVEN;
  const said = String(value || "").replace(/\s+/g, "");
  if (!said.startsWith(start)) throw new Error("not the text that was expected");
  return JSON.parse(new TextDecoder().decode(fromBase64(said.slice(start.length))));
}
function keysPage(env, visit, token, rows, bad = "") {
  const asked = packKeys("asked", { v: 1, to: pairOf(env).shut, rows: rows.map(([id, owner]) => [id, toBase64(owner)]) });
  return asPage(
    `<p>A real person might have sent this one, so it is locked for you alone. Not even this vault can open it.</p>` +
      `<p>To read it, copy the first text into <code>node tools/vault-open.mjs</code> on your own computer, with your key at hand. It gives back the second text. Neither of them holds anything of what was sent.</p>` +
      `<label for="a">1. Copy this (${rows.length === 1 ? "1 locked key" : `${rows.length} locked keys`})</label><p><textarea id="a" readonly>${asked}</textarea></p>` +
      `<form method="post" action="/keys"><input type="hidden" name="token" value="${esc(token)}"><label for="b">2. Paste what you got back</label>${bad ? `<p class="bad" role="alert">${esc(bad)}</p>` : ""}<p><textarea id="b" name="keys" required></textarea></p><button type="submit">Make it readable</button></form>`
  );
}

// ---- the window itself -------------------------------------------------------------------------------------

const ownersOf = (env) => String(env.LABYRINTH_VAULT_OWNER || "").toLowerCase().split(/[\s,]+/).filter(Boolean);
const formOf = async (request) => {
  const size = Number(request.headers.get("content-length"));
  if (!(size <= WINDOW.form) || !/^application\/x-www-form-urlencoded/i.test(request.headers.get("content-type") || "")) return null;
  const said = await request.text();
  return said.length <= WINDOW.form ? new URLSearchParams(said) : null;
};
const freshNonce = () => toBase64(crypto.getRandomValues(new Uint8Array(16)));
const hidden = (all) => Object.entries(all).map(([name, value]) => `<input type="hidden" name="${name}" value="${esc(value)}">`).join("");
// What a passkey is asked about: this ticket and this payload, and nothing else.
const aboutOf = (visit, purpose) => [purpose, visit.n, visit.ids[0]];
async function passkeyPage(env, db, visit, seconds, { set = "", bad = "", status = 200 } = {}) {
  const has = await passkeysOf(db, visit.who);
  if (!has.length && !set) return setupPage(env, visit, { bad, status, first: true });
  const { ask, question } = await askFor(env, aboutOf(visit, set ? "make" : "open"), seconds);
  const user = set ? toBase64((await macOf(env.LABYRINTH_VAULT_SECRET, "people", visit.who)).subarray(0, 16)) : "";
  const data = JSON.stringify({ question, ids: has.map((one) => one.id), ...(set ? { user, who: visit.who } : {}) });
  const second = set && has.some((one) => one.made === set);
  const fields = { token: visit.n, ask, id: "", client: "", auth: "", ...(set ? { alg: "", key: "" } : { seal: "" }) };
  return asPage(
    (set
      ? second
        ? `<p>The passkey is made. Make a second one on another device, such as a security key or a tablet, so that a lost phone does not shut you out. Your browser offers to use another device.</p>`
        : `<p>Make a passkey for ${nameOf(env)}. It works on this address only.${set.startsWith("new.") ? " All earlier ones stop working." : ""}</p>`
      : `<p>Show that it is you, with the passkey you made for ${nameOf(env)}.</p>`) +
      `<p class="bad" id="said" role="alert">${esc(bad)}</p>` +
      `<form id="passkey" method="post" action="${set ? "/passkey/new" : "/passkey"}" data-ask="${esc(data)}">${hidden(fields)}<button type="submit" autofocus>${set ? (second ? "Make the second one" : "Make a passkey") : "Use your passkey"}</button></form>` +
      (second ? `<p><a href="/open">Not now, open the payload</a></p>` : set ? "" : `<p><a href="/setup">Add or replace a passkey</a></p>`),
    status, PASSKEY_JS, freshNonce()
  );
}
const setupPage = (env, visit, { bad = "", status = 200, first = false } = {}) =>
  asPage(
    `<p>This is ${nameOf(env)}.${first ? " It opens only with a passkey that was made for this address, so that signing in to the dashboard is not enough. You have none here yet." : ""}</p><p>A new passkey takes a setup key. <code>node tools/vault-keys.mjs</code> makes one on your own computer, with <code>--passkey</code> for one more, or with <code>--lost</code> when all are lost. It is good for an hour.</p>` +
      `<form method="post" action="/setup">${hidden({ token: visit.n })}<label for="s">The setup key</label>${bad ? `<p class="bad" role="alert">${esc(bad)}</p>` : ""}<p><input id="s" name="setup" autocomplete="off" spellcheck="false" maxlength="80" required autofocus></p><button type="submit">Go on</button></form>`,
    status
  );

// Several that may be read, one after the other. The text itself is in a frame that can do
// nothing, and this page knows no more of it than its number.
function listPage(visit, at) {
  const to = (n, word) => (n >= 0 && n < visit.ids.length ? `<a href="/list?at=${n}">${word}</a>` : `<span class="off">${word}</span>`);
  return asPage(
    `<p class="nav">${to(at - 1, "Newer")} <span>${at + 1} of ${visit.ids.length}</span> ${to(at + 1, "Older")}</p><iframe src="/open?at=${at}" sandbox="" title="What was sent"></iframe>`,
    200, "", "", true
  );
}

export async function vaultWindow(request, env, ctx, now = Date.now()) {
  const url = new URL(request.url);
  const seconds = Math.floor(now / 1000);
  const way = `${request.method} ${url.pathname}`;
  if (!["POST /ticket", "GET /open", "GET /list", "POST /passkey", "GET /setup", "POST /setup", "GET /passkey/new", "POST /passkey/new", "POST /keys"].includes(way)) return asText("Nothing here.\n", 404);
  const tell = () => ctx.waitUntil(tellAgain(env, { now: true }).catch(() => console.log("the vault", "the dashboard could not be told")));

  if (way === "POST /ticket") {
    const form = await formOf(request);
    const ticket = form && (await readTicket(env.LABYRINTH_VAULT_TICKETS, form.get("ticket")));
    // Not one of the dashboard's. Nothing is written down, or anybody could fill the vault.
    if (!ticket) return asText(`${NO}\n`, 403);
    const db = await vaultOf(env);
    const good = ticket.to === url.origin && ticket.account === accountOf(env) && ownersOf(env).includes(ticket.who) && seconds <= ticket.ends && ticket.ends - seconds <= TICKET.seconds + WINDOW.late;
    // Used up in any case, and by whoever comes first.
    const first = await db.prepare("INSERT INTO once VALUES (?1, ?2) ON CONFLICT (n) DO NOTHING").bind(ticket.n, Math.max(ticket.ends, seconds)).run();
    if (!good || !first.meta.changes) {
      await note(env, db, { what: "refused", id: ticket.ids[0], who: ticket.who, ticket: ticket.n }, seconds);
      tell();
      return asText(`${NO}\n`, 403);
    }
    await note(env, db, { what: "came", id: ticket.ids[0], who: ticket.who, ticket: ticket.n }, seconds);
    tell();
    return go("/open", [await cookie(env, "visit", { ids: ticket.ids, who: ticket.who, n: ticket.n, ...(ticket.list ? { list: 1 } : {}) }, WINDOW.visit, seconds)]);
  }

  // In the frame of the list, an answer without a passkey is a line of text as well.
  const framed = url.searchParams.has("at") && way === "GET /open";
  const visit = await readCookie(env, request, "visit", seconds);
  if (!visit) return asText(`${NO}\n`, 403, framed ? FRAMED : {});
  const db = await vaultOf(env);
  // The number of the ticket is in no address and on no other page, so a form that has it is ours.
  const form = request.method === "POST" ? await formOf(request) : null;
  if (request.method === "POST" && (!form || request.headers.get("origin") !== url.origin || !same(String(form.get("token") || ""), visit.n))) return asText(`${NO}\n`, 403);

  if (way === "POST /passkey") {
    if (await proved(env, db, { form, who: visit.who, about: aboutOf(visit, "open"), url }, seconds)) return go("/open", [await cookie(env, "proof", { who: visit.who, n: visit.n }, WINDOW.visit, seconds)]);
    await note(env, db, { what: "wrong", id: visit.ids[0], who: visit.who, ticket: visit.n }, seconds);
    tell();
    return passkeyPage(env, db, visit, seconds, { bad: "That passkey did not fit, or it took too long. Try again.", status: 403 });
  }

  // Making a passkey: the setup key first, and then the passkey with it.
  if (way === "GET /setup") return setupPage(env, visit);
  if (way === "POST /setup") {
    const set = await readSetup(env, db, /** @type {URLSearchParams} */ (form).get("setup"), seconds);
    if (!set) return setupPage(env, visit, { bad: "That is not the setup key, or it was used already, or it is older than an hour.", status: 403 });
    return go("/passkey/new", [await cookie(env, "setup", { n: visit.n, set }, WINDOW.visit, seconds)]);
  }
  if (way === "GET /passkey/new" || way === "POST /passkey/new") {
    const setup = await readCookie(env, request, "setup", seconds);
    const good = setup && setup.n === visit.n && setup.set === String(env.LABYRINTH_VAULT_SETUP || "").trim();
    if (!good || (await setupLeft(db, setup.set, seconds)) <= 0) return go("/open");
    if (way === "GET /passkey/new") return passkeyPage(env, db, visit, seconds, { set: setup.set });
    if (!(await addPasskey(env, db, { form, who: visit.who, about: aboutOf(visit, "make"), url, set: setup.set }, seconds))) return passkeyPage(env, db, visit, seconds, { set: setup.set, bad: "That did not work. Try again.", status: 403 });
    await note(env, db, { what: "added", id: visit.ids[0], who: visit.who, ticket: visit.n }, seconds);
    tell();
    return go("/passkey/new");
  }

  const proof = await readCookie(env, request, "proof", seconds);
  if (!proof || proof.who !== visit.who || proof.n !== visit.n) return framed ? asText(`${NO}\n`, 403, FRAMED) : passkeyPage(env, db, visit, seconds);
  const at = Math.min(Math.max(Math.floor(Number(url.searchParams.get("at"))) || 0, 0), visit.ids.length - 1);
  if (way === "GET /list") return visit.list ? listPage(visit, at) : go("/open");
  if (way === "GET /open" && Boolean(visit.list) !== framed) return go(visit.list ? "/list" : "/open");
  const many = await db.prepare("SELECT count(DISTINCT CASE what WHEN 'key' THEN ticket || at ELSE n END) AS n FROM opened WHERE at > ? AND what IN ('opened', 'key')").bind(seconds - HOUR).first();
  const most = accountOf(env) ? WINDOW.apart : WINDOW.perHour;
  const more = visit.list ? FRAMED : {};
  if (Number(many.n) >= most) return asText(`${most} were opened in the last hour. That is the most. Try again later.\n`, 429, more);

  if (way === "POST /keys") {
    let done = 0;
    try {
      const given = unpackKeys("given", /** @type {URLSearchParams} */ (form).get("keys"));
      const { open } = pairOf(env);
      const box = await secretFor(env.LABYRINTH_VAULT_SECRET, "rows");
      const all = new Map((Array.isArray(given.rows) ? given.rows : []).slice(0, TICKET.ids).filter(([id]) => visit.ids.includes(id)));
      // A few at a time: one call may ask a database only fifty times.
      for (let from = 0; from < all.size; from += 10) {
        const { results } = await db.prepare("SELECT id, sealed FROM rows WHERE box IS NULL AND id IN (SELECT value FROM json_each(?))").bind(JSON.stringify([...all.keys()].slice(from, from + 10))).all();
        const keys = [];
        for (const row of results) {
          const id = Number(row.id);
          try {
            const key = await lock(box, await unwrapAsOwner(fromBase64(all.get(id)), open, `back|${id}`), `key|${id}`);
            // Only one that really opens it is kept.
            await openRow({ sealed: Uint8Array.from(row.sealed), box: key }, { secret: env.LABYRINTH_VAULT_SECRET, about: String(id) });
            keys.push([id, [...key].map((b) => b.toString(16).padStart(2, "0")).join("")]);
          } catch {}
        }
        if (!keys.length) continue;
        await noteAll(db, { what: "hot", ids: keys.map(([id]) => id), who: visit.who, ticket: visit.n }, seconds);
        await db.prepare("UPDATE rows SET box = unhex(one.value ->> 1) FROM json_each(?) AS one WHERE rows.id = one.value ->> 0").bind(JSON.stringify(keys)).run();
        done += keys.length;
      }
    } catch {}
    tell();
    return done ? go("/open") : keysPage(env, visit, visit.n, await coldRows(db, visit.ids), "That did not fit. Copy the whole text, from the start to the end.");
  }

  const row = await db.prepare("SELECT id, first, last, sealed, box FROM rows WHERE id = ?").bind(visit.ids[visit.list ? at : 0]).first();
  if (!row) return asText("That one is not in the vault, or not any more.\n", 404, more);
  if (!row.box && visit.list) return asText("This one is locked for its owner alone. Open it by itself, from the Payloads page of the dashboard.\n", 403, more);
  if (!row.box) {
    const cold = await coldRows(db, visit.ids);
    await noteAll(db, { what: "key", ids: cold.map(([id]) => id), who: visit.who, ticket: visit.n }, seconds);
    tell();
    return keysPage(env, visit, visit.n, cold);
  }
  await note(env, db, { what: "opened", id: row.id, who: visit.who, ticket: visit.n }, seconds);
  tell();
  try {
    return asText(shownRaw(row, unframed(await openRow({ sealed: Uint8Array.from(row.sealed), box: Uint8Array.from(row.box) }, { secret: env.LABYRINTH_VAULT_SECRET, about: String(row.id) }))), 200, more);
  } catch {
    return asText("That one could not be opened with the secret this vault has now.\n", 500, more);
  }
}
