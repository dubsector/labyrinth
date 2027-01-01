// What a bot sent, taken apart: wholeOf() is all of it, as it goes into the vault
// (vault.js). payloadOf() is a cleaned copy, for whatever leaves the account:
// attacks stay as they came.
// Passwords, keys, cookies, prompts, mail addresses and the like are cut out here,
// in memory, before anything is stored, and only their kind and length stay. What
// cannot be cut for sure is not kept at all.
import { actionKind, isFactoryName, isFactoryPair, kindIn, opened } from "./attacks.js";
import { addressIn, placeOf } from "./fetch-box.js";
import { tokenless } from "./lures.js";
import { maskPath } from "./mask.js";
import { homeOf } from "./sites-list.js";

const MOST_TEXT = 4000;
const SECRET = /pass|pwd|secret|token|^key$|key$|api[-_]?key|auth|credential|session|csrf|nonce|signature|^pin$|^otp$|cookie|bearer/i;
const NAMES = /^(user(_?name)?|login(_?name)?|e?mail|account|uname|usr|first_?name|last_?name|full_?name|phone|address)$/i;
const WORDS = /^(prompt|messages?|question|content|input|system|instructions?|query_text)$/i;
const size = (text) => `${[...String(text)].length} characters`;

// Whether a value is an attack that happens to stand where a password goes.
const isAttack = (value) => value.length > 6 && /[\s/${(<]/.test(opened(value)) && kindIn(value) !== "";

function luhn(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
}

// Counts what was cut, by kind.
class Cutter {
  constructor(host) {
    this.host = host;
    this.cut = {};
  }
  away(what, value) {
    this.cut[what] = (this.cut[what] || 0) + 1;
    return `[${what}, ${size(value)}]`;
  }
  // By the field's name: the value, or what stands for it.
  field(name, value) {
    const plain = opened(value);
    if (!plain || /^\[[a-z ]{3,20}, \d+ characters\]$/.test(plain)) return value;
    if (isAttack(value)) return value;
    if (SECRET.test(name)) return this.away("password", plain);
    if (WORDS.test(name)) return this.away("prompt", plain);
    if (NAMES.test(name) && !isFactoryName(plain)) return this.away("name", plain);
    return value;
  }
  // Whatever gives itself away wherever it stands.
  loose(text) {
    let out = text
      .replace(/-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----[\s\S]{0,8000}/g, (m) => this.away("key", m))
      .replace(/\beyJ[\w-]{8,}\.[\w-]{4,}(\.[\w-]*)?/g, (m) => this.away("key", m))
      .replace(/\b(sk|pk|rk|ghp|gho|github_pat|glpat|xox[abp]|AKIA|ASIA|AIza)[-_]?[\w-]{14,}/g, (m) => this.away("key", m))
      .replace(/\b(basic|bearer)(\s|%20|\+)+[\w+/=.~-]{6,}/gi, (m) => this.away("sign-in", m))
      .replace(/[\w.+-]{1,64}(@|%40)[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63}){1,4}/gi, (m) => this.away("mail address", m))
      .replace(/(?<![\w.])\d(?:[ -]?\d){12,18}(?![\w.])/g, (m) => (luhn(m.replace(/\D/g, "")) ? this.away("card number", m) : m))
      .replace(/(?<![\w.])(\+\d[\d ()-]{8,17}\d|\(?\d{3}\)?[ -]\d{3}[ -]\d{4})(?![\w.])/g, (m) => this.away("phone number", m));
    // Whose site it was sent to is nobody's business but the owner's.
    if (this.host) {
      const domain = this.host.split(".").slice(-2).join(".").replace(/[^a-z0-9.-]/gi, "").replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
      if (domain.length > 3) out = out.replace(new RegExp(`([a-z0-9-]{1,63}\\.){0,3}${domain}`, "gi"), "[this site]");
    }
    return out;
  }
  // name=value, "name": "value", <name>value</name> and the parts of a form, in any text.
  fields(text) {
    return text
      .replace(/(name="([^"\n]{1,60})"\r?\n(?:content-[^\n]{0,200}\n)?\r?\n)([^\r\n]{0,4000})/gi, (m, lead, name, value) => lead + this.field(name, value))
      .replace(/<([\w:-]{1,60})>([^<>]{1,2000})<\//g, (m, name, value) => `<${name}>${this.field(name.replace(/^.*:/, ""), value)}</`)
      .replace(/(\\?["'])([\w.[\]-]{1,60})\1(\s{0,3}:\s{0,3})(\\?["'])((?:(?!\4)(?:\\[^]|[^\\])){0,9000})(?:\4|$)/g, (m, q, name, colon, w, value) => `${q}${name}${q}${colon}${w}${this.field(name, value)}${w}`)
      .replace(/(^|[?&;\s,({])([\w.[\]%-]{1,60})(\s?[=:]\s?)("[^"\n]{0,2000}"|'[^'\n]{0,2000}'|[^&\s"'<>]{1,4000})/g, (m, lead, name, is, value) => {
        const quote = /^["']/.test(value) ? value[0] : "";
        return lead + name + is + quote + this.field(opened(name).replace(/^.*[.[]|\]$/g, ""), quote ? value.slice(1, -1) : value) + quote;
      });
  }
  // A request for a model: its shape, and not one word of what is asked.
  shape(value, name = "", depth = 0) {
    if (depth > 6) return "[…]";
    if (typeof value === "string") return /^(model|role|type|name|method|jsonrpc)$/.test(name) && /^[\w./:@-]{1,80}$/.test(value) ? value : this.away("prompt", value);
    if (Array.isArray(value)) return [...value.slice(0, 5).map((v) => this.shape(v, name, depth + 1)), ...(value.length > 5 ? [`[and ${value.length - 5} more]`] : [])];
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).slice(0, 30).map(([k, v]) => [/^[\w.$-]{1,40}$/.test(k) ? k : "[name]", this.shape(v, k, depth + 1)]));
    return value;
  }
  json(value, name = "", depth = 0) {
    if (depth > 8) return "[…]";
    if (typeof value === "string") return this.field(name, value) === value ? this.text(value.slice(0, 8192)) : this.field(name, value);
    if (typeof value === "number") return SECRET.test(name) ? this.away("password", value) : value;
    if (Array.isArray(value)) return value.slice(0, 50).map((v) => this.json(v, name, depth + 1));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).slice(0, 60).map(([k, v]) => [this.text(k.slice(0, 200)), this.json(v, k, depth + 1)]));
    return value;
  }
  // One value that stays: what it holds, also where that is written in another way.
  inside(value) {
    const plain = opened(value);
    const cut = this.loose(this.fields(plain));
    return cut === plain ? value : cut;
  }
  // The fields of a form or of an address, each to its end: a password may hold anything.
  form(text) {
    return text
      .split("&")
      .map((part) => {
        const at = part.indexOf("=");
        if (at < 0) return this.inside(part);
        const [name, value] = [part.slice(0, at), part.slice(at + 1)];
        const cut = this.field(opened(name).replace(/\]+$/, "").replace(/^.*[.[]/, ""), value);
        return `${this.inside(name)}=${cut === value ? this.inside(value) : cut}`;
      })
      .join("&");
  }
  text(value) {
    return /^[^\s=&<{"']{1,200}=/.test(value) && !/^--/.test(value) ? this.form(value) : this.loose(this.fields(value));
  }
}

const isChat = (json) => json && typeof json === "object" && ("messages" in json || "prompt" in json || "contents" in json || ("input" in json && "model" in json));

const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
export const sha256 = async (data) => new Uint8Array(await crypto.subtle.digest("SHA-256", typeof data === "string" ? new TextEncoder().encode(data) : data));
// A number that names a text, exact in a column of numbers.
export async function numberFor(text) {
  let n = 0;
  for (const b of (await sha256(text)).slice(0, 6)) n = n * 256 + b;
  return n || 1;
}

// What a file is, by how it begins.
const BEGINS = [[/^7f454c46/, "a Linux program"], [/^4d5a/, "a Windows program"], [/^504b0304/, "a zip archive"], [/^1f8b/, "a gzip archive"], [/^aced0005/, "a packed Java object"], [/^cafebabe/, "a Java program"], [/^89504e47/, "a PNG picture"], [/^ffd8ff/, "a JPEG picture"], [/^25504446/, "a PDF"]];
const beginsAs = (bytes) => (BEGINS.find(([shape]) => shape.test(hex(bytes.slice(0, 8)))) || [0, "not text"])[1];

// Where a text sends the server: to fetch a program, to call back, or only to
// show that the attack worked.
const TESTERS = /(^|\.)(oast\.\w+|interact\.sh|burpcollaborator\.net|oastify\.com|dnslog\.\w+|ceye\.io|webhook\.site|requestbin\.\w+|canarytokens\.com)$/i;
const NAMESPACES = /(^|\.)(w3\.org|xmlsoap\.org|purenetworks\.com|oasis-open\.org|example\.(com|org|net)|java\.sun\.com|bea\.com)$/i;
const HOST = String.raw`(?:\d{1,3}(?:\.\d{1,3}){3}|(?:[a-z0-9_-]{1,63}\.){1,6}[a-z][a-z0-9-]{1,23})`;
const inside = (host) => /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || !host.includes(".");
export function fetchesIn(text, own = "") {
  const plain = opened(text).slice(0, 12000);
  const out = new Map();
  const add = (host, port, path, role) => {
    const name = host.toLowerCase();
    if (out.size >= 5 || NAMESPACES.test(name) || (own && (name === own || name.endsWith(`.${own}`) || own.endsWith(`.${name}`)))) return;
    if (/^\d/.test(name) && !name.split(".").every((n) => Number(n) < 256)) return;
    const is = inside(name) ? "inside" : TESTERS.test(name) ? "test" : role;
    const key = `${name}:${port}${path}`;
    if (!out.has(key)) out.set(key, { host: name, port: Number(port) || 0, path: path.slice(0, 120), role: is });
  };
  const loads = (at) => /(wget|curl|tftp|ftpget|fetch|certutil|bitsadmin|invoke-webrequest|iwr|downloadstring|downloadfile)\b[^;|&\n]{0,120}$/i.test(plain.slice(Math.max(0, at - 160), at));
  for (const m of plain.matchAll(new RegExp(String.raw`\b(https?|ftp|tftp|ldaps?|rmi|dns|iiop):\/\/(?:[^\s/@"'<>]{0,80}@)?(${HOST})(?::(\d{1,5}))?(\/[^\s"'<>;|&\x60)}\\]{0,200})?`, "gi")))
    add(m[2], m[3] || "", m[4] || "", /^(ldaps?|rmi|dns|iiop)$/i.test(m[1]) ? "call" : loads(m.index) ? "load" : "address");
  for (const m of plain.matchAll(new RegExp(String.raw`\b(wget|curl|tftp|ftpget)\s([^;|&\n]{0,80}?)(?<![\w./:-])(${HOST})(?::(\d{1,5}))?(\/[^\s"'<>;|&\x60)}\\]{0,200})?`, "gi"))) if (!/:\/\//.test(m[2])) add(m[3], m[4] || "", m[5] || "", "load");
  for (const m of plain.matchAll(new RegExp(String.raw`(?:\/dev\/(?:tcp|udp)\/|\bnc(?:at)?\s(?:-\w{1,8}\s){0,3})(${HOST})[\s/](\d{1,5})`, "gi"))) add(m[1], m[2], "", "call");
  return [...out.values()];
}

// ---- what is wrapped up ----------------------------------------------------------
// Reading only: nothing is run, no template is filled in, no address is opened.

const LAYERS = 3;
const MOST_OPENED = 8192;
const readable = (text) => text.length > 7 && /^[\x09\x0a\x0d\x20-\x7e]+$/.test(text);
async function unzipped(bytes) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const parts = [];
  let size = 0;
  while (size < MOST_OPENED) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value.subarray(0, MOST_OPENED - size));
    size += value.length;
  }
  reader.cancel().catch(() => {});
  return new TextDecoder().decode(await new Blob(parts).arrayBuffer());
}
// One wrapping off the longest part that has one: [how it was wrapped, what is inside], or null.
async function unwrapOnce(text) {
  const packs = [...text.matchAll(/(?<![\w+/-])[A-Za-z0-9+/_-]{16,11000}={0,2}/g)].map((m) => m[0]).sort((x, y) => y.length - x.length).slice(0, 4);
  for (const pack of packs) {
    if (/^[0-9a-f]+$/i.test(pack) && pack.length % 2 === 0) {
      const plain = pack.match(/../g).map((h) => String.fromCharCode(parseInt(h, 16))).join("");
      if (readable(plain)) return ["Hex", plain, pack];
      continue;
    }
    // An address or a name can stand in front of it, with "/" between them.
    for (const one of [pack, ...pack.split("/").filter((p) => p.length > 15).sort((x, y) => y.length - x.length).slice(0, 2)]) {
      try {
        const clean = one.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
        const raw = atob(clean.slice(0, clean.length - (clean.length % 4 === 1 ? 1 : 0)));
        if (readable(raw)) return ["Base64", raw, one];
        const wide = raw.replace(/\0/g, "");
        if (wide.length * 2 === raw.length && readable(wide)) return ["Base64 for PowerShell", wide, one];
        if (raw.startsWith("\x1f\x8b")) {
          const plain = await unzipped(Uint8Array.from(raw, (ch) => ch.charCodeAt(0)));
          if (readable(plain)) return ["Base64 and gzip", plain, one];
        }
      } catch {}
    }
  }
  if (/(\\x[0-9a-f]{2}){4}|(\\u00[0-9a-f]{2}){4}/i.test(text)) {
    const pack = (text.match(/(?:\\x[0-9a-f]{2}|\\u00[0-9a-f]{2}|[\x20-\x5b\x5d-\x7e]){4,}/i) || [""])[0];
    const plain = pack.replace(/\\x([0-9a-f]{2})|\\u00([0-9a-f]{2})/gi, (m, x, u) => String.fromCharCode(parseInt(x || u, 16)));
    if (readable(plain)) return ["Escaped characters", plain, pack];
  }
  return null;
}
// { text, how: ["Base64", ...], more, pack, worth }: what was hidden, or null. pack: how it
// stood there. worth: whether it reads like a command, an address or an attack, which is
// all that is worth showing.
async function unwrapped(text) {
  const how = [];
  let pack = "";
  let inside = text.slice(0, 16000);
  for (let i = 0; i < LAYERS; i++) {
    const next = await unwrapOnce(inside);
    if (!next) break;
    how.push(next[0]);
    pack ||= next[2];
    inside = next[1].slice(0, MOST_OPENED);
  }
  if (!how.length) return null;
  const worth = Boolean(kindIn(`;${inside}`)) || /https?:\/\/|\d{1,3}(\.\d{1,3}){3}/i.test(inside);
  return { text: inside, how, more: how.length === LAYERS && (await unwrapOnce(inside)) !== null, pack, worth };
}

// Two that differ only in addresses, numbers and random names are the same trick.
const bones = (text) =>
  text
    .toLowerCase()
    .replace(/\[[a-z -]{3,20}, \d+ characters\]/g, "[cut]")
    .replace(new RegExp(HOST, "g"), "H")
    .replace(/[a-z0-9_-]{8,}/g, (w) => (/\d/.test(w) && /[a-z]/.test(w) ? "R" : w))
    .replace(/\d+/g, "0");

const HEADERS_LEFT = /^(authorization|proxy-authorization|cookie|cf-|x-real-ip$|x-forwarded-proto$|host$|connection$|accept|content-length$|sec-|user-agent$|content-type$)/;
const PASSED = /[$%#]\{|\(\)\s?\{|<\?php|<script|[;|`]\s?(wget|curl|id|cat|sh)\b|\{\{|['"]\s?(or|and)\s|\.\.\/\.\.\/|<!entity/i;

// The name and password of a sign-in, only to see whether a product comes with them.
function pairIn(json, text, authorization) {
  const [, basic] = /^basic\s+([\w+/=]{1,200})$/i.exec(authorization || "") || [];
  if (basic) {
    try {
      const [user, ...rest] = atob(basic).split(":");
      return [user, rest.join(":")];
    } catch {}
  }
  const from = json && typeof json === "object" ? Object.entries(json) : /^[\w.%[\]-]{1,60}=/.test(text) ? [...new URLSearchParams(text.slice(0, 2000))] : [];
  const find = (shape) => from.find(([k, v]) => shape.test(k) && typeof v === "string");
  const [user, password] = [find(/^(user(_?name)?|login|log|uname|email)$/i), find(/^(pass(word|wd)?|pwd)$/i)];
  return user && password ? [user[1], password[1]] : null;
}

// sent: { text, json, bytes } or null when no body was read. family: which part of
// the trap answered. Returns null when there is nothing worth keeping, else
// { kind, text, cut, fetches, inner, id, skeleton }.
export async function payloadOf(request, url, { sent = null, family = "", attack = "" } = {}) {
  const host = url.hostname.toLowerCase();
  const body = (sent && sent.text) || "";
  const line = `${url.pathname}${url.search}`;
  const special = [];
  for (const [name, value] of request.headers) if (value.length > 5 && (!HEADERS_LEFT.test(name) || name === "user-agent" || name === "content-type" || name.startsWith("accept")) && PASSED.test(value.slice(0, 2000)) && special.length < 4) special.push([name, value.slice(0, 1000)]);
  const plainPath = !url.search && !/[%$\\;`]/.test(url.pathname);
  if (!body && !special.length && plainPath && !attack && !request.headers.has("authorization")) return null;

  const cutter = new Cutter(host);
  const bytes = (sent && sent.bytes) || null;
  // Bytes that are no text turn into the mark for "unreadable", or are control characters.
  const odd = body ? (body.match(/[\ufffd\x00-\x08\x0e-\x1f]/g) || []).length : 0;
  const file = odd > 2 && odd > body.length / 50;
  const json = sent && sent.json !== undefined ? sent.json : undefined;
  const chat = family === "models" || isChat(json);
  const call = family === "mcp" && json && typeof json === "object" ? [].concat(json).find((one) => one && one.method === "tools/call") : null;

  let kind = (special.map(([, v]) => kindIn(v)).find(Boolean)) || kindIn(line) || (chat ? "" : kindIn(body));
  if (!kind && request.headers.has("next-action")) kind = actionKind(body);
  if (!kind && file && /packed Java|program/.test(beginsAs(bytes || []))) kind = /Java object/.test(beginsAs(bytes)) ? "object" : "upload";
  if (!kind && call) kind = "tool";
  if (!kind && chat && body) kind = "model";
  if (!kind && attack) kind = "hole";
  if (!kind) {
    const pair = pairIn(json, body, request.headers.get("authorization"));
    if (!pair || !isFactoryPair(...pair)) return null;
    const text = `${request.method} ${cutter.text(tokenless(url.pathname))}\n\nuser name: ${pair[0].toLowerCase()}\npassword: [the one it is delivered with]`;
    return { kind: "pair", text, cut: { password: 1 }, fetches: [], inner: null, id: await numberFor(text), skeleton: await numberFor(bones(text)) };
  }

  let kept = "";
  if (body && file) kept = `[${beginsAs(bytes)}, ${bytes.length} bytes, SHA-256 ${hex(await sha256(bytes))}]`;
  else if (body && chat) kept = json && typeof json === "object" ? JSON.stringify(cutter.shape(json), null, 1) : cutter.away("prompt", body);
  else if (body && json !== undefined) kept = JSON.stringify(cutter.json(json), null, 1);
  else kept = body ? cutter.text(body) : "";
  const heads = [["content-type", body ? (request.headers.get("content-type") || "").slice(0, 120) : ""], ...special.filter(([n]) => n !== "content-type")].filter(([, v]) => v).map(([n, v]) => `${n}: ${cutter.text(v)}`);
  for (const [name, what] of [["authorization", "sign-in"], ["cookie", "cookie"]]) if (request.headers.has(name)) heads.push(`${name}: ${cutter.away(what, request.headers.get(name))}`);
  const query = url.search ? `?${cutter.text(url.search.slice(1, 2000))}` : "";
  let text = [`${request.method} ${cutter.loose(tokenless(url.pathname.slice(0, 1000)))}${query}`, ...heads, ...(kept ? ["", kept] : [])].join("\n").slice(0, MOST_TEXT);
  // Only from what is kept, so nothing that was cut comes back this way.
  const found = chat || file ? null : await unwrapped(opened(text));
  let inner = null;
  if (found) {
    const plain = cutter.text(found.text);
    if (plain !== found.text) text = (text.includes(found.pack) ? text : opened(text)).split(found.pack).join("[wrapped up, with something that was cut out]");
    if (found.worth) inner = { text: plain.slice(0, 2000), how: found.how, more: found.more, pack: found.pack };
  }
  const own = host.split(".").slice(-2).join(".");
  return { kind, text, cut: cutter.cut, fetches: chat ? [] : fetchesIn(`${text}\n${inner ? inner.text : ""}`, own), inner, id: await numberFor(text), skeleton: await numberFor(bones(`${kind}\n${text}`)) };
}

// Put there by Cloudflare on the way, not by whoever sent it.
const ADDED = /^(cf-|cdn-loop$|x-real-ip$|x-forwarded-proto$)/;
const MOST_HEAD = 16000;
const FACTORY = "pair";

// An address, or a program that fetches or connects.
const OUTWARD = /\/dev\/(?:tcp|udp)\/|:\/\/|\b\d{1,3}(?:\.\d{1,3}){3}\b|\b(?:socat|telnet|tftp|ftpget|fetch|perl|ruby|python\d?|chmod|base64)\b/i;

const passedIn = (request) => [...request.headers].filter(([name, value]) => value.length > 5 && !ADDED.test(name) && PASSED.test(value.slice(0, 2000))).slice(0, 4);
// Whether a request carried anything. A plain visit is in the log already.
//
// On a host that is not all made up the records have only the length of whatever in a path
// may be somebody's own, such as a long key (mask.js). So that counts as something too, or
// it would be nowhere. Not where a file is asked for by a number made of its contents, as in
// a code folder or a registry: whoever copies one of those asks for hundreds.
const BY_CONTENT = /\/objects\/[0-9a-f]{2}\/(?:[0-9a-f]{38}|[0-9a-f]{62})(?=\/|$)|\bsha256:[0-9a-f]{64}(?![0-9a-f])/gi;
// What a "?" brings is in no record, on no host. These are only the marks that a search engine
// or a mail puts on a link somebody follows.
const CLICKED = /^(?:fbclid|gclid|gbraid|wbraid|dclid|msclkid|yclid|ttclid|twclid|igshid|igsh|li_fat_id|srsltid|epik|mc_[ce]id|_hs\w{1,8}|_ga|_gl|mkt_tok|oly_\w{1,12}|vero_\w{1,8}|utm_\w{1,20})$/i;
const holdsKey = (url, made) => {
  if (url.search.length > 16 && [...new URLSearchParams(tokenless(url.search.slice(0, 4000)))].slice(0, 50).some(([name, value]) => !CLICKED.test(name) && [name, value].some((text) => maskPath(text) !== text))) return true;
  if (made) return false;
  const path = tokenless(url.pathname).replace(BY_CONTENT, "");
  return maskPath(path) !== path;
};
export const carries = (request, url, { sent = null, attack = "", made = false } = {}) =>
  Boolean((sent && sent.bytes && sent.bytes.length) || attack || url.search || /[%$\\;`]/.test(url.pathname) || request.headers.get("authorization") || passedIn(request).length || holdsKey(url, made));

// The same request with nothing cut out, or null when it carried nothing: a plain visit
// is in the log already. { kind, head, body, meta, same, trick }: head is the request
// line and the headers, body the bytes that came after (as many as were read), and meta
// { start, odd, passed, pair, file, fetches, inner, length }, what was found in them. same and
// trick are texts: two payloads with the same one are the same, or the same trick. They
// hold what was sent, so whoever keeps them makes a number of them with a key (vault.js).
export async function wholeOf(request, url, { sent = null, family = "", attack = "", made = false, missed = false } = {}) {
  const host = url.hostname.toLowerCase();
  const bytes = (sent && sent.bytes) || new Uint8Array(0);
  const start = new TextDecoder().decode(bytes.subarray(0, 12000));
  const line = `${url.pathname}${url.search}`;
  const signIn = request.headers.get("authorization") || "";
  if (!carries(request, url, { sent, attack, made })) return null;
  const special = passedIn(request);

  const odd = (start.match(/[\ufffd\x00-\x08\x0e-\x1f]/g) || []).length;
  const is = odd > 2 && odd > start.length / 50 ? beginsAs(bytes) : "";
  const json = sent ? sent.json : undefined;
  const chat = family === "models" || isChat(json);
  const call = family === "mcp" && json && typeof json === "object" ? [].concat(json).find((one) => one && one.method === "tools/call") : null;
  const pair = pairIn(json, start, signIn);

  let kind = special.map(([, v]) => kindIn(v)).find(Boolean) || kindIn(line) || (chat ? "" : kindIn(start));
  if (!kind && request.headers.has("next-action")) kind = actionKind(start);
  if (!kind && /packed Java|program/.test(is)) kind = /Java object/.test(is) ? "object" : "upload";
  // A message to the support chat (assist.js), where it is no attack on a server.
  if (!kind && family === "assist" && bytes.length) kind = "prompt";
  if (!kind && call) kind = "tool";
  if (!kind && chat && bytes.length) kind = "model";
  // What the import box was given, sorted by whose address it is.
  const to = family === "import" ? placeOf(addressIn(url, sent || {}), homeOf(host).replace(/^www\./, "")) : null;
  if (!kind && to) kind = "fetch";
  // Typed on the made-up command line. Without an address or a way to fetch something it
  // attacks nothing, and does not count as one.
  const typed = !kind && family === "shell" && !OUTWARD.test(`${line} ${start}`.replace(/%([2-7][0-9a-f])/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))));
  if (!kind && family === "shell") kind = "command";
  if (!kind && attack) kind = "hole";
  if (!kind && pair) kind = isFactoryPair(...pair) ? FACTORY : "guess";
  if (!kind) kind = bytes.length || signIn || holdsKey(url, made) || (made && missed && url.search) ? "other" : "";
  if (!kind) return null;

  const heads = [];
  for (const [name, value] of request.headers) {
    if (ADDED.test(name)) continue;
    // Cloudflare adds the sender's own address at the end of this one.
    const said = name === "x-forwarded-for" ? value.split(",").slice(0, -1).join(",").trim() : value;
    if (said) heads.push(`${name}: ${said.slice(0, 4000)}`);
  }
  const head = [`${request.method} ${line.slice(0, 6000)}`, ...heads].join("\n").slice(0, MOST_HEAD);
  const marks = [...special.map(([n, v]) => `${n}: ${v.slice(0, 1000)}`), ...(bytes.length && request.headers.has("content-type") ? [`content-type: ${request.headers.get("content-type").slice(0, 120)}`] : [])];
  const print = bytes.length ? hex(await sha256(bytes)) : "";
  const core = coreOf({ line: `${request.method} ${line.slice(0, 2000)}`, odd: marks, body: is ? "" : start.slice(0, MOST_TEXT) });
  const found = chat || is ? null : await unwrapped(opened(core));
  const inner = found && found.worth ? { text: found.text.slice(0, 2000), how: found.how, more: found.more } : null;
  const own = host.split(".").slice(-2).join(".");
  // Two with the same number are the same: whatever says who sent it stays out of it.
  const same = `${request.method} ${tokenless(url.pathname)}${tokenless(url.search)}\n${marks.join("\n")}\n${signIn}\n${print}`;
  // Guesses at one login are one trick, whatever is tried.
  const trick = kind === "guess" || kind === FACTORY ? `${kind}\n${request.method} ${tokenless(url.pathname)}` : bones(`${kind}\n${tokenless(core)}${is ? print : ""}`);
  return {
    kind,
    typed,
    head,
    body: bytes,
    meta: { start: is ? "" : new TextDecoder().decode(bytes.subarray(0, MOST_TEXT)), odd: marks, passed: special.map(([name]) => name), pair: pair ? pair.map((p) => p.slice(0, 200)) : null, file: is ? { is, print } : null, fetches: to && to.host ? [{ host: to.host.slice(0, 253), port: to.port, path: to.path.slice(0, 120), role: to.sort === "cloud" ? "cloud" : to.sort === "inner" ? "inside" : TESTERS.test(to.host) ? "test" : "call" }] : chat ? [] : fetchesIn(`${core}\n${inner ? inner.text : ""}`, own), inner, length: Math.max(bytes.length, sent ? sent.length : 0) },
    same,
    trick,
  };
}
// What there is to explain: without the headers that every request has.
export const coreOf = ({ line, odd, body }) => [line, ...odd, ...(body ? ["", body] : [])].join("\n");

