// The Health section of the Settings page: what health.js and runs.js wrote down, for the
// owner to read. It only shows.
import { esc } from "./shell.js";
import { readDoc, KEYS } from "./store.js";
import { card, cell, fmt, longCell, note, numCell, table, when } from "./report.js";
import { CHECKS, isView } from "./runs.js";
import { DASHBOARD_VERSION } from "./version.js";
import { normalizeHealth, readRuns, sickRuns, stateOf } from "./health.js";
import { vaultNow } from "./moved.js";
import { allowance } from "./usage.js";

const SAYS = { good: "Works", quiet: "Works", off: "Off", new: "Waits for its turn", once: "Failed once", bad: "Fails", late: "Did not run" };
const FIRST = ["bad", "late", "once", "good", "off", "new"];

// The pages that were opened after the last update, in one line: those that are well have none of their own.
function pagesRow(runs, row) {
  const all = [...runs.values()].filter((run) => isView(run.name));
  if (!all.length) return "";
  const well = all.filter((run) => !run.bad && run.ended >= run.began && run.note === DASHBOARD_VERSION).length;
  return row("Pages after the update", well === all.length ? `All ${fmt(well)} work in ${DASHBOARD_VERSION}.` : `${fmt(well)} of ${fmt(all.length)} work in ${DASHBOARD_VERSION} so far.`, "");
}

export async function healthNow(env, now = Math.floor(Date.now() / 1000)) {
  if (!env.LABYRINTH_DB) return null;
  const [doc, runs, vault] = await Promise.all([readDoc(env, KEYS.health), readRuns(env), vaultNow(env, now).catch(() => null)]);
  return { doc: normalizeHealth(doc), runs, vault, now };
}

// The vault, and what is left of the time before it. press: makes the button that removes it.
function vaultRows(vault, wrong, { row, press }) {
  if (!vault || (!vault.vault && vault.old === null)) return "";
  const bad = wrong.some((p) => p.id === "vault" || p.id === "quantum");
  const all = vault.old === null ? "" : `${fmt(vault.old)} from before still lie open in this database.`;
  const gone = vault.sure
    ? "The vault has all of them, and has counted them, so they can go. Cloudflare can still bring them back for some days."
    : vault.left
      ? `${vault.vault || vault.left < vault.old ? `${fmt(vault.old - vault.left)} of them ${vault.old - vault.left === 1 ? "is" : "are"} in the vault by now. ` : ""}${vault.stuck ? `${fmt(vault.stuck)} could not be moved. ` : ""}They can only be removed when all of them are in the vault.`
      : "All of them were moved to the vault. You can remove them here once it has counted them.";
  return (
    row("The vault", vault.vault ? (bad ? "It has a problem, see above." : "What bots send is locked in it.") : "There is none, so only what kind of thing bots sent is kept, and not the thing itself. <code>wrangler.vault.toml</code> says how to set one up.", "") +
    (all ? row("Older payloads", `${all} ${gone}`, vault.sure ? press("old", "Remove them here") : "") : "")
  );
}

// health: what healthNow() gave, or null when it could not be read. phone: whether the alerts
// are on. row and titled are those of the Settings page.
export function drawHealth(env, health, { row, titled, phone = false, alerts = "", press = () => "", onOff = null }) {
  if (!env.LABYRINTH_DB) return card("Health", "<p>Nothing is written down: no <code>LABYRINTH_DB</code> database is bound.</p>");
  if (!health) return card("Health", "<p>It could not be read just now. Try again in a moment.</p>");
  const { doc, runs, vault, now, room } = health;
  if (!runs.size) return card("Health", "<p>Nothing yet. It fills within the hour.</p>");
  // The runs as they are now, and of the numbers what the last look found.
  const wrong = [...sickRuns(runs, now), ...doc.open.filter((p) => !/^(run:|all$)/.test(p.id))];
  const list = Object.keys(CHECKS).filter((name) => runs.has(name) && !(isView(name) && !runs.get(name).bad)).map((name) => ({ name, run: runs.get(name), state: stateOf(name, runs.get(name), now) })).sort((a, b) => FIRST.indexOf(a.state) - FIRST.indexOf(b.state));
  const used = /^(\d+) of \d+ requests today$/.exec((runs.get("allowance") || {}).note || "");
  const limit = allowance(env);
  const share = used && limit ? Number(used[1]) / limit : 0;
  const levels = [["campaigns", "campaigns"], ["known", "known bots"], ["wanted", "on Most wanted"]].filter(([name]) => doc.levels[name]).map(([name, label]) => `${fmt(doc.levels[name][0])} ${label}`);
  return (
    titled(
      "Health",
      wrong.length ? `${wrong.length} ${wrong.length === 1 ? "thing is" : "things are"} wrong` : "All well",
      `<p class="lead">What Labyrinth does by itself, and whether it still works. Looked at every hour.</p>` +
        wrong.map((p) => row(`<span class="wait">${esc(p.title)}</span>`, `${p.about ? `${esc(p.about.replace(/\.$/, ""))}. ` : ""}Since ${when(p.since)}.`, "")).join("") +
        row("Message to your phone", phone ? "When something stops working, and when it works again." : "Off, so you only see it here and at the top of every page.", phone ? "" : `<a class="btn" href="${alerts}">Set up alerts</a>`) +
        (room && onOff
          ? room.said
            ? row("Bots as they come and go", room.said.on ? `The Live page shows each bot at once. About ${fmt(room.said.count)} of ${fmt(room.said.most)} free uses today. After that it is a minute and a half behind until midnight UTC.` : "Off. The Live page is a minute and a half behind.", onOff({ do: "room" }, room.said.on, "Bots as they come and go"))
            : row("Bots as they come and go", "The room behind the Live page has no answer just now, so that page is a minute and a half behind.", "")
          : "") +
        vaultRows(vault, wrong, { row, press }) +
        pagesRow(runs, row) +
        (levels.length ? row("Counted now", `${levels.join(", ")}.`, "") : "") +
        (used && limit ? row("Free Cloudflare requests", `${fmt(Number(used[1]))} of ${fmt(limit)} used today, ${Math.round(share * 100)}%.`, "") : ""),
      "",
      wrong.length ? "wait" : "good"
    ) +
    (doc.sites.length
      ? card(
          "Trapped on your sites",
          table("health-sites", "trapped", [{ name: "Site" }, { name: "Last day", num: true, desc: true, sorted: true }, { name: "A day, the week before", num: true }],
            doc.sites.map((s) => [!s.day && doc.open.some((p) => p.id === `site:${s.host}`) ? { html: `<span class="wait">${esc(s.host)}</span>` } : cell(s.host), numCell(s.day), numCell(Math.round(s.week / 7))]))
        )
      : "") +
    card(
      "Every job",
      table("health", "health", [{ name: "What" }, { name: "Result" }, { name: "Last worked", key: "Last worked (UTC)", x: "t" }, { name: "What it said", wide: "line" }],
        list.map(({ name, run, state }) => [
          { ...cell(CHECKS[name][0]), title: esc(CHECKS[name][1]) },
          { html: `<span class="${state === "bad" || state === "late" ? "wait" : state === "good" ? "good" : "off"}">${SAYS[state]}</span>` },
          run.good ? { html: when(run.good), sort: run.good } : cell("–"),
          longCell(state === "bad" || state === "once" ? run.error : run.note.replace(/^ok - /, "").replace(/(?<![\w.-])\d{4,}(?![\w.-])/g, (n) => fmt(Number(n)))),
        ])) + note("One that fails once is tried again by itself. After two in a row it counts as wrong, or after one where three hours lie between them.")
    )
  );
}
