// IPsum, SANS and the switches of the lists: what each adds, and that none of
// them is needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchIpsum, noteIpsum, findIn, onIpsum } from "../src/ipsum.js";
import { noteBadges, badgeOne, normalizeBadges } from "../src/badges.js";
import { cleanSans, lookUp, setSwitch } from "../src/outside.js";
import { score } from "../src/score.js";
import { othersPanel } from "../src/others.js";
import { KEYS } from "../src/store.js";

const NOW = Date.UTC(2026, 11, 25, 7, 17);
const S = NOW / 1000;
const five = Array.from({ length: 100 }, (_, i) => `198.51.100.${i + 1}`).join("\n") + "\n";
const three = `${five}203.0.113.20\r\n203.0.113.200\n`;
const four = Array.from({ length: 60 }, (_, i) => `{"cidr":"10.${i}.0.0/24"}`).join("\n") + '{"cidr":"192.0.2.0/24"}';
const tor = Array.from({ length: 60 }, (_, i) => `10.9.9.${i}`).join("\n") + "\n192.0.2.7";
const kvOf = (docs = {}) => {
  const store = new Map(Object.entries(docs).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  return { store, get: async (key, how) => (store.has(key) ? (how ? JSON.parse(store.get(key)) : store.get(key)) : null), put: async (key, text) => void store.set(key, text) };
};
const envOf = (docs, more) => ({ CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_KV: kvOf(docs), ...more });
async function during(work, lists = {}) {
  const asked = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const { host, pathname } = new URL(url);
    asked.push(String(url));
    if (host === "api.cloudflare.com") return Response.json({ data: ["192.0.2.7", "192.0.2.8"].map((ip) => ({ ip, n: 5, last: S - 60 })) });
    if (host === "isc.sans.edu") return Response.json({ ip: { number: "x", count: 912, attacks: 40, maxdate: "2026-12-24", comment: "<img src=x>" } });
    const body = { "/stamparm/ipsum/master/levels/3.txt": three, "/stamparm/ipsum/master/levels/5.txt": five, "/torbulkexitlist": tor, "/drop/drop_v4.json": four, "/drop/drop_v6.json": '{"cidr":"2001:db8::/32"}', ...lists }[pathname];
    return body ? new Response(body) : new Response("", { status: 404 });
  };
  try {
    return { got: await work(), asked };
  } finally {
    globalThis.fetch = real;
  }
}

test("an address is found on the list it is on, and only as a whole", async () => {
  const env = envOf();
  const { asked } = await during(() => fetchIpsum(env, NOW));
  assert.ok(asked.every((url) => /levels\/[35]\.txt$/.test(url)), "no address is sent");
  for (const [ip, n] of [["198.51.100.1", 5], ["198.51.100.100", 5], ["203.0.113.20", 3], ["203.0.113.200", 3], ["203.0.113.2", 0], ["98.51.100.1", 0], ["2001:db8::1", 0], ["lists 3", 0], ["", 0]]) assert.equal(await onIpsum(env, ip), n, ip);
  for (const text of [null, "", "at 0\n", "<html>"]) assert.equal(findIn(text, "198.51.100.1"), null);
});

test("it is fetched twice a day while it is on, and a broken list replaces nothing", async () => {
  const on = { [KEYS.outside]: { v: 1, ipsum: true } };
  const { got, asked } = await during(async () => [await noteIpsum(envOf(), { now: NOW }), await noteIpsum(envOf(on), { now: NOW + 3600e3 }), await noteIpsum(envOf(on), { now: NOW })]);
  assert.deepEqual([got, asked.length], [["switched off", "not due", "downloaded"], 2]);
  for (const bad of ["", "<html>".repeat(500), "1.2.3.4\n"]) {
    const env = envOf({ ...on, [KEYS.ipsum]: "old" });
    await assert.rejects(during(() => noteIpsum(env, { now: NOW }), { "/stamparm/ipsum/master/levels/3.txt": bad }));
    assert.equal(env.LABYRINTH_KV.store.get(KEYS.ipsum), "old");
  }
});

