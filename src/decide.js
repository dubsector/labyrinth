// What Labyrinth may decide by itself. Once a day it goes through the waiting
// suggestions and acts on the clear ones: a path only a scanner would ask for
// becomes bait, a client that keeps coming back gets a name. Whatever could be
// something else stays a suggestion, with the reason, for the owner to settle.
// Pure logic, no platform APIs.
//
// What keeps this safe is mostly elsewhere: the trap only ever looks at a
// request the site has already answered with a 404, so no decision made here
// can touch a page that exists. The checks below are for what is left, which
// is a person following an old link, or an app looking for something optional.
//
// These decisions are kept in a document of their own. The daily job writes
// that one and never the owner's, so it cannot save over what the owner did a
// moment earlier; and undoing a decision is an ordinary "dismiss", which also
// keeps it from being made again.
import { clientFor, targetFor } from "./classify.js";
import { madeUpPath, SERVER_FILE } from "./made-up.js";
import { cleanBait, cleanName, learnedBait, labelFor, baitId, labelId, saysId, sortId, TARGETS, LIMITS as KEPT } from "./rules.js";

export const LIMITS = {
  bait: 300, // of the 500 the rules hold, so the owner has room
  labels: 100,
  sorts: 200, // addresses sorted by what else their bots were after (sort.js)
  baitPerDay: 10,
  surePerDay: 20, // besides those, what the research is certain about
  labelsPerDay: 10,
  // For the first weeks, while most of what comes in is new and is looked at
  // every hour (daily.js).
  youngDays: 21,
  youngBait: 50,
  // The first two days clear what had piled up while everything waited for
  // the owner. The checks are the same; only the daily number is larger.
  catchUpDays: 2,
  catchUpBait: 100,
  catchUpLabels: 30,
  why: 160,
};
// More than a suggestion needs: here nobody looks before it takes effect.
export const SURE = { baitIps: 3, labelIps: 4, saysIps: 3, browsers: 0.2, researchDays: 2, caught: 3 };

const DAY_MS = 86400000;
const count = (value) => Math.max(0, Math.round(Number(value) || 0));

// ---- is this path one only a scanner asks for? ------------------------------

// Names a site could well have had a page under. An old link to one is likely
// enough that a path ending in one is never decided on here.
const ORDINARY = new Set(
  ("about about-us account archive archives article articles author blog blogs book booking brand calendar careers cart catalog categories category " +
    "checkout client clients comments community company contact contact-us contacts course courses customer customers demo directory discover docs documentation donate " +
    "download downloads en event events explore faq faqs features forum forums gallery guide guides help home image images imprint index information invoice " +
    "jobs kontakt health healthz legal library links list location locations main map media member members menu news newsletter offers order orders page pages partners people photos ping " +
    "play portfolio post posts press pricing privacy privacy-policy product products profile project projects register reviews rss schedule search server service services " +
    "shop signup site sitemap staff start status store stories subscribe support tag tags team terms testimonials tickets tour video videos welcome wiki work").split(" ")
);

// Asked for by phones, mail programs, calendars and file sync, without anybody
// scanning anything. Slowing these down would hurt a real person's software.
const APPS =
  /(^|\/)(autodiscover|autoconfig|microsoft-server-activesync|remote\.php|public\.php|ocs|(cal|card|web)?dav|principals|apple-app-site-association|assetlinks\.json|wpad\.dat|generate_204|connecttest\.txt|ncsi\.txt|hotspot-detect\.html|version\.json|asset-manifest\.json)(\/|$)/;

// What browsers fetch as part of a page, and the folders site builders put it
// in. A missing one is a broken page, or one from before the last deploy.
const PAGE_PART = /\.(html?|css|m?js|map|png|jpe?g|gif|svg|webp|avif|ico|bmp|woff2?|ttf|otf|eot|mp[34]|m4[av]|webm|ogg|wav|wasm|pdf|webmanifest)$|(^|\/)_(next|nuxt|astro|app|assets?|static|image|expo|vercel|gatsby|payload)(\/|$)/;
// Data an app may fetch, unless the rest of the path says otherwise.
const DATA = /\.(json|xml|txt)$/;

// Parts of a path that belong to server software and admin panels.
const SERVER_NAME =
  /^(actuator|adminer|boaform|cgi-bin|console|cpanel|debug|druid|ecp|geoserver|goform|hnap1|hudson|jenkins|jmx-console|kibana|manager|nacos|owa|phpinfo|phpmyadmin|pma|server-info|server-status|solr|sonicos|struts|swagger-ui|telescope|webui|whm|xampp)$/;

