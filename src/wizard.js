// The wizard for Daedalus mode: six steps from an empty domain to a made-up
// company on it (daedalus.js serves it, company-kit.js makes it). It can be left at any
// step and taken up again. It changes nothing at Cloudflare: it shows what to
// add there, and looks whether it is in place.
import { heading, htmlResponse, page, secure, freshNonce, esc, TIME_JS, SWITCH_CSS, MARK_CSS, quill } from "./shell.js";
import { card, note, when, REPORT_CSS } from "./report.js";
import { SETTINGS_CSS, out, titled } from "./settings.js";
import { readDoc, readDocForChange, writeDoc, onDashboardHost, KEYS } from "./store.js";
import { applySite, cleanHost, normalizeSites, oneSite, LIMITS } from "./sites-list.js";
import { ASKED, SWITCHED, isOffIn, companyHosts, usableSeed } from "./world.js";
import { cleanContact, companyKey, readCompany, researchNote, keptNote } from "./daedalus.js";
import { KINDS, NAME_MAX, nameFault, makeStory, makePages, givenOf, allFaults, textFault, TEXTS, lookOf, thingsOf, toldOf } from "./company-kit.js";
import { doorSecret } from "./accounts.js";
import { doorFor, goodReceipt } from "./check.js";

export const WIZARD_LIMITS = { companies: 10 };
const count = (value) => Math.max(0, Math.floor(Number(value) || 0));
// A whole domain, not a part of one: two names, or three under an ending such as co.uk.
const wholeDomain = (host) => /^[a-z0-9-]+\.(?:[a-z]{2,}|xn--[a-z0-9-]+|(?:co|com|net|org|ac|or|ne)\.[a-z]{2})$/.test(host);
const kindOf = (id) => KINDS.find((k) => k.id === id);

// ---- what is kept while it is being made --------------------------------------------

const plainText = (value, most) => String(value || "").replace(/[^\x20-\x7e]/g, "").slice(0, most);
export function normalizeDrafts(doc) {
  const out = { v: 1, companies: {} };
  if (!doc || typeof doc !== "object" || doc.v !== 1 || !doc.companies || typeof doc.companies !== "object") return out;
  for (const [host, d] of Object.entries(doc.companies).slice(0, WIZARD_LIMITS.companies)) {
    if (oneSite(cleanHost(host)) !== host || !d || typeof d !== "object") continue;
    const c = d.checks && typeof d.checks === "object" ? d.checks : null;
    const draw = d.draw && typeof d.draw === "object" ? d.draw : {};
    const name = plainText(d.name, NAME_MAX);
    const kept = d.kept && typeof d.kept === "object" ? { people: count(d.kept.people), things: count(d.kept.things) } : null;
    out.companies[host] = {
      host,
      checks: c ? { at: count(c.at), list: plainText(c.list, 200), live: plainText(c.live, 200), dns: plainText(c.dns, 200) } : null,
      empty: d.empty === true,
      name,
      kind: kindOf(d.kind) ? d.kind : KINDS[0].id,
      named: d.named === true && !nameFault(name),
      // One from before there were two sizes has no day it was made, and stays small.
      made: count(d.made),
      site: d.site === "small" || !count(d.made) ? "small" : "full",
      off: SWITCHED.filter((id) => Array.isArray(d.off) && d.off.includes(id)),
      on: ASKED.filter((id) => Array.isArray(d.on) && d.on.includes(id)),
      // Turned on before their address was there.
      want: NAMED.map(([id]) => id).filter((id) => Array.isArray(d.want) && d.want.includes(id)),
      texts: textsOf(d.texts),
      ...(givenOf(d.given) && { given: givenOf(d.given) }),
      draw: { people: count(draw.people), products: count(draw.products), look: count(draw.look) },
      kept,
      contact: cleanContact(d.contact),
      mail: d.mail === "none" ? "none" : "forward",
      records: (Array.isArray(d.records) ? d.records : []).filter((id) => RECORD_IDS.includes(id)),
      recordsAt: count(d.recordsAt),
    };
  }
  return out;
}
const cleanText = (value, most) => plainText(String(value || "").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " "), most).trim();
function textsOf(said) {
  const own = said && typeof said === "object" ? said : {};
  return Object.fromEntries(TEXTS.map(({ id, max }) => [id, cleanText(own[id], max + 1)]).filter(([id, text]) => text && !textFault(id, text)));
}
const RECORD_IDS = ["apex", "www", "mx", "spf", "dmarc", "route"];
const inPlace = (d) => RECORD_IDS.every((id) => d.records.includes(id));

// Which steps are done, in order. One that is not holds up all that follow.
export function stepsOf(d, live) {
  if (live) return [true, true, true, true, true, true];
  const done = [Boolean(d && d.empty), Boolean(d && d.named), Boolean(d && d.kept), Boolean(d && d.contact), Boolean(d && inPlace(d)), false];
  for (let i = 1; i < done.length; i++) done[i] = done[i] && done[i - 1];
  return done;
}

// ---- looking at the domain ----------------------------------------------------------

async function ask(name, type) {
  const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`DNS ${res.status}`);
  const body = await res.json();
  if (body.Status !== 0 && body.Status !== 3) throw new Error(`DNS status ${count(body.Status)}`);
  const wanted = { A: 1, AAAA: 28, MX: 15, TXT: 16 }[type];
  return (Array.isArray(body.Answer) ? body.Answer : []).filter((a) => a && a.type === wanted).map((a) => String(a.data).replace(/^"|"$/g, "").replace(/" "/g, "").trim().toLowerCase());
}
const forwards = (mx) => mx.length > 0 && mx.every((one) => /^\d+ [a-z0-9-]+\.mx\.cloudflare\.net\.?$/.test(one));
const NO_DNS = "The records could not be looked up just now. Check again in a moment.";

