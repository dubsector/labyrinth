// The Sites page: which sites send their probes here, what the owner calls
// them, whether each is connected, and how to connect one more. A site needs
// no entry to work: one that has recorded anything is listed by its address.
import { normalizeFlags, LISTS } from "./flags.js";
import { allowance, usedToday, LOW } from "./usage.js";
import { NEVER } from "./standing.js";
import { EYE_MARK, PAGE_MARK, LOGO, QUILL, API_MARK, esc, page, htmlResponse, secure, heading, freshNonce, TIME_JS, MARK_CSS } from "./shell.js";
import { sql, readDoc, readDocForChange, writeDoc, canQuery, withoutIgnored, datasetOf, missesOf, CHECK_IP, KEYS, ofAccount } from "./store.js";
import { accountOf } from "./accounts.js";
import { table, card, note, numCell, cell, when, fmt, LAY_JS, REPORT_CSS } from "./report.js";
import { EXPORT_LIB, TABLE_JS } from "./tables.js";
import { normalizeDrafts } from "./wizard.js";
import { checkFor } from "./check.js";
import { freshKey, hashOf } from "./relay.js";
import { LIMITS, cleanHost, normalizeSites, applySite, oneSite, addressOf, nextPart } from "./sites-list.js";

// When each site last recorded anything, from both datasets.
export async function activity(env) {
  // And of the sites that another account traps for, only from its own records.
  const others = env.LABYRINTH_ACCOUNT === "home" ? (env.LABYRINTH_ACCOUNTS || []).filter((a) => !a.gone) : [];
  if (others.length) {
    const [here, all] = await Promise.all([activity(ofAccount(env, "only")), activity(ofAccount(env, "all"))]);
    const theirs = (host) => others.some((a) => a.sites.includes(host));
    return { ...here, rows: [...here.rows.filter((r) => !theirs(r.host)), ...all.rows.filter((r) => theirs(r.host))], error: here.error || all.error };
  }
  if (!canQuery(env)) return { rows: [], error: "the secrets for reading the recorded probes are not set" };
  normalizeSites(await readDoc(env, KEYS.sites));
  const mine = withoutIgnored(env);
  const last = "max(toUnixTimestamp(timestamp)) AS last";
  try {
    const [hits, misses] = await Promise.all([
      sql(env, `SELECT blob9 AS site, sum(_sample_interval) AS n, sum(_sample_interval * if(toUnixTimestamp(timestamp) > ${Math.floor(Date.now() / 1000) - 7 * 86400}, 1, 0)) AS week, ${last}, min(toUnixTimestamp(timestamp)) AS first FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '90' DAY${mine} GROUP BY site ORDER BY n DESC LIMIT 100`),
      env.LABYRINTH_MISS_AE ? sql(env, `SELECT blob8 AS site, ${last} FROM ${missesOf(env)} WHERE timestamp > NOW() - INTERVAL '90' DAY${mine} GROUP BY site ORDER BY last DESC LIMIT 100`) : [],
    ]);
    const by = new Map();
    const at = (r) => {
      const asked = cleanHost(r.site);
      const host = oneSite(asked);
      if (!host) return null;
      if (!by.has(host)) by.set(host, { host, hits: 0, hit: 0, seen: 0, asked: [], at: {} });
      const s = by.get(host);
      if (!s.asked.includes(asked)) s.asked.push(asked);
      return s;
    };
    for (const r of hits) {
      const s = at(r);
      if (s) s.at[cleanHost(r.site)] = { first: Number(r.first), week: Number(r.week) || 0 };
      if (s) Object.assign(s, { first: Math.min(s.first || Infinity, Number(r.first) || Infinity), hits: s.hits + Number(r.n), hit: Math.max(s.hit, Number(r.last)), seen: Math.max(s.seen, Number(r.last)) });
    }
    for (const r of misses) {
      const s = at(r);
      if (s) s.seen = Math.max(s.seen, Number(r.last));
    }
    return { rows: [...by.values()] };
  } catch (err) {
    return { rows: [], error: String(err && err.message).slice(0, 200) };
  }
}

// Where to check a site: where it has been reached before, as some have only www.
const reachedAt = (s) => (!s.asked || !s.asked.length ? addressOf(s) : s.asked.includes(s.host) ? s.host : s.asked[0]);

const DONE = { remove: "removed", pause: "paused", resume: "resumed", dropkey: "dropped", minotaur: "wild", calm: "calm", api: "api", noapi: "noapi", named: "named", retire: "retired", showall: "showsall", lock: "locks", look: "looks", nolook: "looksnot" };
const MESSAGES = {
  paused: "Paused. Within a few minutes nothing from that site is trapped or saved.",
  resumed: "Switched on again. It takes a few minutes.",
  dropped: "The key is deleted. Take the Labyrinth lines out of that site's web server too.",
  wild: "Minotaur mode is on for that site. It takes up to five minutes to start.",
  calm: "Minotaur mode is off for that site. It takes up to five minutes to stop.",
  companyremoved: "Removed. Its pages and its story are deleted, and what it recorded is kept. Delete the domain's route and records at Cloudflare too.",
  showsall: "Argus mode is on. What is sent is shown in full from now on. It takes up to five minutes to start. What was locked before stays locked.",
  locks: "Argus mode is off. From now on, what a real person might have sent is locked for you alone. It takes up to five minutes to start. What was kept before stays as it is.",
  looks: "Saved. Known attacks on the pages of that site are kept from now on. It takes up to five minutes to start.",
  looksnot: "Attacks on the pages of that site are not kept any more. It takes up to five minutes to stop. What was kept stays.",
  api: "The fake API is on for that site. It takes up to five minutes to start.",
  noapi: "The fake API is off for that site. It takes up to five minutes to stop.",
  named: "Added. From now on it counts as part of its site.",
  retired: "Retired. It answers nothing within five minutes. Remove the custom domain at Cloudflare too. What it recorded is kept.",
  saved: "Saved.", removed: "Removed from the list. What it recorded is kept, and add it again to have it back. The site itself is still connected: to stop that, delete its route in Cloudflare, or take the Labyrinth lines out of its web server.",
};