export function pathReading(path) {
  const p = String(path || "").toLowerCase();
  if (APPS.test(p)) return { clear: false, never: true, why: "Phones, mail programs or other software ask for this by themselves." };
  const segments = p.split("/").filter(Boolean);
  const last = segments[segments.length - 1] || "";
  const stem = last.replace(/\.[a-z0-9]+$/, "");
  const named = segments.some((s) => /^[._@]/.test(s) || SERVER_NAME.test(s));
  // page: what a site's own pages may load. A package's own folder is never part of one.
  if (PAGE_PART.test(p) || (DATA.test(last) && !named)) return { clear: false, page: !segments.includes("node_modules"), why: "This is the kind of file a page loads, so a missing one could be a broken page." };
  if (ORDINARY.has(stem) && !named) return { clear: false, never: true, why: "This could be the name of an ordinary page." };
  if (named || SERVER_FILE.test(last)) return { clear: true, why: "" };
  return { clear: false, why: "Nothing in the name says that only a scanner would want it." };
}

// How far a path is from being settled by who asks for it: how many of them were
// caught in other traps, and how many it takes, or 0 where that never does.
export function caughtOf(s) {
  const ips = count(s.ips);
  return { caught: Math.min(count(s.caught), ips), ips, needed: pathReading(s.path).never ? 0 : Math.max(SURE.caught, Math.ceil(ips / 2)) };
}

// ---- judging one suggestion --------------------------------------------------

// Whether the research on a path (looked.js) is as certain as it can be, with a source, that
// only scanners ask for it. Such a path need not wait for its bots to be caught elsewhere.
export const certain = (found) => Boolean(found && found.state === "found" && found.who === "scanners" && found.sure === "high" && Array.isArray(found.sources) && found.sources.length);

const yes = (why) => ({ clear: true, why });
const no = (why) => ({ clear: false, why });
// Not yet: time will settle it, so the owner need not.
const later = (why) => ({ clear: false, later: true, why });

// sure: the addresses there are at least; see baitSuggestions.
export function judgeBait(s) {
  const bait = cleanBait(s && s.path);
  if (!bait || bait.prefix) return no("Only a single, plain path can be decided on.");
  // Learned, it would answer the very names that scanners test a site with.
  if (madeUpPath(bait.path)) return no("The name looks made up, as scanners do to test a site.");
  const reading = pathReading(bait.path);
  // Most bots pose as browsers, so what an address did elsewhere says more than
  // what it calls itself: ask for two different traps, and it is a scanner. A
  // path that is mostly asked for by those is bait, whatever its name, unless
  // ordinary software asks for it too or it is what a real page may be called.
  const caught = count(s.caught);
  if (!reading.never && caught >= SURE.caught && caught * 2 >= count(s.ips)) return yes(`${caught} of those asking for it were caught in other traps.`);
  // Suggestions from before this was counted say it only when a single kind of
  // client asked.
  const ips = count(s.sure === undefined && Array.isArray(s.clients) && s.clients.length === 1 ? s.ips : s.sure);
  // The research sees a path and not the site, so what a page of this site may
  // be called or may load is never settled by it.
  if (!reading.never && !reading.page && ips >= SURE.baitIps && certain(s.found)) return { ...yes(`Claude's research is highly certain that only scanners ask for it${s.found.goes ? `: ${s.found.goes}` : ""}.`), researched: true };
  if (!reading.clear) return no(reading.why);
  if (s.careful || Number(s.browsers) > SURE.browsers) return no("Too many of those asking looked like browsers, so a page may link here.");
  if (ips < SURE.baitIps) return later(`Fewer than ${SURE.baitIps} addresses have asked for it so far.`);
  return yes(`${ips} addresses asked for it, and only a scanner would.`);
}

// Whether a path that is not clear is worth the owner's time: only when research found, with a
// source, that scanners alone ask for it, and was not quite certain. Any other waits until who
// asks for it settles it, and what a real page may be called or load is simply left alone.
export function worthAsking(s) {
  const reading = pathReading(s.path);
  const { state, who, sure, sources } = s.found || {};
  return !reading.never && !reading.page && state === "found" && who === "scanners" && sure === "medium" && Array.isArray(sources) && sources.length > 0;
}

