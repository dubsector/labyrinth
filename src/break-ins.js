// @ts-check
// Who seemed to break into the old blog of a made-up company (blog-admin.js), and what they did
// there. Counted with the ways through the maze (way.js) and shown on the same page. Nobody was
// ever really inside. All words here are our own: of what was sent nothing is read.
import { addressLists } from "./store.js";
import { addressCell, bars, card, cell, fmt, note, numCell, table, when } from "./report.js";

export const INSIDE = { visitors: 200, rows: 3000, shown: 50 };
const ADDRESS = /^[0-9a-f:.]{3,45}$/;
/** @param {unknown} value */
const count = (value) => Math.max(0, Math.round(Number(value) || 0));

// The pages of the fake administration, in the words of its menu.
/** @type {Record<string, string>} */
const PAGES = {
  "update-core.php": "Updates", "edit.php": "Posts", "post.php": "One of the posts", "post-new.php": "New post", "upload.php": "Media", "media-new.php": "Add a file", "edit-comments.php": "Comments",
  "themes.php": "Themes", "theme-install.php": "Add a theme", "theme-editor.php": "Theme file editor", "plugins.php": "Plugins", "plugin-install.php": "Add a plugin", "plugin-editor.php": "Plugin file editor",
  "users.php": "Users", "user-new.php": "Add a user", "profile.php": "Own profile", "tools.php": "Tools", "import.php": "Import", "export.php": "Export", "site-health.php": "Site health",
};
/** @param {string} path */
const pageOf = (path) => {
  const [, page = ""] = /^\/wp-admin\/([\w-]{1,60}\.php)$/.exec(path) || [];
  return Object.hasOwn(PAGES, page) ? PAGES[page] : /^options-/.test(page) ? "Settings" : "";
};
// What was done inside, by what the record of it says, in the order in which it is told.
/** @type {[string, RegExp, string][]} */
const DEEDS = [
  ["plugin", /^sent the blog a (?:plugin|theme)/, "sent a plugin"],
  ["file", /^changed a file of the blog/, "changed a file"],
  ["user", /^(?:added|changed) somebody/, "changed the users"],
  ["post", /^wrote something/, "wrote a post"],
  ["settings", /^changed the settings/, "changed the settings"],
  ["upload", /^sent the blog a file/, "tried to send a file"],
  ["switched", /^switched a plugin/, "switched a plugin"],
];
const LEFT = /^\/wp-content\/(?:plugins|themes)\/.+\.php$/;
/** @param {unknown} sent */
const actionOf = (sent) => String(sent || "").split("|")[2] || "";

// entered: { ip, country, sent, first, last } of each time that a password seemed to be right;
// rows: { ip, path, sent, first, last } of what those visitors asked for at the blog.
/**
 * @param {{ tried?: unknown, entered?: any[], rows?: any[] }} found
 */
