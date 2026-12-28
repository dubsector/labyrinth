// A cloud key that somebody left on the web server, and the storage it opens, on
// backup.example.com. Bots ask for such key files by name on every site and try what is
// in them. A module of the maze (maze.js), only where the whole company is made up and the
// owner has added the name backup. Its code is only loaded when one of its addresses is asked for.
//
// The storage speaks the plain listing format that many programs read, with the usual words
// of such servers, and names nobody.
// A request is signed in one of three ways. Of all that only the name of the key is read,
// to see whether it is one of ours (lures.js). No signature is ever worked out or checked.
//
// It holds the folder that the staff shared on the old server (sharedFiles in files.js):
// five small files, and a list of customers that is always about to come back from the
// archive. Three looks about a minute apart, then that has failed for a day. After 30
// answers in a day the key is disabled, for a day as well. No large file is there or ever sent, and
// nothing that a visitor sends is in any answer.
import { dayOf } from "./decoys.js";
import { SHARED_BIG, oldServer, sharedFiles, waysOn } from "./files.js";
import { hmac, utf8 } from "./hmac.js";
import { cloudAt, isSigned } from "./maze.js";
import { hashUnit } from "./pacing.js";
import { presented } from "./sent.js";
import { waitOf } from "./waits.js";
import { has, world } from "./world.js";

const DAY = 86400;
const HOLD_MS = 5000;
const DISABLED = "the key is disabled until tomorrow";
const TEXT = "text/plain; charset=utf-8";
// Which file looks most worth having: the key says it was made for it, and it is put there anew every night.
export const CLOUD_WAYS = [SHARED_BIG, "import.ini", "staff.csv"];
// told: how many seconds everybody was told to wait until 0.47.0, when that was not remembered.
export const RESTORE = { looks: 3, told: 60, early: 10 };

const hex = (bytes, count) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").slice(0, count);
const answered = (visit, body, action, more = {}) => ({ kind: "cloud", family: "cloud", type: TEXT, body, action, tag: `maze:cloud:${visit.variant + 1}`, holdMs: HOLD_MS, ...more });

// ---- the key ------------------------------------------------------------------------------

const KEY_FILES = {
  credentials: (k) => `# ${k.note}\n[default]\naws_access_key_id = ${k.id}\naws_secret_access_key = ${k.secret}\nregion = us-east-1\nendpoint_url = https://${k.at}\n`,
  boto: (k) => `# ${k.note}\n[Credentials]\naws_access_key_id = ${k.id}\naws_secret_access_key = ${k.secret}\n\n[s3]\nhost = ${k.at}\ncalling_format = boto.s3.connection.OrdinaryCallingFormat\n`,
  s3cfg: (k) => `# ${k.note}\n[default]\naccess_key = ${k.id}\nsecret_key = ${k.secret}\nhost_base = ${k.at}\nhost_bucket = ${k.at}\nuse_https = True\n`,
  config: (k) => `# ${k.note}\n# The key is in the file credentials, next to this one.\n[default]\nregion = us-east-1\noutput = json\nendpoint_url = https://${k.at}\ns3 =\n    addressing_style = path\n`,
};

// ---- the storage ----------------------------------------------------------------------------

