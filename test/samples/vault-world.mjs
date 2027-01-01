// A vault of its own for a test: a database in memory, real keys, and the binding by which
// the traps put things in. Nothing here reads it other than its owner can.
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { add, forgetVault } from "../../src/vault.js";
import { unframed } from "../../src/frame.js";
import { openAsOwner } from "../../src/seal.js";
import { setupMark } from "../../src/passkey.js";
import { makeAll } from "../../tools/vault-keys.mjs";

export function d1() {
  const db = new DatabaseSync(":memory:");
  const prepare = (text, args = []) => ({
    bind: (...more) => prepare(text, more),
    all: async () => ({ results: db.prepare(text).all(...args) }),
    first: async () => db.prepare(text).get(...args) || null,
    run: async () => ({ meta: { changes: Number(db.prepare(text).run(...args).changes) } }),
  });
  return { db, prepare, batch: async (list) => Promise.all(list.map((s) => s.run())) };
}

export const OWNER = "owner@example.com";
export const WINDOW = "https://vault.example.workers.dev";
// When the setup key of every vault here was made (NOW in the tests).
export const SETUP_AT = Date.UTC(2026, 11, 28, 12) / 1000;
let keys = null;
export const keysMade = () => (keys ||= makeAll());

// { env, binding, sign, own, raw }: the settings of the vault, what a trap is bound to, the
// dashboard's key for tickets, the owner's own key, and raw() to read every row with that.
export async function vaultFor(more = {}) {
  forgetVault();
  const made = await keysMade();
  const env = { ...made.vault, LABYRINTH_VAULT_SETUP: await setupMark(made.setup, false, SETUP_AT), LABYRINTH_VAULT_DB: d1(), LABYRINTH_VAULT_OWNER: OWNER, ...more };
  const jobs = [];
  const ctx = { waitUntil: (work) => jobs.push(work) };
  const binding = { fetch: (url, init) => add.fetch(new Request(url, init), env, ctx) };
  const raw = async () => {
    if (!env.LABYRINTH_VAULT_DB.db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'rows'").get()) return [];
    const rows = env.LABYRINTH_VAULT_DB.db.prepare("SELECT * FROM rows ORDER BY first, id").all();
    return Promise.all(rows.map(async (row) => {
      const { meta, body } = unframed(await openAsOwner({ sealed: row.sealed, owner: row.owner }, made.owner, String(row.id)));
      return { ...row, url: meta.url, head: meta.head, length: meta.length, body, text: `${meta.head}\n\n${new TextDecoder().decode(body)}`, hot: Boolean(row.box) };
    }));
  };
  return { env, ctx, jobs, binding, sign: made.dashboard.LABYRINTH_VAULT_SIGN, own: made.owner, saved: made.saved, setup: made.setup, raw };
}

// A phone or a security key, as the browser on the page of the vault has it. make() and use()
// give the fields of the form. twist: what to change, for one that does not play by the rules.
const b64 = (bytes) => Buffer.from(bytes).toString("base64url");
export function authenticator(alg = -7) {
  const { publicKey, privateKey } = alg === -7 ? generateKeyPairSync("ec", { namedCurve: "P-256" }) : alg === -8 ? generateKeyPairSync("ed25519") : generateKeyPairSync("rsa", { modulusLength: 2048 });
  const id = randomBytes(32);
  const it = { id: b64(id), alg, key: b64(publicKey.export({ type: "spki", format: "der" })), counted: 0 };
  const client = (type, question, origin, more) => Buffer.from(JSON.stringify({ type, challenge: question, origin, crossOrigin: false, ...more }));
  const auth = (host, flags, counted, more = Buffer.alloc(0)) => {
    const n = Buffer.alloc(5);
    n[0] = flags;
    n.writeUInt32BE(counted, 1);
    return Buffer.concat([createHash("sha256").update(host).digest(), n, more]);
  };
  it.make = (question, { origin = WINDOW, host = new URL(WINDOW).host, flags = 0x45, type = "webauthn.create", client: more } = {}) => ({ id: it.id, alg: String(alg), key: it.key, client: b64(client(type, question, origin, more)), auth: b64(auth(host, flags, it.counted, Buffer.concat([Buffer.alloc(16), Buffer.from([0, id.length]), id, Buffer.from([0xa0])]))) });
  it.use = (question, { origin = WINDOW, host = new URL(WINDOW).host, flags = 5, type = "webauthn.get", counted = it.counted, client: more } = {}) => {
    const [said, data] = [client(type, question, origin, more), auth(host, flags, counted)];
    return { id: it.id, client: b64(said), auth: b64(data), seal: b64(sign(alg === -8 ? null : "sha256", Buffer.concat([data, createHash("sha256").update(said).digest()]), privateKey)) };
  };
  return it;
}
