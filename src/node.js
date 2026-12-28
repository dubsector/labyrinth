// @ts-check
// A Labyrinth in another Cloudflare account than the dashboard (LABYRINTH_ROLE "node").
// It traps by itself and records into its own account, as any other does. Once a minute
// it calls the dashboard: four times to send on what is new, and the fifth to fetch its
// own switches and experiments, which it stores here under the usual names. Nothing a bot
// asks for waits for any of it: with the line down the trap goes on with what it had, and
// up to two days of records are sent when it is back. What bots sent, whole, stays here.
// In a few other minutes of the hour it learns from its own records (before.js).
import { KEYS, canQuery, datasetOf, missesOf, sql, withoutIgnored, writeDoc } from "./store.js";
import { HEADER, KINDS, LEARNED, LINK, readLink, signed } from "./link.js";
import { TRAP_VERSION } from "./version.js";
import { beforeOf, countLearned, pieceFor, takePaths, takeSwitches } from "./before.js";

const TABLE = "CREATE TABLE IF NOT EXISTS link (name TEXT PRIMARY KEY, at INTEGER NOT NULL, body TEXT NOT NULL) STRICT, WITHOUT ROWID";
async function noted(env, name) {
  try {
    return await env.LABYRINTH_DB.prepare("SELECT at, body FROM link WHERE name = ?").bind(name).first();
  } catch (err) {
    if (!/no such table/i.test(String(err && err.message))) throw err;
    await env.LABYRINTH_DB.prepare(TABLE).run();
    return null;
  }
}
const note = (env, name, at, body = "") => env.LABYRINTH_DB.prepare("INSERT OR REPLACE INTO link (name, at, body) VALUES (?, ?, ?)").bind(name, at, body).run();

async function call(link, door, content, now) {
  const body = JSON.stringify(content);
  const res = await fetch(`${link.url}/node/${door}`, {
    method: "POST",
    headers: { "content-type": "application/json", [HEADER]: await signed(link, { door, at: Math.floor(now / 1000), turn: now, body }) },
    body,
    redirect: "manual",
    signal: AbortSignal.timeout(20000),
  });
  let said = null;
  try {
    said = await res.json();
  } catch {}
  return { status: res.status, said: said && typeof said === "object" ? said : {} };
}

// The query for what was saved from one second on: every column by its place.
export function queryFor(env, kind, from, end) {
  const { texts, numbers } = KINDS[kind];
  const columns = [...texts.map((_, i) => `blob${i + 1}`), ...numbers.map((_, i) => `double${i + 1}`)];
  return (
    `SELECT toUnixTimestamp(timestamp) AS t, index1, ${columns.join(", ")} FROM ${kind === "probes" ? datasetOf(env) : missesOf(env)} ` +
    `WHERE toUnixTimestamp(timestamp) >= ${from} AND toUnixTimestamp(timestamp) < ${end}${kind === "probes" ? " AND double10 < 2" : ""}${withoutIgnored(env)} ORDER BY t LIMIT ${LINK.rows + 1}`
  );
}
// { rows, next }: as many as fit, cut between two seconds so that none is sent twice or
// left out. When more than that came in one single second, the rest of it is lost.
export function cutRows(found, end, most = LINK.rows) {
  if (found.length <= most) return { rows: found, next: end };
  const last = Number(found[most].t);
  const whole = found.filter((r) => Number(r.t) < last);
  return whole.length ? { rows: whole, next: last } : { rows: found.slice(0, most), next: last + 1 };
}
const packed = (kind, r) => ({ t: Number(r.t), i: String(r.index1 || "unknown"), b: KINDS[kind].texts.map((_, i) => String(r[`blob${i + 1}`] ?? "")), d: KINDS[kind].numbers.map((_, i) => Number(r[`double${i + 1}`]) || 0) });

async function send(env, link, kind, now) {
  const seconds = Math.floor(now / 1000);
  const end = seconds - LINK.settle;
  const held = await noted(env, kind);
  const from = held ? Number(held.at) : 0;
  const start = Math.max(from || end - 3600, seconds - LINK.back);
  if (start >= end) return 0;
  const found = (await sql(env, queryFor(env, kind, start, end))).map((r) => packed(kind, r));
  let { rows, next } = cutRows(found, end);
  if (!rows.length) return 0;
  if (found.length > rows.length && found[rows.length].t < next) console.log("labyrinth", `${kind}: too many in one second, the rest of it is not sent`);
  // Fewer at a time when they are long.
  for (let most = LINK.rows; most > 1 && JSON.stringify(rows).length > LINK.bytes * 0.8; ) ({ rows, next } = cutRows(found, end, (most = Math.floor(most / 2))));
  const { status, said } = await call(link, "push", { kind, from, to: next, rows }, now);
  // The answer to an earlier call got lost: the dashboard knows where it was.
  if (status === 409 && Number.isInteger(said.at)) await note(env, kind, said.at);
  else if (status === 200) await note(env, kind, next);
  else throw new Error(`the dashboard answered ${status} ${String(said.error || "").slice(0, 20)}`);
  return rows.length;
}

