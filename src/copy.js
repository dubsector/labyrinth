// @ts-check
// What may be known of a payload outside the vault (vault.js): the cleaned copy. It says
// what kind of attack it is, where it was sent, what the fields were called and how
// long everything was, and holds none of what was sent. All the dashboard has is this.
//
// On a site where a real person could have made the request, it is masked as well: a
// part of an address that may be somebody's key is only a length, and of names only
// those that attack tools use are there. On a host that is all made up nobody but a
// bot sends anything, so there it says more, the passwords that were tried among it.
//
// cleanCopy() reads one again as carefully as if a stranger had written it.
import { KINDS, actionKind, isFactoryName, isFactoryPair, isLook, kindIn } from "./attacks.js";
import { coreOf, numberFor } from "./cut.js";
import { HOW, WOULD, judged, rulesNumber } from "./explain.js";
import { FILES, essence, isTalk, mcpIn, wantedFile } from "./plain.js";
import { cleanedOf } from "./outward.js";
import { tokenless } from "./lures.js";
import { hole, isKey, maskPart, maskPath, plain } from "./mask.js";

export const COPY = { path: 200, names: 20, fields: 50, name: 64, secrets: 5, shown: 128, fetches: 5, ask: 2000 };

// ---- what is masked --------------------------------------------------------------------

