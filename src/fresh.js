// What was saved a moment ago, for the dashboard and the hourly run.
//
// Workers KV may go on giving out an old copy of a document for a minute or
// more after it was replaced. A page would then not show what the press of a
// button just found, and worse, the next change would be built on the old copy
// and undo the last one. So every document is also put in D1, which always
// answers with the latest, and for a few minutes is read from there instead.
//
// The Maze never comes here: a scanner's request reads KV as it always has,
// where being a few minutes behind does no harm. Without a LABYRINTH_DB
// binding the copy is kept in memory, which helps for as long as the same
// machine answers.
const FOR_MS = 10 * 60 * 1000;
// Documents are read a dozen at a time, so what D1 has is asked for once.
const LISTED_MS = 2000;
const TABLE = "CREATE TABLE IF NOT EXISTS fresh (name TEXT PRIMARY KEY, at INTEGER NOT NULL, body TEXT NOT NULL) STRICT, WITHOUT ROWID";

// In place of a document that was deleted: KV may go on giving that out as well.
const GONE = "";

const memories = new WeakMap();
function inMemory(kv) {
  if (!memories.has(kv)) memories.set(kv, new Map());
  const held = memories.get(kv);
  return {
    list: async (since) => new Set([...held].filter(([, e]) => e.at > since).map(([name]) => name)),
    get: async (name) => (held.has(name) ? held.get(name).body : null),
    put: async (name, body, at) => void held.set(name, { at, body }),
  };
}
function inD1(db) {
  return {
    // Before the first change there is no table yet, which is nothing fresh.
    list: async (since) => new Set(((await db.prepare("SELECT name FROM fresh WHERE at > ?").bind(since).all()).results || []).map((r) => String(r.name))),
    get: async (name) => {
      const row = await db.prepare("SELECT body FROM fresh WHERE name = ?").bind(name).first();
      return row ? String(row.body) : null;
    },
    put: (name, body, at) => db.batch([db.prepare(TABLE), db.prepare("DELETE FROM fresh WHERE at <= ?").bind(at - FOR_MS), db.prepare("INSERT OR REPLACE INTO fresh (name, at, body) VALUES (?, ?, ?)").bind(name, at, body)]),
  };
}

// The same settings, with a LABYRINTH_KV that knows what was just saved.
export function withFresh(env) {
  const kv = env && env.LABYRINTH_KV;
  if (!kv) return env;
  const copy = env.LABYRINTH_DB ? inD1(env.LABYRINTH_DB) : inMemory(kv);
  let listed = null;
  const names = () => {
    if (!listed || Date.now() - listed.at > LISTED_MS) listed = { at: Date.now(), names: copy.list(Date.now() - FOR_MS).catch(() => new Set()) };
    return listed.names;
  };
  return {
    ...env,
    LABYRINTH_KV: {
      async get(name, how) {
        const body = (await names()).has(name) ? await copy.get(name).catch(() => null) : null;
        if (body === null) return kv.get(name, how);
        if (body === GONE) return null;
        return (how && how.type ? how.type : how) === "json" ? JSON.parse(body) : body;
      },
      async put(name, body, options) {
        // KV first: what it refuses must not look saved for ten minutes.
        await kv.put(name, body, options);
        try {
          await copy.put(name, body, Date.now());
        } catch (err) {
          console.log("labyrinth", `no fresh copy of ${name}:`, String(err && err.message));
        }
        listed = null;
      },
      async delete(name) {
        await kv.delete(name);
        try {
          await copy.put(name, GONE, Date.now());
        } catch (err) {
          console.log("labyrinth", `${name} may be seen for some minutes more:`, String(err && err.message));
        }
        listed = null;
      },
    },
  };
}