export function addUpInside({ tried = 0, entered = [], rows = [] }) {
  const all = new Map();
  for (const r of [...entered].sort((a, b) => count(a.first) - count(b.first))) {
    const ip = String(r.ip);
    const said = actionOf(r.sent);
    const guessed = /^got in after (\d{1,6}) guesses/.exec(said);
    const brought = /^came with a password that (its own|another) network found/.exec(said);
    if (!ADDRESS.test(ip) || (!guessed && !brought)) continue;
    const [, mark = ""] = /password ([0-9a-f]{4})(?:,|$)/.exec(said) || [];
    const v = all.get(ip) || all.set(ip, { ip, country: /^[A-Z][A-Z0-9]$/.test(r.country) ? r.country : "", guesses: guessed ? count(guessed[1]) : null, from: guessed ? "" : brought && brought[1] === "another" ? "other" : "own", mark, in: count(r.first), last: 0, did: new Set(), pages: new Set(), sent: 0 }).get(ip);
    v.last = Math.max(v.last, count(r.last));
  }
  // In two rounds, as a file can only be asked for once it was sent.
  const inside = rows.filter((r) => all.has(String(r.ip)) && count(r.last) >= all.get(String(r.ip)).in);
  for (const r of inside) {
    const v = all.get(String(r.ip));
    v.last = Math.max(v.last, count(r.last));
    const page = pageOf(String(r.path));
    if (page) v.pages.add(page);
    const [id] = DEEDS.find(([, is]) => is.test(actionOf(r.sent))) || [];
    if (!id) continue;
    v.did.add(id);
    if (id === "plugin" || id === "file") v.sent = Math.min(v.sent || Infinity, Math.max(v.in, count(r.first)));
  }
  for (const r of inside) {
    const v = all.get(String(r.ip));
    if (v.sent && LEFT.test(String(r.path)) && count(r.last) >= v.sent) v.did.add("back");
  }
  const list = [...all.values()].sort((a, b) => b.last - a.last);
  /** @type {Map<string, number>} */
  const pages = new Map();
  for (const v of list) for (const page of v.pages) pages.set(page, (pages.get(page) || 0) + 1);
  /** @param {string} id */
  const did = (id) => list.filter((v) => v.did.has(id)).length;
  return {
    tried: Math.max(count(tried), list.length), in: list.length, looked: list.filter((v) => v.pages.size).length, plugin: did("plugin"), file: did("file"), back: did("back"),
    passed: list.filter((v) => v.from === "other").length,
    pages: [...pages].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([page, n]) => ({ page, n })),
    who: list.slice(0, INSIDE.shown).map((v) => ({ ip: v.ip, country: v.country, guesses: v.guesses, from: v.from, mark: v.mark, did: [...v.did], pages: v.pages.size, last: v.last })),
  };
}

// from: the part of each question that says which records (way.js).
/**
 * @param {(query: string) => Promise<any[]>} ask
 * @param {string} from
 */
export async function askInside(ask, from) {
  const t = "toUnixTimestamp(timestamp)";
  const entering = `(blob20 LIKE 'POST|blog|got in after%' OR blob20 LIKE 'POST|blog|came with a password%')`;
  const [tried, entered] = await Promise.all([
    ask(`SELECT count(DISTINCT index1) AS v ${from} AND (blob20 LIKE 'POST|blog|guess %' OR blob20 LIKE 'POST|blog|%guesses%' OR blob20 LIKE 'POST|blog|came with a password%')`),
    ask(`SELECT index1 AS ip, blob7 AS country, blob20 AS sent, min(${t}) AS first, max(${t}) AS last ${from} AND ${entering} GROUP BY ip, country, sent ORDER BY last DESC LIMIT ${INSIDE.visitors}`),
  ]);
  const ips = [...new Set(entered.map((r) => String(r.ip)))].filter((ip) => ADDRESS.test(ip));
  const rows = await Promise.all(
    addressLists(ips).map((list) => ask(`SELECT index1 AS ip, blob1 AS path, blob20 AS sent, min(${t}) AS first, max(${t}) AS last ${from} AND (blob1 LIKE '/wp-admin/%' OR blob1 LIKE '/wp-content/%') AND index1 IN (${list}) GROUP BY ip, path, sent ORDER BY last DESC LIMIT ${INSIDE.rows}`))
  );
  return addUpInside({ tried: (tried[0] || {}).v, entered, rows: rows.flat() });
}

// What is stored, or null where there is none.
/** @param {any} d */
export function normalizeInside(d) {
  if (!d || typeof d !== "object") return null;
  /** @param {unknown} from @param {number} most @returns {any[]} */
  const list = (from, most) => (Array.isArray(from) ? from : []).filter((r) => r && typeof r === "object").slice(0, most);
  const names = new Set([...Object.values(PAGES), "Settings"]);
  return {
    tried: count(d.tried), in: count(d.in), looked: count(d.looked), plugin: count(d.plugin), file: count(d.file), back: count(d.back), passed: count(d.passed),
    pages: list(d.pages, 8).filter((r) => names.has(r.page)).map((r) => ({ page: String(r.page), n: count(r.n) })),
    who: list(d.who, INSIDE.shown).filter((r) => ADDRESS.test(r.ip)).map((r) => ({
      ip: String(r.ip), country: /^[A-Z][A-Z0-9]$/.test(r.country) ? r.country : "", guesses: r.guesses === null || r.guesses === undefined ? null : count(r.guesses), from: r.from === "other" || r.from === "own" ? r.from : "",
      mark: /^[0-9a-f]{4}$/.test(r.mark) ? r.mark : "", did: (Array.isArray(r.did) ? r.did : []).map(String), pages: count(r.pages), last: count(r.last),
    })),
  };
}