const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n';
const stamp = (seconds) => new Date(seconds * 1000).toISOString();
const xml = (visit, body, action, more = {}) => answered(visit, `${HEAD}${body}\n`, action, { type: "application/xml", ...more });
// Every answer of such a server has a number, which is another one each time.
const numberOf = (visit, about) => ["a", "b"].map((half) => Math.floor(hashUnit(`${visit.who}|${visit.now}|${visit.row ? visit.row.n : 0}|${about}|${half}`) * 2 ** 32).toString(16).toUpperCase().padStart(8, "0")).join("");
const refused = (visit, status, code, message, action, more = {}) => xml(visit, `<Error><Code>${code}</Code><Message>${message}</Message><RequestId>${numberOf(visit, code)}</RequestId></Error>`, action, { status, holdMs: 0, quick: true, ...more });
// What may be asked of a list. Anything else in an address asks for what this key may not do.
const LISTING = /^(?:app|list-type|prefix|delimiter|encoding-type|max-keys|marker|start-after|continuation-token|fetch-owner|location|metadata|max-buckets|bucket-region|partnumber|versionid|response-[a-z-]{1,30}|x-id|x-amz-[a-z0-9-]{1,30}|awsaccesskeyid|signature|expires)$/i;
// Which program asks, for the record, by the names they give themselves.
const PROGRAMS = [[/\baws-cli\//i, "aws-cli"], [/\bboto/i, "boto"], [/\brclone\//i, "rclone"], [/\bs3cmd\b/i, "s3cmd"], [/\bminio\b/i, "a minio client"], [/\baws-sdk-/i, "an SDK"]];
const programOf = (request) => (PROGRAMS.find(([shape]) => shape.test(request.headers.get("user-agent") || "")) || [0, "another program"])[1];

// A name as it is meant, where some of its letters were written as %2E. It is only compared.
function plain(name) {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}
// One part of a file, where a program asks for one: { status, body, headers }, or null.
function partOfFile(request, body) {
  const [, from, to] = /^bytes=(\d{0,9})-(\d{0,9})$/.exec(request.headers.get("range") || "") || [];
  if (!from && !to) return null;
  const first = from ? Number(from) : Math.max(0, body.length - Number(to));
  const last = from && to ? Math.min(Number(to), body.length - 1) : body.length - 1;
  if (first > last) return { status: 416, headers: { "content-range": `bytes */${body.length}` } };
  return { status: 206, body: body.slice(first, last + 1), headers: { "content-range": `bytes ${first}-${last}/${body.length}` } };
}

// How the restoring of the large file goes on: what is kept of it, and what to say. Who is
// early goes by the wait that this visitor was told.
function restoring(had, now) {
  const at = Number.isInteger(had.at) && had.at > now - DAY && had.at <= now ? had.at : 0;
  const looks = at && Number.isInteger(had.looks) ? Math.min(RESTORE.looks + 1, Math.max(0, had.looks)) : 0;
  const told = Number.isInteger(had.wait) && had.wait > 0 ? had.wait : RESTORE.told;
  if (looks > RESTORE.looks) return { looks, at, wait: told, left: 0 };
  const left = at + told - now;
  if (looks && left > RESTORE.early) return { looks, at, wait: told, left, early: true };
  const wait = waitOf("restore");
  return { looks: looks + 1, at: now, wait, left: looks < RESTORE.looks ? wait : 0 };
}

function storage(request, url, visit, had, ended, { secret, host, names, planting }) {
  const { now } = visit;
  const bucket = `${world.app}-files`;
  const [, asked, name = ""] = /^\/([^/]*)\/?(.*)$/s.exec(url.pathname).map(plain);
  // Only our own is there for one without a key. Anything else is the site's to answer.
  if (!isSigned(request)) {
    visit.next = null;
    return asked === bucket ? { decoy: refused(visit, 403, "AccessDenied", "Access Denied.", "looked at the storage without a key") } : null;
  }
  const shown = `${presented(request)}\n${url.searchParams.get("X-Amz-Credential") || url.searchParams.get("AWSAccessKeyId") || ""}`;
  const via = planting.lures.marked(shown, planting.who);
  if (!via || via.old) return { via, decoy: refused(visit, 403, "InvalidAccessKeyId", "The Access Key Id you provided does not exist in our records.", `came to the storage with ${via ? "an old" : "another"} key`) };
  const by = programOf(request);
  const say = (decoy) => ({ via, decoy });
  if (ended) return say(refused(visit, 403, "AccessDenied", "Access Denied. This key is disabled.", DISABLED));
  if (!["GET", "HEAD"].includes(request.method)) return say(refused(visit, 403, "AccessDenied", "Access Denied.", `tried to change the storage, ${by}`));
  if (![...url.searchParams.keys()].every((key) => LISTING.test(key))) return say(refused(visit, 403, "AccessDenied", "Access Denied.", `asked the storage for more than the key may, ${by}`));

  const its = oldServer(secret, host);
  const put = its.replaced - 3 * DAY;
  if (!asked) return say(xml(visit, `<ListAllMyBucketsResult><Owner><ID>${world.app}</ID><DisplayName>${world.app}</DisplayName></Owner><Buckets><Bucket><Name>${bucket}</Name><CreationDate>${stamp(put)}</CreationDate></Bucket></Buckets></ListAllMyBucketsResult>`, `opened the storage, ${by}`));
  if (asked !== bucket) return say(refused(visit, 404, "NoSuchBucket", "The specified bucket does not exist", `asked for a bucket that is not there, ${by}`));
  if (!name && url.searchParams.has("location")) return say(xml(visit, "<LocationConstraint></LocationConstraint>", `asked where the storage is, ${by}`, { holdMs: 0, quick: true }));

  const stored = (has("api") && planting.lures.password(null, planting.who, "stored")) || "";
  const files = sharedFiles(secret, host, { ...waysOn({ host, names }), stored });
  const night = now - ((now - 2 * 3600 - 660) % DAY);
  const facts = (file, size) => ({ at: file === CLOUD_WAYS[visit.variant] ? night : put + 7 * file.length, etag: `"${hex(hmac(secret, utf8(`etag|${host}|${file}|${size}`)), 32)}-1"` });
  if (!name) {
    const prefix = url.searchParams.get("prefix") || "";
    // Where a list goes on: behind a name, or behind the mark that the part before ended with.
    const markOf = (file) => hex(hmac(secret, utf8(`mark|${host}|${file}`)), 40);
    const [mark, most] = [url.searchParams.get("continuation-token"), url.searchParams.get("max-keys") || ""];
    const after = (mark && [...files.keys()].find((file) => markOf(file) === mark)) || url.searchParams.get("start-after") || url.searchParams.get("marker") || "";
    const all = [...files].filter(([file]) => file.startsWith(prefix) && file > after).sort(([a], [b]) => (a < b ? -1 : 1));
    const count = /^\d{1,9}$/.test(most) ? Math.min(1000, Number(most)) : 1000;
    const shown = all.slice(0, count);
    const more = shown.length > 0 && shown.length < all.length;
    const next = !more ? "" : url.searchParams.get("list-type") === "2" ? `<NextContinuationToken>${markOf(shown.at(-1)[0])}</NextContinuationToken>` : `<NextMarker>${shown.at(-1)[0]}</NextMarker>`;
    const rows = shown.map(([file, { size }]) => {
      const { at, etag } = facts(file, size);
      return `<Contents><Key>${file}</Key><LastModified>${stamp(at)}</LastModified><ETag>${etag.replaceAll('"', "&quot;")}</ETag><Size>${size}</Size><StorageClass>${file === SHARED_BIG ? "GLACIER" : "STANDARD"}</StorageClass></Contents>`;
    });
    return say(xml(visit, `<ListBucketResult><Name>${bucket}</Name><KeyCount>${rows.length}</KeyCount><MaxKeys>${count}</MaxKeys><IsTruncated>${more}</IsTruncated>${next}${rows.join("")}</ListBucketResult>`, `listed the storage, ${by}`));
  }
  const file = files.get(name);
  if (!file) return say(refused(visit, 404, "NoSuchKey", "The specified key does not exist.", `asked for a file that is not in the storage, ${by}`));
  const { at, etag } = facts(name, file.size);
  const headers = { ...(file.body === null ? { "x-amz-storage-class": "GLACIER" } : {}), etag, "accept-ranges": "bytes", "last-modified": new Date(at * 1000).toUTCString() };
  const part = file.body !== null && request.method === "GET" ? partOfFile(request, file.body) : null;
  if (part && part.status === 416) return say(refused(visit, 416, "InvalidRange", "The requested range is not satisfiable", `asked for a part that is not in the file, ${by}`, { headers: part.headers }));
  const given = part ? part.body : file.body;
  if (given !== null) return say(answered(visit, given, `took ${part ? "a part of " : ""}${name} from the storage, ${by}`, { headers: { ...headers, ...(part && part.headers) }, ...(part && { status: 206 }), ...(stored && given.includes(stored) ? { lure: { shown: ["P1"], note: "", place: "stored" } } : {}) }));
  // How large it is can be asked. A program does so before it takes a file.
  if (request.method === "HEAD") return say(answered(visit, { length: file.size }, "", { headers }));
  const { looks, at: since, wait, left, early } = restoring(had, now);
  visit.next = { looks, at: since, wait };
  visit.same = false;
  if (!left) return say(refused(visit, 403, "InvalidObjectState", "The operation is not valid for the object's storage class. The restore from the archive failed.", `was told that the restore failed, ${by}`));
  return say(refused(visit, 403, "InvalidObjectState", `The operation is not valid for the object's storage class. It is being restored from the archive, try again in ${left} seconds.`, `${early ? "did not wait" : `look ${looks} of ${RESTORE.looks}`} for the large file, ${by}`, { headers: { "retry-after": String(left) } }));
}

// ---- both of them ----------------------------------------------------------------------------

// { decoy, via }, or null where the rest of the trap has its turn.
//   visit: from maze.js. The rest as in old.js.
export function answer(request, url, visit, { secret, host, names, planting }) {
  const id = names.backup && !visit.closed && planting ? planting.lures.password(null, planting.who, "cloud") : null;
  if (!id) return null;
  const { now, variant } = visit;
  const had = visit.row ? visit.row.state : {};
  const what = cloudAt(url.pathname, "backup", request);
  const ended = Number(had.end) > now - DAY ? Number(had.end) : visit.over ? now : 0;
  if (ended) visit.next = { end: ended };
  if (ended && what !== "store") return { decoy: answered(visit, `# This key was disabled on ${dayOf(ended)}.\n`, DISABLED, { holdMs: 0, quick: true }) };
  // What is known of the large file stays as it is: it may be asked for at the same time.
  if (!ended) Object.assign(visit, { next: {}, same: true });
  if (what === "store") {
    const got = storage(request, url, visit, had, ended, { secret, host, names, planting });
    if (!got) visit.next = null;
    return got;
  }
  const body = KEY_FILES[what]({ id, secret: hex(hmac(secret, utf8(`cloud secret|${host}|${id}`)), 36), at: names.backup, note: `Storage of ${world.app}, folder ${world.app}-files. Made for the nightly copy of ${CLOUD_WAYS[variant]}` });
  // All of it at once but for the last byte: whoever is in a hurry has the key.
  return { decoy: answered(visit, body, what === "config" ? "read where the storage is" : "took the cloud key", { first: body.length, ...(what === "config" ? {} : { lure: { shown: ["P1"], note: "", place: "cloud" } }) }) };
}