const NAME = /^labyrinth\/(sites|maze|rules|company\/[a-z0-9.-]{4,100})$/;
async function fetchConfig(env, link, now) {
  const { status, said } = await call(link, "config", { version: TRAP_VERSION, learned: await countLearned(env).catch(() => null) }, now);
  if (status !== 200 || !said.docs || typeof said.docs !== "object") throw new Error(`the dashboard answered ${status} ${String(said.error || "").slice(0, 20)}`);
  // All of them are looked at before the first is stored: a damaged one would spoil
  // those that are read together with it.
  const docs = Object.entries(said.docs).filter(([name]) => NAME.test(name));
  for (const [name, text] of docs) {
    const doc = JSON.parse(text);
    if (!doc || typeof doc !== "object" || doc.v !== 1) throw new Error(`${name} is damaged`);
    // When the dashboard said so. An experiment counts only while its plan is known to be
    // the one in force (maze.js), and a copy of a copy would always look new.
    if (name === KEYS.maze) await writeDoc(env, name, { ...doc, fetched: now });
  }
  let changed = 0;
  for (const [name, text] of docs) {
    if (name === KEYS.maze) continue;
    const before = await noted(env, name);
    // One write for one that is as it was would use up the store's allowance.
    // Unless the store was emptied or replaced since.
    if (before && before.body === text && (await env.LABYRINTH_KV.get(name)) !== null) continue;
    if (name === KEYS.rules) await takeSwitches(env, JSON.parse(text));
    else await writeDoc(env, name, JSON.parse(text));
    await note(env, name, Math.floor(now / 1000), text);
    changed++;
  }
  // A company that is gone over there is gone here.
  const had = ((await env.LABYRINTH_DB.prepare("SELECT name FROM link WHERE name LIKE 'labyrinth/company/%'").all()).results || []).map((r) => String(r.name));
  for (const name of had.filter((n) => !Object.hasOwn(said.docs, n))) {
    await env.LABYRINTH_KV.delete(name);
    await env.LABYRINTH_DB.prepare("DELETE FROM link WHERE name = ?").bind(name).run();
  }
  return `${changed} changed`;
}

// What was learned on these sites before they moved here: one of the three an hour, each
// again once a day, until the dashboard's account has trapped nobody on them for a day.
// It is kept in the database, as the store's writes are few.
const kept = (env) => async (what) => {
  const row = await noted(env, `before ${what}`);
  return row && row.body ? JSON.parse(row.body) : null;
};
const ASK = { days: 60, quiet: 86400 };
async function fetchBefore(env, link, now) {
  const seconds = Math.floor(now / 1000);
  const began = await noted(env, "before began");
  if (!began) await note(env, "before began", seconds);
  if (await noted(env, "before done")) return "";
  let next = "";
  for (const what of LEARNED) {
    const row = await noted(env, `before ${what}`);
    if (!next && (!row || row.at <= seconds - 86400)) next = what;
  }
  if (!next) return "";
  const { status, said } = await call(link, "learned", { what: next }, now);
  if (status !== 200 || !Number.isInteger(said.at)) throw new Error(`the dashboard answered ${status} ${String(said.error || "").slice(0, 20)}`);
  if (next === "paths") await takePaths(env, said);
  await note(env, `before ${next}`, seconds, next === "paths" ? JSON.stringify({ at: said.at, last: said.last }) : JSON.stringify(said));
  // The last of the three in a round tells whether there will be another.
  const paths = next === LEARNED[LEARNED.length - 1] ? await kept(env)("paths") : null;
  if (paths && (!(Number(paths.last) > seconds - ASK.quiet) || (began && seconds - Number(began.at) > ASK.days * 86400))) await note(env, "before done", seconds);
  return `${next} of before`;
}

// Once a minute. Records of one kind each time, and of the other when there are none.
export async function nodeScheduled(env, now = Date.now()) {
  const link = readLink(env.LABYRINTH_LINK);
  const log = (name, said) => console.log("labyrinth", `${name}:`, said);
  const step = async (name, work) => {
    try {
      const said = await work();
      if (said) log(name, said);
    } catch (err) {
      log(`${name} failed`, String(err && err.message));
    }
  };
  if (!link || !env.LABYRINTH_DB || !env.LABYRINTH_KV || !canQuery(env)) return log("not connected", "this needs LABYRINTH_LINK, LABYRINTH_DB, LABYRINTH_KV, CF_ACCOUNT_ID and LABYRINTH_AE_TOKEN");
  const minute = Math.floor(now / 60000);
  // Each piece of the learning has its minute to itself, and the records go with the next.
  if (minute % 60 === 28) return step("what was learned before", () => fetchBefore(env, link, now));
  const piece = pieceFor({ ...env, LABYRINTH_BEFORE: beforeOf(kept(env), now) }, minute % 60, now);
  if (piece) return step(piece[0], piece[1]);
  // What could not go right after the visit (soon.js), and the misses, which nobody waits for.
  // Each call has a number of its own that is higher than the one before.
  let more = 0;
  await step("records", async () => (more = await send(env, link, "probes", now)));
  if (!more || minute % 5 === 2) await step("misses", () => send(env, link, "misses", now + 1));
  if (minute % 5 === 0 || !(await noted(env, KEYS.sites).catch(() => null))) await step("settings", () => fetchConfig(env, link, now + 2));
  if (minute % 60 === 24) await step("allowance", async () => (await import("./usage.js")).noteUsage(env, { now }));
  if (minute % 1440 === 187) {
    await step("old visitors", async () => (await import("./memory.js")).clearOld(env, Math.floor(now / 1000)));
    await step("old payloads", async () => (await import("./payloads.js")).dropOldPayloads(env, { now }));
  }
}
