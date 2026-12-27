// Daedalus mode: a made-up company that Labyrinth serves by itself, on a domain
// with nothing else on it. The wizard on the dashboard (wizard.js) makes its
// pages and its story and saves them as one document for its host. Here they
// are only handed out: a page to whoever asks for one, "not found" for anything
// else, which is where the trap comes in as on any other site.
//
// A site is never asked for on such a host, and on every other host nothing in
// this file does anything. If the list of sites cannot be read, no host is a
// company's.
import { KEYS } from "./store.js";
import { nearOne } from "./near.js";
import { normalizeSites, oneSite } from "./sites-list.js";
import { isOffIn, readStory } from "./world.js";
import { showsPages, linked, marked } from "./parts.js";
import { putRight, waitOf } from "./waits.js";

export const companyKey = (host) => `labyrinth/company/${host}`;
const FRESH_MS = 5 * 60 * 1000;
const WAIT_MS = 1500;
const PATH = /^\/[a-z][a-z0-9-]{0,40}$/;
const EMAIL = /^[a-z0-9][a-z0-9._+-]{0,63}@(?=.{4,120}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/;
export const cleanContact = (value) => {
  const text = String(value || "").trim().toLowerCase().replace(/^mailto:/, "");
  return EMAIL.test(text) ? text : "";
};

// { v, host, story, contact, pages: { "/": html, ... }, missing, robots }, or
// null when any of it cannot be used: there is no half a company.
export function readCompany(doc, host) {
  if (!doc || typeof doc !== "object" || doc.v !== 1 || doc.host !== host || !doc.pages || typeof doc.pages !== "object") return null;
  const pages = Object.entries(doc.pages);
  const html = (text) => typeof text === "string" && text.startsWith("<!DOCTYPE html>") && text.length < 40000;
  if (!pages.length || pages.length > 16 || !html(doc.pages["/"]) || !pages.every(([path, text]) => (path === "/" || PATH.test(path)) && html(text))) return null;
  if (!html(doc.missing) || typeof doc.robots !== "string" || !cleanContact(doc.contact) || !readStory(doc.story)) return null;
  return { host, story: doc.story, contact: cleanContact(doc.contact), pages: new Map(pages), missing: doc.missing, robots: doc.robots };
}

const none = () => ({ kv: null, at: 0, on: new Map(), docs: new Map() });
let held = none();
export const forgetCompanies = () => void (held = none());

async function refresh(env, kv, ctx) {
  const { sites } = normalizeSites(await nearOne(env, KEYS.sites, { ctx }));
  held = { kv, at: Date.now(), on: new Map(sites.filter((s) => s.daedalus).map((s) => [s.host, Boolean(s.minotaur)])), docs: new Map() };
}

// What a host is: null for an ordinary site, { off } for a company that is
// switched off or cannot be read, or the company. The list is one small read
// every few minutes for each copy of the Worker, and only the first request of
// a copy waits for it.
let reading = null;
export async function companyAt(env, hostname, ctx) {
  const kv = env && env.LABYRINTH_KV;
  if (!kv) return null;
  if (held.kv !== kv || Date.now() - held.at > FRESH_MS) {
    const again = (reading ||= refresh(env, kv, ctx)
      .catch((err) => {
        console.log("labyrinth", "could not read which sites are companies:", String(err && err.message));
        held = held.kv === kv ? { ...held, at: Date.now() } : { ...none(), kv, at: Date.now() };
      })
      .finally(() => (reading = null)));
    if (held.kv === kv && ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(again);
    else {
      let timer;
      // An ordinary site must not wait long for a list that does not come.
      await Promise.race([again, new Promise((done) => (timer = setTimeout(done, WAIT_MS)))]);
      clearTimeout(timer);
    }
  }
  const host = oneSite(String(hostname || "").toLowerCase());
  if (!held.on.has(host)) return null;
  if (!held.on.get(host)) return { off: true };
  if (!held.docs.has(host)) {
    const { docs } = held;
    let company = null;
    try {
      company = readCompany(await nearOne(env, companyKey(host), { ctx }), host);
    } catch (err) {
      console.log("labyrinth", "could not read a company:", String(err && err.message));
      return { off: true };
    }
    if (!company) console.log("labyrinth", "a company cannot be used, so its host answers nothing");
    docs.set(host, company || { off: true });
    return docs.get(host);
  }
  return held.docs.get(host);
}

const headersFor = (turn) => ({ "cache-control": `public, max-age=${waitOf("pages", turn)}`, "x-content-type-options": "nosniff", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer" });
const POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const NOTE = "This domain is part of a security research project. The company and everything on this site are fictitious.";
export const researchNote = NOTE;
export const keptNote = "Whatever is typed or sent here may be kept.";
export function securityText(host, contact, now = Date.now()) {
  const until = new Date(now);
  // The first of a month, so that it does not change from day to day.
  const expires = new Date(Date.UTC(until.getUTCFullYear(), until.getUTCMonth() + 6, 1)).toISOString().replace(".000", "");
  return `# ${NOTE}\n# ${keptNote}\nContact: mailto:${contact}\nExpires: ${expires}\nCanonical: https://${host}/.well-known/security.txt\n`;
}

// What a company's host answers. Everything that is not a page is a 404, and
// the caller gives the trap its turn on those.
// Its pages are written the way `manner` (manner.js) says, which nobody sees. `turn` settles
// the times they name (waits.js).
export function answerFor(company, request, url, part = "main", manner = null, turn = 0) {
  const HEADERS = headersFor(turn);
  const plain = (body, status = 200) => new Response(body, { status, headers: { ...HEADERS, "content-type": "text/plain; charset=utf-8" } });
  // Pages that were made before the API had a page size of its own name one.
  const own = (html) => ((said) => (manner ? manner.page(said) : said))(putRight(html.replace("Lists come twenty at a time", "Lists come a page at a time"), turn));
  const { pathname } = url;
  const off = (company.story && company.story.off) || [];
  if (company.off || !part || (part !== "main" && off.includes(part))) return plain("Not found\n", 404);
  // Without its website it has no page of its own for this either.
  const site = !off.includes("website");
  const missing = () => !site || !company.missing ? plain("Not found\n", 404) : new Response(own(linked(company.missing, part, company.host)), { status: 404, headers: { ...HEADERS, "cache-control": "no-store", "content-type": "text/html; charset=utf-8", "content-security-policy": POLICY } });
  if (request.method !== "GET" && request.method !== "HEAD") return missing();
  const html = site && showsPages(part) && marked(company.pages.get(pathname) || "", part);
  // A page of the development server names its script, by which scanners know one
  // (vite.js). No browser loads it: the page may not run anything.
  if (html && part === "staging" && !isOffIn(company.story, "vite")) return new Response(own(html.replace(/<head>/, '<head>\n<script type="module" src="/@vite/client"></script>')), { headers: { ...HEADERS, "content-type": "text/html; charset=utf-8", "content-security-policy": POLICY } });
  if (html) return new Response(own(html), { headers: { ...HEADERS, "content-type": "text/html; charset=utf-8", "content-security-policy": POLICY } });
  if (pathname === "/robots.txt") return plain(`${company.robots}${site && company.story.releases ? `\nSitemap: https://${company.host}/sitemap.xml\n` : ""}`);
  if (pathname === "/.well-known/security.txt") return plain(securityText(company.host, company.contact));
  if (pathname === "/sitemap.xml" && site) {
    const list = [...company.pages.keys()].map((path) => `<url><loc>https://${company.host}${path}</loc></url>`).join("");
    return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${list}</urlset>\n`, { headers: { ...HEADERS, "content-type": "application/xml; charset=utf-8" } });
  }
  return missing();
}

// Every answer of a company's host says it is not for search engines, the
// trap's too.
export function hidden(response, robots = "noindex, nofollow") {
  if (response.headers.has("x-robots-tag")) return response;
  const out = new Response(response.body, response);
  out.headers.set("x-robots-tag", robots);
  return out;
}
