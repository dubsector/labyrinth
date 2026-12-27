// The panel of what others know: what it says is what the answers say, and no
// more than that.
import { test } from "node:test";
import assert from "node:assert/strict";
import { othersPanel, usedAs, nextLists } from "../src/others.js";
import { score } from "../src/score.js";
import { fillWho } from "../src/bot.js";
import { badgeOne, normalizeBadges } from "../src/badges.js";
import { KEYS } from "../src/store.js";

const EVIL = '"><img src=x>';
const NOW = Date.UTC(2026, 11, 26, 2, 0) / 1000;
const who = { network: "Example Hosting", networks: "Example Hosting, AS64500", registered: "", place: "Amsterdam, Netherlands", city: "Amsterdam", country: "Netherlands", asn: 64500, hosts: [] };
const abuse = { at: NOW - 60, score: 100, reports: 4734, people: 1387, usage: "Data Center/Web Hosting/Transit" };
const shodan = { at: NOW - 60, ports: [22, 6000], tags: ["pqc", "oddity"], vulns: 0 };
const seen = { total: 44, last: NOW - 60, days: 1, after: [{ what: "Passwords and keys", last: NOW - 60 }], marked: 0, attack: 0, login: 0, followed: 0, person: 0, browser: NOW - 60 };
const both = { abuse: true, shodan: true };
function panel({ said = { abuse, shodan }, on = both, known = null, mark = 0, listed = () => null, here = seen, ...more } = {}) {
  const rated = score({ seen: here, known, tor: listed(1), drop: listed(2), abuse: (on.abuse && said && said.abuse) || null, shodan: (on.shodan && said && said.shodan) || null, network: who.network }, NOW);
  return othersPanel({ ip: "192.0.2.7", who, mark, listed, known, rated, used: Boolean(here.marked), look: (last, again) => `<button>${again ? "Refresh" : "Look up now"}</button>${last}`, on, said, now: NOW, ...more });
}
const verdict = (more) => {
  const html = panel(more);
  return [/class="level">(.*?)</, /<strong>(.*?)<\/strong>/, /class="told">(.*?)</].map((part) => (part.exec(html) || ["", ""])[1]).join("|");
};

test("the score first, in words, with the reports behind it", () => {
  assert.equal(verdict(), "Critical|Known attacker|1,387 people reported it 4,734 times in 30 days.");
  const html = panel();
  for (const part of [">96</text>", "Why 96", "56 of 100", "Remote login (SSH)", "2 open ports · 22, 6000", "Rented server · AS64500", "newer encryption, safe from quantum computers (pqc)", "oddity", "Refresh", "https://www.shodan.io/host/192.0.2.7", "https://www.abuseipdb.com/check/192.0.2.7", "AbuseIPDB <b>100</b>"]) assert.ok(html.includes(part), part);
  assert.equal((html.match(/<li>/g) || []).length, 4);
});

test("it never says more than is known", () => {
  const quiet = { ...seen, total: 2, browser: 0, after: [{ what: "WordPress", last: NOW }] };
  assert.equal(verdict({ here: quiet, said: null, on: {} }), "Unknown|Too little to say|This is only what Labyrinth saw.");
  assert.match(verdict({ said: { abuse: { ...abuse, score: 40 } } }), /^High\|Acts like an attacker/);
  assert.match(verdict({ here: quiet, said: { abuse: { ...abuse, score: 40 } } }), /^Medium\|Often reported/);
  assert.match(verdict({ here: quiet, said: { abuse: { ...abuse, score: 3, reports: 1, people: 1 } } }), /\|Reported before\|1 person reported it 1 time in/);
  // Nobody has reported it, and it is an attacker all the same.
  assert.equal(verdict({ here: { ...seen, attack: NOW }, said: { abuse: { ...abuse, score: 0, reports: 0, people: 0 } } }), "Critical|New attacker, not reported yet|Nobody has reported it in 30 days.");
  assert.match(verdict({ here: { ...seen, marked: NOW } }), /^Critical\|Used a stolen password/);
  // Reports about an address that many share are not about this one.
  assert.doesNotMatch(verdict({ here: quiet, mark: 1, listed: (bit) => bit === 1 }), /Known attacker/);
  assert.match(verdict({ here: quiet, said: null, mark: 1, listed: (bit) => bit === 1 }), /\|Hides behind Tor\|Not looked up yet/);
  assert.match(verdict({ said: null, mark: 2, listed: (bit) => bit === 2 }), /\|Its network is on a list of criminal ones/);
  assert.match(verdict({ known: { name: "Googlebot", verdict: "real" } }), /^\|Googlebot <span class="badge sure" title="Proven to be who it says it is">Verified</);
  assert.match(verdict({ here: quiet, said: null, known: { name: "Googlebot", verdict: "open" } }), /\|Googlebot <span class="badge" title="[^"]+">Not verified</);
  assert.match(verdict({ known: { name: "Googlebot", verdict: "fake" } }), /^\w+\|Googlebot <span class="badge false" title="[^"]+">Fake</);
  assert.ok(panel({ known: { name: "Googlebot", verdict: "open" }, verdictWord: "cannot be checked" }).includes("Googlebot, which cannot be checked."));
  // A gang has no score of its own.
  assert.ok(!panel({ gang: { id: 1 }, rated: null }).includes("class=\"ring"));
});

