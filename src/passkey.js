// @ts-check
// The passkeys of the vault (vault-window.js), the second proof beside a ticket. They are
// made for the address of the vault and for nothing else, so no other page can ask for one,
// a page that only looks like the vault gets nothing, and there is nothing to type that
// somebody could steal.
//
//   using one    The browser signs a question. It is made of the ticket and of the payload
//                that is asked for, counts for five minutes and once, and the vault
//                checks the signature, where it was asked, and that a person was
//                recognized by a finger, a face or a PIN.
//   making one   takes a ticket and a setup key from tools/vault-keys.mjs, which only
//                whoever is signed in to the Cloudflare account can get. The vault knows
//                only its fingerprint and when it was made. It is good for two passkeys, and for an
//                hour, whether it was used or not.
//
// What an authenticator says about its maker is not looked at: whoever has the setup key
// may use what they like.
import { fromBase64, join, macOf, toBase64 } from "./seal.js";

/** @type {any} */
const subtle = crypto.subtle;
const text = new TextEncoder();
// ahead: how far the clock of the computer that made a setup key may be ahead.
export const PASSKEY = { asks: 300, setup: 3600, ahead: 300, perSetup: 2, form: 20000 };
export const TABLE =
  // made: which setup key it was made with. counted: how often it says it was used, 0
  // for those that do not count. gone: whether it was replaced.
  "CREATE TABLE IF NOT EXISTS passkeys (id TEXT PRIMARY KEY, who TEXT NOT NULL, alg INTEGER NOT NULL, key TEXT NOT NULL, counted INTEGER NOT NULL, at INTEGER NOT NULL, made TEXT NOT NULL, gone INTEGER NOT NULL DEFAULT 0) STRICT";

// What a passkey may sign with: ES256 is what nearly all of them have, RS256 is for older
// ones of Windows.
const KINDS = new Map([
  [-7, { read: { name: "ECDSA", namedCurve: "P-256" }, check: { name: "ECDSA", hash: "SHA-256" } }],
  [-8, { read: { name: "Ed25519" }, check: { name: "Ed25519" } }],
  [-257, { read: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, check: { name: "RSASSA-PKCS1-v1_5" } }],
]);
const sha256 = async (data) => new Uint8Array(await subtle.digest("SHA-256", data));
const same = (a, b) => {
  let off = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) off |= a[i] ^ (b[i] || 0);
  return off === 0;
};
const readKey = (alg, key) => subtle.importKey("spki", fromBase64(key), /** @type {any} */ (KINDS.get(alg)).read, false, ["verify"]);

// ---- the question ------------------------------------------------------------------------

// about: what the answer counts for, as [purpose, ticket, payload]. The question is worked
// out again when the answer comes, so an answer for one thing never fits another.
const questionFor = (env, { nonce, ends }, about) => macOf(env.LABYRINTH_VAULT_SECRET, "questions", JSON.stringify([nonce, ends, ...about]));
export async function askFor(env, about, seconds) {
  const ask = { nonce: toBase64(crypto.getRandomValues(new Uint8Array(16))), ends: seconds + PASSKEY.asks };
  return { ask: `${ask.nonce}.${ask.ends}`, question: toBase64(await questionFor(env, ask, about)) };
}

// What browser and authenticator say about where and how it was answered. Gives what the
// authenticator said, or null. The question is used up here.
async function answered(env, db, { type, ask, about, url, client, auth }, seconds) {
  const [, nonce, till] = /^([\w-]{22})\.(\d{10})$/.exec(String(ask)) || [];
  const ends = Number(till);
  if (!nonce || ends < seconds || ends > seconds + PASSKEY.asks) return null;
  const said = JSON.parse(new TextDecoder().decode(client));
  if (said.type !== type || said.origin !== url.origin || said.crossOrigin === true || said.topOrigin !== undefined) return null;
  if (!same(fromBase64(String(said.challenge)), await questionFor(env, { nonce, ends }, about))) return null;
  // Bit 0: somebody was there. Bit 2: and was recognized.
  if (auth.length < 37 || (auth[32] & 5) !== 5 || !same(auth.subarray(0, 32), await sha256(text.encode(url.hostname)))) return null;
  const first = await db.prepare("INSERT INTO once VALUES (?1, ?2) ON CONFLICT (n) DO NOTHING").bind(`ask|${nonce}`, ends).run();
  if (!first.meta.changes) return null;
  return { counted: new DataView(auth.buffer, auth.byteOffset).getUint32(33) };
}