// Clients there is nothing to look up about: one that looks like a plain browser is no known
// tool by anything it sends, and one with a link of its own is called by that.
const BROWSER = "Claims to be a browser";
export const nothingToLookUp = (s) => s.kind === "says" || s.family === BROWSER || (s.kind === "stack" && (Array.isArray(s.samples) ? s.samples : []).every((ua) => !ua || clientFor(null, ua) === BROWSER));

// A name decides how a bot is listed and that it is paced as a kind of its
// own. It never decides what is trapped.
// now and looked: when research is on, a client is left for it to look at
// first, for a couple of days at most.
export function judgeLabel(s, { now = 0, research = false, looked = new Set() } = {}) {
  if (!s || typeof s !== "object") return no("");
  const unread = research && !s.research && !nothingToLookUp(s) && !looked.has(s.id);
  if (s.kind === "stack") {
    const { label, confidence, suspect } = s.research || {};
    if (label && confidence === "high" && !suspect) return no("This would name everything built on the same software, which may be more than one bot.");
    return later(unread ? "Waiting for research to look at it first." : "It changes its user agent, and no known tool was matched to it, so there is no name to give.");
  }
  const ips = count(s.ips);
  if (s.kind === "says") {
    if (ips < SURE.saysIps) return later(`Fewer than ${SURE.saysIps} addresses have used it so far.`);
    return yes(`${ips} addresses carry this link in their user agent. It is the bot's own claim.`);
  }
  if (ips < SURE.labelIps) return later(`Fewer than ${SURE.labelIps} addresses have used it so far.`);
  const found = s.research && typeof s.research === "object" ? s.research : null;
  if (found && found.suspect) return no("Its traffic held text that read like instructions, so a person should look.");
  if (found && found.label && found.confidence === "high") return yes(`${ips} addresses used it, and research matched it to a public tool.`);
  if (unread && now - count(s.since) < SURE.researchDays * DAY_MS) return later("Waiting for research to look at it first.");
  return yes(`${ips} addresses used this exact client. The name only tells it apart.`);
}

// The name to give. What a bot says about itself is marked as its claim.
function nameFor(s) {
  if (s.kind === "says") return cleanName(`${String(s.name || "").slice(0, 28)} (own claim)`);
  const found = s.research;
  const matched = found && !found.suspect && found.confidence === "high" ? cleanName(found.label) : null;
  return matched || cleanName(s.name);
}

// ---- the document ------------------------------------------------------------

export const emptyDecisions = () => ({ v: 1, began: 0, day: "", bait: [], labels: [], sorts: [], today: { bait: 0, labels: 0, sure: 0 } });

// What a path is after. Read off the path again when nothing was known then.
const kindOf = ({ path, target }) => (TARGETS.includes(target) && target !== "Other" ? target : targetFor(cleanBait(path).path));
const why = (value) => String(value || "").replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, LIMITS.why);