export async function sites(request, env, ctx) {
  const here = `${ctx.base}/sites`;
  const asked = ctx.url.searchParams;

  // The page asking whether the test hit it sent has arrived. Only an id made
  // of hex goes into the query.
  if (asked.has("arrived")) {
    const id = String(asked.get("arrived"));
    let arrived = null;
    if (/^[0-9a-f]{16}$/.test(id) && canQuery(env)) {
      try {
        const [row] = await sql(env, `SELECT count() AS n FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '1' DAY AND index1 = '${CHECK_IP}' AND blob12 = '${id}'`);
        arrived = Number(row && row.n) > 0;
      } catch {
        // Said as "could not look", which is not the same as "not there".
      }
    }
    return Response.json({ arrived }, { headers: { "cache-control": "no-store", "x-robots-tag": "noindex", "x-content-type-options": "nosniff" } });
  }

  let failure = "";
  let made = null;
  if (ctx.form && ["minotaur", "calm"].includes(ctx.form.get("do")) && ctx.form.get("sure") !== "1") {
    return new Response(null, { status: 303, headers: { location: `${here}?sure=${encodeURIComponent(cleanHost(ctx.form.get("host")))}#sure`, "cache-control": "no-store", "x-robots-tag": "noindex" } });
  }
  if (ctx.form && ctx.form.get("do") === "showall" && ctx.form.get("sure") !== "1") {
    return new Response(null, { status: 303, headers: { location: `${here}?all=${encodeURIComponent(cleanHost(ctx.form.get("host")))}#sure`, "cache-control": "no-store", "x-robots-tag": "noindex" } });
  }
  if (ctx.form) {
    try {
      const action = Object.fromEntries(ctx.form);
      // A new key is shown on the page that answers this and nowhere else:
      // only its hash is kept.
      const key = action.do === "key" ? freshKey() : "";
      if (key) action.key = await hashOf(key);
      const { doc, error } = env.LABYRINTH_KV ? applySite(await readDocForChange(env, KEYS.sites), action, Date.now()) : { error: "There is nowhere to save this: no LABYRINTH_KV namespace is bound." };
      if (!error) {
        await writeDoc(env, KEYS.sites, doc);
        if (key) made = { host: cleanHost(action.host), key };
        else return new Response(null, { status: 303, headers: { location: `${here}?done=${Object.hasOwn(DONE, action.do) ? DONE[action.do] : "saved"}`, "cache-control": "no-store", "x-robots-tag": "noindex" } });
      }
      failure = error;
    } catch {
      failure = "The saved sites could not be read just now, so nothing was changed. Try again in a moment.";
    }
  }

  const limit = canQuery(env) ? allowance(env) : 0;
  const [doc, active, flagsDoc, draftsDoc, usage] = await Promise.all([readDoc(env, KEYS.sites), activity(env), readDoc(env, KEYS.flags), readDoc(env, KEYS.companies), limit ? usedToday(env).catch((err) => ({ error: String(err && err.message) })) : null]);
  const flags = normalizeFlags(flagsDoc).sites;
  const checking = !env.LABYRINTH_FLAG_CHECK_OFF;
  const { sites: added, gone } = normalizeSites(doc);
  const list = added.map((s) => ({ ...s, hits: 0, hit: 0, seen: 0, ...(active.rows.find((a) => a.host === s.host) || {}) }));
  for (const a of active.rows) if (!gone.includes(a.host) && !list.some((s) => s.host === a.host)) list.push({ ...a, name: "" });

  for (const a of env.LABYRINTH_ACCOUNTS || []) if (!a.gone) for (const host of a.sites) if (!gone.includes(host) && !list.some((s) => s.host === host)) list.push({ host, name: "", hits: 0, hit: 0, seen: 0 });

  const hidden = (fields) => Object.entries({ token: ctx.token, ...fields }).map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join("");
  const now = Math.floor(Date.now() / 1000);
  const companies = `${ctx.base}/daedalus`;
  const begun = Object.values(normalizeDrafts(draftsDoc).companies).filter((d) => d.empty && !added.some((s) => s.host === d.host));
  const fake = asked.get("add") === "company";
  const vaulted = Boolean(env.LABYRINTH_VAULT);
  // A switch that is its own button: lit when on, gray when off.
  const lamp = (svg, on) => `<span class="mino${on ? " lit" : ""}">${svg}</span>`;
  const chip = (svg, name, said, s, on, act) =>
    `<form method="post" action="${here}">${hidden({ do: act, host: s.host })}<button type="submit" class="quiet chip${on ? " lit" : ""}" title="${said} is ${on ? "on" : "off"}. Press to turn it ${on ? "off" : "on"}" aria-label="${said} is ${on ? "on" : "off"} for ${esc(s.host)}. Turn it ${on ? "off" : "on"}">${lamp(svg, on)}${name}</button></form>`;
  const rows = await Promise.all(
    list.map(async (s) => {
      const address = reachedAt(s);
      const check = await checkFor(env.LABYRINTH_COOKIE_SECRET, address);
      const quiet = now - s.seen;
      const state = !s.seen ? "Nothing yet" : quiet < 7 * 86400 ? "Active" : "Quiet for over a week";
      const [name, connection] = [{ html: `<form method="post" action="${here}" class="line">${hidden({ do: "save", host: addressOf(s) })}<input name="name" value="${esc(s.name)}" placeholder="Give it a name" maxlength="${LIMITS.name}" aria-label="Name for ${esc(s.host)}"><button type="submit" class="quiet">Save</button></form>`, sort: s.name },
        {
          html:
            `<div class="line">${accountOf(env, s.host) ? `<span class="quieter">In the account ${esc(accountOf(env, s.host).name)}</span>` : `<button type="button" class="btn" data-check="${esc(`https://${address}${check.path}`)}" data-id="${check.id}">Check connection</button>`}` +
            (s.daedalus ? "" : `<form method="post" action="${here}">${hidden({ do: "remove", host: s.host })}<button type="submit" class="quiet">Remove</button></form>`) +
            `</div><p class="result" role="status"></p>`,
          sort: "",
        }];
      return [
        (s.www || (s.asked || []).includes(`www.${s.host}`)) && !s.daedalus ? { html: `${esc(s.host)}<br><span class="quieter">and www.${esc(s.host)}</span>`, sort: s.host } : s.daedalus ? { html: `${esc(s.host)}<br><span class="quieter">Fake company, with www</span>`, sort: s.host } : cell(s.host),
        s.daedalus ? companyCell(s, flags[s.host], now) : checking ? stateCell(state, flags[s.host]) : cell(state),
        connection,
        name,
        s.hit ? { html: when(s.hit), sort: s.hit } : { html: "never", sort: 0 },
        numCell(s.hits),
        {
          html:
            `<div class="chips">${chip(LOGO, "Minotaur", "Minotaur mode", s, s.minotaur, s.minotaur ? "calm" : "minotaur")}` +
            (s.minotaur ? chip(API_MARK, "API", "The fake API", s, s.api, s.api ? "noapi" : "api") : "") +
            (s.daedalus ? `<a class="btn chip${s.minotaur ? " lit" : ""}" href="${companies}?host=${encodeURIComponent(s.host)}" title="Daedalus mode is ${s.minotaur ? "on" : "off"}. Opens its six steps" aria-label="Daedalus mode is ${s.minotaur ? "on" : "off"} for ${esc(s.host)}. Open its six steps">${lamp(QUILL, s.minotaur)}Daedalus</a>` : "") +
            // What is sent to a made-up company is always shown.
            (vaulted && !s.daedalus ? chip(EYE_MARK, "Argus", "Argus mode", s, s.showAll, s.showAll ? "lock" : "showall") : "") +
            (vaulted && !s.daedalus ? `<a class="btn chip${s.look ? " lit" : ""}" href="${here}?look=${encodeURIComponent(s.host)}#sure" title="Looking for attacks on its own pages is ${s.look ? "on" : "off"}. Opens the switch" aria-label="Looking for attacks on the pages of ${esc(s.host)} is ${s.look ? "on" : "off"}. Open the switch">${lamp(PAGE_MARK, s.look)}Pages</a>` : "") +
            "</div>",
          sort: s.minotaur ? "On" : "Off",
        },
      ];
    })
  );

  const keyed = added.filter((s) => s.key);
  const done = asked.get("done");
  const flash = failure ? `<p class="flash bad">${esc(failure)}</p>` : Object.hasOwn(MESSAGES, done || "") ? `<p class="flash">${esc(MESSAGES[done])}</p>` : "";
  const body =
    heading(ctx.session, ctx.base, "sites") +
    flash +
    (failure ? "" : question(list.find((s) => s.host === asked.get("sure")), { here, hidden }) + askLook(vaulted && list.find((s) => s.host === asked.get("look")), { here, hidden }) + askAll(vaulted && list.find((s) => s.host === asked.get("all")), { here, hidden })) +
    `<div class="grid">` +
    (made ? card(`Connect ${esc(made.host)}`, setup(made, ctx.url.host), "full") : "") +
    card(
      "Your sites",
      `<p>Every site that sends its probes here. A name is only for you: it is shown instead of the address on the other pages. A domain and its www address count as one site.</p>` +
        (active.error ? `<p class="warn">When each site was last active could not be read: ${esc(active.error)}.</p>` : "") +
        (rows.length
          ? table("sites", "sites", [{ name: "Address" }, { name: "State" }, { name: "Connection", x: "skip" }, { name: "Name" }, { name: "Last hit", key: "Last hit (UTC)", x: "t", desc: true }, { name: "Hits, 90 days", num: true, sorted: true }, { name: "Modes" }], rows) +
            (checking ? note(flagNote(flags, Boolean(env.LABYRINTH_SAFE_BROWSING_KEY))) : "") +
            `<div class="beware"><b>Minotaur mode</b> adds the traps that could get a site flagged as dangerous. Now: fake logins that seem to work, a zip that no password opens, and the intranet of a company that does not exist. Browsers and security companies look for fakes like these, and one that gets noticed can put a warning in front of the whole site. Leave it off for any site you cannot risk.</div>` +
            (added.some((s) => s.minotaur) ? `<div class="beware"><b>Fake API</b> gives a site in Minotaur mode a made-up API with documentation, customers and orders, and made-up notes for its developers that lead an AI bot through 22 documents. Only turn it on for a site that has no API of its own: an old copy of a real app could take the made-up records for real ones.</div>` : "") +
            (vaulted ? `<div class="beware"><b>Argus mode</b> is named after the giant with a hundred eyes: it shows you in full what is sent to a site, on Payloads: at its traps, and to pages that are not there. Without it, what a real person might have sent is locked, and only your own key opens it, in the vault. It counts for what comes in from then on. What was locked before stays locked, and what was shown stays shown. A made-up company needs no switch: what is sent to it is always shown.</div><div class="beware"><b>Pages</b> also keeps known attacks on pages of the site that are really there. The visitor and the site notice nothing. It leaves alone where people sign in or pay, and you can change that list.</div>` : "")
          : `<p class="empty">None yet. Add the first one below.</p>`),
      "full"
    ) +
    list.filter((s) => s.minotaur && s.api).map((s) => card(`Subdomains of ${esc(s.host)}`, namesOf(s, { here, hidden, now, worker: s.daedalus ? "the Worker this dashboard runs as" : "the Worker that serves this site" }), "full")).join("") +
    (usage ? card("Cloudflare allowance today", meter(usage, limit), "full") : "") +
    `<div class="grid full pack">` +
    card(
      "Add a site",
      `<nav class="seg" id="add" aria-label="Kind of site"><a href="${here}#add"${fake ? "" : ' aria-current="true"'}>A site of mine</a><a href="${here}?add=company#add"${fake ? ' aria-current="true"' : ""}>Fake company</a></nav>` +
        (fake
          ? `<form method="post" action="${companies}">${hidden({ do: "start" })}<p><label>Address <input name="host" placeholder="example.org" maxlength="200" required></label></p><p><label>Name <input name="name" placeholder="Example Co" maxlength="40"></label></p><button type="submit">Start Daedalus mode</button></form>` +
            note("A fake company needs a domain with nothing on it. The next page walks you through it in six steps.") +
            begun.map((d) => `<p class="on"><a class="btn" href="${companies}?host=${encodeURIComponent(d.host)}">Go on with ${esc(d.host)}</a></p>`).join("")
          : `<form method="post" action="${here}">${hidden({ do: "save" })}<p><label>Address <input name="host" placeholder="example.com" maxlength="200" required></label></p>` +
        `<p><label>Name <input name="name" placeholder="My shop" maxlength="${LIMITS.name}"></label></p><button type="submit">Add</button></form>` +
            note("This only puts it on the list. To connect it, follow the steps under Connect a site on Cloudflare.")),
      "add"
    ) +
    card(
      "Connect a site on Cloudflare",
      `<ol><li>In the Cloudflare dashboard, open the site's domain, then <b>Workers Routes</b>, then <b>Add route</b>.</li>` +
        `<li>Route: the site's address followed by <code>/*</code>, for example <code>example.com/*</code>.</li>` +
        `<li>Worker: the one this dashboard runs as.</li>` +
        `<li>Request limit failure mode: <b>Fail open</b>. If the day's free requests run out, visitors then go straight to the site.</li>` +
        `<li>Save, come back here, and press <b>Check connection</b>.</li></ol>` +
        note(`The domain has to be on the same Cloudflare account. Every request to the site then counts toward the free plan's ${fmt(100000)} a day, shared by all your sites. To disconnect, delete the route.`)
    ) +
    card(
      "Any other site",
      `<p>For a site on a server of your own, or with another host that lets you change nginx or Caddy. The web server asks Labyrinth about the addresses it has nothing for, and shows your own "not found" page to everybody but scanners.</p>` +
        `<form method="post" action="${here}">${hidden({ do: "key" })}<p><label>Address <input name="host" placeholder="example.com" maxlength="200" required></label></p><button type="submit">Make its key</button></form>` +
        note("The next page shows the lines to paste, with the key in them. Making a key again replaces the old one.")
    ) +
    "</div>" +
    (keyed.length ? card("Keys", keyTable(keyed, here, hidden), "full") : "") +
    `</div>`;
  const nonce = freshNonce();
  // The check is the one request these pages send to another host, and only to
  // the sites on this list.
  const [name, policy] = secure(nonce, true);
  const connect = ["'self'", ...list.map((s) => `https://${reachedAt(s)}`), ...list.filter((s) => s.minotaur && s.api && nextPart(s)).map((s) => `https://${nextPart(s)}.${s.host}`)].join(" ");
  return htmlResponse(page("Labyrinth: sites", body, { app: ctx.base, css: REPORT_CSS + CSS, script: EXPORT_LIB + TABLE_JS + TIME_JS + CHECK_JS + NAME_JS + LAY_JS + "layAll();", nonce }), failure ? 400 : 200, [[name, policy.replace("connect-src 'self'", `connect-src ${connect}`)]]);
}

