// The download that keeps breaking: one database dump of about 2.5 MB that
// comes slowly and never in one go. Every answer stops short of the length it
// promised, as a bad line would make it, and a client that asks for the rest
// gets the rest, for a while. Whoever sees it through finds that the last
// eight bytes, the checksum, do not match.
//
// It is the opposite of a bomb. Nothing in it is compressed, so it unpacks to
// a little less than its own size, it is 2.5 MB and no more, and it ends.
//
// Nothing is kept between two requests. Any stretch of the file is worked out
// from where it starts, so a range costs the same wherever it is.

export const BIG_NAME = "db-full.sql.gz";

// A gzip file of stored blocks: ten bytes of header, then blocks of plain
// text with five bytes in front of each, then checksum and length.
const LINE = 80;
const BLOCK = 512 * LINE;
const STEP = BLOCK + 5;
const BLOCKS = 64;
const HEAD = 10;
export const BIG_SIZE = HEAD + BLOCKS * STEP + 8;

const two = (n) => String(n).padStart(2, "0");
// One row of the dump, always the same length. Everybody in it is made up out
// of the number of their row.
function lineAt(n) {
  if (n === 0) return `${"-- customers, nightly dump".padEnd(LINE - 1)}\n`;
  const mixed = Math.imul(n, 2654435761) >>> 0;
  const row = `INSERT INTO c VALUES(${n},'user${n}@example.com','20${two(18 + (mixed % 8))}-${two(1 + ((mixed >>> 8) % 12))}-${two(1 + ((mixed >>> 16) % 28))}');`;
  return `${row.padEnd(LINE - 1)}\n`;
}

// The bytes of the file from `from` up to `to`. `when` goes in the header.
export function bigBytes(from, to, when = 0) {
  const out = new Uint8Array(Math.max(0, to - from));
  let lineNo = -1;
  let line = "";
  for (let i = 0; i < out.length; i++) {
    const at = from + i;
    if (at < HEAD) {
      out[i] = [0x1f, 0x8b, 8, 0, when & 255, (when >>> 8) & 255, (when >>> 16) & 255, (when >>> 24) & 255, 0, 3][at];
      continue;
    }
    const inside = at - HEAD;
    const block = Math.floor(inside / STEP);
    if (block >= BLOCKS) {
      // The checksum is just wrong; the length after it is right.
      const tail = inside - BLOCKS * STEP;
      out[i] = tail < 4 ? 0x5a : ((BLOCKS * BLOCK) >>> (8 * (tail - 4))) & 255;
      continue;
    }
    const place = inside - block * STEP;
    if (place < 5) {
      out[i] = [block === BLOCKS - 1 ? 1 : 0, BLOCK & 255, BLOCK >>> 8, ~BLOCK & 255, (~BLOCK >>> 8) & 255][place];
      continue;
    }
    const n = block * 512 + Math.floor((place - 5) / LINE);
    if (n !== lineNo) {
      lineNo = n;
      line = lineAt(n);
    }
    out[i] = line.charCodeAt((place - 5) % LINE);
  }
  return out;
}

// What a Range header asks for: { from, to } with `to` left out of it, null
// for the whole file, or "none" for a place past the end. Several ranges at
// once are answered with the whole file, which a server is free to do.
export function rangeOf(header, size = BIG_SIZE) {
  const m = /^\s*bytes\s*=\s*(\d{0,12})\s*-\s*(\d{0,12})\s*$/i.exec(header || "");
  if (!m || (!m[1] && !m[2])) return null;
  if (!m[1]) return Number(m[2]) === 0 ? "none" : { from: Math.max(0, size - Number(m[2])), to: size };
  const from = Number(m[1]);
  if (m[2] && Number(m[2]) < from) return null;
  return from >= size ? "none" : { from, to: m[2] ? Math.min(size, Number(m[2]) + 1) : size };
}

// How fast it comes, in bytes a second.
const SPEED = 1024;

// One answer: its status and headers, the bytes that will really be sent and
// how they are spread out. `mostMs` is the longest anything may be held.
export function bigPart(request, { when = 0, mostMs = 60000, random = Math.random } = {}) {
  const etag = `"${when.toString(16)}-${BIG_SIZE.toString(16)}"`;
  const headers = { "accept-ranges": "bytes", etag, "last-modified": new Date(when * 1000).toUTCString() };
  const same = request.headers.get("if-range");
  const range = same && same !== etag && same !== headers["last-modified"] ? null : rangeOf(request.headers.get("range"));
  if (range === "none") return { status: 416, headers: { ...headers, "content-range": `bytes */${BIG_SIZE}` }, promised: 0, bytes: new Uint8Array(0), plan: { ends: [0], waits: [300], totalMs: 300 }, share: 100 };
  const { from, to } = range || { from: 0, to: BIG_SIZE };
  if (range) headers["content-range"] = `bytes ${from}-${to - 1}/${BIG_SIZE}`;

  // It breaks somewhere in the last quarter of the time there is.
  const stayMs = Math.round(mostMs * (0.75 + 0.25 * random()));
  const pieces = Math.max(1, Math.min(Math.floor(stayMs / 1000), Math.ceil((to - from) / SPEED)));
  const bytes = bigBytes(from, Math.min(to, from + pieces * SPEED), when);
  const ends = Array.from({ length: pieces }, (_, i) => Math.min(bytes.length, (i + 1) * SPEED));
  const waits = ends.map((_, i) => (i ? 1000 : Math.min(400, mostMs / 2)));
  return {
    status: range ? 206 : 200,
    headers,
    promised: to - from,
    bytes,
    plan: { ends, waits, totalMs: waits.reduce((a, b) => a + b, 0) },
    share: Math.floor((100 * from) / BIG_SIZE),
  };
}
