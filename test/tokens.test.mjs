// The seal on a lure's token: the hashing it is made with, what a token says,
// and what cannot be done to one. A token that could be made up or moved
// would let anyone write "this client followed a note" into the records.
import { test } from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { createLures, hmacSha256, sha256, utf8, tokenless, reserved, lureNumber, lureIds, CATALOG } from "../src/lures.js";

const KEY = "a-key-for-the-tests-0123456789abcdef";
const OTHER = "another-key-for-the-tests-fedcba9876543210";
const HOST = "site.test";
const CLIENT = "203.0.113.9";
const NOW = Date.UTC(2026, 11, 25, 12);
const WHO = { host: HOST, ip: CLIENT, now: NOW };
const hexOf = (bytes) => Buffer.from(bytes).toString("hex");

// A generator with a seed, so that a failure can be run again.
function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s;
  };
}

// Every lure's address for one client, by showing it everything there is.
function addresses(lures, who = WHO) {
  const out = {};
  const take = (lure) => {
    for (const lead of (lure && lure.leads) || []) out[lead.id] = lead.path.startsWith("/") ? lead.path : `/admin/${lead.path}`;
    return lure;
  };
  // Which leads a dotenv shows depends on its name, so a few names are asked.
  for (let i = 0; i < 40 && !(out.L1 && out.L2 && out.L7); i++) take(lures.dress({ ...who, kind: "env", name: `.env.${i}` }));
  take(lures.dress({ ...who, kind: "json", name: "config.json" }));
  take(lures.dress({ ...who, kind: "note", name: "handover.md" }));
  out.W = `/ops/handover-${take(lures.dress({ ...who, kind: "index" })).note}`;
  const inside = lures.dress({ ...who, kind: "note", name: "handover.md", via: lures.read(`${out.W}/HANDOVER.md`, who) });
  out.N8 = `${out.W}/nightly-${inside.note}`;
  return out;
}
const tokenIn = (path) => path.match(/[0-9a-f]{20}/g).pop();