// The day's requests against what the plan allows (usage.js).
function meter({ used, workers, error }, limit) {
  if (error) return `<p class="warn">It could not be read just now: ${esc(error)}.</p>` + note("The dashboard's token needs Account Analytics: Read, which it also uses for everything else here.");
  const share = used / limit;
  const percent = share > 0 && share < 0.01 ? "under 1%" : `${Math.floor(share * 100)}%`;
  const now = new Date();
  const hours = Math.max(1, Math.round((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now) / 3600000));
  return (
    `<p><b>${fmt(used)}</b> of ${fmt(limit)} requests used, ${percent}. It starts over in ${hours === 1 ? "about an hour" : `${hours} hours`}.</p>` +
    `<meter class="allow" min="0" max="${limit}" high="${Math.round(limit * LOW)}" optimum="0" value="${Math.min(used, limit)}" aria-label="Requests used today">${percent}</meter>` +
    (workers.length ? `<p class="quieter">${workers.slice(0, 6).map((w) => `${esc(w.name)} ${fmt(w.n)}`).join(" · ")}${workers.length > 6 ? ` · ${workers.length - 6} more` : ""}</p>` : "") +
    note("Shared by every Worker on your account, and counted by Cloudflare, a few minutes behind. When it runs out, Labyrinth stops until midnight UTC; a route set to <b>Fail open</b> keeps the site itself up.")
  );
}

