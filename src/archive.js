// The raw copy: every recorded probe of a finished day, written to a private
// R2 bucket as one JSON object a line, before Analytics Engine forgets it.
// Optional: it runs only where a bucket is bound as LABYRINTH_ARCHIVE, and
// nothing in this project ever reads the bucket on a request or serves what
// is in it.
//
// The rows are passed from one service to the other as they come. They are
// counted, by their line ends, and never read: a run has 10 ms of CPU.
//
// Addresses are left out unless LABYRINTH_ARCHIVE_IPS is "full". A copy that
// is kept for good is a different thing from one that ends after three
// months, so keeping them is the owner's choice to make.
//
// R2 is free up to a point and billed past it, with no limit of its own. So
// there is one here: nothing is written once the copy holds
// LABYRINTH_ARCHIVE_MAX_GB (5), and that is said in the log.
//
// What is in the files was chosen by scanners. Treat it as data: do not open
// it in a spreadsheet, and print it with a tool that escapes it.
import { sql, sqlRaw, canQuery, withoutIgnored, datasetOf, readDocForChange, writeDoc, KEYS } from "./store.js";
import { columnsOf } from "./export.js";
import { nextDay, dayName } from "./keep.js";

const DAY = 86400;
const HOUR = 3600;
const PART_ROWS = 5000;
const PARTS_PER_RUN = 4;

export function normalizeArchive(doc) {
  const out = { v: 1, days: {}, bytes: 0, open: null };
  if (!doc || typeof doc !== "object" || doc.v !== 1) return out;
  if (doc.days && typeof doc.days === "object") {
    for (const [day, rows] of Object.entries(doc.days)) if (/^\d{4}-\d\d-\d\d$/.test(day)) out.days[day] = Math.max(0, Math.round(Number(rows) || 0));
  }
  out.bytes = Math.max(0, Number(doc.bytes) || 0);
  const open = doc.open;
  if (open && typeof open === "object" && /^\d{4}-\d\d-\d\d$/.test(open.day) && Array.isArray(open.parts)) {
    out.open = { day: open.day, next: Math.max(0, Math.min(24, Math.round(Number(open.next) || 0))), parts: open.parts.slice(0, 24) };
  }
  return out;
}

// The hours of a day packed into parts of a sensible size: [{ from, to, rows }],
// hours counted from the start of the day, starting at `first`.
export function planParts(hours, first = 0) {
  const parts = [];
  let part = null;
  for (let h = first; h < 24; h++) {
    const rows = hours.get(h) || 0;
    if (!part || (part.rows && part.rows + rows > PART_ROWS)) parts.push((part = { from: h, to: h, rows: 0 }));
    part.to = h + 1;
    part.rows += rows;
  }
  return parts;
}

function lines(bytes) {
  let n = 0;
  for (let at = bytes.indexOf(10); at !== -1; at = bytes.indexOf(10, at + 1)) n++;
  // The last line may come without its line end.
  return bytes.length && bytes[bytes.length - 1] !== 10 ? n + 1 : n;
}

const two = (n) => String(n).padStart(2, "0");

export async function archiveOneDay(env, { now = Date.now() } = {}) {
  const bucket = env.LABYRINTH_ARCHIVE;
  if (!bucket) return "no bucket bound, skipped";
  if (!canQuery(env) || !env.LABYRINTH_KV) return "skipped";
  const state = normalizeArchive(await readDocForChange(env, KEYS.archive));
  const most = (Number(env.LABYRINTH_ARCHIVE_MAX_GB) > 0 ? Number(env.LABYRINTH_ARCHIVE_MAX_GB) : 5) * 1e9;
  const full = () => `the copy has reached its limit of ${most / 1e9} GB, nothing written`;
  if (state.bytes >= most) return full();

  const mine = withoutIgnored(env);
  const probes = datasetOf(env);
  const seconds = Math.floor(now / 1000);
  let start;
  if (state.open) start = Date.parse(`${state.open.day}T00:00:00Z`) / 1000;
  else {
    const saved = Object.keys(state.days).sort();
    let oldest = saved.length ? Date.parse(`${saved[0]}T00:00:00Z`) / 1000 : 0;
    if (!oldest) {
      const [first] = await sql(env, `SELECT count() AS n, min(toUnixTimestamp(timestamp)) AS t FROM ${probes} WHERE timestamp > NOW() - INTERVAL '90' DAY${mine}`);
      if (!first || !Number(first.n) || !Number(first.t)) return "nothing to copy yet";
      oldest = Number(first.t);
    }
    start = nextDay(saved, oldest, seconds);
    if (start === null) return "every day is copied";
  }
  const day = dayName(start);
  const between = (from, to) => `toUnixTimestamp(timestamp) >= ${from} AND toUnixTimestamp(timestamp) < ${to}${mine}`;

  // How many rows each hour holds is asked first, so that what arrives can be
  // held against it.
  const counted = await sql(env, `SELECT intDiv(toUInt32(timestamp), ${HOUR}) AS h, count() AS n FROM ${probes} WHERE ${between(start, start + DAY)} GROUP BY h ORDER BY h LIMIT 24`);
  const hours = new Map(counted.map((r) => [Number(r.h) - start / HOUR, Number(r.n)]));
  const open = state.open || { day, next: 0, parts: [] };
  const columns = columnsOf("probes", { addresses: String(env.LABYRINTH_ARCHIVE_IPS || "").trim().toLowerCase() === "full" });
  const folder = `probes/${day.slice(0, 4)}/${day.slice(5, 7)}/${day}`;

  for (const part of planParts(hours, open.next).slice(0, PARTS_PER_RUN)) {
    if (part.rows) {
      const res = await sqlRaw(env, `SELECT ${columns} FROM ${probes} WHERE ${between(start + part.from * HOUR, start + part.to * HOUR)} ORDER BY time FORMAT JSONEachRow`);
      if (!res.ok) throw new Error(`SQL ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const body = await res.arrayBuffer();
      const got = lines(new Uint8Array(body));
      // Fewer than there should be means something was cut short: better to
      // try again next hour than to keep a day with a hole in it.
      if (got < part.rows) throw new Error(`${day}: ${got} rows came back of ${part.rows}`);
      if (state.bytes + body.byteLength > most) return full();
      const key = `${folder}/${two(part.from)}-${two(part.to)}.ndjson`;
      await bucket.put(key, body, { httpMetadata: { contentType: "application/x-ndjson" } });
      open.parts.push({ key, rows: got, bytes: body.byteLength });
      state.bytes += body.byteLength;
    }
    open.next = part.to;
  }
  const rows = open.parts.reduce((sum, p) => sum + p.rows, 0);
  if (open.next < 24) {
    state.open = open;
    await writeDoc(env, KEYS.archive, state);
    return `copied ${day} up to ${two(open.next)}:00, ${rows} rows`;
  }
  // Written last: a day with this file next to it is complete.
  await bucket.put(`${folder}/manifest.json`, JSON.stringify({ v: 1, day, rows, parts: open.parts, columns, copied: new Date(now).toISOString() }), { httpMetadata: { contentType: "application/json" } });
  state.days[day] = rows;
  state.open = null;
  await writeDoc(env, KEYS.archive, state);
  return `copied ${day}: ${rows} rows`;
}