async function dnsFault(host) {
  try {
    const [four, six, wwwFour, wwwSix, mx] = await Promise.all([ask(host, "A"), ask(host, "AAAA"), ask(`www.${host}`, "A"), ask(`www.${host}`, "AAAA"), ask(host, "MX")]);
    if (mx.length && !forwards(mx)) return "It has mail servers. Pick a domain without mail of its own.";
    if (four.length || six.length) return "It leads somewhere already. If that is the registrar's own page, delete those records first.";
    if (wwwFour.length || wwwSix.length) return "Its www address leads somewhere already. Delete that record first.";
    return "";
  } catch {
    return NO_DNS;
  }
}
// Whether anybody answers there with a page. Only the status is looked at.
async function liveFault(host) {
  const answers = await Promise.all(
    [`https://${host}/`, `http://${host}/`, `https://www.${host}/`, `https://${host}/index.html`].map((url) =>
      fetch(url, { redirect: "manual", signal: AbortSignal.timeout(5000) }).then(
        (res) => {
          if (res.body) res.body.cancel().catch(() => {});
          return res.status === 404 || res.status >= 500;
        },
        () => true
      )
    )
  );
  return answers.every(Boolean) ? "" : "A page answers there. Daedalus mode would take its place, so pick an empty domain.";
}
function listFault(sites, host) {
  const site = normalizeSites(sites).sites.find((s) => oneSite(s.host) === host);
  return site && !site.daedalus ? "It is one of your sites. Daedalus mode is only for an empty domain." : "";
}
export async function lookAt(env, host, sites, now = Date.now()) {
  const list = listFault(sites, host);
  const [live, dns] = await Promise.all([liveFault(host), dnsFault(host)]);
  return { at: Math.floor(now / 1000), list, live, dns };
}
const passed = (checks) => Boolean(checks) && !checks.list && !checks.live && !checks.dns;

// What has to be in place at Cloudflare, and how to tell that it is.
export function recordsOf(host, mail) {
  const some = (list) => list.length > 0;
  const text = (test) => (list) => list.some(test);
  const forward = mail !== "none";
  return [
    { id: "apex", show: `AAAA ${host} 100:: Proxied`, name: host, types: ["A", "AAAA"], good: some },
    { id: "www", show: `AAAA www.${host} 100:: Proxied`, name: `www.${host}`, types: ["A", "AAAA"], good: some },
    forward
      ? { id: "mx", show: `MX ${host} from Email Routing`, name: host, types: ["MX"], good: forwards }
      : { id: "mx", show: `MX ${host} 0 .`, name: host, types: ["MX"], good: (list) => list.length === 1 && list[0] === "0 ." },
    forward
      ? { id: "spf", show: `TXT ${host} from Email Routing`, name: host, types: ["TXT"], good: text((t) => t.startsWith("v=spf1 ") && t.includes("include:_spf.mx.cloudflare.net")) }
      : { id: "spf", show: `TXT ${host} v=spf1 -all`, name: host, types: ["TXT"], good: text((t) => t === "v=spf1 -all") },
    { id: "dmarc", show: `TXT _dmarc.${host} v=DMARC1; p=reject;`, name: `_dmarc.${host}`, types: ["TXT"], good: text((t) => t.startsWith("v=dmarc1") && /;\s*p=reject\b/.test(t)) },
  ];
}
async function lookForRecords(host, mail) {
  const found = await Promise.all(
    recordsOf(host, mail).map(async (r) => {
      try {
        const list = (await Promise.all(r.types.map((type) => ask(r.name, type)))).flat();
        // Not behind Cloudflare: the record says where it leads, which is nowhere.
        if (list.includes("100::")) return "";
        return r.good(list) ? r.id : "";
      } catch {
        return "";
      }
    })
  );
  return found.filter(Boolean);
}

// ---- the steps ----------------------------------------------------------------------

const SAVED = "The saved companies could not be read just now, so nothing was changed. Try again in a moment.";
const CHANGES = ["size", "part", "address", "texts", "stock"];
function savedAs(host, story, contact) {
  const { pages, missing, robots } = makePages(story);
  return { v: 1, host, story: toldOf(story), contact, pages, missing, robots };
}
const refuse = (message) => ({ failure: message });

