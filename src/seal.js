// @ts-check
// How a payload is locked away in the vault (vault.js), and opened again.
//
// Every row has a key of its own, made for it and used once. That key is wrapped
// in one or two ways:
//
//   for the owner   always. To the public half of a pair whose private half is in the
//                   owner's password manager and in no Worker (tools/vault-keys.mjs).
//   for the vault     only for a row that may be read in the vault's own window. With a
//                   secret of the vault.
//
// A row without the second can be opened by nobody but the owner, whatever else
// somebody got hold of.
//
// The first is made with two methods at once, X25519 and ML-KEM-768 (FIPS 203), and
// both have to be broken to get at the key. The second of them is there because a
// quantum computer may one day break the first, and sealed rows can be copied today.
// Where the platform does not have it, the first is used alone (version 1). Nothing
// is ever stored open.
//
// It runs in a Worker and in Node alike: only what both have is used.

/** @type {any} */
const subtle = crypto.subtle;
const text = new TextEncoder();
const KEM = "ML-KEM-768";
// What a sealed key begins with: 1 is X25519 alone, 2 is both.
export const PLAIN = 1;
export const HYBRID = 2;
const SIZES = { x: 32, kem: 1184, ct: 1088, iv: 12, key: 32, tag: 16 };

export const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};
export const toBase64 = (bytes) => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(out).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
export const fromBase64 = (value) => {
  const said = String(value || "").trim();
  if (!/^[\w-]*$/.test(said)) throw new Error("not a key or a sealed one");
  return Uint8Array.from(atob(said.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
};
const random = (n) => crypto.getRandomValues(new Uint8Array(n));

// ---- the owner's pair --------------------------------------------------------------

// The public half as it is given to a vault: "box1." and both keys in one.
const PUBLIC = "box1.";
const PRIVATE = "open1.";
/** @type {Map<string, any>} */
const read = new Map();

// { x, kem, raw }: the keys ready for use. kem is null where the platform cannot use it.
export async function readPublic(value) {
  const said = String(value || "").trim();
  const had = read.get(said);
  if (had) return had;
  if (!said.startsWith(PUBLIC)) throw new Error("not the public half of an owner key");
  const raw = fromBase64(said.slice(PUBLIC.length));
  if (raw.length !== SIZES.x + SIZES.kem) throw new Error("not the public half of an owner key");
  const x = await subtle.importKey("raw", raw.slice(0, SIZES.x), { name: "X25519" }, false, []);
  let kem = null;
  try {
    kem = await subtle.importKey("jwk", { kty: "AKP", alg: KEM, pub: toBase64(raw.subarray(SIZES.x)) }, { name: KEM }, false, ["encapsulateBits"]);
  } catch {}
  const keys = { x, kem, raw };
  if (read.size > 3) read.clear();
  read.set(said, keys);
  return keys;
}

// What the owner compares by eye: both public keys are in it.
export async function fingerprintOf(value) {
  const { raw } = await readPublic(value);
  const sum = new Uint8Array(await subtle.digest("SHA-256", join(text.encode("labyrinth box owner key"), raw)));
  return [...sum.subarray(0, 10)].map((b) => b.toString(16).padStart(2, "0")).join("").replace(/(.{4})(?=.)/g, "$1-");
}

// A new pair: { public, private }. Only the owner's tool makes one of these.
export async function makePair() {
  const x = await subtle.generateKey({ name: "X25519" }, true, ["deriveBits"]);
  const kem = await subtle.generateKey({ name: KEM }, true, ["encapsulateBits", "decapsulateBits"]);
  const [xPrivate, kemPrivate] = [await subtle.exportKey("jwk", x.privateKey), await subtle.exportKey("jwk", kem.privateKey)];
  return {
    public: PUBLIC + toBase64(join(fromBase64(xPrivate.x), fromBase64(kemPrivate.pub))),
    private: PRIVATE + toBase64(join(fromBase64(xPrivate.d), fromBase64(kemPrivate.priv), fromBase64(xPrivate.x), fromBase64(kemPrivate.pub))),
  };
}
async function readPrivate(value) {
  const said = String(value || "").trim();
  if (!said.startsWith(PRIVATE)) throw new Error("not the private half of an owner key");
  const raw = fromBase64(said.slice(PRIVATE.length));
  if (raw.length !== 32 + 64 + SIZES.x + SIZES.kem) throw new Error("not the private half of an owner key");
  const [d, seed, xPublic, kemPublic] = [raw.subarray(0, 32), raw.subarray(32, 96), raw.subarray(96, 128), raw.subarray(128)];
  return {
    raw: join(xPublic, kemPublic),
    x: await subtle.importKey("jwk", { kty: "OKP", crv: "X25519", d: toBase64(d), x: toBase64(xPublic) }, { name: "X25519" }, false, ["deriveBits"]),
    kem: () => subtle.importKey("jwk", { kty: "AKP", alg: KEM, pub: toBase64(kemPublic), priv: toBase64(seed) }, { name: KEM }, false, ["decapsulateBits"]),
  };
}

// ---- a key wrapped for the owner -----------------------------------------------------

// Everything that was used goes into the wrapping key: nothing of it can be swapped for
// something else without the key being another one.
async function wrapping(version, shared, publicKeys, fresh, ct, about) {
  const from = await subtle.importKey("raw", join(...shared), "HKDF", false, ["deriveKey"]);
  const info = join(text.encode(`labyrinth box, a row's key for its owner, version ${version}|`), publicKeys, fresh, ct, text.encode(about));
  // HKDF takes no more than 1024 bytes there in some places, so it is its hash.
  const short = new Uint8Array(await subtle.digest("SHA-256", info));
  return subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: short }, from, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
const NONE = new Uint8Array(0);
// The wrapping key is used for this one row alone, so the number that goes with it may be fixed.
const ONCE = new Uint8Array(SIZES.iv);

export async function wrapForOwner(rowKey, publicKey, about) {
  const to = await readPublic(publicKey);
  const pair = await subtle.generateKey({ name: "X25519" }, false, ["deriveBits"]);
  const fresh = new Uint8Array(await subtle.exportKey("raw", pair.publicKey));
  const one = new Uint8Array(await subtle.deriveBits({ name: "X25519", public: to.x }, pair.privateKey, 256));
  let two = NONE;
  let ct = NONE;
  if (to.kem) {
    try {
      const made = await subtle.encapsulateBits({ name: KEM }, to.kem);
      two = new Uint8Array(made.sharedKey);
      ct = new Uint8Array(made.ciphertext);
      if (two.length !== 32 || ct.length !== SIZES.ct) two = ct = NONE;
    } catch {
      two = ct = NONE;
    }
  }
  const version = ct.length ? HYBRID : PLAIN;
  const key = await wrapping(version, [one, two], to.raw, fresh, ct, about);
  const locked = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv: ONCE }, key, rowKey));
  return join(Uint8Array.of(version), fresh, ct, locked);
}