// The other names of a made-up company (parts.js): the ones there are, and the
// next one with what to do at Cloudflare. Labyrinth changes nothing there itself.
const SHOWS = { api: "The fake API", staging: "A copy of the pages, with its own .env", docs: "The developer notes", dev: "Another copy of the pages", status: "A plain status page", intranet: "The fake intranet", mail: "The fake mail server", backup: "The fake backups", ci: "The fake build server", old: "The forgotten server", portal: "The customer portal" };
// These show it only for a made-up company. Whether a site with a Worker of its own is one is
// not known here, so the page says it and offers the name all the same.
const COMPANY_ONLY = new Set(["mail", "backup", "ci", "old", "portal"]);
// Strangers may be in it, so this asks first as well.
function askAll(s, { here, hidden }) {
  if (!s || s.showAll) return "";
  return (
    `<section class="card ask" id="sure"><h2>Turn on Argus mode for ${esc(s.host)}?</h2><p>It shows you everything that is sent to its traps, and to pages that are not there.</p><p>Now and then a real person ends up there, by an old link for example. What they sent is then on your Payloads page too, such as an address or a password. Only owners see it.</p>` +
    `<div class="line"><form method="post" action="${here}">${hidden({ do: "showall", host: s.host, sure: "1" })}<button type="submit">Turn it on</button></form><a class="btn" href="${here}">Leave it as it is</a></div></section>`
  );
}
// Known attacks on the site's own pages (standing.js): the switch, and what is left alone.
function askLook(s, { here, hidden }) {
  if (!s) return "";
  const never = s.never || NEVER;
  return (
    `<section class="card ask" id="sure"><h2>${s.look ? "Attacks on the pages of" : "Look for attacks on the pages of"} ${esc(s.host)}${s.look ? "" : "?"}</h2><p>Only what has the marks of a known attack is kept: in the address, or in up to 64 KB of text, a form or JSON. Files are never read. A real person may send something that looks like one, so without <b>Argus</b> it is locked for your own key.</p>` +
    `<form method="post" action="${here}" id="look">${hidden({ do: "look", host: s.host })}<label for="never">Never look at addresses with one of these words, or that begin with one of these addresses</label><textarea id="never" name="never" rows="5" spellcheck="false">${esc(never.join(", "))}</textarea><p class="note">Empty means that every page is looked at. An address begins with a "/", for example /members.</p></form>` +
    `<div class="line wraps"><form><button type="submit" form="look">${s.look ? "Save the list" : "Switch on"}</button></form>${s.look ? `<form method="post" action="${here}">${hidden({ do: "nolook", host: s.host })}<button type="submit" class="quiet">Switch off</button></form>` : ""}<a class="btn" href="${here}">Leave it as it is</a></div></section>`
  );
}
// Minotaur mode matters too much for one wrong click, so it asks first.
function question(s, { here, hidden }) {
  if (!s) return "";
  const on = !s.minotaur;
  const said = on
    ? "It adds fake logins and other traps that could get the whole site flagged as dangerous in browsers. Leave it off for a site you cannot risk."
    : s.daedalus
      ? 'The fake company goes off with it: the domain then answers "not found" to everything.'
      : `The traps that could get the site flagged go away${s.api ? ", and the fake API with them" : ""}. The others stay.`;
  return (
    `<section class="card ask" id="sure"><h2>Turn Minotaur mode ${on ? "on" : "off"} for ${esc(s.host)}?</h2><p>${said}</p>` +
    `<div class="line"><form method="post" action="${here}">${hidden({ do: on ? "minotaur" : "calm", host: s.host, sure: "1" })}<button type="submit">Turn it ${on ? "on" : "off"}</button></form><a class="btn" href="${here}">Leave it as it is</a></div></section>`
  );
}
function namesOf(s, { here, hidden, now, worker }) {
  const names = s.names || [];
  const next = nextPart(s);
  const newest = Math.max(0, ...names.map((n) => n.at));
  // A day between the first three, then two a week.
  const from = newest / 1000 + 86400 * (names.length < 3 ? 1 : 3);
  const rows = [...names].reverse().map((n) => {
    const seen = (s.at || {})[`${n.name}.${s.host}`];
    const took = seen ? seen.first - Math.floor(n.at / 1000) : 0;
    return [
      cell(`${n.name}.${s.host}`),
      cell(`${SHOWS[n.name]}${!s.daedalus && COMPANY_ONLY.has(n.name) ? ", for a fake company only" : ""}`),
      { html: when(Math.floor(n.at / 1000)), sort: Math.floor(n.at / 1000) },
      { html: !seen ? "Not yet" : took < 0 ? "Before you were back here" : `After ${lasted(took)}`, sort: seen ? took : 1e12 },
      numCell(seen ? seen.week : 0),
      { html: n.gone ? "Retired" : `<form method="post" action="${here}">${hidden({ do: "retire", host: s.host, name: n.name })}<button type="submit" class="quiet" aria-label="Retire ${esc(`${n.name}.${s.host}`)}">Retire</button></form>`, sort: "" },
    ];
  });
  const id = `names-${s.host.replace(/[^a-z0-9]/g, "-")}`;
  const address = `${next}.${s.host}`;
  return (
    `<p>Every new name is published within minutes, and scanners come to look. They all count as one site.</p>` +
    (rows.length ? table(id, "subdomains", [{ name: "Address" }, { name: "Shows" }, { name: "Added", key: "Added (UTC)", x: "t", desc: true, sorted: true }, { name: "First hit" }, { name: "Hits, 7 days", num: true }, { name: "Change", x: "skip" }], rows) : "") +
    (next
      ? `<p class="next"><b>Next: ${esc(address)}</b>${names.length && from > now ? `, best from ${when(Math.floor(from))}` : ""}</p>` +
        (!s.daedalus && COMPANY_ONLY.has(next) ? note(`${SHOWS[next]} is only there for a fake company. On any other site this name has only the other traps.`) : "") +
        `<ol><li>In the Cloudflare dashboard, open <b>Workers &amp; Pages</b>, then ${worker}.</li><li>Open <b>Settings</b>, then <b>Domains &amp; Routes</b>, press <b>Add</b> and pick <b>Custom domain</b>. Not a route: that would not publish the name.</li>` +
        `<li>Enter <code>${esc(address)}</code> and save.</li><li>Come back here and press the button.</li></ol>` +
        `<form method="post" action="${here}" data-named="https://${esc(address)}/">${hidden({ do: "named", host: s.host, name: next })}<p><button type="submit">I added it</button></p><p class="result" role="status"></p></form>` +
        note("If that Worker's settings file (wrangler.toml or wrangler.jsonc) lists custom domains, add the name there as well. The next deploy removes the ones it does not list.")
      : note("All the names there are have been added."))
  );
}

