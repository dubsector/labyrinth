// @ts-check
// Settings, Accounts: the other Cloudflare accounts that send their records here
// (accounts.js). Only an owner gets this section, and only an owner may press anything in
// it (people.js). Made of the rows the other sections have.
import { esc } from "./shell.js";
import { inWords } from "./account-payloads.js";
import { ACCOUNTS } from "./accounts.js";
import { fmt } from "./report.js";
import { TRAP_VERSION } from "./version.js";

// It calls every five minutes at least, so after this long something is wrong.
const QUIET = 15 * 60;
const older = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i];
  return false;
};

// How it is doing: [a word, its color, a line about it].
export function stateOf(a, now = Math.floor(Date.now() / 1000), ago = (t) => String(t)) {
  if (a.gone) return ["Withdrawn", "off", `Nothing from it is taken since ${ago(a.gone)}. What it sent before stays.`];
  if (!a.heard) return ["Waiting", "wait", "It has not called yet."];
  const heard = `Last heard ${ago(a.heard)}.`;
  if (now - a.heard > QUIET) return ["Quiet", "wait", `${heard} It should call every five minutes.`];
  if (a.taken >= a.daily) return ["Limit reached", "wait", `${heard} New records are dropped until midnight UTC.`];
  return ["Reporting", "good", heard];
}

/** @param {any[] | null} accounts @param {any} tools */
export function drawAccounts(accounts, { learned = new Map(), vaults = new Map(), half = "", doors = "", row, hidden, here, card, ago, ask = 0, typed = null, address = "lab.example.com", now = Math.floor(Date.now() / 1000) }) {
  if (!accounts) return card("Accounts", "<p>They could not be read just now. Try again in a moment.</p>");
  // What was typed is still there after it was refused, in the form it was typed into.
  const isIn = (act, id) => Boolean(typed && typed.get("do") === act && (id === undefined || Number(typed.get("id")) === id));
  const was = (mine, name, or) => esc(mine ? String(typed.get(name) || "").slice(0, 1000) : or);
  const box = (open) => (open ? "<details open>" : "<details>");
  const fields = (a, mine) =>
    `<label>Name <input name="name" value="${was(mine, "name", a.name)}" maxlength="${ACCOUNTS.name}" required></label>` +
    `<label>Its sites <input name="sites" value="${was(mine, "sites", a.sites.join(", "))}" placeholder="example.com" maxlength="1000" required></label>` +
    `<label>Records a day, at most <input name="daily" value="${was(mine, "daily", String(a.daily))}" inputmode="numeric" maxlength="6" required></label>`;
  const key = (mine) => `<label>Public key <input name="open" value="${was(mine, "open", "")}" maxlength="64" pattern="[0-9a-fA-F]{64}" autocomplete="off" spellcheck="false" required></label>`;
  const form = (inner) => `<form method="post" action="${here}" class="where">${inner}</form>`;
  // Its own vault, where what bots sent is read.
  const vault = (a) => {
    const { address = "", lines = [] } = vaults.get(a.id) || {};
    const mine = isIn("window", a.id);
    return (
      form(hidden({ do: "window", id: a.id }) + `<label>Address of its vault <input name="window" value="${was(mine, "window", address)}" placeholder="https://labyrinth-vault.example.workers.dev" maxlength="220" autocomplete="off" spellcheck="false"></label><button type="submit" class="quiet">Save the address</button>`) +
      (half
        ? `<p class="note">That vault needs <code>LABYRINTH_VAULT_ACCOUNT = "${a.id}"</code> in its settings, and its keys are made with <code>--check ${esc(half)}</code>. That one is no secret.</p>`
        : `<p class="note">Set up the vault of this account first. Its tickets are for the other one too.</p>`) +
      (lines.length ? `<p class="note">What that vault says happened there:<br>${lines.map((l) => `${ago(l.at)}: it ${esc(inWords(l.what))}${l.id ? `, number ${l.id}` : ""}${l.known ? "" : `, <span class="wait">without a ticket from here</span>`}`).join("<br>")}</p>` : "")
    );
  };
  const one = (a) => {
    const [word, tone, line] = stateOf(a, now, ago);
    const version = !a.version ? "" : older(a.version, TRAP_VERSION) ? ` Maze ${esc(a.version)}, <span class="wait">${TRAP_VERSION} is out</span>.` : ` Maze ${esc(a.version)}, up to date.`;
    const today = a.gone ? "" : ` Today ${fmt(a.taken)} of ${fmt(a.daily)} records${a.dropped ? `, <span class="wait">${fmt(a.dropped)} dropped</span>` : ""}.`;
    const has = learned.get(a.id);
    const itself = a.gone || !has || !(has.traps || has.names || has.networks) ? "" : ` It has learned ${fmt(has.traps)} traps, ${fmt(has.names)} names and ${fmt(has.networks)} networks that come back${has.at ? `, the last ${ago(has.at)}` : ""}.`;
    const about = `${line}${version}${today}${itself}`;
    if (ask === a.id && !a.gone)
      return row(
        esc(a.name),
        "Withdraw this account? Nothing from it is taken from then on, and it gets no more settings. Its trap goes on by itself. Its key never works again: to connect it again you make a new one.",
        `<form method="post" action="${here}">${hidden({ do: "withdraw", id: a.id })}<button type="submit">Withdraw</button></form><a class="btn" href="${here}?show=accounts">Leave it as it is</a>`
      );
    const change = a.gone
      ? `${box(isIn("newkey", a.id))}<summary>Connect it again</summary>${form(hidden({ do: "newkey", id: a.id }) + key(isIn("newkey", a.id)) + `<button type="submit">Connect</button>`)}</details>`
      : `${box(isIn("newkey", a.id) || isIn("accountsave", a.id))}<summary>Change</summary>${form(hidden({ do: "accountsave", id: a.id }) + fields(a, isIn("accountsave", a.id)) + `<button type="submit">Save</button>`)}` +
        `${form(hidden({ do: "newkey", id: a.id }) + key(isIn("newkey", a.id)) + `<button type="submit" class="quiet">Replace the key</button>`)}<p class="note">The old key stops working at once.</p>${vault(a)}</details>`;
    return row(esc(a.name), about, `<span class="${tone}">${word}</span>${a.gone ? "" : `<a class="btn quiet" href="${here}?show=accounts&amp;ask=${a.id}">Withdraw</a>`}`, change);
  };
  return card(
    "Accounts",
    `<p class="lead">A Labyrinth in another Cloudflare account traps with its own daily allowance and sends its records here. What bots sent, whole, stays in a vault over there, and the Payloads page shows what kind of thing it was. Its records change nothing on your other sites: not what they learn, not the block list and not the feed.</p>` +
      accounts.map(one).join("") +
      (doors ? row("Passkeys of the vaults", "Each vault has passkeys of its own. They are added or replaced in the vault itself, with a setup key.", doors) : "") +
      row(
        "Connect an account",
        `Make a pair of keys on your computer, in the folder of your dashboard, with this command:<br><code>node node_modules/@dubsector/labyrinth/tools/account-key.mjs ${esc(address)}</code><br>The public one goes here, the other into the Worker of that account. ${ACCOUNTS.most} accounts at most, and ${fmt(ACCOUNTS.all)} records a day from all of them together.`,
        "",
        form(hidden({ do: "connect" }) + fields({ name: "", sites: [], daily: ACCOUNTS.daily }, isIn("connect")) + key(isIn("connect")) + `<button type="submit">Connect</button>`)
      )
  );
}