// One press of a button. Returns { host, done? } to go on to, or { failure }.
export async function press(env, form, { now = Date.now(), dashboard = "", chose = "" } = {}) {
  // A choice of two sends its own value, so what it is for is in the address.
  const act = String(form.get("do") || chose || "");
  const asked = cleanHost(form.get("host"));
  const host = oneSite(asked);
  if (!host || !companyHosts(host).has(host)) return refuse("That does not look like a domain. It should be like example.com.");
  if (act !== "remove" && !wholeDomain(host)) return refuse("Use a whole domain, such as example.org, and not a part of one.");
  if (host === oneSite(dashboard) || onDashboardHost({ LABYRINTH_DASHBOARD_HOST: env.LABYRINTH_DASHBOARD_HOST || dashboard }, host)) return refuse("The dashboard lives there. Pick another domain.");
  const doc = normalizeDrafts(await readDocForChange(env, KEYS.companies));
  const sites = await readDocForChange(env, KEYS.sites);
  const live = normalizeSites(sites).sites.find((s) => s.host === host && s.daedalus);
  const save = async (fields) => {
    doc.companies[host] = { ...(doc.companies[host] || {}), host, ...fields };
    await writeDoc(env, KEYS.companies, doc);
    return { host };
  };
  let d = doc.companies[host];

  // For one that exists: on, off, or gone.
  if (act === "on" || act === "off") {
    if (!live) return refuse("There is no company on that domain.");
    const list = normalizeSites(sites);
    const site = list.sites.find((s) => s.host === host);
    if (act === "on") site.minotaur = true;
    else delete site.minotaur;
    await writeDoc(env, KEYS.sites, list);
    return { host, done: act };
  }
  if (act === "remove") {
    if (live && cleanHost(form.get("again")) !== host) return refuse(`To remove it, type ${host} in the box.`);
    if (live) {
      const list = normalizeSites(sites);
      list.sites = list.sites.filter((s) => s.host !== host);
      list.gone = [host, ...list.gone];
      await writeDoc(env, KEYS.sites, list);
    }
    delete doc.companies[host];
    await writeDoc(env, KEYS.companies, doc);
    await env.LABYRINTH_KV.delete(companyKey(host));
    return { host: "", done: "removed" };
  }
  if (live && !CHANGES.includes(act)) return refuse("There is a company on that domain already.");
  if (!usableSeed(env.LABYRINTH_SEED)) return refuse("The secret LABYRINTH_SEED has to be set first.");

  // The size of the site, its parts and its texts can be changed at any time after
  // step 2. Once a company is kept, its pages are made again and saved.
  if (CHANGES.includes(act)) {
    if (!d || !(live ? d.named && d.kept : stepsOf(d, false)[1])) return refuse(live ? "This company was not made here, so it cannot be changed here." : "Finish step 2 first.");
    const to = { ...d };
    if (act === "size") {
      if (!["small", "full"].includes(form.get("what"))) return refuse("There are two sizes, small and full.");
      Object.assign(to, { site: form.get("what"), made: d.made || Math.floor(now / 1000) });
    } else if (act === "part") {
      const what = String(form.get("what"));
      if (!SWITCHED.includes(what)) return refuse("There is no such feature.");
      if (NAMED.some(([id]) => id === what) && !namesAt(live).has(what)) {
        if (retiredAt(live).has(what)) return refuse(`The address ${what}.${host} was retired, and is not used again.`);
        to.want = d.want.includes(what) ? d.want.filter((id) => id !== what) : [...d.want, what];
        to.off = d.off.filter((id) => id !== what);
      } else {
        const start = isOffIn(d, what);
        to.off = start ? d.off.filter((id) => id !== what) : ASKED.includes(what) ? d.off : [...d.off, what];
        if (ASKED.includes(what)) to.on = start ? [...d.on.filter((id) => id !== what), what] : d.on.filter((id) => id !== what);
      }
    } else if (act === "address") {
      // The page has asked the address itself before it sends this.
      const what = String(form.get("what"));
      if (!live || !d.want.includes(what)) return refuse("That feature is not waiting for an address.");
      const { doc: list, error } = applySite(sites, { do: "named", host, name: what }, now);
      if (error) return refuse(error);
      await writeDoc(env, KEYS.sites, list);
      return { ...(await save({ want: d.want.filter((id) => id !== what) })), done: "changed", at: "features" };
    } else if (act === "stock") to.texts = {};
    else {
      const { words } = makePages(makeStory(env.LABYRINTH_SEED, host, { ...d, texts: {} }));
      to.texts = { ...d.texts };
      for (const { id, max } of TEXTS) {
        if (!Object.hasOwn(words, id) || !form.has(`t-${id}`)) continue;
        const text = cleanText(form.get(`t-${id}`), max + 1);
        const fault = textFault(id, text);
        if (fault) return refuse(fault);
        // One that says what was there anyway is no text of the owner's.
        if (text && text !== words[id]) to.texts[id] = text;
        else delete to.texts[id];
      }
    }
    const story = makeStory(env.LABYRINTH_SEED, host, to);
    const [fault] = allFaults(story);
    if (fault) return refuse(`Its pages would have a fault: ${fault}.`);
    if (d.kept) {
      const saved = await readDocForChange(env, companyKey(host));
      if (!saved) return refuse("The company's pages are not there. Start over.");
      await writeDoc(env, companyKey(host), savedAs(host, story, saved.contact));
    }
    return { ...(await save({ made: to.made, site: to.site, off: to.off, on: to.on, want: to.want, texts: to.texts })), ...(live ? { done: "changed" } : {}), ...(act === "part" ? { at: "features" } : {}) };
  }

  if (act === "start" || act === "look" || (act === "domain" && !d)) {
    // Domains that were only looked at are not kept.
    for (const other of Object.values(doc.companies)) if (other.host !== host && !other.empty) delete doc.companies[other.host];
    d = doc.companies[host];
    if (!d && Object.keys(doc.companies).length >= WIZARD_LIMITS.companies) return refuse(`There are already ${WIZARD_LIMITS.companies} companies. Remove one first.`);
    const name = plainText(form.get("name"), NAME_MAX).trim();
    return save({ checks: await lookAt(env, host, sites, now), empty: false, ...(name && !(d && d.named) ? { name } : {}) });
  }
  if (!d) return refuse("Start with the domain.");
  const done = stepsOf(d, false);

  if (act === "domain") {
    const checks = d.checks && now / 1000 - d.checks.at < 600 ? d.checks : await lookAt(env, host, sites, now);
    const sure = form.get("sure") === "1";
    await save({ checks, empty: passed(checks) && sure });
    return passed(checks) && !sure ? refuse("Tick the box if the domain has no site and no mail of its own.") : { host };
  }
  if (!done[0]) return refuse("Finish step 1 first.");

  if (act === "kind" || act === "name" || act === "named") {
    if (done[2]) return refuse("The company is made already. Start over to give it another name.");
    const name = plainText(form.get("name"), NAME_MAX + 1).trim();
    const kind = kindOf(form.get("kind")) ? form.get("kind") : d.kind;
    const fault = name ? nameFault(name) : "Type a name first.";
    if (act === "kind" && !name) return save({ kind });
    if (fault) return refuse(fault);
    const changed = name !== d.name;
    await save({ name, kind, ...(d.made ? {} : { made: Math.floor(now / 1000), site: "full" }), named: act === "named" && !changed && form.get("searched") === "1" });
    if (act === "named" && changed) return refuse("That is another name than the one checked. Search this one too, then go on.");
    return act === "named" && form.get("searched") !== "1" ? refuse("Search the name first, then tick the box.") : { host };
  }
  if (!done[1]) return refuse("Finish step 2 first.");

  if (act === "draw") {
    const what = String(form.get("what"));
    if (done[2]) return refuse("This one is kept already.");
    if (!Object.hasOwn(d.draw, what) || (d.given && (what !== "look" || d.given.look))) return refuse("There is nothing like that to change.");
    return save({ draw: { ...d.draw, [what]: d.draw[what] + 1 } });
  }
  if (act === "keep") {
    const story = makeStory(env.LABYRINTH_SEED, host, d);
    const faults = allFaults(story);
    if (faults.length) return refuse(`Its pages have a fault: ${faults[0]}. Try another look or other products.`);
    await writeDoc(env, companyKey(host), savedAs(host, story, d.contact));
    return save({ kept: { people: story.people.length, things: story.products.length } });
  }
  if (!done[2]) return refuse("Finish step 3 first.");

  if (act === "mail" || act === "contact") {
    const mail = ["none", "forward"].includes(form.get("mail")) ? form.get("mail") : d.mail;
    const typed = String(form.get("contact") || "").trim();
    const contact = cleanContact(typed);
    if (act === "mail" && !typed) return save({ mail, records: [] });
    if (!contact) return refuse("That does not look like an e-mail address.");
    const at = contact.split("@")[1];
    if (mail === "none" && (at === host || at.endsWith(`.${host}`))) return refuse(`With no mail on ${host}, nothing sent to that address would arrive. Turn mail forwarding on, or use an address on another domain.`);
    if (act === "mail") return save({ mail, records: [], contact: "" });
    const page = await readDocForChange(env, companyKey(host));
    if (!page) return refuse("The company's pages are not there. Start over.");
    await writeDoc(env, companyKey(host), { ...page, contact });
    return save({ mail, contact, records: [] });
  }
  if (!done[3]) return refuse("Finish step 4 first.");

  if (act === "records") {
    const [found, one, two] = await Promise.all([
      lookForRecords(host, d.mail),
      goodReceipt(doorSecret(env, host), host, form.get("apex"), now),
      goodReceipt(doorSecret(env, host), `www.${host}`, form.get("www"), now),
    ]);
    // An answer that came through the domain proves its record as well.
    const records = new Set([...found, ...(one ? ["apex"] : []), ...(two ? ["www"] : []), ...(one && two ? ["route"] : [])]);
    return save({ records: [...records], recordsAt: Math.floor(now / 1000) });
  }
  if (act === "live") {
    if (!done[4]) return refuse("Finish step 5 first.");
    const list = normalizeSites(sites);
    if (listFault(sites, host)) return refuse(listFault(sites, host));
    if (list.sites.length >= LIMITS.sites) return refuse(`There are already ${LIMITS.sites} sites. Remove one first.`);
    if (!readCompany(await readDocForChange(env, companyKey(host)), host)) return refuse("The company's pages cannot be used. Start over.");
    const answers = await liveFault(host);
    if (answers) return refuse(answers);
    list.sites.push({ host, name: d.name, at: now, minotaur: true, api: true, daedalus: now });
    list.gone = list.gone.filter((h) => h !== host);
    await writeDoc(env, KEYS.sites, list);
    return { host, done: "live" };
  }
  return refuse("Unknown action.");
}