test("the hashing is HMAC-SHA-256, the same as the platform's own", async () => {
  // RFC 4231, test cases 1, 2, 3, 6 and 7.
  const cases = [
    ["0b".repeat(20), "4869205468657265", "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7"],
    ["4a656665", "7768617420646f2079612077616e7420666f72206e6f7468696e673f", "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"],
    ["aa".repeat(20), "dd".repeat(50), "773ea91e36800e46854db8ebd09181a72959098b3ef8c122d9635514ced565fe"],
    ["aa".repeat(131), "54657374205573696e67204c6172676572205468616e20426c6f636b2d53697a65204b6579202d2048617368204b6579204669727374", "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54"],
    [
      "aa".repeat(131),
      "5468697320697320612074657374207573696e672061206c6172676572207468616e20626c6f636b2d73697a65206b657920616e642061206c6172676572207468616e20626c6f636b2d73697a6520646174612e20546865206b6579206e6565647320746f20626520686173686564206265666f7265206265696e6720757365642062792074686520484d414320616c676f726974686d2e",
      "9b09ffa71b942fcb27635fbcd5b0e944bfdc63644f0713938a7f51535c3a35e2",
    ],
  ];
  for (const [key, data, want] of cases) assert.equal(hexOf(hmacSha256(Buffer.from(key, "hex"))(Buffer.from(data, "hex"))), want);
  assert.equal(hexOf(hmacSha256(utf8("Jefe"))(utf8("what do ya want for nothing?"))), cases[1][2], "RFC 4231 case 2, as text");
  assert.equal(hexOf(sha256(utf8("abc"))), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");

  // Random keys and messages of every length that matters: empty, around one
  // block and two, and a key longer than a block.
  const next = seeded(20261225);
  const bytes = (length) => Uint8Array.from({ length }, () => next() & 255);
  let checked = 0;
  for (let i = 0; i < 3000; i++) {
    const key = bytes(i < 200 ? i : next() % 150);
    const message = bytes(i < 400 ? i % 200 : next() % 700);
    const imported = await webcrypto.subtle.importKey("raw", key.length ? key : new Uint8Array(1), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const want = new Uint8Array(await webcrypto.subtle.sign("HMAC", imported, message));
    // An empty key and a key of one zero byte are the same key to HMAC, which
    // pads with zeros; the platform will not import an empty one.
    assert.equal(hexOf(hmacSha256(key)(message)), hexOf(want), `key of ${key.length} bytes, message of ${message.length}`);
    checked++;
  }
  assert.equal(checked, 3000);
  // One key made ready is used for many messages, in any order.
  const mac = hmacSha256(utf8(KEY));
  const first = hexOf(mac(utf8("one")));
  mac(utf8("two".repeat(100)));
  assert.equal(hexOf(mac(utf8("one"))), first);

  for (const text of ["", "plain", "caf\u00e9", "\u20ac 12", "\ud83d\ude00 smile", "half \ud83d", "\udc00 other half", "x".repeat(300)]) {
    assert.deepEqual([...utf8(text)], [...new TextEncoder().encode(text)], JSON.stringify(text));
  }
});

test("a token says what it was made for, and comes back from its own address", () => {
  const lures = createLures({ key: KEY, mode: "full" });
  const paths = addresses(lures);
  assert.deepEqual(Object.keys(paths).sort(), ["L1", "L2", "L3", "L4", "L5", "L6", "L7", "N8", "W"]);
  for (const [id, path] of Object.entries(paths)) {
    const via = lures.read(path, WHO);
    assert.ok(via && !via.miss, `${id} ${path}`);
    assert.deepEqual([via.id, via.n, via.sameClient, via.ageEpochs, via.token], [id, lureNumber(id), true, 0, tokenIn(path)], id);
    assert.equal(via.hop, id.startsWith("L") ? 1 : 0, id);
    assert.equal(via.reader, id === "W" || id === "N8", id);
    assert.equal(via.path, path.replace(/[0-9a-f]{20}/g, "{t}"), "written down without its token");
    assert.match(tokenIn(path), /^[0-9a-f]{20}$/);
  }
  assert.equal(new Set(Object.values(paths).map(tokenIn)).size, 9, "each lure has a token of its own");

  // The layout, worked out here from the description in lures.js. If this
  // stops matching, tokens already handed out stop being recognised.
  const mac = hmacSha256(hmacSha256(utf8(KEY))(utf8("labyrinth lure v1")));
  const keyed = (purpose, bytes) => mac(Uint8Array.of(purpose, ...bytes));
  const seal = (host, payload) => {
    const tag = keyed(1, [...utf8(host), 0, ...payload]).subarray(0, 4);
    const pad = keyed(2, tag);
    return hexOf(payload.map((byte, i) => byte ^ pad[i])) + hexOf(tag);
  };
  const via = lures.read(paths.L4, WHO);
  const payload = (n, hop, week = via.week, tag = via.tag) => [n, hop, week >> 8, week & 255, tag >> 8, tag & 255];
  assert.equal(seal(HOST, payload(4, 1)), tokenIn(paths.L4));
  const client = keyed(3, utf8("203.0.113"));
  assert.equal(via.tag, (client[0] << 8) | client[1], "the tag is the network's, not the address's");
  const vault = (token) => lures.read(`/exports/vault-${token}.json`, WHO);
  assert.equal(vault(seal(HOST, payload(4, 1))).id, "L4");
  assert.equal(vault(seal(HOST, payload(4, 3))).hop, 3);

  // A lure the catalog does not have, a lure in another's place, a depth no
  // lead has, the spare bits of the second byte in use: each sealed with the
  // right key, and each refused.
  for (const made of [payload(99, 1), payload(0, 1), payload(6, 1), payload(10, 0), payload(4, 0), payload(4, 4), payload(4, 7), payload(4, 9), payload(4, 129)]) {
    assert.deepEqual(vault(seal(HOST, made)), { miss: true, near: made[0] === 10, path: "/exports/vault-{t}.json" }, String(made));
  }
  // Sealed for another host, or with another key.
  assert.equal(vault(seal("other.test", payload(4, 1))).miss, true);
  assert.equal(vault(seal(HOST, payload(4, 1)).replace(/.$/, (c) => (c === "0" ? "1" : "0"))).miss, true);

  // The date in an address is the one its week prints, and no other.
  const dated = paths.L1.match(/db-(\d{8})-/)[1];
  for (const other of ["00000000", "20261216", String(Number(dated) + 1), "99999999"]) {
    assert.equal(lures.read(paths.L1.replace(dated, other), WHO).miss, true, other);
    assert.equal(lures.read(paths.L7.replace(dated, other), WHO).miss, true, other);
  }
});

test("a token cannot be changed, moved to another host, or moved to another lure", () => {
  const lures = createLures({ key: KEY, mode: "full" });
  const paths = addresses(lures);
  let tried = 0;
  for (const [id, path] of Object.entries(paths)) {
    const token = tokenIn(path);
    // Every digit, changed to every other digit.
    for (let at = 0; at < 20; at++) {
      for (const digit of "0123456789abcdef") {
        if (digit === token[at]) continue;
        const changed = path.replace(token, token.slice(0, at) + digit + token.slice(at + 1));
        const got = lures.read(changed, WHO);
        assert.ok(got && got.miss === true, `${id} with digit ${at} changed`);
        // A changed token in the folder a good one names is still the good
        // one's near miss; anywhere else it is nothing.
        if (id !== "N8") assert.equal(got.near, false, `${id} with digit ${at} changed`);
        tried++;
      }
    }
    // Another host, and the same host written another way.
    for (const host of ["other.test", "site.test.", "www.site.test", "site.tes", "", "[2001:db8::1]", "a".repeat(300)]) assert.equal(lures.read(path, { ...WHO, host }).miss, true, `${id} on ${host.slice(0, 20)}`);
    assert.equal(lures.read(path, { ...WHO, host: "SITE.Test" }).id, id, "a host is the same host in capitals");
    // In capitals it is not a token.
    assert.equal(lures.read(path.replace(token, token.toUpperCase()), WHO).miss, true);
  }
  assert.equal(tried, 9 * 20 * 15);

  // Each token in every other lure's place.
  const places = {
    L1: (t, d) => `/backups/db-${d}-${t}.sql`,
    L2: (t) => `/backups/nightly-${t}/`,
    L3: (t, d) => `/admin/db-${d}-${t}.sql`,
    L4: (t) => `/exports/vault-${t}.json`,
    L6: (t) => `/backups/failed-${t}/dump.sql`,
    L7: (t, d) => `/releases/${d}-${t}/.env`,
    W: (t) => `/ops/handover-${t}`,
    N8: (t) => `${paths.W}/nightly-${t}`,
  };
  const dated = paths.L1.match(/db-(\d{8})-/)[1];
  // L1, L3 and L5 are the same file name: the first and the last only in
  // the one folder, the middle one wherever a listing put it.
  const same = (id, place) => id === place || (place === "L1" && (id === "L3" || id === "L5"));
  for (const [id, path] of Object.entries(paths)) {
    for (const [place, make] of Object.entries(places)) {
      const got = lures.read(make(tokenIn(path), dated), WHO);
      if (same(id, place)) assert.equal(got.id, id, `${id} in its own place`);
      else assert.equal(got.miss, true, `${id} in the place of ${place}`);
    }
  }
  // The second note's folder only inside the first note's, for the same client.
  const stranger = addresses(lures, { ...WHO, ip: "198.51.100.77" });
  assert.equal(lures.read(`${paths.W}/nightly-${tokenIn(stranger.N8)}`, WHO).miss, true);
  assert.equal(lures.read(`${stranger.W}/nightly-${tokenIn(paths.N8)}`, WHO).miss, true);
  assert.equal(lures.read(stranger.N8, WHO).id, "N8", "its own folder, whoever asks");
});

test("a token is for one network and one week, and says so when it comes back", () => {
  const lures = createLures({ key: KEY, mode: "full" });
  const paths = addresses(lures);
  // The same again for the same client, for a neighbour in its /24, and
  // from a second copy of the Worker.
  assert.deepEqual(addresses(lures), paths);
  assert.deepEqual(addresses(lures, { ...WHO, ip: "203.0.113.200" }), paths);
  assert.deepEqual(addresses(createLures({ key: KEY, mode: "full" })), paths);
  assert.deepEqual(addresses(lures, { ...WHO, now: NOW + 3600 * 1000 }), paths, "an hour later");
  // Another network, another host, another key, another week: other tokens.
  for (const [what, other] of [
    ["network", addresses(lures, { ...WHO, ip: "203.0.114.9" })],
    ["IPv6 network", addresses(lures, { ...WHO, ip: "2001:db8:12::9" })],
    ["host", addresses(lures, { ...WHO, host: "other.test" })],
    ["key", addresses(createLures({ key: OTHER, mode: "full" }))],
    ["week", addresses(lures, { ...WHO, now: NOW + 7 * 86400 * 1000 })],
  ]) {
    for (const id of Object.keys(paths)) assert.notEqual(tokenIn(other[id]), tokenIn(paths[id]), `${id} for another ${what}`);
  }
  assert.deepEqual(addresses(lures, { ...WHO, ip: "2001:db8:12:ffff::1" }), addresses(lures, { ...WHO, ip: "2001:db8:12::9" }), "one /48");

  // Asked for from somewhere else, a token still opens, and says it was not
  // made for whoever is asking.
  for (const id of Object.keys(paths)) {
    assert.equal(lures.read(paths[id], { ...WHO, ip: "203.0.113.77" }).sameClient, true, id);
    assert.equal(lures.read(paths[id], { ...WHO, ip: "198.51.100.4" }).sameClient, false, id);
    assert.equal(lures.read(paths[id], { ...WHO, ip: "" }).sameClient, false, id);
  }
  // It never runs out, and its age is counted in weeks.
  for (const [weeks, age] of [[0, 0], [1, 1], [2, 2], [30, 30], [520, 520]]) {
    const via = lures.read(paths.W, { ...WHO, now: NOW + weeks * 7 * 86400 * 1000 });
    assert.deepEqual([via.id, via.ageEpochs], ["W", age]);
  }
  assert.equal(lures.read(paths.W, { ...WHO, now: NOW - 21 * 86400 * 1000 }).ageEpochs, 0, "a clock that runs behind does not make a token old");
  // The week does not turn for every network at the same moment.
  const turns = new Set();
  for (let i = 0; i < 30; i++) {
    const who = { ...WHO, ip: `198.51.${i}.1` };
    let hour = 0;
    const first = tokenIn(addresses(lures, who).W);
    while (hour < 24 * 8 && tokenIn(`/x-${lures.dress({ ...who, kind: "index", now: NOW + hour * 3600 * 1000 }).note}`) === first) hour++;
    assert.ok(hour > 0 && hour <= 24 * 7, `turned after ${hour} hours`);
    turns.add(hour);
  }
  assert.ok(turns.size >= 20, `${turns.size} different moments for 30 networks`);
});

test("an old key is still read, and nothing is made with it", () => {
  const before = createLures({ key: KEY, mode: "full" });
  const after = createLures({ key: OTHER, oldKey: KEY, mode: "full" });
  const alone = createLures({ key: OTHER, mode: "full" });
  const old = addresses(before);
  const fresh = addresses(after);
  for (const id of Object.keys(old)) {
    if (id === "N8") continue;
    assert.equal(after.read(old[id], WHO).id, id, `${id} from before the key changed`);
    assert.equal(alone.read(old[id], WHO).miss, true, `${id} once the old key is gone`);
    assert.equal(after.read(fresh[id], WHO).id, id);
    assert.equal(before.read(fresh[id], WHO).miss, true, `${id} is made with the new key`);
    assert.equal(alone.read(fresh[id], WHO).id, id);
  }
  assert.deepEqual(fresh, addresses(alone), "what is made does not depend on the old key");
  // An old key by itself is no key.
  assert.equal(createLures({ oldKey: KEY, mode: "full" }).mode, "off");
});

test("no key, a short key or the switch at off: no lures, and nothing where a lure would be", () => {
  const paths = addresses(createLures({ key: KEY, mode: "full" }));
  const none = [{}, { key: "" }, { key: "short" }, { key: "k".repeat(31) }, { key: 12345678901234567890123456789012345 }, { key: null, mode: "full" }, { key: KEY, mode: "off" }, { oldKey: KEY }];
  for (const options of none) {
    const lures = createLures(options);
    assert.equal(lures.mode, "off", JSON.stringify(options));
    for (const kind of ["env", "json", "note", "sql", "index", "yml", "php"]) assert.equal(lures.dress({ ...WHO, kind, name: "handover.md" }), null, kind);
    for (const path of Object.values(paths)) assert.deepEqual(lures.read(path, WHO), { miss: true, near: false, path: tokenless(path) }, path);
    for (const path of [`/ops/handover-${"0".repeat(20)}`, `/handover-${"0".repeat(20)}`]) assert.equal(lures.read(path, WHO).miss, true, path);
    for (const path of ["/", "/ops/", "/ops/.env", "/.env", "/admin/", "/about", `/${tokenIn(paths.W)}`, "/operations"]) assert.equal(lures.read(path, WHO), null, path);
  }
  assert.equal(createLures({ key: "k".repeat(32) }).mode, "notes", "32 characters are enough, and notes are the default");
  for (const mode of [undefined, "", "notes", "NOTES", "yes", "1", "all"]) assert.equal(createLures({ key: KEY, mode }).mode, "notes", String(mode));
  assert.equal(createLures({ key: KEY, mode: "full" }).mode, "full");
});

test("random strings are never tokens, wherever they are put", () => {
  const lures = createLures({ key: KEY, mode: "full" });
  const paths = addresses(lures);
  const dated = paths.L1.match(/db-(\d{8})-/)[1];
  const good = tokenIn(paths.W);
  const templates = [
    (t) => `/backups/db-${dated}-${t}.sql`,
    (t) => `/admin/config/db-${dated}-${t}.sql`,
    (t) => `/backups/nightly-${t}/`,
    (t) => `/backups/nightly-${t}/db-${dated}.sql`,
    (t) => `/exports/vault-${t}.json`,
    (t) => `/backups/failed-${t}/dump.sql`,
    (t) => `/releases/${dated}-${t}/.env`,
    (t) => `/ops/handover-${t}`,
    (t) => `/ops/handover-${t}/prod.env`,
    (t) => `/ops/handover-${good}/nightly-${t}/`,
    (t) => `/handover-${t}`,
    (t) => `/${t}`,
  ];
  const next = seeded(4231);
  const digits = "0123456789abcdef";
  let accepted = 0;
  let near = 0;
  let tried = 0;
  for (let i = 0; i < 300000; i++) {
    let token = "";
    for (let k = 0; k < 5; k++) {
      const r = next();
      token += digits[r & 15] + digits[(r >>> 4) & 15] + digits[(r >>> 8) & 15] + digits[(r >>> 12) & 15];
    }
    for (let k = 0; k < templates.length; k++) {
      const got = lures.read(templates[k](token), WHO);
      tried++;
      if (got && !got.miss) accepted++;
      // The one with a good token in front of the random one is a near miss
      // on the good one's account, every time.
      else if (got && got.near && k !== 9) near++;
    }
  }
  assert.deepEqual([tried, accepted, near], [300000 * templates.length, 0, 0]);
});

test("hex that is not a lure's is never looked into", () => {
  const lures = createLures({ key: KEY, mode: "full" });
  const paths = addresses(lures);
  // Each of these has a real, valid token of a note inside it. If the token
  // were looked for anywhere in a path, each would come back as a near miss.
  // They come back as nothing at all, and go on to the ordinary bait list.
  for (const token of [tokenIn(paths.W), tokenIn(paths.N8), tokenIn(paths.L4)]) {
    const uuid = `${token.slice(0, 8)}-${token.slice(8, 12)}-${token.slice(12, 16)}-${token.slice(16, 20)}-${token.slice(0, 12)}`;
    const never = [
      `/assets/app.${token}.js`,
      `/assets/${token}.js`,
      `/static/css/main-${token}.css`,
      `/_next/static/chunks/${token}-${token.slice(0, 16)}.js`,
      `/img/logo.${token}.png`,
      `/api/items/${uuid}`,
      `/${uuid}`,
      `/files/${token.slice(0, 12)}`,
      `/commit/${token}${token}`,
      `/.git/objects/${token.slice(0, 2)}/${token.slice(2)}${token}`,
      `/repo/tree/${token}${token}/src`,
      `/x${token}`,
      `/${token}x`,
      `/${token}0`,
      `/a${token}/`,
      `/handover_${token}`,
      `/xhandover-${token}`,
      `/download?id=${token}`.split("?")[0],
    ];
    for (const path of never) assert.equal(lures.read(path, WHO), null, path);
  }
  // A path too long to be bait is not read at all, whatever is in it.
  const long = `/ops/handover-${tokenIn(paths.W)}/${"a/".repeat(260)}`;
  assert.ok(long.length > 512);
  assert.equal(lures.read(long, WHO), null);
  for (const fill of ["0123456789abcdef0123/", "/", "handover-", "db-20261215-"]) {
    const path = `/${fill.repeat(Math.ceil(16384 / fill.length))}`;
    const started = performance.now();
    for (let i = 0; i < 1000; i++) assert.equal(lures.read(path, WHO), null);
    assert.ok(performance.now() - started < 1000, "a thousand long paths in well under a second");
  }
  // The longest path that is read, made of nothing but candidates.
  for (const fill of ["0123456789abcdef0123/", "handover-0123456789abcdef0123/", "/"]) {
    const path = `/${fill.repeat(40)}`.slice(0, 512);
    const started = performance.now();
    for (let i = 0; i < 1000; i++) lures.read(path, WHO);
    assert.ok(performance.now() - started < 1000, fill);
  }
});

test("what is written down about a lure comes from the catalog", () => {
  assert.deepEqual(CATALOG.map((lure) => lure.id), ["L1", "L2", "L3", "L4", "L5", "L6", "L7", "W", "N1", "N2", "N3", "N4", "N5", "N8", "P1"]);
  assert.equal(new Set(CATALOG.map((lure) => lure.n)).size, CATALOG.length);
  for (const lure of CATALOG) {
    assert.ok(Number.isInteger(lure.n) && lure.n >= 1 && lure.n <= 255, lure.id);
    assert.deepEqual([lureNumber(lure.id), lureNumber(lure.n)], [lure.n, lure.n]);
    assert.equal(lure.rung, lure.id === "P1" ? "P" : lure.id.startsWith("L") ? (lure.n >= 6 ? "B" : "C") : "A");
  }
  const hostile = `${"../".repeat(40)}<script>alert(1)</script>${"A".repeat(80)}`.slice(0, 200);
  assert.equal(hostile.length, 200);
  for (const value of [hostile, "", "L8", "L9", "N6", "N7", "l1", " L1", "L1 ", "__proto__", "constructor", "toString", 0, 8, 9, 16, 99, -1, 1.5, NaN, Infinity, null, undefined, {}, [], ["L1"], true, "1", "10"]) {
    assert.equal(lureNumber(value), 0, String(value).slice(0, 30));
  }
  assert.deepEqual(lureIds(["N2", "L1", hostile, "L1", "nope", 7, null, "N8", "__proto__"]), ["N2", "L1", "N8"]);
  assert.deepEqual(lureIds("N2,L1"), []);
  assert.deepEqual(lureIds(Array.from({ length: 500 }, () => "L1")), ["L1"]);

  // A path as it is stored, and the paths that can never be bait.
  const t = "0123456789abcdef0123";
  const table = [
    [`/ops/handover-${t}`, "/ops/handover-{t}"],
    [`/ops/handover-${t}/nightly-${t}/db-20261215.sql`, "/ops/handover-{t}/nightly-{t}/db-20261215.sql"],
    [`/backups/db-20261215-${t}.sql`, "/backups/db-20261215-{t}.sql"],
    [`/admin/config/db-20261215-${t}.sql`, "/admin/config/db-20261215-{t}.sql"],
    [`/backups/nightly-${t}/`, "/backups/nightly-{t}/"],
    [`/backups/failed-${t}/dump.sql`, "/backups/failed-{t}/dump.sql"],
    [`/exports/vault-${t}.json`, "/exports/vault-{t}.json"],
    [`/releases/20261215-${t}/.env`, "/releases/20261215-{t}/.env"],
    [`/handover-${t}`, "/handover-{t}"],
  ];
  for (const [path, stored] of table) {
    assert.equal(tokenless(path), stored);
    assert.ok(reserved(path) && reserved(stored) && reserved(path.toUpperCase()), path);
  }
  for (const path of ["/ops", "/ops/", "/OPS", "/ops/anything/at/all", "/x/{t}", "/admin/db-20261215-{t}.sql"]) assert.ok(reserved(path), path);
  for (const path of ["/", "/.env", "/admin/", "/backups/", "/backups/db.sql", "/operations", "/opsx", "/shop/ops", `/${t}`, `/assets/app.${t}.js`, "/exports/vault.json", "/releases/"]) {
    assert.ok(!reserved(path), path);
    assert.equal(tokenless(path), path);
  }
  assert.equal(tokenless(`/${"a".repeat(600)}`).length, 512, "never longer than a path can be");
});