export { isMasked, maskPath } from "./mask.js";
// An address in a text that nobody opens by mistake.
export const defang = (text) =>
  String(text)
    .replace(/\bhttp(s?)(:\/\/|%3a%2f%2f)/gi, "hxxp$1$2")
    .replace(/\b(\d{1,3}\.\d{1,3}\.\d{1,3})\.(\d{1,3})\b/g, "$1[.]$2")
    .replace(/((?::\/\/|%3a%2f%2f)(?:[a-z0-9-]{1,63}\.){0,6}[a-z0-9-]{1,63})\.([a-z][a-z0-9-]{1,23})(?=[:/\s"'<>)}?&%;]|$)/gi, "$1[.]$2");
const defangHost = (host) => (host.includes("[.]") ? host : host.replace(/\.(?=[^.]*$)/, "[.]"));

// ---- names and secrets --------------------------------------------------------------------

// The names of fields that attack tools send. Any other may be from a form of somebody's.
const KNOWN = new Set(
  ("action address ajax api_key apikey app arg args arguments auth authorization body c callback cat category charset class client_id client_secret cmd code command confirm connector content content-type cookie count country csrf " +
    "csrf_token cve data database date db debug dest destination dir do doc download email eval exec execute ext expression feed fetch field file filename files filter folder form format from ftp func function get grant_type " +
    "group host href html http id image img import include index input ip json jsonrpc key keyword kw lang language level limit link load locale log login mail mac max-tokens max_tokens message messages meth method mode model module mosConfig_absolute_path mutation " +
    "name nickname node op operation operationname order out output page param params pass passwd password path payload phone php ping port post preview process prompt protocolversion proxy psd pwd q query read redirect redirect_uri remember " +
    "rememberme request return returnurl role root route run s script search secret service session sessionid settings shell show site sort source sql src status stream submit syscmd system table target temperature template test text " +
    "theme title to token tool tools type uname update upload uri url user user_login user_pass user_pwd useremail userid username usr v val value vars variables version view w word x xml z " +
    "wp-submit testcookie redirect_to methodname methodcall member struct array string int i4 boolean base64 envelope header soapenv:envelope soapenv:header soapenv:body workcontext java void object capabilities clientinfo __proto__ then _response _prefix _formdata get constructor widgetstring routestring subwidgets").toLowerCase().split(/\s+/)
);
export const isKnownName = (name) => KNOWN.has(String(name).toLowerCase());
const PASSWORD = /pass(?!ive|age|enger|port|thr)|pwd|^psd$|^pin$|^otp$|kennwort/i;
const SECRET = /secret|token|^key$|api[-_]?key|access[-_]?key|private[-_]?key|credential|^auth$|bearer/i;
const NOT = /csrf|xsrf|nonce|max[-_]?tokens|tokens$|next[-_]?token/i;
const USER = /^(user(_?name|_?login)?|login(_?name)?|log|e?mail|account|uname|usr)$/i;
const HEADERS = { authorization: "authorization", "proxy-authorization": "proxy-authorization", "x-api-key": "x-api-key", "api-key": "api-key", "x-goog-api-key": "x-goog-api-key", "x-auth-token": "x-auth-token", "x-access-token": "x-access-token" };
// What is guessed everywhere, so that seeing one says nothing about anybody. Beside those
// that products are delivered with (attacks.js).
const COMMON = new Set(
  ("123456 123456789 12345678 12345 1234567 1234567890 1234 123123 111111 000000 654321 666666 888888 121212 password password1 password123 passw0rd p@ssw0rd p@ssword pass pass123 pass1234 admin admin1 admin12 admin123 admin1234 admin12345 admin123456 admin888 admin@123 adminadmin " +
    "administrator root root123 rootroot toor test test1 test123 test1234 testtest guest user user123 qwerty qwerty123 qwertyuiop 1q2w3e4r 1qaz2wsx 1q2w3e qazwsx abc123 abcd1234 a123456 letmein welcome welcome1 welcome123 changeme changeme123 default secret master monkey dragon iloveyou football baseball sunshine princess " +
    "login login123 support raspberry ubnt oracle postgres mysql cisco tomcat s3cret manager system server demo demo123 temp temp123 wordpress wp-admin wpadmin web webadmin webmaster 5201314 zxcvbn asdfgh asdf1234 superman batman trustno1 hunter2 public private operator service backup minioadmin rabbitmq elastic airflow").split(" ")
);
export const isCommon = (value) => COMMON.has(value) || value === "";
export const bandOf = (n) => (n < 8 ? "under 8" : n < 12 ? "8 to 11" : n < 16 ? "12 to 15" : "16 or more");
const BANDS = new Set(["under 8", "8 to 11", "12 to 15", "16 or more"]);

// The names and values of what was sent, wherever they stand: [[name, value], ...].
function pairsIn(start, json, url) {
  const out = [];
  const add = (name, value) => out.length < 300 && out.push([String(name).slice(0, 200), typeof value === "string" ? value : typeof value === "number" ? String(value) : ""]);
  const walk = (value, depth) => {
    if (depth > 6 || !value || typeof value !== "object" || out.length >= 300) return;
    for (const [name, one] of Object.entries(value).slice(0, 100)) {
      if (!Array.isArray(value)) add(name, one);
      walk(one, depth + 1);
    }
  };
  for (const [name, value] of url.searchParams) add(name, value);
  const query = out.length;
  if (json && typeof json === "object") walk(json, 0);
  else if (/^--\S/.test(start)) for (const m of start.matchAll(/\bname="([^"\n]{1,200})"[^\n]{0,300}\r?\n(?:[\w-]{1,40}:[^\n]{0,200}\n){0,3}\r?\n([^\r\n]{0,2000})/gi)) add(m[1], m[2]);
  else if (/^\s*</.test(start)) for (const m of start.matchAll(/<([\w:.-]{1,60})(?:\s[^<>]{0,300})?>([^<>]{0,2000})/g)) add(m[1], m[2].trim());
  else if (/^[^\s=&<{"']{1,200}=/.test(start)) for (const [name, value] of new URLSearchParams(start)) add(name, value);
  // JSON that is cut off or broken.
  else if (/^\s*[[{]/.test(start)) for (const m of start.matchAll(/"([\w$.:-]{1,60})"\s{0,3}:\s{0,3}(?:"((?:[^"\\]|\\.){0,2000})")?/g)) add(m[1], m[2] || "");
  return { pairs: out, query };
}
const lastName = (name) => name.replace(/\]+$/, "").replace(/^.*[.[:]/, "");

// Everything that somebody would be let in with: [{ in, value }], and the name with it.
function secretsIn(pairs, headers, pair) {
  const out = [];
  const add = (where, value) => {
    const said = String(value);
    if (said.length > 4000 || out.length >= COPY.secrets || out.some((had) => had.value === said)) return;
    out.push({ in: where, value: said });
  };
  let basic = false;
  for (const name of Object.keys(HEADERS)) {
    const value = headers.get(name);
    if (!value) continue;
    if (/^basic\s/i.test(value) && pair) {
      basic = true;
      add(name, pair[1]);
    } else add(name, value.replace(/^(bearer|token|apikey)\s+/i, ""));
  }
  for (const [name, value] of pairs) {
    const last = lastName(name);
    if (NOT.test(last)) continue;
    if (PASSWORD.test(last)) add("password", value);
    else if (value && SECRET.test(last)) add("key", value);
  }
  if (pair && !basic && !out.some((one) => one.value === pair[1])) add("password", pair[1]);
  return out;
}

// ---- making one -------------------------------------------------------------------------------

const ATTACK = new Set(Object.keys(KINDS).filter((kind) => !["tool", "model", "prompt", "pair", "guess", "look", "other", "test"].includes(kind)));
const control = (text) => String(text).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, "");

// What it is, looked at once more with all of it at hand. Gives { kind, core, said }.
function refined(whole) {
  const { head, meta } = whole;
  const start = String(meta.start || "");
  const line = head.split("\n")[0];
  const path = (/^\w+ ([^\s?]{1,200})/.exec(head) || ["", ""])[1];
  const action = /\nnext-action: [^\n]*/i.exec(head);
  const talk = mcpIn(start, path);
  // A greeting with an attack in it is that attack.
  const said = talk && (!talk.looks || whole.kind === "other") ? talk : null;
  const kind =
    action && whole.kind === "object" && !kindIn(start) ? actionKind(start)
    : said && said.looks ? "look"
    : said && whole.kind === "other" && ["tools/call", "resources/read", "prompts/get"].includes(said.method) ? "tool"
    : whole.kind === "other" && isLook(`${line}\n${start}`) ? "look"
    // Sent to a page that runs it at once: a file would have a name, or be put in a place.
    : whole.kind === "upload" && /^post /i.test(head) && !/filename=/i.test(start) && !meta.file ? "code"
    : whole.kind;
  return { kind, said, core: coreOf({ line, odd: [...(action ? [action[0].slice(1, 200)] : []), ...(meta.odd || [])], body: start }) };
}

// Whether a row may be read in the vault's window. Nobody but a bot sends to a host that is all
// made up. On a real one it takes a sign that it was a bot: a trap's own address, a known
// attack, somebody who was caught before, or a password that only a decoy holds.
export const mayBeRead = ({ made, bait, caught, plant }, kind, attack = false) => Boolean(made || bait || caught || plant || attack || ATTACK.has(kind));

// whole: what wholeOf() in cut.js gave. how: { url, method, headers, json, made, bait, caught,
// plant: { place, weeks } }. number and markOf make a number and a short mark of a text with a key of
// the vault; without a vault there is none, and nothing that comes from the text is made of it.
// stands: whether it was sent to a page that is there (standing.js).
// Returns { copy, hot }. hot: whether the vault may open the row by itself.
/** @param {any} whole @param {any} how @param {{ number?: ((text: string) => Promise<number>) | null, markOf?: ((text: string) => Promise<string>) | null }} [keys] */
export async function copyOf(whole, how, { number = null, markOf = null } = {}) {
  const { url, headers, made = false, plant = null } = how;
  const { meta } = whole;
  const { kind, said, core } = refined(whole);
  // On a page that is really there a real person may send the like of an attack.
  const hot = how.stands && !made ? false : mayBeRead(how, kind, Boolean(how.attack));
  const open = Boolean(made);
  // Its owner wants to read all that is sent to this site. That changes who can open the row,
  // and nothing of what this copy tells.
  const read = !hot && Boolean(how.all);
  const left = Math.max(whole.body.length, meta.length);
  const inner = meta.inner ? meta.inner.text : "";
  /** @type {any} */
  const one = { kind, text: core, inner, fetches: meta.fetches, said, whole: !meta.file && left <= 4000 };
  const is = judged(one);
  // A greeting sent to a hole is that attack, and no greeting.
  const talk = said && said.looks && (is.rule || is.outcome !== "look") ? null : said;

  const { pairs, query } = pairsIn(String(meta.start || ""), how.json, url);
  const shape = (name) => (open ? /^[\w.$:[\]-]{1,64}$/.test(name) && !isKey(name) : isKnownName(lastName(name)));
  const sentNames = [...new Set(pairs.slice(query).map(([name]) => name))];
  const fields = sentNames.filter(shape).slice(0, COPY.fields);
  const asked = pairs.slice(0, query);
  const names = asked.filter(([name]) => shape(name)).slice(0, COPY.names).map(([name, value]) => [name, value.length]);

  const secrets = [];
  for (const { in: where, value } of secretsIn(pairs, headers, meta.pair)) {
    const planted = plant && plant.value && value.includes(plant.value) ? { place: plant.place, weeks: plant.weeks } : null;
    const show = open || (hot && (planted || isCommon(value) || (meta.pair && meta.pair[1] === value && isFactoryPair(...meta.pair))));
    // Of a password that is a word of our own the value says no more than the mark does.
    secrets.push({
      in: where,
      ...(hot ? { length: value.length } : { band: bandOf(value.length) }),
      ...(markOf ? { mark: await markOf(value) } : {}),
      ...(planted ? { plant: planted } : {}),
      ...(show ? { shown: control(value).slice(0, COPY.shown) } : {}),
    });
  }
  if (plant && !secrets.some((s) => s.plant)) secrets.unshift({ in: "text", plant: { place: plant.place, weeks: plant.weeks } });

  const user = meta.pair ? control(meta.pair[0]) : (pairs.find(([name, value]) => value && USER.test(lastName(name))) || ["", ""])[1];
  const file = is.outcome === "read" ? wantedFile(core) : "";
  const path = tokenless(url.pathname);
  // Where a path itself is the attack, what it carries is left out on a real site.
  const loud = !open && kindIn(path) !== "" && kindIn(path) !== "folder";
  /** @type {any} */
  const copy = {
    made: open ? 1 : 0,
    hot: hot ? 1 : 0,
    ...(read ? { read: 1 } : {}),
    kind, outcome: is.outcome, how: is.how, rule: is.rule, rules: rulesNumber(),
    method: how.method,
    host: url.hostname.toLowerCase().slice(0, 100),
    path: defang(open ? control(`${path}${tokenless(url.search)}`) : loud ? path.split("/").map((part) => (/[%$\\;`{(<|]/.test(part) ? hole(plain(part)) : maskPart(part))).join("/") : maskPath(path)).slice(0, COPY.path),
    query: names,
    heads: (meta.passed || []).filter((h) => /^[a-z][a-z0-9-]{1,40}$/.test(h) && (open || HEAD.has(h))).slice(0, COPY.names),
    fields,
    others: sentNames.length - fields.length + asked.length - names.length,
    size: whole.head.length + whole.body.length,
    length: left,
    ...(meta.file && hot ? { file: meta.file } : meta.file ? { file: { is: meta.file.is, print: "" } } : {}),
    // Somebody may have sent the address of a page of theirs, so of a row that only its
    // owner can open there is none.
    fetches: hot ? meta.fetches.map((f) => ({ host: f.host, port: f.port, path: f.path, role: f.role })) : [],
    inner: meta.inner ? meta.inner.how : [],
    secrets,
    ...(file && (open || Object.hasOwn(FILES, file)) ? { wants: file.slice(0, COPY.name) } : {}),
    ...(talk ? { talk: { method: talk.method, by: markOf ? await markOf(`agent|${headers.get("user-agent") || ""}`) : "", ...(open ? { name: talk.name, client: talk.client } : {}) } } : {}),
    ...(open && user ? { user: user.slice(0, COPY.name) } : hot && user && isFactoryName(user) ? { user: user.toLowerCase().slice(0, COPY.name) } : {}),
  };
  // For an attack that no rule here explains: what may be asked about it, if the owner
  // wants that (unknown.js). Of a real site only the cleaned copy itself ever is.
  if (open && !is.rule && !["pair", "guess", "model", "look", "prompt"].includes(kind)) {
    const ask = await cleanedOf({ kind, said, text: whole.head, bytes: whole.body, file: meta.file });
    if (ask) copy.ask = ask;
  }
  const clean = cleanCopy(copy);
  if (number) {
    const sort = `${clean.made}${clean.hot}`;
    // One that was locked before stays so, and this is a row beside it.
    clean.id = await number(`row|${sort}${read ? "r" : ""}|${whole.same}`);
    clean.skeleton = await number(`trick|${sort}|${whole.trick}`);
    clean.same = await number(`same|${essence({ core, kind, file: meta.file, inner: meta.inner })}`);
  } else Object.assign(clean, await numbersWithout(clean));
  return { copy: clean, hot: hot || read };
}
// The headers whose name may be told: those that attacks come in.
const HEAD = new Set("user-agent referer accept accept-language accept-encoding content-type x-forwarded-for x-forwarded-host x-api-version x-original-url x-rewrite-url origin if-modified-since from forwarded next-action rsc-action spring.cloud.function.routing-expression x-client-ip true-client-ip x-remote-ip x-wap-profile contact soapaction x-middleware-subrequest".split(" "));

// Without a vault there is no key, so the numbers are made of the copy, where nothing private is.
async function numbersWithout(copy) {
  const { size, length, ...rest } = copy;
  const said = JSON.stringify([copy.kind, copy.rule, copy.outcome, copy.how, copy.method, copy.fields, copy.inner, copy.wants, copy.talk, copy.fetches.map((f) => f.role)]);
  return { id: await numberFor(JSON.stringify([rest, size, length])), skeleton: await numberFor(copy.kind === "guess" ? `guess ${copy.method} ${copy.path}` : `${said}${copy.path}`), same: await numberFor(said) };
}

// ---- reading one ---------------------------------------------------------------------------------

const int = (value, most = 2 ** 48) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Math.min(most, Math.floor(Number(value))) : 0);
const ROLES = new Set(["load", "call", "test", "inside", "cloud", "address"]);
const FILES_ARE = /^[a-zA-Z ]{3,30}$/;
const WAYS = new Set(["Hex", "Base64", "Base64 for PowerShell", "Base64 and gzip", "Escaped characters"]);
const list = (value, most) => (Array.isArray(value) ? value.slice(0, most) : []);
const word = (value, most) => control(typeof value === "string" ? value : "").slice(0, most);

// Every field by what it may be. What is not listed here is dropped. dropped, when it is
// given, collects the names of those, for a copy that another account sent.
const FIELDS = new Set("id skeleton same made hot read sealed kind outcome how rule rules method host path query heads fields others size length file fetches inner secrets wants talk user ask before first last endless".split(" "));
/** @param {any} value @param {string[] | null} [dropped] */
export function cleanCopy(value, dropped = null) {
  const c = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  if (dropped) dropped.push(...Object.keys(c).filter((name) => !FIELDS.has(name)));
  const made = c.made === 1;
  const hot = made || c.hot === 1;
  const name = (n) => (typeof n === "string" && /^[\w.$:[\]-]{1,64}$/.test(n) && (made || isKnownName(lastName(n))) ? n : "");
  const safe = (path) => (made ? defang(path) : defang(maskPath(path)));
  const talk = c.talk && typeof c.talk === "object" ? c.talk : null;
  const file = c.file && typeof c.file === "object" && FILES_ARE.test(c.file.is) ? { is: c.file.is, print: hot && /^[0-9a-f]{64}$/.test(c.file.print) ? c.file.print : "" } : null;
  /** @type {any} */
  const out = {
    ...(int(c.id) ? { id: int(c.id), skeleton: int(c.skeleton), same: int(c.same) } : {}),
    made: made ? 1 : 0,
    hot: hot ? 1 : 0,
    ...(!hot && c.read === 1 ? { read: 1 } : {}),
    sealed: [1, 2].includes(c.sealed) ? c.sealed : 0,
    kind: Object.hasOwn(KINDS, String(c.kind)) ? c.kind : "other",
    outcome: Object.hasOwn(WOULD, String(c.outcome)) ? c.outcome : "other",
    how: HOW.includes(c.how) ? c.how : "",
    rule: int(c.rule, 2 ** 32),
    rules: int(c.rules, 2 ** 32),
    method: /^[A-Z]{1,10}$/.test(c.method) ? c.method : "",
    host: /^[a-z0-9.:[\]-]{1,100}$/.test(c.host) ? c.host : "",
    path: safe(word(c.path, COPY.path)).slice(0, COPY.path),
    query: list(c.query, COPY.names).filter((q) => Array.isArray(q) && name(q[0])).map((q) => [q[0], int(q[1], 1e6)]),
    heads: list(c.heads, COPY.names).filter((h) => typeof h === "string" && /^[a-z][a-z0-9.-]{1,40}$/.test(h) && (made || HEAD.has(h))),
    fields: list(c.fields, COPY.fields).filter(name),
    others: int(c.others, 1000),
    size: int(c.size, 1e9),
    length: int(c.length, 1e12),
    ...(file ? { file } : {}),
    fetches: (hot ? list(c.fetches, COPY.fetches) : [])
      .filter((f) => f && ROLES.has(f.role) && /^[a-z0-9.:[\]_-]{1,260}$/i.test(f.host))
      .map((f) => ({ host: defangHost(String(f.host).toLowerCase()), port: int(f.port, 65535), path: defang(maskPath(word(f.path, 120).replace(/[?#].*$/, "").replace(/^.*@/, ""))).slice(0, 120), role: f.role })),
    inner: list(c.inner, 3).filter((how) => WAYS.has(how)),
    secrets: list(c.secrets, COPY.secrets).filter((s) => s && typeof s === "object").map((s) => {
      const plant = s.plant && typeof s.plant === "object" ? { place: int(s.plant.place, 255), weeks: int(s.plant.weeks, 520) } : null;
      const show = typeof s.shown === "string" && (made || (hot && (plant || isCommon(s.shown) || (typeof c.user === "string" && isFactoryPair(c.user, s.shown)))));
      return {
        in: Object.hasOwn(HEADERS, s.in) || ["password", "key", "text"].includes(s.in) ? s.in : "text",
        ...(hot ? { length: int(s.length, 4000) } : { band: BANDS.has(s.band) ? s.band : bandOf(int(s.length, 4000)) }),
        mark: /^[\w-]{12}$/.test(s.mark) ? s.mark : "",
        ...(plant ? { plant } : {}),
        ...(show ? { shown: word(s.shown, COPY.shown) } : {}),
      };
    }),
    ...(typeof c.wants === "string" && c.wants && (made || Object.hasOwn(FILES, c.wants)) ? { wants: word(c.wants, COPY.name) } : {}),
    ...(talk && (made || isTalk(talk.method)) ? { talk: { method: word(talk.method, 60), name: made ? word(talk.name, 120) : "", client: made ? word(talk.client, 90) : "", by: /^[\w-]{12}$/.test(talk.by) ? talk.by : "" } } : {}),
    ...(typeof c.user === "string" && c.user && (made || (hot && isFactoryName(c.user))) ? { user: word(c.user, COPY.name) } : {}),
    ...(made && typeof c.ask === "string" && c.ask ? { ask: c.ask.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").slice(0, COPY.ask) } : {}),
    ...(int(c.before) ? { before: int(c.before) } : {}),
  };
  return out;
}
