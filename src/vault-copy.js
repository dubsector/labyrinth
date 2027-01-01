// @ts-check
// Copies a vault into this one, a few rows at a time (the vault's cron): for one that has
// got another name, as Cloudflare cannot give a database another. While that lasts this
// vault has the older database as well, as LABYRINTH_VAULT_OLD_DB.
//
// The rows go over as they are, locked. Their keys fit because this vault was given the
// secrets of the older one (tools/vault-from-box.mjs), and that is tried before the first is
// copied. Nothing is ever taken out of the older one. What still comes in there is copied too, for as long
// as this runs.
import { stateOf, vaultOf } from "./vault.js";
import { openRow } from "./seal.js";

// perRun, bytes: a run has 10 ms, and may ask its databases only fifty times.
export const COPY_IN = { page: 500, pages: 4, perRun: 20, bytes: 200000, opened: 200 };
const keep = (db, name, value) => db.prepare("INSERT INTO state VALUES (?1, ?2) ON CONFLICT (name) DO UPDATE SET value = excluded.value").bind(name, value);
// start: the first bytes of what is locked, which are new for every locking.
const LIST = "id, first, last, box IS NOT NULL AS open, substr(hex(sealed), 1, 40) AS start";

export async function copySome(env) {
  const old = env.LABYRINTH_VAULT_OLD_DB;
  const db = await vaultOf(env);
  const one = await old.prepare("SELECT id, sealed, box FROM rows WHERE box IS NOT NULL ORDER BY last DESC LIMIT 1").first();
  if (one) {
    try {
      await openRow({ sealed: Uint8Array.from(one.sealed), box: Uint8Array.from(one.box) }, { secret: env.LABYRINTH_VAULT_SECRET, about: String(one.id) });
    } catch {
      return "STOPPED: this vault cannot open what is in the older one, so it has other secrets. Nothing was copied";
    }
  }
  // First what was opened: it says which rows are their owner's alone (vault-show.js).
  const { results: opened } = await old.prepare("SELECT n, at, what, id, who, ticket FROM opened WHERE n > ? ORDER BY n LIMIT ?").bind(await stateOf(db, "copy-opened"), COPY_IN.opened).all();
  if (opened.length)
    await db.batch([
      db.prepare("INSERT INTO opened (at, what, id, who, ticket, told) SELECT value ->> 'at', value ->> 'what', value ->> 'id', value ->> 'who', value ->> 'ticket', 1 FROM json_each(?)").bind(JSON.stringify(opened)),
      keep(db, "copy-opened", Number(opened[opened.length - 1].n)),
    ]);
  if (opened.length === COPY_IN.opened) return "copying the list of what was opened";
  const since = await stateOf(old, "since");
  if (since > (await stateOf(db, "since"))) await keep(db, "since", since).run();

  let [from, there] = [await stateOf(db, "copy-from"), await stateOf(db, "copy-there")];
  for (let i = 0; i < COPY_IN.pages; i++) {
    const { results: rows } = await old.prepare(`SELECT ${LIST}, size FROM rows WHERE id > ? ORDER BY id LIMIT ?`).bind(from, COPY_IN.page).all();
    const here = new Map((await db.prepare(`SELECT ${LIST} FROM rows WHERE id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(rows.map((r) => Number(r.id)))).all()).results.map((r) => [Number(r.id), r]));
    const wanting = rows.filter((r) => {
      const has = here.get(Number(r.id));
      return !has || Number(has.last) < Number(r.last) || Number(has.first) > Number(r.first) || (r.open && !has.open && has.start === r.start);
    });
    if (wanting.length) {
      let bytes = 0;
      const now = wanting.slice(0, COPY_IN.perRun).filter((r, n) => (bytes += Number(r.size)) <= COPY_IN.bytes || !n).map((r) => Number(r.id));
      const { results } = await old.prepare("SELECT id, first, last, endless, size, made, moved, hex(sealed) AS sealed, hex(owner) AS owner, hex(box) AS box FROM rows WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(now)).all();
      // A row that came to both was locked twice, and the key of the one does not fit the other.
      await db
        .prepare(
          "INSERT INTO rows (id, first, last, endless, size, made, moved, sealed, owner, box) SELECT value ->> 'id', value ->> 'first', value ->> 'last', value ->> 'endless', value ->> 'size', value ->> 'made', value ->> 'moved', unhex(value ->> 'sealed'), unhex(value ->> 'owner'), nullif(unhex(value ->> 'box'), x'') FROM json_each(?) WHERE true " +
            "ON CONFLICT (id) DO UPDATE SET first = min(first, excluded.first), last = max(last, excluded.last), box = CASE WHEN sealed = excluded.sealed THEN coalesce(box, excluded.box) ELSE box END"
        )
        .bind(JSON.stringify(results))
        .run();
      return `${now.length} copied, and ${wanting.length > now.length ? "more" : "perhaps more"} to come`;
    }
    there += rows.length;
    if (rows.length < COPY_IN.page) {
      await db.batch([keep(db, "copy-from", 0), keep(db, "copy-there", 0)]);
      return `all of them are here: ${there} in the older vault, and each of them in this one`;
    }
    from = Number(rows[rows.length - 1].id);
  }
  await db.batch([keep(db, "copy-from", from), keep(db, "copy-there", there)]);
  return `${there} looked at, and all of them are here so far`;
}