export function normalizeDecisions(doc) {
  const out = emptyDecisions();
  if (!doc || typeof doc !== "object" || doc.v !== 1) return out;
  out.began = count(doc.began);
  out.day = typeof doc.day === "string" ? doc.day.slice(0, 10) : "";
  const today = doc.today && typeof doc.today === "object" ? doc.today : {};
  out.today = { bait: count(today.bait), labels: count(today.labels), sure: count(today.sure) };
  const seen = new Set();
  for (const item of Array.isArray(doc.bait) ? doc.bait : []) {
    if (out.bait.length >= LIMITS.bait) break;
    const bait = item && typeof item === "object" ? cleanBait(item.path) : null;
    if (!bait || bait.prefix || seen.has(bait.path)) continue;
    seen.add(bait.path);
    out.bait.push({ id: baitId(bait.path), path: bait.path, target: kindOf(item), at: count(item.at), why: why(item.why) });
  }
  for (const item of Array.isArray(doc.labels) ? doc.labels : []) {
    if (out.labels.length >= LIMITS.labels) break;
    const name = item && typeof item === "object" ? cleanName(item.name) : null;
    const sig = name && typeof item.sig === "string" && /^[0-9a-f]{8,32}$/.test(item.sig) ? item.sig : "";
    const ua = name && !sig && typeof item.ua === "string" && /^[a-z0-9._/-]{4,80}$/.test(item.ua) ? item.ua : "";
    const id = sig ? labelId(sig) : ua ? saysId(ua) : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.labels.push({ id, name, ...(sig ? { sig } : { ua }), at: count(item.at), why: why(item.why), ...(/^https:\/\/[^\s"'<>]{4,190}$/.test(item.url) ? { url: item.url } : {}) });
  }
  for (const item of Array.isArray(doc.sorts) ? doc.sorts : []) {
    if (out.sorts.length >= LIMITS.sorts) break;
    const path = item && typeof item === "object" && typeof item.path === "string" && /^\/[a-z0-9._~/-]{1,150}$/.test(item.path) ? item.path : "";
    const id = path && sortId(path);
    if (!id || seen.has(id) || !TARGETS.includes(item.target) || item.target === "Other") continue;
    seen.add(id);
    out.sorts.push({ id, path, target: item.target, at: count(item.at), why: why(item.why) });
  }
  return out;
}

// The decisions still standing: not undone, and not replaced by the owner's own.
export function standing(doc, rules) {
  const decisions = normalizeDecisions(doc);
  const undone = new Set(rules.dismissed);
  return {
    ...decisions,
    bait: decisions.bait.filter((b) => !undone.has(b.id) && !learnedBait(rules, b.path)),
    labels: decisions.labels.filter((l) => !undone.has(l.id) && !rules.labels.some((own) => (l.sig ? own.sig === l.sig : own.ua === l.ua))),
    sorts: decisions.sorts.filter((s) => !undone.has(s.id)),
  };
}

// The owner's rules with the standing decisions added, for everything that
// only reads them. The names are kept apart, because they come last: after
// the owner's, and after every tool Labyrinth already knows (classify.js).
// Never save what this returns.
export function withDecisions(rules, doc) {
  const { bait, labels, sorts } = standing(doc, rules);
  if (!bait.length && !labels.length && !sorts.length) return rules;
  return { ...rules, bait: [...rules.bait, ...bait.map((b) => ({ path: b.path, prefix: false, target: b.target, at: b.at }))], named: labels, sorts };
}

// ---- the daily step ----------------------------------------------------------

// waiting: { labels, bait } still open. rules: the owner's own. Returns the
// document to save and what was decided.
export function decide(waiting, doc, rules, { now = 0, research = false, looked = new Set() } = {}) {
  const today = new Date(now).toISOString().slice(0, 10);
  // What was undone or taken over is dropped here, which makes room again.
  const next = standing(doc, rules);
  if (next.day !== today) Object.assign(next, { day: today, today: { bait: 0, labels: 0, sure: 0 } });
  if (!next.began) next.began = now;
  const catchingUp = now - next.began < LIMITS.catchUpDays * DAY_MS;
  const most = catchingUp ? { bait: LIMITS.catchUpBait, labels: LIMITS.catchUpLabels } : { bait: now - next.began < LIMITS.youngDays * DAY_MS ? LIMITS.youngBait : LIMITS.baitPerDay, labels: LIMITS.labelsPerDay };
  const made = { bait: 0, labels: 0 };
  const undone = new Set(rules.dismissed);

  for (const s of waiting.bait) {
    if (next.bait.length >= LIMITS.bait || rules.bait.length + next.bait.length >= KEPT.bait) break;
    const verdict = judgeBait(s);
    const kind = verdict.researched ? "sure" : "bait";
    if (next.today[kind] >= (kind === "sure" ? LIMITS.surePerDay : most.bait)) continue;
    const path = verdict.clear && cleanBait(s.path).path;
    if (!path || undone.has(baitId(path)) || learnedBait(rules, path) || next.bait.some((b) => b.path === path)) continue;
    next.bait.unshift({ id: baitId(path), path, target: kindOf({ path, target: s.target }), at: now, why: why(verdict.why) });
    next.today[kind] += 1;
    made.bait += 1;
  }
  for (const s of waiting.labels) {
    if (next.today.labels >= most.labels || next.labels.length >= LIMITS.labels) break;
    const verdict = judgeLabel(s, { now, research, looked });
    const name = verdict.clear && nameFor(s);
    if (!name || undone.has(s.id) || labelFor({ labels: next.labels }, s.sig, s.stack, s.ua)) continue;
    const entry = s.kind === "says" ? { ua: String(s.says || "").toLowerCase() } : { sig: s.sig };
    next.labels.unshift({ id: s.id, name, ...entry, at: now, why: why(verdict.why) });
    next.today.labels += 1;
    made.labels += 1;
  }
  return { doc: normalizeDecisions(next), made };
}
