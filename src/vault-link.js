// @ts-check
// What the dashboard has to do with the vault (vault.js): it gives its owner a ticket to
// read one payload there, and it is told what happened in the vault. Here it has no
// way to ask the vault for anything, and nowhere a binding to its database. The text of what
// a trap caught comes another way (vault-show.js).
//
//   LABYRINTH_VAULT_URL      where the window of the vault is
//   LABYRINTH_VAULT_SIGN     a secret: the private half of the pair for tickets
//
// Both write down what they did, each on its own side. A line there without one here
// means that somebody got past the dashboard, and goes to the owner's phone at once.
import { signTicket } from "./tickets.js";

const TABLES = [
  "CREATE TABLE IF NOT EXISTS tickets (n TEXT PRIMARY KEY, at INTEGER NOT NULL, who TEXT NOT NULL, id INTEGER NOT NULL, came INTEGER NOT NULL DEFAULT 0, told INTEGER NOT NULL DEFAULT 0) STRICT, WITHOUT ROWID",
];
const HOUR = 3600;
const made = new WeakSet();
async function tablesOf(env) {
  const db = env.LABYRINTH_DB;
  if (!made.has(db)) {
    await db.batch(TABLES.map((sql) => db.prepare(sql)));
    made.add(db);
  }
  return db;
}

// Where the window is, or "": an address of another domain than the dashboard's own.
export function windowOf(env) {
  try {
    const url = new URL(String(env.LABYRINTH_VAULT_URL || ""));
    return url.protocol === "https:" && env.LABYRINTH_VAULT_SIGN ? url.origin : "";
  } catch {
    return "";
  }
}

// ids: the one to read, then others of the same trick.
export async function giveTicket(env, { ids, who }, now = Date.now()) {
  const to = windowOf(env);
  const { n, ticket } = await signTicket(env.LABYRINTH_VAULT_SIGN, { ids, who, to }, now);
  const db = await tablesOf(env);
  // Written down before it is given away.
  await db.batch([
    db.prepare("INSERT INTO tickets (n, at, who, id) VALUES (?1, ?2, ?3, ?4)").bind(n, Math.floor(now / 1000), who, ids[0]),
    db.prepare("DELETE FROM tickets WHERE at < ?").bind(Math.floor(now / 1000) - 400 * 24 * HOUR),
  ]);
  return { to, ticket };
}

async function tell(env, message) {
  const [{ sendAlert }, { normalizeOptions }, { readDoc, KEYS }] = await Promise.all([import("./alerts.js"), import("./options.js"), import("./store.js")]);
  const { ntfy } = normalizeOptions(await readDoc(env, KEYS.settings));
  return ntfy.on ? sendAlert(env, ntfy, message) : "off";
}
const STRANGE = (what) => ({ title: "Labyrinth: the vault was opened without a ticket", message: `${what} The dashboard gave no ticket for that. If it was not you, change the secrets of the vault now.`, tags: ["rotating_light"], priority: 5 });
const SAYS = {
  opened: (id) => `read payload ${id} in the vault`,
  key: (id) => `asked the vault for the locked key of payload ${id}`,
  hot: (id) => `made payload ${id} readable in the vault`,
  wrong: () => "was refused at the vault: the passkey did not fit",
  added: () => "made a new passkey for the vault",
  refused: (id) => `was refused at the vault: the ticket for payload ${id} was used already, or too old`,
};
// The same for several payloads in one step. id: the first of them.
const MANY = {
  key: (n, id) => `asked the vault for the locked keys of ${n} payloads, ${id} the first`,
  hot: (n, id) => `made ${n} payloads readable in the vault, ${id} the first`,
};

// For the vault, as a service binding with the entrypoint "told" (wrangler.vault.toml). It
// has no address, and all it can do is add a line.
export const told = {
  async fetch(request, env) {
    if (request.method !== "POST" || !env.LABYRINTH_DB) return new Response(null, { status: 400 });
    const said = await request.json().catch(() => null);
    if (!Array.isArray(said)) return new Response(null, { status: 400 });
    // In an account of its own they wait to be sent on (node-payloads.js).
    if (env.LABYRINTH_ROLE === "node") return Response.json({ done: await (await import("./node-payloads.js")).keepLines(env, said) });
    const { noteChange } = await import("./people.js");
    const db = await tablesOf(env);
    // Those that were one step in the vault are one here. Only a few in a call, which may ask
    // a database only fifty times: the answer says how many lines are done.
    const same = (a, b) => a && b && MANY[a.what] && ["what", "at", "who", "ticket"].every((name) => a[name] === b[name]);
    let done = 0;
    for (let steps = 0; done < Math.min(said.length, 50) && steps < 6; steps++) {
      const one = said[done];
      const from = done++;
      while (done < said.length && same(one, said[done])) done++;
      const [at, id, many] = [Number(one && one.at) || 0, Number(one && one.id) || 0, done - from];
      const who = String((one && one.who) || "").slice(0, 120);
      const known = await db.prepare("UPDATE tickets SET came = max(came, ?2) WHERE n = ?1").bind(String((one && one.ticket) || ""), at).run();
      if (one && Object.hasOwn(SAYS, one.what)) await noteChange(env, who, many > 1 ? MANY[one.what](many, id) : SAYS[one.what](id), { now: at * 1000, once: 1 });
      if (!known.meta.changes) await tell(env, STRANGE("Somebody was in the vault."));
      else if (one.what === "wrong") await tell(env, { title: "Labyrinth: a wrong passkey at the vault", message: "Somebody with a ticket tried to get in, and the passkey did not fit. If it was not you, somebody is signed in to the dashboard as you.", tags: ["rotating_light"], priority: 5 });
      else if (one.what === "refused") await tell(env, { title: "Labyrinth: a used ticket at the vault", message: "A ticket for the vault came a second time, or too late, and was refused. That is fine if you pressed the button twice or went back a page. If not, somebody is signed in to the dashboard as you.", tags: ["key"], priority: 4 });
      else if (one.what === "added") await tell(env, { title: "Labyrinth: a new passkey for the vault", message: "It was made with a setup key from your Cloudflare account. If it was not you, change the password of that account now, and replace the passkeys.", tags: ["key"], priority: 5 });
    }
    return Response.json({ done });
  },
};

// A ticket that never got to the vault (hourly run in index.js): somebody may have taken it,
// or the vault cannot say anything. Gives what to alert about, or "".
export async function lostTickets(env, now = Date.now()) {
  if (!windowOf(env) || !env.LABYRINTH_DB) return 0;
  const db = await tablesOf(env);
  const done = await db.prepare("UPDATE tickets SET told = 1 WHERE told = 0 AND came = 0 AND at < ?").bind(Math.floor(now / 1000) - HOUR).run();
  if (done.meta.changes)
    await tell(env, { title: "Labyrinth: a ticket for the vault was not used", message: "It was made on the Payloads page, and the vault never said that it came. It is worth nothing any more. If you did not press that button, sign out everywhere.", tags: ["key"], priority: 3 });
  return done.meta.changes;
}
