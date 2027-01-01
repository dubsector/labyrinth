// @ts-check
// The cleaned copies (copy.js) of what bots sent, as the dashboard's database keeps
// them. What was really sent is in the vault (vault.js), which this database knows nothing of.
//
// A row belongs to the account that caught it. 0 is the dashboard's own.
//   was      the number the payload had before there was a vault, 0 for none: older visits
//            were recorded with that one
//   sealed   how the row in the vault is locked (seal.js), 0 when it is in no vault
import { cleanCopy } from "./copy.js";

export const COPIES = [
  "CREATE TABLE IF NOT EXISTS payloads (account INTEGER NOT NULL DEFAULT 0, id INTEGER NOT NULL, skeleton INTEGER NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL, endless INTEGER NOT NULL, kind TEXT NOT NULL, sealed INTEGER NOT NULL, was INTEGER NOT NULL DEFAULT 0, copy TEXT NOT NULL, PRIMARY KEY (account, id)) STRICT, WITHOUT ROWID",
  "CREATE INDEX IF NOT EXISTS payloads_first ON payloads (endless, first)",
  "CREATE INDEX IF NOT EXISTS payloads_last ON payloads (endless, last)",
  "CREATE INDEX IF NOT EXISTS payloads_was ON payloads (was) WHERE was > 0",
];

// Those of which there is no end. They have a day's most of their own, and a share of
// the page, so that they never push out an attack.
const ENDLESS = ["pair", "guess", "prompt", "other"];
// What no trap caught (2) has a share of its own as well, whatever it is.
export const isEndless = (kind, typed = false, missed = false) => (missed ? 2 : typed || ENDLESS.includes(kind) ? 1 : 0);

// The statement that keeps one, or only says that it was sent again. full: whether the
// day's most is reached, so that a new one is not taken any more.
export function putCopy(db, copy, { first, last, endless, was = 0, account = 0, full = false, again = 0 }) {
  const { id, skeleton, sealed, kind, ...rest } = cleanCopy(copy);
  return db
    .prepare(
      "INSERT INTO payloads (account, id, skeleton, first, last, endless, kind, sealed, was, copy) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10 WHERE ?11 = 0 OR EXISTS (SELECT 1 FROM payloads WHERE account = ?1 AND id = ?2) " +
        "ON CONFLICT (account, id) DO UPDATE SET first = min(first, excluded.first), last = max(last, excluded.last), was = max(was, excluded.was), sealed = max(sealed, excluded.sealed), endless = CASE WHEN endless = 2 THEN excluded.endless ELSE endless END WHERE last < excluded.last - ?12 OR first > excluded.first OR was < excluded.was OR sealed < excluded.sealed OR (endless = 2 AND excluded.endless < 2)"
    )
    .bind(account, id, skeleton, first, last, endless, kind, sealed, was, JSON.stringify(rest), full ? 1 : 0, again);
}