// ---- using one -------------------------------------------------------------------------------

export const passkeysOf = async (db, who) => (await db.prepare("SELECT id, alg, key, counted, at, made FROM passkeys WHERE who = ? AND gone = 0 ORDER BY at").bind(who).all()).results;

// An ECDSA signature comes as two numbers in ASN.1, and is checked as 64 bytes.
export function plainSignature(der) {
  let at = 2;
  const number = () => {
    if (der[at] !== 2) throw new Error("not a signature");
    const size = der[at + 1];
    const one = der.subarray(at + 2, (at += 2 + size));
    const short = one[0] === 0 ? one.subarray(1) : one;
    if (one.length !== size || !short.length || short.length > 32) throw new Error("not a signature");
    return join(new Uint8Array(32 - short.length), short);
  };
  if (der[0] !== 0x30 || der[1] !== der.length - 2) throw new Error("not a signature");
  const both = join(number(), number());
  if (at !== der.length) throw new Error("not a signature");
  return both;
}

// form: what the page sent. Whether that is a good answer of a passkey of this person.
export async function proved(env, db, { form, who, about, url }, seconds) {
  try {
    const [client, auth, seal] = ["client", "auth", "seal"].map((name) => fromBase64(String(form.get(name) || "")));
    const key = (await passkeysOf(db, who)).find((one) => one.id === form.get("id"));
    if (!key) return false;
    const alg = Number(key.alg);
    const signed = join(auth, await sha256(client));
    if (!(await subtle.verify(/** @type {any} */ (KINDS.get(alg)).check, await readKey(alg, key.key), alg === -7 ? plainSignature(seal) : seal, signed))) return false;
    const it = await answered(env, db, { type: "webauthn.get", ask: form.get("ask"), about, url, client, auth }, seconds);
    if (!it) return false;
    // One that counts and does not go up was copied.
    const done = await db.prepare("UPDATE passkeys SET counted = ?2 WHERE id = ?1 AND gone = 0 AND ((counted = 0 AND ?2 = 0) OR counted < ?2)").bind(key.id, it.counted).run();
    return done.meta.changes > 0;
  } catch {
    return false;
  }
}

// ---- making one -------------------------------------------------------------------------------

// The fingerprint of a setup key, as the vault has it: "add." for one more passkey, "new."
// for one that takes the place of all others, then the second it was made in.
export async function setupMark(key, fresh, seconds) {
  const said = String(key).toUpperCase().replace(/[^A-Z2-7]/g, "");
  const start = `${fresh ? "new" : "add"}.${seconds}`;
  return said.length < 32 ? "" : `${start}.${toBase64(await sha256(text.encode(`labyrinth vault setup|${start}|${said}`)))}`;
}
// When a setup key was made, by its fingerprint, or 0 for one that is too old by now.
function madeAt(set, seconds) {
  const at = Number((/^(?:new|add)\.(\d{10})\.[\w-]{43}$/.exec(set) || [])[1]) || 0;
  return at > seconds - PASSKEY.setup && at <= seconds + PASSKEY.ahead ? at : 0;
}
// Which setup key it is, while it is good, or "".
export async function readSetup(env, db, key, seconds) {
  const set = String(env.LABYRINTH_VAULT_SETUP || "").trim();
  const at = madeAt(set, seconds);
  if (!at) return "";
  const mark = await setupMark(key, set.startsWith("new."), at);
  return mark && same(text.encode(mark), text.encode(set)) && (await setupLeft(db, set, seconds)) > 0 ? set : "";
}
// How many passkeys can still be made with it.
export async function setupLeft(db, set, seconds) {
  if (!madeAt(set, seconds)) return 0;
  const { n } = await db.prepare("SELECT count(*) AS n FROM passkeys WHERE made = ?").bind(set).first();
  return PASSKEY.perSetup - Number(n);
}