test("what is waiting says when, and what is off is not there", () => {
  assert.match(panel(), new RegExp(`compared around <time data-t="${Date.UTC(2026, 11, 26, 2, 17) / 1000}"`));
  assert.equal(nextLists(Date.UTC(2026, 11, 26, 7, 17) / 1000), Date.UTC(2026, 11, 26, 8, 17) / 1000);
  assert.ok(!panel({ listed: () => false }).includes("compared around"));
  const off = panel({ on: {} });
  for (const part of ["shodan.io", "abuseipdb.com", "Runs</h3>", "reported it"]) assert.ok(!off.includes(part), part);
  assert.match(off, /Switched off:<\/b> AbuseIPDB, Shodan/);
  assert.match(panel({ said: null }), /Not looked up yet.*AbuseIPDB <b>\?<.*Look up now/);
});

test("everything from outside is text", () => {
  const html = panel({ who: { ...who, network: EVIL, place: EVIL, city: EVIL, country: EVIL, hosts: [EVIL] }, known: { name: EVIL, verdict: "fake" }, said: { abuse: { ...abuse, usage: EVIL }, shodan: { ...shodan, tags: [EVIL, "constructor", "__proto__"] } } });
  assert.ok(!html.includes("<img") && !html.includes("[native code]"));
  assert.equal(usedAs("Fixed Line ISP"), "home or office connection");
  assert.equal(usedAs("Something new"), "");
});

test("one address is compared with the lists at once, and remembered for a while", async () => {
  const tor = Array.from({ length: 60 }, (_, i) => `198.51.100.${i + 1}`).join("\n");
  const drop = Array.from({ length: 60 }, (_, i) => `{"cidr":"10.${i}.0.0/16"}`).join("\n");
  let saved = null;
  const lists = {};
  const asked = [];
  const env = { LABYRINTH_IGNORE_IPS: "198.51.100.9", LABYRINTH_KV: { get: async (key, how) => { const had = key === KEYS.badges ? saved : lists[key] || null; return had && how ? JSON.parse(had) : had; }, put: async (key, text) => void (key.startsWith(KEYS.lists) ? (lists[key] = text) : (saved = text)) } };
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => (asked.push(String(url)), new Response(/torproject/.test(url) ? tor : /v4/.test(url) ? drop : '{"cidr":"2001:db8::/32"}'));
  try {
    const now = NOW * 1000;
    assert.equal(await badgeOne(env, "198.51.100.7", { now }), "compared");
    assert.deepEqual(normalizeBadges(JSON.parse(saved)).ips, { "198.51.100.7": [1, NOW] });
    assert.equal(await badgeOne(env, "192.0.2.7", { now }), "compared");
    assert.deepEqual(Object.keys(normalizeBadges(JSON.parse(saved)).one), ["192.0.2.7", "198.51.100.7"]);
    assert.equal(await badgeOne(env, "192.0.2.7", { now: now + 60000 }), "fresh");
    for (const ip of ["198.51.100.9", "x", "999.1.1.1", EVIL]) assert.equal(await badgeOne(env, ip, { now }), "skipped");
    assert.ok(asked.every((url) => !url.includes("192.0.2") && !url.includes("198.51")), "no address is sent anywhere");
    assert.equal(asked.length, 3, "the lists are fetched once");
  } finally {
    globalThis.fetch = real;
  }
});

test("visits from before the network was recorded get it from elsewhere, and the panel keeps its shape", () => {
  const none = () => ({ ip: "192.0.2.7", asn: "", org: "", country: "", city: "", n: 3 });
  const fill = (rows, networks, said) => (fillWho(rows, networks, said), rows.map((r) => [r.asn, r.org, r.country, r.city].join("|")));
  const registry = { v: 1, ips: { "192.0.2.7": { a: 64500, o: "Example Hosting", t: 1 }, "192.0.2.8": { a: 0, o: "", t: 1 } } };
  const recorded = { ...none(), asn: "64501", org: "Other Net", country: "DE", city: "Berlin" };
  assert.deepEqual(fill([none(), recorded], registry, null), ["64501|Other Net|DE|Berlin", "64501|Other Net|DE|Berlin"]);
  assert.deepEqual(fill([none()], registry, { isp: "Example ISP", country: "NL" }), ["64500|Example Hosting|NL|"]);
  assert.deepEqual(fill([{ ...none(), ip: "192.0.2.8" }], registry, { isp: "Example ISP", country: "NL" }), ["|Example ISP|NL|"]);
  assert.deepEqual(fill([{ ...none(), ip: "__proto__" }], registry, null), ["|||"]);
  for (const doc of [null, 7, { ips: 3 }]) assert.deepEqual(fill([none()], doc, null), ["|||"]);
  assert.equal((panel({ who: { ...who, network: "", city: "", country: "", asn: 0 }, said: null, on: {} }).match(/<b>Unknown<\/b>/g) || []).length, 2);
});