// Since when a made-up company is on, and how long the first bot took.
function companyCell(s, flags, now) {
  if (!s.minotaur) return { html: `Switched off<br><span class="quieter">Answers "not found"</span>`, sort: "Switched off" };
  const live = Math.floor(s.daedalus / 1000);
  const took = s.first - live;
  // What was recorded is only read back for 90 days.
  const said = flags && flags.on.length ? `<b class="flagged">Flagged by ${flags.on.map((name) => LISTS[name]).join(" and ")}</b>` : !s.hit ? "No hit yet" : took >= 0 && now - live < 89 * 86400 ? `First hit after ${lasted(took)}` : "";
  return { html: `Live since ${when(live)}${said ? `<br><span class="quieter">${said}</span>` : ""}`, sort: live };
}
const lasted = (s) => {
  const [n, unit] = s < 90 ? [s, "second"] : s < 5400 ? [Math.round(s / 60), "minute"] : s < 172800 ? [Math.round(s / 3600), "hour"] : [Math.round(s / 86400), "day"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
};

// Whether a site is on a list of dangerous ones (flags.js).
function stateCell(state, s) {
  const said = !s || !s.at ? "Not checked for flags yet" : s.on.length ? `<b class="flagged">Flagged by ${s.on.map((name) => LISTS[name]).join(" and ")}</b>` : "Not flagged";
  return { html: `${esc(state)}<br><span class="quieter">${said}</span>`, sort: state };
}
function flagNote(flags, withGoogle) {
  const help = { cloudflare: `<a href="https://radar.cloudflare.com/domains/feedback" rel="noopener noreferrer" target="_blank">tell Cloudflare it is wrong</a>`, google: `<a href="https://search.google.com/search-console/security-issues" rel="noopener noreferrer" target="_blank">ask Google to look again</a>` };
  const on = [...new Set(Object.values(flags).flatMap((s) => s.on))];
  return (
    `Once a week each site is looked up on ${withGoogle ? "Cloudflare's and Google's lists" : "Cloudflare's list"} of dangerous sites.` +
    (withGoogle ? "" : ` Google's, which is behind the red warning page in most browsers, needs a free key in the secret <code>LABYRINTH_SAFE_BROWSING_KEY</code>.`) +
    (on.length ? ` If a site is flagged, turn Minotaur mode off for it, then ${on.map((name) => help[name]).join(" and ")}.` : "")
  );
}

function keyTable(keyed, here, hidden) {
  const act = (what, host, label) => `<form method="post" action="${here}">${hidden({ do: what, host })}<button type="submit" class="quiet">${label}</button></form>`;
  return table(
    "keys",
    "site-keys",
    [{ name: "Address" }, { name: "Key" }, { name: "Made", key: "Made (UTC)", x: "t", desc: true, sorted: true }, { name: "Change", x: "skip" }],
    keyed.map((s) => [
      cell(s.host),
      cell(s.paused ? "Paused" : "On"),
      { html: when(Math.floor(s.keyAt / 1000)), sort: Math.floor(s.keyAt / 1000) },
      { html: `<div class="line">${s.paused ? act("resume", s.host, "Switch on") : act("pause", s.host, "Pause")}${act("key", s.host, "Replace")}${act("dropkey", s.host, "Delete")}</div>`, sort: "" },
    ])
  );
}

// What to paste into the site's web server. host and key are made of letters,
// digits, dots and hyphens only, so they can stand in a config file as they are.
export function nginxFor(key, lab) {
  return `# Inside the site's server { } block.
error_page 404 = @labyrinth;
recursive_error_pages on;

location @labyrinth {
    rewrite ^ /relay$uri break;
    proxy_pass https://${lab};
    proxy_ssl_server_name on;
    proxy_set_header Host ${lab};
    proxy_set_header X-Labyrinth-Key ${key};
    proxy_set_header X-Labyrinth-IP $remote_addr;
    proxy_set_header Cookie "";
    proxy_set_header Authorization "";
    proxy_set_header Content-Length "";
    proxy_pass_request_body off;
    proxy_http_version 1.1;
    proxy_buffering off;
    proxy_connect_timeout 3s;
    proxy_read_timeout 75s;
    # Not a scanner, or Labyrinth is away: the site's own page.
    proxy_intercept_errors on;
    error_page 403 404 429 500 502 503 504 =404 @notfound;
}
location @notfound {
    # The site's own page, or the usual plain one if there is none.
    try_files /404.html =404;
    # Keeps a missing page from being asked about a second time.
    error_page 599 /404.html;
}`;
}
export function caddyFor(key, lab) {
  return `# Inside the site's block.
handle_errors 404 {
    rewrite * /relay{http.request.orig_uri.path}
    reverse_proxy https://${lab} {
        header_up Host ${lab}
        header_up X-Labyrinth-Key ${key}
        header_up X-Labyrinth-IP {remote_host}
        header_up -Cookie
        header_up -Authorization
        flush_interval -1
        transport http {
            dial_timeout 3s
        }
        # Not a scanner: the site's own page.
        @notfound status 403 404 429 5xx
        handle_response @notfound {
            rewrite * /404.html
            file_server {
                status 404
            }
        }
    }
}`;
}
function setup({ host, key }, lab) {
  const block = (label, text) => `<details${label === "nginx" ? " open" : ""}><summary>${label}</summary><pre>${esc(text)}</pre></details>`;
  return (
    `<p class="warn">This is the only time the key is shown. Copy the lines now; if they get lost, make a new key.</p>` +
    `<ol><li>Paste the lines for the site's web server into its settings for ${esc(host)}.</li><li>Check and reload it, for example <code>nginx -t</code> and then <code>nginx -s reload</code>.</li><li>Wait two minutes, then open this page again and press <b>Check connection</b> next to ${esc(host)}.</li></ol>` +
    block("nginx", nginxFor(key, lab)) +
    block("Caddy", caddyFor(key, lab)) +
    note(`Only the addresses the site has nothing for are sent, without cookies or passwords. The site's own "not found" page is the file <code>/404.html</code>, if it has one. While Labyrinth cannot be reached, nginx goes on showing it; Caddy then shows an empty one. Everything else on the site works as always. If the site sits behind another proxy, its web server has to know the visitor's real address first (in nginx, the real_ip settings).`)
  );
}

const CSS =
  `.allow{display:block;width:100%;height:14px;margin:.25rem 0 .75rem;appearance:none;border:1px solid var(--line);border-radius:4px;background:var(--bg);overflow:hidden}.allow::-webkit-meter-bar{background:var(--bg);border:0;border-radius:0;height:100%}.allow::-webkit-meter-optimum-value{background:var(--link)}.allow::-moz-meter-bar{background:var(--link)}.allow::-webkit-meter-suboptimum-value{background:var(--warn)}.allow::-webkit-meter-even-less-good-value{background:var(--warn)}.allow:-moz-meter-sub-optimum::-moz-meter-bar{background:var(--warn)}.allow:-moz-meter-sub-sub-optimum::-moz-meter-bar{background:var(--warn)}` +
  `.add .seg{width:max-content}.add .seg+form{margin-top:.75rem}.add .on{margin:.75rem 0 0}.flagged{color:var(--bad)}.quieter{color:var(--dim);font-size:14px}` +
  `pre{margin:.5rem 0;padding:.75rem .9rem;background:var(--bg);border:1px solid var(--line);border-radius:4px;overflow:auto;font-size:14px;line-height:1.45}` +
  `.line{display:flex;flex-wrap:nowrap;align-items:center;gap:.5rem}.line input{min-width:11rem}td form,td .line{margin:0}td .under{margin-top:.5rem}ol{margin:0;padding-left:1.3rem}li{margin:.4rem 0}` +
  `.result{margin:.4rem 0 0;max-width:26rem;white-space:normal}.result:empty{display:none}.result.good{color:var(--link)}.result.bad{color:var(--warn)}.warn{color:var(--warn)}` +
  `.next{margin:1rem 0 .4rem}.beware{margin:.9rem 0 0;padding:.6rem .9rem;border:1px solid var(--warn);border-left-width:3px;border-radius:4px}${MARK_CSS}.chips{display:flex;flex-wrap:wrap;gap:.5rem;width:8.5rem}.chips form,.wraps form{margin:0}.wraps{flex-wrap:wrap;margin-top:.7rem}form button.chip,.chip{gap:.5rem;padding:0 .7rem 0 .4rem;color:var(--edge)}form button.chip.lit,.chip.lit{color:var(--green);border-color:var(--green);background:var(--lit,var(--raised));font-weight:var(--on,inherit);box-shadow:var(--ring,none);text-shadow:0 0 .4rem var(--glow,var(--green))}.chip .mino .logo{width:1.7rem;height:1.7rem}.card.ask{margin:0 0 1.25rem;border-color:var(--warn)}.card.ask form{margin:0}` +
  `.flash{border:1px solid var(--mark);border-left-width:3px;border-radius:4px;background:var(--panel);padding:.6rem .9rem;margin:0 0 1.25rem}.flash.bad{border-color:var(--bad)}` +
  `form p{margin:.5rem 0}form button:not(.quiet){background:var(--go);border-color:var(--go);color:var(--bg);font-weight:600}td{vertical-align:middle}`;

// Whether a new name can be reached at all, before it is put on the list. The
// answer cannot be read from another host, and need not be.
const NAME_JS = String.raw`
for (const form of document.querySelectorAll("[data-named]")) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const out = form.querySelector(".result");
    const button = form.querySelector("button");
    button.disabled = true;
    out.className = "result";
    out.textContent = "Looking for it...";
    try {
      await fetch(form.dataset.named, { mode: "no-cors", cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(20000) });
      form.submit();
    } catch {
      out.className = "result bad";
      out.textContent = "It does not answer yet. Check the name at Cloudflare. A new one can take a few minutes, so try again then.";
      button.disabled = false;
    }
  });
}`;

// Runs in the browser. What a site answers only ever chooses between the
// sentences below; none of it is put on the page.
export const CHECK_JS = String.raw`
// Saving a site loads the page again. What a check found, or that it is still
// waiting for its test hit, is kept for this tab so that it carries on.
const KEPT = "labyrinth-checks";
let kept = {};
try { kept = JSON.parse(sessionStorage.getItem(KEPT)) || {}; } catch {}
const keep = (host, value) => {
  kept[host] = value;
  try { sessionStorage.setItem(KEPT, JSON.stringify(kept)); } catch {}
};
for (const button of document.querySelectorAll("[data-check]")) {
  const host = new URL(button.dataset.check).host;
  const out = button.closest("td").querySelector(".result");
  const show = (text, cls) => { out.textContent = text; out.className = "result " + (cls || ""); };
  const say = (text, cls) => { show(text, cls); keep(host, { text, cls, at: Date.now() }); };
  const wait = async (id, since) => {
    show("The route works. Waiting for the test hit to be saved, which can take a minute or two...");
    keep(host, { id, at: since });
    while (Date.now() - since < 180000) {
      await new Promise((done) => setTimeout(done, 10000));
      const res = await fetch(location.pathname + "?arrived=" + id, { cache: "no-store" });
      if (res.ok && (await res.json()).arrived) return say("Connected: the route works and the test hit was saved.", "good");
    }
    say("The route works, but the test hit has not shown up after three minutes. Try again in a while; if it stays like this, saving is broken.", "bad");
  };
  const before = Object.hasOwn(kept, host) ? kept[host] : null;
  if (before && Date.now() - before.at < 600000) {
    if (before.text) show(String(before.text), before.cls === "good" ? "good" : "bad");
    else if (/^[0-9a-f]{16}$/.test(before.id)) {
      button.disabled = true;
      wait(before.id, before.at).catch(() => show("The check could not be finished. Try again.", "bad")).finally(() => { button.disabled = false; });
    }
  }
  button.addEventListener("click", async () => {
    button.disabled = true;
    show("Asking the site...");
    try {
      let answer = null;
      try {
        const res = await fetch(button.dataset.check, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
        if (res.ok) answer = await res.json();
      } catch {}
      if (!answer || answer.labyrinth !== true) return say("Not connected: Labyrinth did not answer on this site. Check the route in Cloudflare, or the lines in its web server. If this page has been open for more than five minutes, reload it first.", "bad");
      if (answer.off) return say("The route works, but the Maze is switched off (LABYRINTH_OFF).", "bad");
      if (answer.status !== 404) return say("The route works, but the site answers addresses that do not exist with " + Number(answer.status) + " instead of 404, so nothing will be caught. Give the site a proper \"not found\" page.", "bad");
      if (!answer.saving) return say("The route works, but nothing is saved: no LABYRINTH_AE dataset is bound.", "bad");
      await wait(button.dataset.id, Date.now());
    } catch {
      // Not kept: leaving the page also ends up here, and must not replace
      // what the next page is to carry on with.
      show("The check could not be finished. Reload the page and try again.", "bad");
    } finally {
      button.disabled = false;
    }
  });
}
`;
