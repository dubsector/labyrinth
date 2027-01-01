// @ts-check
// Messages to the owner's phone about another account (accounts.js), each kind off until
// the owner switches it on, but for a vault that was opened without a ticket from here. They go out after the messages about this account, with a
// count of their own. An account that was taken over can send made-up records, and those
// must neither use up nor hold back what is told about the sites here.
//
// A message holds the name the owner gave the account and at most the name of its site.
// Never an address, a path, or anything else out of a record.
import { ARRIVED, KEYS, canQuery, datasetOf, ofAccount, readDoc, sql, withoutIgnored } from "./store.js";
import { normalizeOptions } from "./options.js";
import { sendAlert } from "./alerts.js";
import { belongsTo } from "./link.js";
import { PARTS, oneSite } from "./sites-list.js";
import { ACCOUNTS } from "./accounts.js";

// each: messages about one account in a day, all: about all of them. silent: seconds
// without a call before an account counts as quiet. It calls once a minute.
export const TELL = { each: 2, all: 6, silent: 1800, back: 2 * 86400 };
// All the names that records may come under, so that no account can fill the answer.
const ROOM = ACCOUNTS.most * ACCOUNTS.sites * (PARTS.length + 2);
const TABLE = "CREATE TABLE IF NOT EXISTS told_accounts (account INTEGER PRIMARY KEY, day TEXT NOT NULL, sent INTEGER NOT NULL, quiet INTEGER NOT NULL, since INTEGER NOT NULL) STRICT";
async function ask(env, text, ...values) {
  const go = () => env.LABYRINTH_DB.prepare(text).bind(...values).all();
  try {
    return (await go()).results || [];
  } catch (err) {
    if (!/no such table/i.test(String(err && err.message))) throw err;
    await env.LABYRINTH_DB.prepare(TABLE).run();
    return (await go()).results || [];
  }
}
const lasted = (seconds) => (seconds < 5400 ? "an hour" : seconds < 2 * 86400 ? `${Math.round(seconds / 3600)} hours` : `${Math.round(seconds / 86400)} days`);

// Its vault says that somebody was in it, and no ticket was made for that here. Sent
// whenever alerts are on, out of the same few a day.
export async function tellOpened(env, account, now = Date.now()) {
  const { ntfy } = normalizeOptions(await readDoc(env, KEYS.settings));
  if (!ntfy.on) return "off";
  const day = new Date(now).toISOString().slice(0, 10);
  const rows = await ask(env, "SELECT * FROM told_accounts");
  const today = (r) => (r && r.day === day ? Number(r.sent) : 0);
  const had = rows.find((r) => Number(r.account) === account.id);
  if (today(had) >= TELL.each || rows.reduce((sum, r) => sum + today(r), 0) >= TELL.all) return "enough for today";
  const failed = await sendAlert(env, ntfy, { title: "Labyrinth: a vault was opened without a ticket", message: `The vault of ${account.name} says somebody was in it, and the dashboard gave no ticket for that. If it was not you, change the secrets of that vault now.`, tags: ["rotating_light"], priority: 5, page: "" });
  if (failed) return `failed: ${failed}`;
  await ask(env, "INSERT OR REPLACE INTO told_accounts (account, day, sent, quiet, since) VALUES (?, ?, ?, ?, ?)", account.id, day, today(had) + 1, had ? Number(had.quiet) : 0, had ? Number(had.since) : 0);
  return "sent";
}

