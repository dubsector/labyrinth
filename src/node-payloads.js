// @ts-check
// The other end of account-payloads.js: a Labyrinth in an account of its own sends the
// cleaned copies of what bots sent to the dashboard, and what its vault says was opened.
// What was really sent stays in the vault of this account, and there is no way here to ask it.
import { THEIRS } from "./account-payloads.js";
import { LINK } from "./link.js";

const isNew = (err) => /no such table/i.test(String(err && err.message));
const TABLE = "CREATE TABLE IF NOT EXISTS vault_said (n INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, what TEXT NOT NULL, id INTEGER NOT NULL, ticket TEXT NOT NULL) STRICT";
const KEPT = 2000;

// From the vault of this account (told in vault-link.js). Who it was stays here: the ticket
// says that, and the dashboard made it.
export async function keepLines(env, said) {
  const lines = said.slice(0, 50).map((one) => [Math.floor(Number(one && one.at) || 0), String((one && one.what) || "").slice(0, 20), Math.max(0, Math.floor(Number(one && one.id) || 0)), String((one && one.ticket) || "").slice(0, 40)]);
  await env.LABYRINTH_DB.batch([
    env.LABYRINTH_DB.prepare(TABLE),
    env.LABYRINTH_DB.prepare("INSERT INTO vault_said (at, what, id, ticket) SELECT value ->> 0, value ->> 1, value ->> 2, value ->> 3 FROM json_each(?)").bind(JSON.stringify(lines)),
    env.LABYRINTH_DB.prepare("DELETE FROM vault_said WHERE n <= (SELECT max(n) FROM vault_said) - ?").bind(KEPT),
  ]);
  return lines.length;
}
export async function sendLines(env, call, now) {
  const db = env.LABYRINTH_DB;
  const { results = [] } = await db.prepare("SELECT n, at, what, id, ticket FROM vault_said ORDER BY n LIMIT ?").bind(THEIRS.lines).all().catch((err) => {
    if (isNew(err)) return {};
    throw err;
  });
  if (!results.length) return 0;
  await call({ kind: "opened", rows: results.map(({ n, ...one }) => one) }, now);
  await db.prepare("DELETE FROM vault_said WHERE n <= ?").bind(results[results.length - 1].n).run();
  return results.length;
}

// The copies that are new or came again since the last time, the oldest first. from: how far
// it has got, { last, id }, and gives how far it is now, or null when there is nothing.
// missed: those that no trap caught. They go by themselves, so that no flood of them holds up
// the others.
export async function sendCopies(env, call, from, now, missed = false) {
  const until = Math.floor(now / 1000) - LINK.settle;
  const { results = [] } = await env.LABYRINTH_DB
    .prepare(`SELECT id, skeleton, first, last, endless, kind, sealed, copy FROM payloads WHERE account = 0 AND endless IN (${missed ? "2" : "0, 1"}) AND last >= ?1 AND (last > ?1 OR id > ?2) AND last < ?3 ORDER BY last, id LIMIT ?4`)
    .bind(from.last, from.id, until, THEIRS.rows)
    .all()
    .catch((err) => {
      if (isNew(err)) return {};
      throw err;
    });
  if (!results.length) return null;
  const rows = [];
  for (const r of results) {
    try {
      const { user, ask, before, ...copy } = JSON.parse(r.copy);
      const row = { id: Number(r.id), skeleton: Number(r.skeleton), first: Number(r.first), last: Number(r.last), endless: Number(r.endless), copy: { ...copy, kind: String(r.kind), sealed: Number(r.sealed) } };
      if (JSON.stringify(row).length <= THEIRS.record) rows.push(row);
    } catch {}
  }
  if (rows.length) await call({ kind: "payloads", rows }, now);
  const end = results[results.length - 1];
  return { last: Number(end.last), id: Number(end.id), sent: rows.length, all: results.length < THEIRS.rows };
}