// Only where the owner's private key is: in the owner's tool.
export async function unwrapAsOwner(wrapped, privateKey, about) {
  const version = wrapped[0];
  const most = version === HYBRID ? SIZES.ct : 0;
  if ((version !== PLAIN && version !== HYBRID) || wrapped.length !== 1 + SIZES.x + most + SIZES.key + SIZES.tag) throw new Error("not a wrapped key");
  const mine = await readPrivate(privateKey);
  const fresh = wrapped.slice(1, 1 + SIZES.x);
  const ct = wrapped.slice(1 + SIZES.x, 1 + SIZES.x + most);
  const theirs = await subtle.importKey("raw", fresh, { name: "X25519" }, false, []);
  const one = new Uint8Array(await subtle.deriveBits({ name: "X25519", public: theirs }, mine.x, 256));
  const two = most ? new Uint8Array(await subtle.decapsulateBits({ name: KEM }, await mine.kem(), ct)) : NONE;
  const key = await wrapping(version, [one, two], mine.raw, fresh, ct, about);
  return new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: ONCE }, key, wrapped.slice(1 + SIZES.x + most)));
}

// ---- a key wrapped for the vault, and the row itself --------------------------------------

/** @type {Map<string, any>} */
const secrets = new Map();
// A secret of 32 bytes or more, for one purpose: what is made for one never fits another.
export async function secretFor(secret, purpose, kind = "AES-GCM") {
  const name = `${kind}|${purpose}|${secret}`;
  const had = secrets.get(name);
  if (had) return had;
  if (String(secret || "").length < 32) throw new Error("a secret of the vault is missing or too short");
  const from = await subtle.importKey("raw", text.encode(secret), "HKDF", false, ["deriveKey"]);
  const how = { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: text.encode(`labyrinth box|${purpose}`) };
  const key = await (kind === "HMAC"
    ? subtle.deriveKey(how, from, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign"])
    : subtle.deriveKey(how, from, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]));
  if (secrets.size > 12) secrets.clear();
  secrets.set(name, key);
  return key;
}
export const macOf = async (secret, purpose, data) => new Uint8Array(await subtle.sign("HMAC", await secretFor(secret, purpose, "HMAC"), typeof data === "string" ? text.encode(data) : data));

export async function lock(key, data, about) {
  const iv = random(SIZES.iv);
  return join(iv, new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv, additionalData: text.encode(about) }, key, data)));
}
export const unlock = async (key, locked, about) =>
  new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: locked.slice(0, SIZES.iv), additionalData: text.encode(about) }, key, locked.slice(SIZES.iv)));
const rowKeyOf = (raw) => subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);

// { sealed, owner, box }: the row's bytes locked, its key for the owner, and, where it is
// `open`, for the vault too, else null. `about` is what the row is known by: a row, or a
// key, put in another one's place does not open.
export async function sealRow(data, { publicKey, secret, about, open }) {
  const raw = random(SIZES.key);
  const [sealed, owner, box] = await Promise.all([
    rowKeyOf(raw).then((key) => lock(key, data, `row|${about}`)),
    wrapForOwner(raw, publicKey, about),
    open ? secretFor(secret, "rows").then((key) => lock(key, raw, `key|${about}`)) : null,
  ]);
  raw.fill(0);
  return { sealed, owner, box };
}
export async function openRow({ sealed, box }, { secret, about }) {
  if (!box || !box.length) throw new Error("only its owner can open this one");
  const raw = await unlock(await secretFor(secret, "rows"), box, `key|${about}`);
  return unlock(await rowKeyOf(raw), sealed, `row|${about}`);
}
export async function openAsOwner({ sealed, owner }, privateKey, about) {
  return unlock(await rowKeyOf(await unwrapAsOwner(owner, privateKey, about)), sealed, `row|${about}`);
}