// ---- the page -----------------------------------------------------------------------

const DONE = {
  live: "It is on. It takes up to five minutes until the whole network knows.",
  changed: "Saved. It takes up to five minutes until the whole network shows it.",
  on: "Switched on. It takes up to five minutes.",
  off: "Switched off. Within five minutes the domain answers nothing but \"not found\".",
  removed: "Removed. Delete the domain's route and records at Cloudflare too.",
};
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const few = (list, total) => `${list.map(esc).join(", ")}${total > list.length ? ` and ${total - list.length} more` : ""}`;

export async function wizard(request, env, ctx) {
  const here = ctx.pages.daedalus;
  const query = ctx.url.searchParams;
  let failure = "";
  let host = oneSite(cleanHost(query.get("host")));
  if (ctx.form) {
    host = oneSite(cleanHost(ctx.form.get("host")));
    try {
      const said = env.LABYRINTH_KV ? await press(env, ctx.form, { dashboard: ctx.url.hostname, chose: query.get("do") || "" }) : refuse("There is nowhere to save this: no LABYRINTH_KV namespace is bound.");
      if (!said.failure) {
        const to = said.host ? `${here}?host=${encodeURIComponent(said.host)}${said.done ? `&done=${said.done}` : ""}${said.at ? `#${said.at}` : ""}` : `${ctx.pages.sites}?done=companyremoved`;
        return new Response(null, { status: 303, headers: { location: to, "cache-control": "no-store", "x-robots-tag": "noindex" } });
      }
      failure = said.failure;
    } catch (err) {
      console.log("labyrinth", "the wizard could not go on:", String(err && err.message));
      failure = SAVED;
    }
  }
  const [draftsDoc, sitesDoc] = await Promise.all([readDoc(env, KEYS.companies), readDoc(env, KEYS.sites)]);
  const d = normalizeDrafts(draftsDoc).companies[host] || null;
  const site = normalizeSites(sitesDoc).sites.find((s) => s.host === host && s.daedalus) || null;
  if (query.has("page") && d) return preview(env, d, String(query.get("page")), here);

  // What was typed is still there after it was refused.
  const typed = (name) => (ctx.form && failure ? plainText(ctx.form.get(name), 120) : "");
  const nonce = freshNonce();
  const doors = d && !site && stepsOf(d, false)[3] && !inPlace(d) ? await Promise.all([host, `www.${host}`].map(async (name) => [name, `https://${name}${await doorFor(doorSecret(env, host), name)}`])) : [];
  const body =
    heading(ctx.session, ctx.base, "sites") +
    (failure ? `<p class="flash bad">${esc(failure)}</p>` : Object.hasOwn(DONE, query.get("done") || "") ? `<p class="flash">${esc(DONE[query.get("done")])}</p>` : "") +
    draw(env, { host: host || typed("host"), d, site, doors, typed, open: ctx.form ? (failure && ctx.form.get("do") === "texts" ? "texts" : "") : query.get("open") || "", form: failure ? ctx.form : null }, { here, token: ctx.token, pages: ctx.pages });
  const [name, policy] = secure(nonce, true);
  const waiting = d && site ? d.want.filter((id) => !namesAt(site).has(id) && !retiredAt(site).has(id)) : [];
  const connect = ["'self'", ...doors.map(([one]) => `https://${one}`), ...waiting.map((id) => `https://${id}.${host}`)].join(" ");
  return htmlResponse(page("Labyrinth: Daedalus mode", body, { app: ctx.base, css: REPORT_CSS + SETTINGS_CSS + CSS, script: TIME_JS + DOOR_JS + ADDRESS_JS, nonce }), failure ? 400 : 200, [[name, policy.replace("connect-src 'self'", `connect-src ${connect}`)]]);
}

// One of its pages, as it will look. Its links lead to the others here.
async function preview(env, d, path, here) {
  const kept = d.kept ? await readDoc(env, companyKey(d.host)) : null;
  const usable = usableSeed(env.LABYRINTH_SEED) && d.named;
  const made = kept && kept.pages ? kept : usable ? makePages(makeStory(env.LABYRINTH_SEED, d.host, d)) : null;
  if (!made) return new Response("There is nothing to look at yet.\n", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
  const html = Object.hasOwn(made.pages, path) ? made.pages[path] : made.missing;
  const shown = html.replace(/href="(\/[^"]*)"/g, (_, to) => `href="${esc(`${here}?host=${encodeURIComponent(d.host)}&page=${encodeURIComponent(to)}`)}"`);
  return htmlResponse(shown, 200, [["content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"]]);
}

