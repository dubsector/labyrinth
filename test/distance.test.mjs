// How far away a bot is: what is kept of a visit, and what is said about it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { drawBot } from "../src/bot.js";
import { farOf, readFar, judge, farInWords } from "../src/distance.js";

const cf = (colo, latitude, longitude, clientTcpRtt, more = {}) => ({ colo, latitude: String(latitude), longitude: String(longitude), clientTcpRtt, ...more });
const times = (n, one) => Array.from({ length: n }, () => farOf(one));

test("one number holds the round trip and the way, and nothing is made up", () => {
  assert.deepEqual(readFar(farOf(cf("FRA", 52.5, 13.4, 12))), { ms: 12, km: 450 });
  assert.deepEqual(readFar(farOf(cf("AMS", 52.3, 4.8, 1))), { ms: 1, km: 0 });
  assert.deepEqual(readFar(farOf(cf("SYD", 64, -22, 99999))).ms, 4094);
  assert.ok(readFar(farOf(cf("SYD", 64, -22, 300))).km > 16000);
  assert.deepEqual(readFar(farOf(cf("QQQ", 52.5, 13.4, 12))), { ms: 12, km: null }, "a data center that is not on the list");
  assert.deepEqual(readFar(farOf({ colo: "FRA", clientTcpRtt: 12 })), { ms: 12, km: null }, "no place for the address");
  assert.equal(readFar(farOf(cf("FRA", 0, 0, 12))).km > 5000, true, "zero is a place too");
  assert.deepEqual(readFar(farOf(cf("FRA", 52.5, 13.4, undefined, { clientQuicRtt: 9 }))).ms, 9, "HTTP/3 has a clock of its own");
  for (const none of [undefined, null, {}, cf("FRA", 1, 1, 0), cf("FRA", 1, 1, -4), cf("FRA", 1, 1, "x"), cf("FRA", 1, 1, "")]) assert.equal(farOf(none), 0);
  for (const wrong of [0, -5, NaN, "x", null, undefined, 1, 4096, 1e15]) assert.equal(readFar(wrong), null, String(wrong));
});

test("an answer that comes too soon rules the place out, and a slow one does not", () => {
  // Registered in Brazil, eight milliseconds from Frankfurt.
  const near = judge(times(3, cf("FRA", -23.5, -46.6, 8)));
  assert.equal(near.is, "elsewhere");
  assert.ok(near.least > 90 && near.least < 105);
  assert.match(farInWords(near, "Brazil").join(". "), /^Not really in Brazil\. It answers in 8 ms, and from Brazil at least \d+ ms are needed\.$/);
  assert.notEqual(judge(times(1, cf("FRA", -23.5, -46.6, 8))).is, "elsewhere", "one hit is not enough");
  assert.equal(judge(times(9, cf("FRA", -23.5, -46.6, 210))).is, "fits", "the usual way from there");
  // The middle of a big country stands for all of it.
  assert.equal(judge(times(9, cf("MIA", 37.75, -97.8, 2))).is, "fits");
});

test("a relay is only spoken of when every answer is late", () => {
  const late = cf("AMS", 52.4, 4.9, 290);
  assert.equal(judge(times(3, late)).is, "between");
  assert.match(farInWords(judge(times(3, late)), "Netherlands").join(". "), /^Something may be in between\. It answers in 290 ms, and from the Netherlands about 20 would do\./);
  assert.equal(judge(times(2, late)).is, "", "not after two");
  assert.equal(judge([...times(8, late), farOf(cf("AMS", 52.4, 4.9, 25))]).is, "fits", "one quick answer shows the line is short");
  assert.equal(judge([...times(8, late), farOf(cf("IAD", 52.4, 4.9, 95))]).is, "fits", "at another data center too");
});

test("without a place only the time is said, and without a time nothing", () => {
  assert.deepEqual(farInWords(judge([farOf({ clientTcpRtt: 31 })]), "Japan"), ["", "Answers in 31 ms."]);
  assert.deepEqual(farInWords(judge([farOf(cf("NRT", 35.7, 139.7, 6))]), "Japan"), ["", "Answers in 6 ms, which fits Japan."]);
  assert.equal(farInWords(judge([0, null, undefined])), null);
  assert.equal(judge([]), null);
});

test("the Bot page says it for one address, and what is odd stands out", () => {
  const ip = "203.0.113.5";
  const page = (far, country) => {
    const steps = far.map((one, i) => ({ t: 1798000000 + i, ip, path: "/.env", kind: "env", ms: 1000, stayed: 1, site: "shop.example", far: one }));
    const who = [{ ip, tool: "", ua: "", sig: "", stack: "", headers: "", transport: "", asn: "64500", org: "Example", country, city: "", n: steps.length, ms: 3000, first: 1798000000, last: 1798000009 }];
    return drawBot({ steps, who, did: [], totals: { n: steps.length, ms: 3000 }, origins: [], twins: [], handed: [] }, { ip, bot: "/bot", home: "/" });
  };
  assert.match(page(times(3, cf("FRA", -23.5, -46.6, 8)), "BR"), /<b>Not really in Brazil<\/b>\. It answers in 8 ms/);
  assert.match(page(times(3, cf("AMS", 52.4, 4.9, 290)), "NL"), /<b>Something may be in between<\/b>/);
  assert.match(page(times(3, cf("AMS", 52.4, 4.9, 9)), "NL"), /Answers in 9 ms, which fits the Netherlands\./);
  assert.doesNotMatch(page([0, 0, undefined], "NL"), /Distance/);
});
