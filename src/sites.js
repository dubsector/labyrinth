// The Sites page: which sites send their probes here, what the owner calls
// them, whether each is connected, and how to connect one more. A site needs
// no entry to work: one that has recorded anything is listed by its address.
import { normalizeFlags, LISTS } from "./flags.js";
import { OUTSIDE, hasKey, setSwitch, switchesOf, lookUp } from "./outside.js";
import { allowance, usedToday, LOW } from "./usage.js";
import { LOGO, esc, page, htmlResponse, secure, heading, freshNonce } from "./shell.js";
import { sql, readDoc, readDocForChange, writeDoc, canQuery, withoutIgnored, datasetOf, missesOf, CHECK_IP, KEYS } from "./store.js";
import { table, card, note, numCell, cell, when, fmt, REPORT_CSS } from "./report.js";
import { EXPORT_LIB, TABLE_JS } from "./tables.js";
import { checkFor } from "./check.js";
import { freshKey, hashOf } from "./relay.js";
import { LIMITS, cleanHost, normalizeSites, applySite } from "./sites-list.js";

// When each site last recorded anything, from both datasets.
async function activity(env) {
  if (!canQuery(env)) return { rows: [], error: "the secrets for reading the recorded probes are not set" };
  const mine = withoutIgnored(env);
  const last = "max(toUnixTimestamp(timestamp)) AS last";
  try {
    const [hits, misses] = await Promise.all([
      sql(env, `SELECT blob9 AS site, sum(_sample_interval) AS n, ${last} FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '90' DAY${mine} GROUP BY site ORDER BY n DESC LIMIT 100`),
      env.LABYRINTH_MISS_AE ? sql(env, `SELECT blob8 AS site, ${last} FROM ${missesOf(env)} WHERE timestamp > NOW() - INTERVAL '90' DAY${mine} GROUP BY site ORDER BY last DESC LIMIT 100`) : [],
    ]);
    const by = new Map();
    const at = (r) => {
      const host = cleanHost(r.site);
      if (host && !by.has(host)) by.set(host, { host, hits: 0, hit: 0, seen: 0 });
      return host ? by.get(host) : null;
    };
    for (const r of hits) {
      const s = at(r);
      if (s) Object.assign(s, { hits: s.hits + Number(r.n), hit: Math.max(s.hit, Number(r.last)), seen: Math.max(s.seen, Number(r.last)) });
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

const DONE = { remove: "removed", pause: "paused", resume: "resumed", dropkey: "dropped", minotaur: "wild", calm: "calm", outside: "outside" };
const MESSAGES = {
  paused: "Paused. Within a few minutes nothing from that site is trapped or saved.",
  resumed: "Switched on again. It takes a few minutes.",
  dropped: "The key is deleted. Take the Labyrinth lines out of that site's web server too.",
  wild: "Minotaur mode is on for that site. It takes up to five minutes to start.",
  calm: "Minotaur mode is off for that site. It takes up to five minutes to stop.",
  outside: "Saved. Lookups run every hour, a few addresses at a time. Look up now does not wait for that.",
  looked: "Looked up. The answers are on each bot's page.",
  none: "Nothing is waiting: every address of the last day has been looked up.",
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
    return Response.json({ arrived }, { headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });
  }

  let failure = "";
  let made = null;
  if (ctx.form) {
    try {
      const action = Object.fromEntries(ctx.form);
      // A new key is shown on the page that answers this and nowhere else:
      // only its hash is kept.
      const key = action.do === "key" ? freshKey() : "";
      if (key) action.key = await hashOf(key);
      const outside = action.do === "outside";
      if (action.do === "look" && canQuery(env) && env.LABYRINTH_KV) {
        // The page's own script asks for one batch after another (LOOK_JS).
        if (action.step) {
          const result = await lookUp(env, { without: String(action.without || "").split(",") }).catch(() => ({ error: "The records could not be read just now. Try again in a moment." }));
          const { looked = 0, waiting = 0, left = 0, failed = [], down = [], asking = [], error = "" } = result;
          return Response.json({ looked, waiting, left, failed, down, asking, error }, { headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });
        }
        const { looked, failed, error } = await lookUp(env);
        if (!error && !failed.length) return new Response(null, { status: 303, headers: { location: `${here}?done=${looked ? "looked" : "none"}`, "cache-control": "no-store", "x-robots-tag": "noindex" } });
        throw { said: error || `Not everything was answered: ${failed.join(", ")}. Try again later.` };
      }
      const { doc, error } = outside && env.LABYRINTH_KV ? { error: await setSwitch(env, action.what, action.on === "1") } : env.LABYRINTH_KV ? applySite(await readDocForChange(env, KEYS.sites), action, Date.now()) : { error: "There is nowhere to save this: no LABYRINTH_KV namespace is bound." };
      if (!error) {
        if (!outside) await writeDoc(env, KEYS.sites, doc);
        if (key) made = { host: cleanHost(action.host), key };
        else return new Response(null, { status: 303, headers: { location: `${here}?done=${Object.hasOwn(DONE, action.do) ? DONE[action.do] : "saved"}`, "cache-control": "no-store", "x-robots-tag": "noindex" } });
      }
      failure = error;
    } catch (err) {
      failure = (err && err.said) || "The saved sites could not be read just now, so nothing was changed. Try again in a moment.";
    }
  }

  const limit = canQuery(env) ? allowance(env) : 0;
  const [doc, active, flagsDoc, usage, switches] = await Promise.all([readDoc(env, KEYS.sites), activity(env), readDoc(env, KEYS.flags), limit ? usedToday(env).catch((err) => ({ error: String(err && err.message) })) : null, readDoc(env, KEYS.outside)]);
  const flags = normalizeFlags(flagsDoc).sites;
  const checking = !env.LABYRINTH_FLAG_CHECK_OFF;
  const { sites: added, gone } = normalizeSites(doc);
  const list = added.map((s) => ({ ...s, hits: 0, hit: 0, seen: 0, ...(active.rows.find((a) => a.host === s.host) || {}) }));
  for (const a of active.rows) if (!gone.includes(a.host) && !list.some((s) => s.host === a.host)) list.push({ ...a, name: "" });

  const hidden = (fields) => Object.entries({ token: ctx.token, ...fields }).map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join("");
  const now = Math.floor(Date.now() / 1000);
  const rows = await Promise.all(
    list.map(async (s) => {
      const check = await checkFor(env.LABYRINTH_COOKIE_SECRET, s.host);
      const quiet = now - s.seen;
      const state = !s.seen ? "Nothing yet" : quiet < 7 * 86400 ? "Active" : "Quiet for over a week";
      return [
        { html: `<form method="post" action="${here}" class="line">${hidden({ do: "save", host: s.host })}<input name="name" value="${esc(s.name)}" placeholder="Give it a name" maxlength="${LIMITS.name}" aria-label="Name for ${esc(s.host)}"><button type="submit" class="quiet">Save</button></form>`, sort: s.name },
        cell(s.host),
        checking ? stateCell(state, flags[s.host]) : cell(state),
        s.hit ? { html: when(s.hit), sort: s.hit } : { html: "never", sort: 0 },
        numCell(s.hits),
        {
          html:
            `<form method="post" action="${here}" class="line">${hidden({ do: s.minotaur ? "calm" : "minotaur", host: s.host })}<span class="mino${s.minotaur ? " lit" : ""}" role="img" title="Minotaur mode is ${s.minotaur ? "on" : "off"}" aria-label="Minotaur mode is ${s.minotaur ? "on" : "off"}">${LOGO}</span>` +
            `<button type="submit" class="quiet" aria-label="Turn Minotaur mode ${s.minotaur ? "off" : "on"} for ${esc(s.host)}">Turn ${s.minotaur ? "off" : "on"}</button></form>`,
          sort: s.minotaur ? "On" : "Off",
        },
        {
          html:
            `<div class="line"><button type="button" class="btn" data-check="${esc(`https://${s.host}${check.path}`)}" data-id="${check.id}">Check connection</button>` +
            `<form method="post" action="${here}">${hidden({ do: "remove", host: s.host })}<button type="submit" class="quiet">Remove</button></form>` +
            `</div><p class="result" role="status"></p>`,
          sort: "",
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
    `<div class="grid">` +
    (made ? card(`Connect ${esc(made.host)}`, setup(made, ctx.url.host), "full") : "") +
    card(
      "Your sites",
      `<p>Every site that sends its probes here. A name is only for you: it is shown instead of the address on the other pages.</p>` +
        (active.error ? `<p class="warn">When each site was last active could not be read: ${esc(active.error)}.</p>` : "") +
        (rows.length
          ? table("sites", "sites", [{ name: "Name" }, { name: "Address" }, { name: "State" }, { name: "Last hit", key: "Last hit (UTC)", x: "t", desc: true }, { name: "Hits, 90 days", num: true, sorted: true }, { name: "Minotaur mode" }, { name: "Connection", x: "skip" }], rows) +
            (checking ? note(flagNote(flags, Boolean(env.LABYRINTH_SAFE_BROWSING_KEY))) : "") +
            `<div class="beware"><b>Minotaur mode</b> adds the traps that could get a site flagged as dangerous. Now: fake logins that seem to work, a zip that no password opens, and the intranet of a company that does not exist. Browsers and security companies look for fakes like these, and one that gets noticed can put a warning in front of the whole site. Leave it off for any site you cannot risk.</div>`
          : `<p class="empty">None yet. Add the first one below.</p>`),
      "full"
    ) +
    (usage ? card("Cloudflare allowance today", meter(usage, limit), "full") : "") +
    card("What others know about a bot", outsideCard(switchesOf(switches), hasKey(env), here, hidden), "full") +
    card(
      "Add a site",
      `<form method="post" action="${here}">${hidden({ do: "save" })}<p><label>Address <input name="host" placeholder="example.com" maxlength="200" required></label></p>` +
        `<p><label>Name <input name="name" placeholder="My shop" maxlength="${LIMITS.name}"></label></p><button type="submit">Add</button></form>` +
        note("This only puts it on the list. To connect it, follow the steps next to this.")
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
    (keyed.length ? card("Keys", keyTable(keyed, here, hidden), "full") : "") +
    `</div>`;
  const nonce = freshNonce();
  // The check is the one request these pages send to another host, and only to
  // the sites on this list.
  const [name, policy] = secure(nonce, true);
  const connect = ["'self'", ...list.map((s) => `https://${s.host}`)].join(" ");
  return htmlResponse(page("Labyrinth: sites", body, { css: REPORT_CSS + CSS, script: EXPORT_LIB + TABLE_JS + CHECK_JS + LOOK_JS, nonce }), failure ? 400 : 200, [[name, policy.replace("connect-src 'self'", `connect-src ${connect}`)]]);
}

// Runs in the browser. One request can only look up a few addresses, so one
// press sends as many as it takes, and says how far it is. A service that does
// not answer twice in a row is left out of the rest, and named at the end. What
// is shown is numbers, and sentences made by the dashboard itself.
export const LOOK_JS = String.raw`
for (const form of document.querySelectorAll("form[data-look]")) {
  const button = form.querySelector("button");
  const out = form.querySelector(".result");
  const say = (text, cls) => { out.textContent = text; out.className = "result " + (cls || ""); };
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    say("Looking for addresses that are waiting...");
    const strikes = {};
    const without = [];
    let why = [];
    let total = 0;
    let left = 0;
    let stuck = 0;
    let stopped = "";
    try {
      for (let batch = 0; batch < 60; batch++) {
        const fields = new URLSearchParams(new FormData(form));
        fields.set("step", "1");
        fields.set("without", without.join(","));
        const res = await fetch(form.getAttribute("action"), { method: "POST", body: fields, cache: "no-store" });
        if (!res.ok) { stopped = "The dashboard did not answer. Reload the page and press again to go on."; break; }
        const got = await res.json();
        if (got.error) { stopped = got.error; break; }
        total = Math.max(total, got.waiting);
        stuck = got.left < got.waiting ? 0 : stuck + 1;
        left = got.left;
        if (!left) { if (!without.length) why = []; break; }
        if (got.failed.length) why = [...new Set([...why, ...got.failed])];
        for (const what of got.asking) strikes[what] = got.down.includes(what) ? (strikes[what] || 0) + 1 : 0;
        for (const what of got.asking) if (strikes[what] > 1) without.push(what);
        if (!got.looked || stuck > 2 || got.asking.every((what) => without.includes(what))) break;
        say("Looked up " + (total - left) + " of " + total + "...");
      }
    } catch {
      stopped = "The connection was lost. Press again to go on.";
    }
    const so = total ? "Looked up " + (total - left) + " of " + total + ". " : "";
    if (stopped) say(so + stopped, "bad");
    else if (why.length) say(so + "Some answers are missing: " + why.join(", ") + ". Try again later.", "bad");
    else if (left) say(so + "Press again for the rest.", "bad");
    else say(total ? "Done: " + (total === 1 ? "1 address" : "all " + total) + " looked up. The answers are on each bot's page." : "Nothing is waiting: every address of the last day has been looked up.", "good");
    button.disabled = false;
  });
}
`;

// The switches for asking other services about a bot (outside.js).
function outsideCard(on, keyed, here, hidden) {
  const row = (what, about, ready = true) =>
    `<div class="ask"><p><b>${OUTSIDE[what].name}</b> ${about}</p>` +
    (ready || on[what]
      ? `<form method="post" action="${here}">${hidden({ do: "outside", what, on: on[what] ? "0" : "1" })}<span class="${on[what] ? "is-on" : "quieter"}">${on[what] ? "On" : "Off"}</span><button type="submit"${on[what] ? ` class="quiet"` : ""}>${on[what] ? "Turn off" : "Turn on"}</button></form>`
      : `<span class="quieter">Needs a key</span>`) +
    `</div>`;
  const any = on.shodan || (on.abuse && keyed);
  return (
    `<p>Labyrinth can ask these about the addresses that hit a trap, and show the answers on each bot's page.</p>` +
    row("shodan", "says which ports are open on the machine. No key needed, and free for non-commercial use.") +
    row("abuse", `says how often others have reported the address. ${keyed ? "Your key is in place." : "Needs your own free key in the secret <code>ABUSEIPDB_API_KEY</code>."}`, keyed) +
    (any ? `<form method="post" action="${here}" class="ask" data-look><p>New addresses are looked up every hour, a few at a time. This does all of those still waiting.<span class="result" role="status"></span></p>${hidden({ do: "look" })}<button type="submit">Look up now</button></form>` : "") +
    note("When one is on, a bot's address is sent to that service. Your own addresses never are. Answers are kept for a few days, only here: they are in no export and no archive.")
  );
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
  `.ask{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.5rem 1.5rem;border-top:1px solid var(--line);padding:.6rem 0}.ask p{margin:0;flex:1 1 24rem}.ask form{display:flex;align-items:center;gap:1rem;margin:0}.is-on{color:var(--green);font-weight:700}` +
  `.allow{display:block;width:100%;height:14px;margin:.25rem 0 .75rem;appearance:none;border:1px solid var(--line);border-radius:4px;background:var(--bg);overflow:hidden}.allow::-webkit-meter-bar{background:var(--bg);border:0;border-radius:0;height:100%}.allow::-webkit-meter-optimum-value{background:var(--link)}.allow::-moz-meter-bar{background:var(--link)}.allow::-webkit-meter-suboptimum-value{background:var(--warn)}.allow::-webkit-meter-even-less-good-value{background:var(--warn)}.allow:-moz-meter-sub-optimum::-moz-meter-bar{background:var(--warn)}.allow:-moz-meter-sub-sub-optimum::-moz-meter-bar{background:var(--warn)}` +
  `.ask .result:not(:empty){display:block}.flagged{color:var(--bad)}.quieter{color:var(--dim);font-size:14px}` +
  `pre{margin:.5rem 0;padding:.75rem .9rem;background:var(--bg);border:1px solid var(--line);border-radius:4px;overflow:auto;font-size:14px;line-height:1.45}` +
  `.line{display:flex;flex-wrap:nowrap;align-items:center;gap:.5rem}.line input{min-width:11rem}td form,td .line{margin:0}ol{margin:0;padding-left:1.3rem}li{margin:.4rem 0}` +
  `.result{margin:.4rem 0 0;max-width:26rem;white-space:normal}.result:empty{display:none}.result.good{color:var(--link)}.result.bad{color:var(--warn)}.warn{color:var(--warn)}` +
  `.beware{margin:.9rem 0 0;padding:.6rem .9rem;border:1px solid var(--warn);border-left-width:3px;border-radius:4px}.mino{display:inline-flex}.mino .logo{width:2.1rem;height:2.1rem;fill:var(--edge)}.mino.lit .logo{fill:var(--green);filter:drop-shadow(0 0 5px var(--green))}` +
  `.flash{border:1px solid var(--mark);border-left-width:3px;border-radius:4px;background:var(--panel);padding:.6rem .9rem;margin:0 0 1.25rem}.flash.bad{border-color:var(--bad)}` +
  `form p{margin:.5rem 0}form button:not(.quiet){background:var(--mark);border-color:var(--mark);color:var(--bg);font-weight:600}td{vertical-align:middle}`;

// Runs in the browser. What a site answers only ever chooses between the
// sentences below; none of it is put on the page.
export const CHECK_JS = String.raw`
for (const time of document.querySelectorAll("time[data-t]")) {
  time.title = time.textContent + " UTC";
  time.textContent = new Date(Number(time.dataset.t) * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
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