// What a company has, in the words of the page, one switch for each (features.js).
const FEATURES = [
  ["website", "Website", "The pages about the company"],
  ["portal", "Customer portal", "Orders, invoices and a key behind a sign-in"],
  ["api", "API", "Answers programs that ask for orders and invoices"],
  ["signin", "Staff sign-in", "For employees, with mail and files behind it"],
  ["files", "Files", "Forgotten files with planted keys"],
  ["code", "Code", "A copy of the company's code"],
  ["registry", "Image registry", "The releases as container images"],
  ["settings", "Settings page", "The application's own state and settings"],
  ["folders", "Folder index", "A forgotten file that names folders"],
  ["line", "Waiting line", "An export of all invoices that never gets ready"],
  ["circle", "Circle of keys", "Doors that each send a key on to the next one"],
  ["renew", "Key that runs out", "The API's long lists: a key is good for minutes, and renewing it is slow"],
  ["import", "Import box", "Takes the address of a file with orders, and never opens it"],
  ["assist", "Support assistant", "A chat in the customer portal that can be talked into showing its instructions"],
  ["map", "Source map", "What the portal's script was made from, with a key in it"],
  ["ask", "Approval by a colleague", "Questions about the company before an export, which an AI agent goes and looks up"],
  ["vite", "Development server", "On most of the company's subdomains, with a hole that bots look for since November 2026. This one can get the domain listed as open to attack"],
  ["shell", "Command line", "On the old server, as if an intruder had left it. This one can get the domain listed as hacked"],
  ["onward", "Redirects", "Two or three names that bots try on every site send them on to another feature"],
  ["blog", "Old blog", "A WordPress some years behind, with a sign-in page where no password ever works. This one can get the domain listed as open to attack"],
  ["breakin", "Fake break-in", "Needs the old blog. After 8 to 25 wrong passwords the next one seems to work, and opens a fake administration where nothing does anything. This one can get the domain listed as hacked, and your Cloudflare account reported"],
  ["clues", "Code in words", "At both sign-ins, whoever shows a planted password is asked for a code that is only described in a text. Shows whether an AI is there"],
  ["cloud", "Cloud keys", "A forgotten key file, and a storage that it opens. Needs the address of the backups"],
];
// Those that need an address of their own, which the owner adds on the Sites page.
const NAMED = [
  ["mail", "Mail", "A company mail sign-in"],
  ["docs", "Docs", "The developer notes"],
  ["staging", "Staging", "A copy of the pages"],
  ["backup", "Backups", "The fake backups"],
  ["ci", "Builds", "The fake build server"],
  ["status", "Status page", "Says that everything works"],
  ["old", "Old server", "What a forgotten server left readable"],
];
// The names a site answers on, and those the owner has taken back for good.
const namesAt = (site) => new Set(((site && site.names) || []).filter((n) => !n.gone).map((n) => n.name));
const retiredAt = (site) => new Set(((site && site.names) || []).filter((n) => n.gone).map((n) => n.name));
const TITLES = ["Pick the domain", "Name the company", "Look at the company", "Add a security contact", "Add the DNS records and the route", "Switch it on"];
const TIMES = ["about 1 minute", "about 2 minutes", "about 2 minutes", "about 1 minute", "about 5 minutes", "a moment"];

