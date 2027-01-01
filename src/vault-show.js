// @ts-check
// The one way by which the dashboard reads a payload: one at a time, by its number, as
// finished text. Only what this vault can open by itself. One that a real person might have
// sent, to a site of which not everything is shown, is not given out here, also not after its owner made it
// readable in the window (vault-window.js): to the dashboard it stays locked.
//
// It is a service binding with the entrypoint "show", and only the dashboard's Worker gets
// it (wrangler.toml). The dashboard asks when its owner opens a row, and keeps nothing.
import { vaultOf } from "./vault.js";
import { unframed } from "./frame.js";
import { openRow } from "./seal.js";
import { sentAsText } from "./vault-window.js";

// perHour: whoever got hold of the dashboard cannot carry off everything at once.
export const SHOW = { perHour: 300 };
const HOUR = 3600;

const answer = (status, body = "") => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

// Counts one more in this hour. false when there were enough.
async function mayShow(db, seconds) {
  const done = await db
    .prepare("INSERT INTO state VALUES ('shown', ?1 * 1000 + 1) ON CONFLICT (name) DO UPDATE SET value = CASE WHEN value / 1000 = ?1 THEN value + 1 ELSE ?1 * 1000 + 1 END WHERE value / 1000 <> ?1 OR value % 1000 < ?2")
    .bind(Math.floor(seconds / HOUR), SHOW.perHour)
    .run();
  return done.meta.changes > 0;
}

// 200 the text, 403 locked for its owner alone, 404 not here, 429 enough for this hour.
export async function showOne(env, id, now = Date.now()) {
  const db = await vaultOf(env);
  const row = await db.prepare("SELECT id, sealed, box, EXISTS (SELECT 1 FROM opened WHERE what = 'hot' AND id = rows.id) AND NOT EXISTS (SELECT 1 FROM opened WHERE what = 'all' AND id = rows.id) AS own FROM rows WHERE id = ?").bind(id).first();
  if (!row) return answer(404);
  if (!row.box || row.own) return answer(403);
  if (!(await mayShow(db, Math.floor(now / 1000)))) return answer(429);
  return answer(200, sentAsText(unframed(await openRow({ sealed: Uint8Array.from(row.sealed), box: Uint8Array.from(row.box) }, { secret: env.LABYRINTH_VAULT_SECRET, about: String(row.id) }))));
}

export const show = {
  async fetch(request, env) {
    const id = Number(new URL(request.url).searchParams.get("id"));
    if (request.method !== "GET" || !Number.isSafeInteger(id) || id < 1) return answer(400);
    try {
      return await showOne(env, id);
    } catch (err) {
      console.log("the vault", "not shown:", err instanceof Error ? err.name : "error");
      return answer(500);
    }
  },
};
