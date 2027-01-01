// @ts-check
// A ticket for the vault (vault-window.js): the dashboard's word that its owner, signed in
// again a moment ago, wants to read one payload. The dashboard signs it with a key the
// vault has only the public half of. It names the payload and the owner, lives for a
// minute and works once.
//
// It is given to the browser, which hands it to the vault in a form. The dashboard itself
// is given nothing for it.
import { fromBase64, toBase64 } from "./seal.js";

/** @type {any} */
const subtle = crypto.subtle;
const text = new TextEncoder();
const SIGNS = "sign1.";
const CHECKS = "check1.";
const ABOUT = "labyrinth vault ticket|";
export const TICKET = { seconds: 60, ids: 50 };

// { private, public }: one for the dashboard, one for the vault. Made by tools/vault-keys.mjs.
export async function makeTicketPair() {
  const pair = await subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const { d, x } = await subtle.exportKey("jwk", pair.privateKey);
  return { private: `${SIGNS}${d}.${x}`, public: `${CHECKS}${x}` };
}

// ids: the one to read first, then the others of the same trick, whose keys may be asked for.
// account: whose vault it is for, 0 is the dashboard's own. list: whether the others are to be
// gone through one after the other.
export async function signTicket(key, { ids, who, to, account = 0, list = false }, now = Date.now()) {
  const [, d, x] = /^sign1\.([\w-]{43})\.([\w-]{43})$/.exec(String(key || "").trim()) || [];
  if (!d) throw new Error("the key for tickets is missing");
  const sign = await subtle.importKey("jwk", { kty: "OKP", crv: "Ed25519", d, x }, { name: "Ed25519" }, false, ["sign"]);
  const at = Math.floor(now / 1000);
  const ticket = { v: 1, n: toBase64(crypto.getRandomValues(new Uint8Array(16))), ids: ids.slice(0, TICKET.ids), who, to, at, ends: at + TICKET.seconds, ...(account ? { account } : {}), ...(list ? { list: 1 } : {}) };
  const said = toBase64(text.encode(JSON.stringify(ticket)));
  return { n: ticket.n, ticket: `${said}.${toBase64(new Uint8Array(await subtle.sign("Ed25519", sign, text.encode(ABOUT + said))))}` };
}

// What a ticket says, once its seal is good, or null. Whether it is still good for
// anything is for the vault to say.
export async function readTicket(key, value) {
  const [, x] = /^check1\.([\w-]{43})$/.exec(String(key || "").trim()) || [];
  const [, said, seal] = /^([\w-]{40,4000})\.([\w-]{86})$/.exec(String(value || "")) || [];
  if (!x || !said) return null;
  try {
    const check = await subtle.importKey("jwk", { kty: "OKP", crv: "Ed25519", x }, { name: "Ed25519" }, false, ["verify"]);
    if (!(await subtle.verify("Ed25519", check, fromBase64(seal), text.encode(ABOUT + said)))) return null;
    const t = JSON.parse(new TextDecoder().decode(fromBase64(said)));
    const ids = Array.isArray(t.ids) ? t.ids.filter((id) => Number.isSafeInteger(id) && id > 0).slice(0, TICKET.ids) : [];
    if (t.v !== 1 || !/^[\w-]{22}$/.test(t.n) || !ids.length || typeof t.who !== "string" || typeof t.to !== "string") return null;
    return { n: t.n, ids, who: t.who.toLowerCase(), to: t.to, at: Number(t.at) || 0, ends: Number(t.ends) || 0, account: Number(t.account) || 0, list: t.list === 1 };
  } catch {
    return null;
  }
}