export function draw(env, { host, d, site, doors = [], typed = () => "", open = "", form: sent = null }, { here, token, pages }) {
  const done = stepsOf(d, site);
  const at = done.indexOf(false);
  const did = at < 0 ? done.length : at;
  const seeded = usableSeed(env.LABYRINTH_SEED);
  const hidden = (fields) => Object.entries({ token, ...(host ? { host } : {}), ...fields }).map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join("");
  const form = (inner, fields = {}, more = "") => `<form method="post" action="${here}"${more}>${hidden(fields)}${inner}</form>`;
  const button = (what, label, go = false, more = "") => `<button name="do" value="${what}"${go ? ' class="go"' : ""}${more}>${label}</button>`;
  // Two or more buttons, of which one is pressed. What Enter does comes first.
  const pick = (what, name, choices, now, label) => `<div class="seg pick" role="group" aria-label="${label}">${choices.map(([value, text]) => `<button name="${name}" value="${value}" formaction="${here}?do=${what}" aria-pressed="${value === now}">${text}</button>`).join("")}</div>`;
  const fact = (name, good, text) => `<div><dt>${name}</dt><dd>${good ? `<b class="good">${good}</b> ` : ""}${text}</dd></div>`;
  const story = d && d.named && seeded && (at === 2 || (site && d.kept)) ? makeStory(env.LABYRINTH_SEED, d.host, d) : null;
  const made = story && makePages(story);
  const opened = (what) => esc(`${here}?host=${encodeURIComponent(d.host)}&open=${what}`);
  // The texts, which open below the buttons.
  const more = !story
    ? ""
    : open === "texts"
      ? form(
            `${TEXTS.filter(({ id }) => Object.hasOwn(made.words, id)).map(({ id, label, max }) => {
              const text = esc(sent && sent.has(`t-${id}`) ? cleanText(sent.get(`t-${id}`), max + 1) : made.words[id]);
              return `<p><label>${label} ${max < 100 ? `<input class="wide" name="t-${id}" value="${text}" maxlength="${max}">` : `<textarea name="t-${id}" rows="3" maxlength="${max}">${text}</textarea>`}</label></p>`;
            }).join("")}<p>Leave one empty to get the made-up text back. No real company, no address, no phone number and no price.</p><div class="acts">${button("texts", "Save the texts", true)}${button("stock", "Made-up texts again")}</div>`
        )
      : "";
  const size = story && (story.site === "full" ? ["small", "Small site"] : ["full", "Full site"]);
  const changes = story ? `${form(button("size", size[1]), { what: size[0] })}<a class="btn" href="${opened("texts")}">Change texts</a>` : "";

  const added = namesAt(site);
  const lamp = (name, on, almost = false) => `<span class="switch${on ? " lit" : almost ? " wait" : ""}" role="img" aria-label="${name}: ${on ? "on" : almost ? "almost on" : "off"}">${on ? "On" : almost ? "Soon" : "Off"}</span>`;
  const turn = (id, name, about, on = !isOffIn(d, id), almost = false) => {
    const stop = on || almost;
    return `<div><dt>${name}</dt><dd>${form(`${lamp(name, on, almost)}<button name="do" value="part" class="quiet" aria-label="Turn ${stop ? "off" : "on"}: ${name}">Turn ${stop ? "off" : "on"}</button><span class="quieter">${about}</span>`, { what: id }, ' class="line"')}</dd></div>`;
  };
  // One whose address is not there yet can be turned on all the same. It then says
  // which address to add, and is on as soon as that answers (ADDRESS_JS).
  const without = (id, name, about) => {
    const address = `${id}.${esc(d.host)}`;
    if (retiredAt(site).has(id)) return `<div><dt>${name}</dt><dd><div class="line">${lamp(name, false)}<span class="quieter">${about}. Its address ${address} was retired, and is not used again.</span></div></dd></div>`;
    if (!d.want.includes(id)) return turn(id, name, about, false);
    const steps = !site
      ? `<p><b class="wait">Almost on.</b> It gets its address once the company is on. That is step 6.</p>`
      : `<p><b class="wait">Almost on. Add the address <code>${address}</code>.</b></p><ol><li>In Cloudflare, open <b>Workers &amp; Pages</b>, then the Worker that serves this company.</li><li>Open <b>Settings</b>, then <b>Domains &amp; Routes</b>. Press <b>Add</b> and pick <b>Custom domain</b>.</li><li>Enter <code>${address}</code> and save.</li></ol>` +
        `<form method="post" action="${here}" data-address="https://${address}/">${hidden({ do: "address", what: id })}<div class="acts">${out("https://dash.cloudflare.com/?to=/:account/workers-and-pages", "Open Workers in Cloudflare", "btn go")}<button>Check again</button></div><p class="quieter" role="status">It turns on by itself once the address answers. A new one can take a few minutes.</p></form>`;
    return `${turn(id, name, about, false, true)}<div class="almost"><dt></dt><dd>${steps}</dd></div>`;
  };
  const running = d ? [...FEATURES, ...NAMED.filter(([id]) => added.has(id))].filter(([id]) => !isOffIn(d, id)).length : 0;
  const features = !story
    ? ""
    : `<div id="features" class="features"><p>Features. One switch each. A feature that is off answers "not found".</p>` +
      (site && site.minotaur && !site.api ? `<p><b class="wait">The API is off on the Sites page.</b> Until it is on again, only the website and the files answer.</p>` : "") +
      `<h4>On the domain</h4><dl class="facts parts">${FEATURES.map(([id, name, about]) => turn(id, name, about)).join("")}</dl>` +
      `<h4>Need an address of their own</h4><dl class="facts parts">${NAMED.map(([id, name, about]) => (added.has(id) ? turn(id, name, `${about}. Has ${id}.${esc(d.host)}`) : without(id, name, about))).join("")}</dl></div>`;

  const says = d
    ? [
        `${esc(d.host)} · empty, no site, ${d.mail === "forward" ? "no mail server" : "no mail"}`,
        `${esc(d.name)} · ${kindOf(d.kind).said.toLowerCase().replace(/^it /, "IT ")}`,
        d.kept ? `${d.kept.people} people · ${d.kept.things} ${thingsOf(d.kind)} · look kept${story ? ` · ${running} of ${FEATURES.length + NAMED.length} features on` : ""}` : "",
        esc(d.contact),
        "5 records and 1 route in place",
        site ? (site.minotaur ? `On since ${when(Math.floor(site.daedalus / 1000))}` : "Switched off") : "",
      ]
    : ["", "", "", "", "", site ? `On since ${when(Math.floor(site.daedalus / 1000))}` : ""];

  const todo = [
    () => {
      const c = d && d.checks;
      const line = (name, fault, good, text) => `<div><dt>${name}</dt><dd>${fault ? `<b class="wait">Not yet.</b> ${esc(fault)}` : `<b class="good">${good}</b> ${text}`}</dd></div>`;
      return (
        `<p>Daedalus mode turns a whole domain into a company that does not exist. It only works on a domain with nothing on it.</p>` +
        (c
          ? `<form method="post" action="${here}"><input type="hidden" name="token" value="${esc(token)}"><button name="do" value="look" hidden></button><p><label>Address <input name="host" value="${esc(typed("host") || d.host)}" maxlength="200" required></label></p><dl class="facts">${line("Sites list", c.list, "Free.", "Not one of your sites.")}${line("Live page", c.live, "None.", "Nothing answers there.")}${line("DNS and mail", c.dns, "Empty.", "No records, no mail servers.")}</dl>` +
            ((passed(c) ? `<label class="tickbox"><input type="checkbox" name="sure" value="1"> This domain has no site and no mail of its own</label>` : "") +
                `<div class="acts">${passed(c) ? button("domain", "Next", true) : ""}${button("look", "Check again", !passed(c))}</div></form>`)
          : `<form method="post" action="${here}"><input type="hidden" name="token" value="${esc(token)}"><p><label>Address <input name="host" value="${esc(host)}" placeholder="example.org" maxlength="200" required></label></p><div class="acts">${button("look", "Check the domain", true)}</div></form>`)
      );
    },
    () => {
      const name = typed("name") || d.name;
      const good = d.name && name === d.name && !nameFault(d.name);
      const q = encodeURIComponent(`"${d.name}"`);
      const bare = d.name.toLowerCase().replace(/[^a-z0-9]/g, "");
      return (
        `<p>Make the name up. A real company's name, or one close to it, is refused.</p>` +
        form(
          `<button name="do" value="${good ? "named" : "name"}" hidden></button>` +
            `<p><label>Name <input name="name" value="${esc(name)}" maxlength="${NAME_MAX}" required></label></p>` +
            pick("kind", "kind", KINDS.map((k) => [k.id, k.label]), d.kind, "Kind of company") +
            (good
              ? `<p class="passed">Passed. Not a known company or brand, and no protected word such as bank or clinic.</p><p>Labyrinth cannot know every company. Search the name yourself before you go on.</p>` +
                `<div class="acts">${out(`https://duckduckgo.com/?q=${q}`, "Search the web")}${out(`https://lookup.icann.org/en/lookup?name=${bare}.com`, "Search .com names")}${out("https://tmsearch.uspto.gov/search/search-information", "Search trademarks")}</div>` +
                `<label class="tickbox"><input type="checkbox" name="searched" value="1"> I searched this name and found no real company</label><div class="acts">${button("named", "Next", true)}${button("name", "Check another name")}</div>`
              : `<div class="acts">${button("name", "Check the name", true)}</div>`)
        )
      );
    },
    () =>
      story
        ? `<p>${d.given ? "The people, products, servers and numbers are the ones it had before." : "Made from this Labyrinth's own secret, so no other Labyrinth has the same one."} Every trap on the domain will tell this one story.</p><dl class="facts">` +
          fact("People", "", few(story.people.slice(0, 3).map((p) => `${p.name} (${p.role})`), story.people.length)) +
          fact(cap(thingsOf(d.kind)), "", few(story.products.slice(0, 3).map((p) => p.name), story.products.length)) +
          fact("Numbers", "", `Orders like ${esc(story.numbers.order)}, invoices like ${esc(story.numbers.invoice)}`) +
          fact("Servers", "", few(story.servers.slice(0, 3).map((s) => s.name), story.servers.length)) +
          fact("Look", "", esc(lookOf(story))) +
          fact("Site", "", `${story.site === "full" ? "Full" : "Small"}: ${made.titles.length} pages. ${cap(few(made.titles.slice(0, 7), made.titles.length))}`) +
          (story.site === "full" ? fact("History", "", `Founded ${story.founded}, version ${story.releases.at(-1).version}, ${story.releases.length} releases, ${story.incidents.length} past incidents`) : "") +
          `</dl><div class="acts">${[["people", "New people"], ["products", `New ${thingsOf(d.kind)}`], ["look", "New look"]].filter(([what]) => !d.given || (what === "look" && !d.given.look)).map(([what, label]) => form(button("draw", label), { what })).join("")}${changes}<a class="btn" href="${esc(`${here}?host=${encodeURIComponent(d.host)}&page=/`)}" target="_blank" rel="noopener">Open the pages</a></div>${more}` +
          `<p>The pages open here, behind your sign-in. They are not on the domain yet.</p><div class="acts">${form(button("keep", "Keep this one", true))}</div>${features}`
        : "",
    () =>
      `<p>Bots do not read this file. Someone about to report the site might, so it says plainly what the site is.</p>` +
      form(
        `<button name="do" value="contact" hidden></button>` +
          pick("mail", "mail", [["forward", "Forward mail"], ["none", "No mail"]], d.mail, "Mail on this domain") +
          `<p>${d.mail === "forward" ? `Cloudflare's Email Routing passes mail for one address on to a mailbox you have. It is free, and lets you use an address on ${esc(d.host)}.` : `The domain refuses all mail, so the contact has to be on another domain.`}</p>` +
          `<p><label>Contact address <input name="contact" type="email" value="${esc(typed("contact") || d.contact)}" placeholder="security@${d.mail === "forward" ? esc(d.host) : "example.com"}" maxlength="120" required></label></p>` +
          `<p>The note at <code>/.well-known/security.txt</code> will read:</p><p><code>${esc(researchNote)} ${esc(keptNote)}</code></p><p>Use an address made for this, without your name in it.</p><div class="acts">${button("contact", "Next", true)}</div>`
      ),
    () => {
      const row = (id, html) => `<div><dt>${d.records.includes(id) ? `<b class="good">In place</b>` : `<b class="wait">Waiting</b>`}</dt><dd>${html}</dd></div>`;
      const dash = "https://dash.cloudflare.com/?to=/:account/:zone";
      return (
        `<p>Labyrinth changes nothing in Cloudflare. Add these by hand, then press Check again.</p><dl class="facts">` +
        recordsOf(d.host, d.mail).map((r) => row(r.id, `<code>${esc(r.show)}</code>`)).join("") +
        row("route", `Route <code>*${esc(d.host)}/*</code> to the Worker this dashboard runs as`) +
        `</dl><p>${d.mail === "forward" ? `Switch on Email Routing${d.contact.endsWith(`@${d.host}`) ? ` and give it ${esc(d.contact)}` : ""}: it adds its own MX and TXT records. The last TXT record keeps others from sending mail in the company's name.` : "The MX and TXT records make the domain refuse all mail, so nobody can send mail in the company's name."}</p>` +
        `<p>Under Security, Settings, turn <b>Browser Integrity Check</b> and <b>Bot Fight Mode</b> off for this domain, or Cloudflare stops many bots before Labyrinth sees them.</p>` +
        form(
          `<input type="hidden" name="apex"><input type="hidden" name="www"><div class="acts">${out(`${dash}/dns/records`, "Open DNS in Cloudflare", "btn go")}${d.mail === "forward" ? out(`${dash}/email/routing/overview`, "Open Email Routing") : ""}${out(`${dash}/workers`, "Open Workers Routes")}${button("records", "Check again")}</div>`,
          { do: "records" },
          ` data-doors="${esc(JSON.stringify(doors.map(([, url]) => url)))}"`
        ) +
        (d.recordsAt ? `<p>A new record can take a while to show up, at times half an hour.</p>` : "")
      );
    },
    () =>
      `<p>Turns on Daedalus mode and Minotaur mode for ${esc(d.host)}. The clock for the first hit starts then.</p>` +
      `<div class="beware"><b>Daedalus mode</b> makes this whole domain look like a company that does not exist, with fake logins, a fake intranet and a fake API. Browsers and security companies look for fakes like these. Use it only on a domain you bought for this.</div><div class="acts">${form(button("live", "Switch on", true))}</div>`,
  ];

  const row = (title, i) => {
    if (done[i]) return `<li class="step"><span class="tick" role="img" aria-label="Done">✓</span><div><div class="split"><h3>${title}</h3><span class="quieter">${says[i]}</span></div>${i === 2 ? features : ""}</div></li>`;
    const next = i === at;
    return `<li class="step${next ? " next" : ""}"><span class="nr">${i + 1}</span><div><div class="split"><h3>${title}</h3><span class="quieter">${next ? `Next · ${TIMES[i]}` : `After step ${i}`}</span></div>${next ? (seeded ? todo[i]() : noSeed(here, host)) : ""}</div></li>`;
  };
  const later = (n) => `<span class="quieter">Step ${n}</span>`;
  const state = !site ? `<b class="wait">Off.</b> Nothing answers on the domain until step 6.` : site.minotaur ? `<b class="good">On.</b> Every page and trap tells its story.` : `<b class="wait">Off.</b> The domain answers "not found" to everything.`;
  return (
    `<div class="setup daedalus">` +
    titled(
      `<span class="line">${quill(Boolean(site && site.minotaur))}Daedalus mode</span>`,
      site ? (site.minotaur ? "On" : "Switched off") : `${did} of ${done.length} done`,
      `<p class="sub">Fake company</p><div class="progress" role="img" aria-label="${did} of ${done.length} steps done"><i style="width:${Math.round((did / done.length) * 100)}%"></i></div><ol class="steps">${TITLES.map(row).join("")}</ol>` +
        `<p class="note">Nothing here touches your other sites. ${site ? "" : "You can stop at any step and come back."}</p>` +
        (site
          ? `<div class="acts">${form(site.minotaur ? button("off", "Switch off") : button("on", "Switch on", true))}${d && d.kept ? `<a class="btn" href="${esc(`${here}?host=${encodeURIComponent(host)}&page=/`)}" target="_blank" rel="noopener">Open the pages</a>` : ""}${changes}<a class="btn" href="${pages.sites}">Back to Sites</a></div>${more ? `<div class="step">${more}</div>` : ""}`
          : ""),
      "",
      site && site.minotaur ? "good" : "wait"
    ) +
    card(
      "This company",
      `<dl class="facts">${fact("Domain", "", done[0] ? esc(host) : later(1))}${fact("Name", "", done[1] && d ? esc(d.name) : site ? esc(site.name) : later(2))}${fact("Kind", "", done[1] && d ? esc(kindOf(d.kind).said) : later(2))}${fact("State", "", state)}</dl>` +
        `<h2 class="extra">What it will not do</h2><p class="sub">No sign-ups, nothing for sale, no real names, hidden from search engines. Its only forms are the sign-ins for customers and staff.</p><h2 class="extra">What it keeps</h2><p class="sub">What is typed or sent there is kept as it came, like in every other trap, and shows under Payloads.</p>` +
        (site
          ? `<h2 class="extra">Remove it</h2><p class="sub">The company is deleted for good. What was recorded stays.</p>${form(`<p><label>Type the domain <input name="again" maxlength="200" autocomplete="off" placeholder="${esc(host)}" required></label></p><div class="acts">${button("remove", "Remove")}</div>`)}`
          : done[0]
            ? `<div class="acts">${form(button("remove", "Start over"))}</div>`
            : "")
    ) +
    `</div>`
  );
}
const noSeed = () =>
  `<p>First this Labyrinth needs a secret of its own. Everything about the company is picked from it, so that nobody else gets the same one.</p>` +
  `<ol><li>Make 64 random letters and digits, for example with a password manager.</li><li>Add them to the Worker as the secret <code>LABYRINTH_SEED</code>. Never change it afterward: every trap file on your sites would change with it.</li><li>Come back and reload this page.</li></ol>`;