test("a list comes and goes with its switch", async () => {
  const env = envOf({ [KEYS.badges]: { v: 1, at: S, since: S - 9, ips: { "192.0.2.7": [3, S], "192.0.2.8": [2, S] }, one: { "192.0.2.7": S } } });
  const doc = () => normalizeBadges(JSON.parse(env.LABYRINTH_KV.store.get(KEYS.badges)));
  assert.equal(await setSwitch(env, "drop", false), "");
  assert.deepEqual([doc().ips, doc().at, doc().one], [{ "192.0.2.7": [1, S] }, 0, {}]);
  const off = await during(() => noteBadges(env, { now: NOW }));
  assert.ok(!off.asked.some((url) => url.includes("spamhaus")));
  assert.deepEqual(doc().ips, { "192.0.2.7": [1, S - 60] });
  await setSwitch(env, "tor", false);
  const none = await during(async () => [await noteBadges(env, { now: NOW }), await badgeOne(env, "192.0.2.7", { now: NOW })]);
  assert.deepEqual([none.got, none.asked, doc().ips], [["skipped", "skipped"], [], {}]);
  await setSwitch(env, "drop", true);
  await during(() => noteBadges(env, { now: NOW }));
  assert.deepEqual(doc().ips, { "192.0.2.7": [2, S - 60], "192.0.2.8": [2, S - 60] });
  const { got } = await during(() => setSwitch(env, "ipsum", true));
  assert.deepEqual([got, await onIpsum(env, "198.51.100.1")], ["", 5]);
  await setSwitch(env, "ipsum", false);
  assert.equal(await onIpsum(env, "198.51.100.1"), null);
  assert.match((await during(() => setSwitch(env, "ipsum", true), { "/stamparm/ipsum/master/levels/5.txt": "" })).got, /tried again/);
});

test("SANS is asked like the others, and three services still fit in one run", async () => {
  const env = envOf({ [KEYS.outside]: { v: 1, sans: true } });
  const { asked } = await during(() => lookUp(env, { now: NOW }));
  assert.deepEqual(asked.filter((url) => url.includes("sans")), ["https://isc.sans.edu/api/ip/192.0.2.7?json", "https://isc.sans.edu/api/ip/192.0.2.8?json"]);
  assert.deepEqual(JSON.parse(env.LABYRINTH_KV.store.get(KEYS.others)).ips["192.0.2.7"], { sans: { at: S, reports: 912, targets: 40, last: Date.UTC(2026, 11, 24) / 1000 } });
  assert.deepEqual(cleanSans({ at: "x", targets: null }), { at: 0, reports: 0, targets: 0, last: 0 });
});

test("sources that tell of the same count once, and the score works with any of them off", () => {
  const seen = { total: 1, last: S, days: 1, after: [], marked: 0, attack: 0, login: 0, followed: 0, person: 0, browser: 0 };
  const rate = (more) => score({ seen, tor: false, drop: false, abuse: null, shodan: null, network: "Example", ...more }, S);
  const abuse = { at: S, score: 100, reports: 50, people: 9, usage: "Data Center" };
  const sans = { at: S, reports: 900, targets: 200, last: S };
  assert.deepEqual([rate({}), rate({ sans }), rate({ ipsum: 3 }), rate({ ipsum: 5 }), rate({ abuse })].map((r) => r.score), [0, 50, 35, 50, 90]);
  const all = rate({ abuse, sans, ipsum: 5 });
  assert.equal(all.score, 92, "little more than AbuseIPDB alone");
  assert.equal(all.open, 0, "and none of it leaves");
  assert.equal(rate({ sans: { ...sans, last: S - 100 * 86400 } }).score, 0, "long ago");
  assert.ok(rate({ sans, tor: true }).score < 50, "many share a Tor exit");
  const html = othersPanel({ ip: "192.0.2.7", who: { network: "x" }, listed: () => false, on: { sans: true, ipsum: true, tor: false }, said: { sans }, ipsum: 3, rated: rate({ sans, ipsum: 3 }), now: S });
  for (const part of ["SANS <b>200 targets</b>", "IPsum <b>3+ lists</b>", "Spamhaus <b>no</b>", "https://isc.sans.edu/ipinfo/192.0.2.7", "From what Labyrinth saw and what others know."]) assert.ok(html.includes(part), part);
  assert.ok(!html.includes("Tor <b>"));
  assert.match(html, /Switched off:<\/b> AbuseIPDB, Shodan, Tor/);
});