export async function noteAccountAlerts(env, { now = Date.now() } = {}) {
  const accounts = ((env && env.LABYRINTH_ACCOUNTS) || []).filter((a) => !a.gone);
  if (!accounts.length || !env.LABYRINTH_KV || !env.LABYRINTH_DB) return "no other account";
  const unread = [];
  const { ntfy } = normalizeOptions(await readDoc(env, KEYS.settings, unread));
  // That is not the same as switched off.
  if (unread.length) return "failed: the settings could not be read";
  if (!ntfy.on || !(ntfy.quiet || ntfy.used)) {
    // Switched on again, it begins like the first time.
    await ask(env, "UPDATE told_accounts SET since = 0, quiet = 0 WHERE since > 0 OR quiet > 0");
    return "off";
  }
  const seconds = Math.floor(now / 1000), day = new Date(now).toISOString().slice(0, 10);
  const rows = new Map((await ask(env, "SELECT * FROM told_accounts")).map((r) => [Number(r.account), r]));
  const stateOf = (a) => {
    const r = rows.get(a.id);
    // since: what came before it was switched on is old news.
    return { sent: r && r.day === day ? Number(r.sent) : 0, quiet: Boolean(r && Number(r.quiet)), since: r ? Number(r.since) : 0 };
  };
  let all = [...rows.values()].reduce((sum, r) => sum + (r.day === day ? Number(r.sent) : 0), 0);
  const save = (a, s) => ask(env, "INSERT OR REPLACE INTO told_accounts (account, day, sent, quiet, since) VALUES (?, ?, ?, ?, ?)", a.id, day, s.sent, s.quiet ? 1 : 0, s.since);

  const used = new Map();
  if (ntfy.used && canQuery(env)) {
    const oldest = Math.max(seconds - TELL.back, Math.min(...accounts.map((a) => stateOf(a).since || seconds)));
    const found = await sql(env, `SELECT floor(double10 / 2) AS account, blob9 AS site, max(${ARRIVED}) AS last FROM ${datasetOf(env)} WHERE double6 = 20 AND floor(double10 / 2) IN (${accounts.map((a) => a.id).join(", ")}) AND ${ARRIVED} > ${oldest}${withoutIgnored(ofAccount(env, "all"))} GROUP BY account, site ORDER BY last DESC LIMIT ${ROOM}`);
    for (const r of found) used.set(Number(r.account), [...(used.get(Number(r.account)) || []), { site: String(r.site), last: Number(r.last) || 0 }]);
  }

  let out = 0, due = 0;
  for (const a of accounts) {
    const had = stateOf(a), next = { ...had };
    const messages = [];
    if (ntfy.quiet && a.heard) {
      const gone = seconds - a.heard;
      if (gone > TELL.silent && !had.quiet) messages.push([{ quiet: true }, { title: "Labyrinth: an account has gone quiet", message: `${a.name} has not called for ${lasted(gone)}. What it traps is sent when it is back, up to two days of it.`, tags: ["warning"], priority: 4 }]);
      if (gone <= TELL.silent && had.quiet) messages.push([{ quiet: false }, { title: "Labyrinth: an account is back", message: `${a.name} is calling again.`, tags: ["white_check_mark"], priority: 3 }]);
    } else next.quiet = false;
    const mine = (used.get(a.id) || []).filter((r) => r.last > had.since);
    if (ntfy.used && had.since && mine.length) {
      const site = mine.map((r) => (belongsTo(r.site, a.sites) ? oneSite(r.site) : "")).find((host) => a.sites.includes(host)) || "";
      messages.push([{ since: Math.max(...mine.map((r) => r.last)) }, { title: "Labyrinth: a marked password was used", message: `${a.name} reports it${site ? `, on ${site}` : ""}. It opens nothing.`, tags: ["key"], priority: 4 }]);
    }
    if (!next.since || !ntfy.used) next.since = seconds;
    due += messages.length;
    let failed = "";
    for (const [settled, message] of messages) {
      // What there is no room for today is told tomorrow, if it is still so.
      if (next.sent >= TELL.each || all >= TELL.all) break;
      const last = next.sent + 1 >= TELL.each || all + 1 >= TELL.all;
      failed = await sendAlert(env, ntfy, { ...message, message: `${message.message}${last ? ` That was the last message about ${next.sent + 1 >= TELL.each ? "this account" : "other accounts"} today.` : ""}`, page: "" });
      if (failed) break;
      Object.assign(next, settled);
      next.sent++;
      all++;
      out++;
    }
    if (JSON.stringify(next) !== JSON.stringify(had) || !rows.has(a.id)) await save(a, next);
    if (failed) return `failed: ${failed}`;
  }
  return due ? `${out} of ${due} sent` : "nothing new";
}