const CSS =
  `.daedalus [hidden]{display:none}.daedalus .note+.acts{margin-top:.9rem}.daedalus .step form{margin:0}.daedalus .step p{margin:.6rem 0 0}.daedalus .step .facts{margin:.9rem 0 0}.daedalus .step .acts{margin-top:.9rem}.daedalus .step .pick{width:max-content;max-width:100%;margin:.75rem 0 0}.daedalus .step label{color:var(--text)}` +
  `.tickbox{display:flex;align-items:center;gap:.6rem;min-height:40px;margin-top:.6rem;cursor:pointer}.tickbox input{flex:none;width:1.1rem;height:1.1rem;min-height:0!important;margin:0;accent-color:var(--green)}.step p.passed{color:var(--link)}` +
  `.beware{margin:.9rem 0 0;padding:.6rem .9rem;border:1px solid var(--warn);border-left-width:3px;border-radius:4px}` +
  `.features{padding-bottom:.5rem}.features h4{margin:1.1rem 0 .4rem;font-size:12.5px;font-weight:400;text-transform:uppercase;letter-spacing:.05em;color:var(--dim)}.daedalus .features .facts{margin:0}` +
  `.switch.wait{color:var(--warn);display:flex;justify-content:center;white-space:nowrap}.daedalus .almost .acts{display:flex;flex-wrap:wrap;gap:.6rem}.almost p{margin:0 0 .5rem}.almost ol{margin:0;padding-left:1.3rem}.almost li{margin:.3rem 0}.almost form{margin:.75rem 0 1rem}.almost form p{margin:.6rem 0 0}.daedalus div.step{display:block}.daedalus .parts div{align-items:center;min-height:40px}.parts .line{display:grid;grid-template-columns:3.5rem 6.5rem minmax(0,1fr);align-items:center;gap:.25rem .75rem}.parts .line .quieter{grid-column:3}@media (max-width:640px){.parts .line{grid-template-columns:3.5rem minmax(0,1fr)}.parts .line .quieter{grid-column:1/-1}}.daedalus .step p>code:only-child,.daedalus .step dd>code:only-child{display:block;width:fit-content}.step input.wide{width:100%}.daedalus h2.split{align-items:center}.daedalus h2 .line{display:flex;align-items:center;gap:.6rem}${SWITCH_CSS}${MARK_CSS}.daedalus h2 .mino .logo{width:3rem;height:3rem}`;