/** @param {{ did: string[], pages: number }} v */
function told({ did, pages }) {
  const all = DEEDS.filter(([id]) => did.includes(id)).map(([, , words]) => words);
  if (did.includes("back")) all.splice(1, 0, "asked for what it left");
  if (!all.length) return pages ? `Looked at ${pages === 1 ? "1 page" : `${fmt(pages)} pages`}` : "Nothing more";
  const text = all.join(", ");
  return text[0].toUpperCase() + text.slice(1);
}

// The boxes for the page. bot: the address of the page about one visitor.
/** @param {any} stored @param {{ bot?: string, days?: number }} [more] */
export function drawInside(stored, { bot = "", days = 14 } = {}) {
  const d = normalizeInside(stored);
  if (!d) return "";
  const head = `<h2 class="part" id="break-ins">Fake break-ins</h2><p class="lead">Who seemed to get into the old blog of your fake company, in the last ${days === 1 ? "day" : `${fmt(days)} days`}. Nobody was ever really inside.</p>`;
  if (!d.in) return `${head}<div class="grid">${card("Nobody got in yet", `<p>${d.tried ? `${fmt(d.tried)} ${d.tried === 1 ? "visitor" : "visitors"} tried a password so far.` : "Nobody has tried a password so far."} The next one seems to be right once a visitor guessed wrong 8 to 25 times.</p>`, "full")}</div>`;
  const far = [
    { label: "Tried a password", n: d.tried }, { label: "Seemed to get in", n: d.in }, { label: "Looked around inside", n: d.looked }, { label: "Sent a plugin", n: d.plugin },
    { label: "Changed a file", n: d.file }, { label: "Asked for what they left", n: d.back }, { label: "Used a password passed on", n: d.passed },
  ];
  const rows = d.who.map((v) => [
    addressCell(v.ip, bot), cell(v.country), v.guesses === null ? { html: "–", sort: "" } : numCell(v.guesses),
    cell(`${v.from === "other" ? "From another network" : v.from === "own" ? "From its own network" : "Guessed it"}${v.mark ? ` (${v.mark})` : ""}`), cell(told(v)), { html: when(v.last), sort: v.last },
  ]);
  return (
    head +
    `<div class="grid whole">${card("How far they get", bars(far) + note("Each line counts addresses. What they sent is on the Payloads page."))}` +
    card("What they look at", d.pages.length ? bars(d.pages.map((r) => ({ label: r.page, n: r.n }))) + note("The pages of the fake administration, by how many addresses opened them.") : `<p>Nobody has opened a page beyond the first one.</p>`) +
    `</div><div class="grid">` +
    card(
      "Who got in",
      table("inside", "fake-break-ins", [{ name: "Address" }, { name: "Country" }, { name: "Guesses", num: true }, { name: "Password" }, { name: "What it did inside", wide: true }, { name: "Last seen", key: "Last seen (UTC)", x: "t", desc: true, sorted: true }], rows) +
        note(`The four signs behind a password are a mark for it, and no piece of it. Two visitors with the same mark used the same password: then one of them passed it on, or both are the same.${d.in > d.who.length ? ` These are the latest ${fmt(d.who.length)} of ${fmt(d.in)}.` : ""}`),
      "full"
    ) +
    `</div>`
  );
}
export const INSIDE_CSS = `h2.part{margin:1.75rem 0 .3rem;font-size:1.25rem}`;