// Keeps a new one. set: the setup key it is made with, which the vault has looked at.
export async function addPasskey(env, db, { form, who, about, url, set }, seconds) {
  try {
    if (set !== String(env.LABYRINTH_VAULT_SETUP || "").trim() || !madeAt(set, seconds)) return false;
    const [client, auth] = ["client", "auth"].map((name) => fromBase64(String(form.get(name) || "")));
    const [id, alg, key] = [String(form.get("id")), Number(form.get("alg")), String(form.get("key"))];
    if (!/^[\w-]{16,1400}$/.test(id) || !KINDS.has(alg)) return false;
    await readKey(alg, key);
    // Bit 6: a new key is in it, and after 16 bytes for the maker its name.
    const name = fromBase64(id);
    if (!(auth[32] & 64) || auth[53] * 256 + auth[54] !== name.length || !same(auth.subarray(55, 55 + name.length), name)) return false;
    const it = await answered(env, db, { type: "webauthn.create", ask: form.get("ask"), about, url, client, auth }, seconds);
    if (!it) return false;
    // The most is looked at in the same step, so that many at once are not more.
    const done = await db
      .prepare("INSERT INTO passkeys (id, who, alg, key, counted, at, made) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE (SELECT count(*) FROM passkeys WHERE made = ?7) < ?8 ON CONFLICT (id) DO NOTHING")
      .bind(id, who, alg, key, it.counted, seconds, set, PASSKEY.perSetup)
      .run();
    if (!done.meta.changes) return false;
    if (set.startsWith("new.")) await db.prepare("UPDATE passkeys SET gone = 1 WHERE made != ?").bind(set).run();
    return true;
  } catch {
    return false;
  }
}

// ---- in the browser ---------------------------------------------------------------------------------

// The only script the vault has. It is on the pages where a passkey is asked for, and
// nothing that a bot sent is ever on one of them. It fills in the form and sends it.
export const PASSKEY_JS = `(() => {
const form = document.getElementById("passkey"), said = document.getElementById("said"), press = form.querySelector("button");
const ask = JSON.parse(form.dataset.ask);
const from = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const to = (b) => btoa(Array.from(new Uint8Array(b), (n) => String.fromCharCode(n)).join("")).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/, "");
const ids = ask.ids.map((id) => ({ type: "public-key", id: from(id) }));
const put = (all) => { for (const [name, value] of Object.entries(all)) form.elements[name].value = value; form.submit(); };
async function go() {
  press.disabled = true; said.textContent = "";
  try {
    if (!window.PublicKeyCredential) throw new Error("none");
    if (ask.user) {
      const made = await navigator.credentials.create({ publicKey: { challenge: from(ask.question), rp: { id: location.hostname, name: "The vault" }, user: { id: from(ask.user), name: ask.who, displayName: "The vault" }, pubKeyCredParams: [-7, -8, -257].map((alg) => ({ type: "public-key", alg })), authenticatorSelection: { residentKey: "preferred", userVerification: "required" }, excludeCredentials: ids, attestation: "none", timeout: 240000 } });
      const r = made.response;
      put({ id: to(made.rawId), alg: r.getPublicKeyAlgorithm(), key: to(r.getPublicKey()), auth: to(r.getAuthenticatorData()), client: to(r.clientDataJSON) });
    } else {
      const got = await navigator.credentials.get({ publicKey: { challenge: from(ask.question), rpId: location.hostname, allowCredentials: ids, userVerification: "required", timeout: 240000 } });
      const r = got.response;
      put({ id: to(got.rawId), auth: to(r.authenticatorData), client: to(r.clientDataJSON), seal: to(r.signature) });
    }
  } catch (err) {
    press.disabled = false;
    said.textContent = err.message === "none" ? "This browser has no passkeys." : err.name === "InvalidStateError" ? "This device has a passkey for the vault already. Use another device." : "That did not work. Press the button to try again.";
  }
}
form.addEventListener("submit", (e) => { e.preventDefault(); go(); });
if (!ask.user) go();
})();`;