// Runs in the browser. "Check again" first asks the domain itself, both with and
// without www: only a request from outside shows whether the route is there.
export const DOOR_JS = String.raw`
for (const form of document.querySelectorAll("form[data-doors]")) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector("button");
    button.disabled = true;
    const doors = JSON.parse(form.dataset.doors);
    const receipts = await Promise.all(doors.map(async (url) => {
      try {
        const res = await fetch(url, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(8000) });
        const said = res.ok ? await res.json() : null;
        return said && said.labyrinth === true && /^[0-9a-f-]{20,60}$/.test(said.receipt) ? said.receipt : "";
      } catch {
        return "";
      }
    }));
    form.elements.apex.value = receipts[0] || "";
    form.elements.www.value = receipts[1] || "";
    form.submit();
  });
}
`;

// Runs in the browser. Asks an address that was just added whether it is there yet,
// by itself every 15 seconds while the page is in view. What it answers cannot be
// read from another host, and need not be. Never while something is being typed.
export const ADDRESS_JS = String.raw`
for (const form of document.querySelectorAll("form[data-address]")) {
  const button = form.querySelector("button");
  const out = form.querySelector("[role=status]");
  const ask = async () => {
    try {
      await fetch(form.dataset.address, { mode: "no-cors", cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(12000) });
      return true;
    } catch {
      return false;
    }
  };
  const typing = () => /^(INPUT|TEXTAREA)$/.test((document.activeElement || {}).tagName || "");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    button.disabled = true;
    out.textContent = "Looking for it...";
    if (await ask()) return form.submit();
    out.textContent = "It does not answer yet. A new address can take a few minutes. This page keeps looking.";
    button.disabled = false;
  });
  const timer = setInterval(async () => {
    if (document.hidden || button.disabled || typing()) return;
    if ((await ask()) && !typing() && !button.disabled) {
      clearInterval(timer);
      form.submit();
    }
  }, 15000);
}
`;
