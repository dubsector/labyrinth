// Saving tables and downloading the raw data: what leaves the dashboard is
// text scanners chose, on its way into a spreadsheet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { EXPORT_LIB, TABLE_JS, tableTools } from "../src/tables.js";
import { exportQuery, addressRows, columnRows, columnsOf, ADDRESSES } from "../src/export.js";
import { dashboard } from "../src/dashboard.js";
import { render, collect, report, RANGES, REPORT_JS } from "../src/report.js";
import { heading, secure, plain } from "../src/shell.js";
import { dashboardPages } from "../src/store.js";
import { world, answers, runner } from "../tools/fixtures.mjs";

// The very text the page carries, run here: what is tested is what the
// browser gets.
const lib = new Function(`${EXPORT_LIB}; return { csvCell, toCsv, toObjects, toJson, cellValue, ndjsonRows };`)();

test("a CSV field is quoted by RFC 4180, and lines end in CR LF", () => {
  assert.equal(lib.csvCell("plain"), "plain");
  assert.equal(lib.csvCell("a,b"), '"a,b"');
  assert.equal(lib.csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(lib.csvCell("two\nlines"), '"two\nlines"');
  assert.equal(lib.csvCell("cr\rhere"), '"cr\rhere"');
  assert.equal(lib.csvCell(""), "");
  assert.equal(lib.csvCell(null), "");
  assert.equal(lib.csvCell(undefined), "");
  assert.equal(lib.csvCell(" spaced "), " spaced ");
  const csv = lib.toCsv(["Path", "Probes"], [["/.env", 3], ["/a,b", 1]]);
  assert.equal(csv, 'Path,Probes\r\n/.env,3\r\n"/a,b",1\r\n');
  assert.equal(csv.split("\r\n").length, 4, "three lines, each ended");
  assert.ok(!/[^\r]\n/.test(csv), "no bare line feed");
  assert.equal(lib.toCsv(["Only"], []), "Only\r\n");
  assert.equal(lib.toCsv(["A", "B", "C"], [["x"]]), "A,B,C\r\nx,,\r\n", "a short row is padded, not shifted");
});

test("nothing a scanner sent can start a formula in a spreadsheet", () => {
  const hostile = ["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx", '=HYPERLINK("http://evil.example","x")', "=cmd|' /C calc'!A0", "-2+3+cmd|' /C calc'!A0"];
  for (const cell of hostile) {
    const out = lib.csvCell(cell);
    assert.ok(out.startsWith("'") || out.startsWith(`"'`), JSON.stringify(cell));
  }
  assert.equal(lib.csvCell("=1+1"), "'=1+1");
  assert.equal(lib.csvCell('=HYPERLINK("http://evil.example","x")'), `"'=HYPERLINK(""http://evil.example"",""x"")"`);
  assert.equal(lib.csvCell("\rx"), `"'\rx"`);
  // A header is a cell like any other.
  assert.equal(lib.toCsv(["=evil"], [["ok"]]), "'=evil\r\nok\r\n");
  // Harmless text is left exactly as it was.
  for (const cell of ["/.env", "Mozilla/5.0 (X11)", "a=b", "1-2", "x@example.com", "'quoted"]) assert.equal(lib.csvCell(cell), cell);
});

test("numbers stay numbers, in CSV and in JSON", () => {
  assert.equal(lib.csvCell(42), "42");
  assert.equal(lib.csvCell(-7), "-7", "a negative number is a number, not a formula");
  assert.equal(lib.csvCell(0.5), "0.5");
  assert.equal(lib.csvCell(NaN), "");
  assert.equal(lib.csvCell(Infinity), "");
  assert.equal(lib.csvCell("-7"), "'-7", "the same digits as text are text");
  assert.equal(lib.csvCell(true), "true");
  const json = lib.toJson(["IP", "Probes", "Held for (ms)"], [["192.0.2.1", 12, 6800], ["192.0.2.2", 1, null]]);
  assert.deepEqual(JSON.parse(json), [
    { IP: "192.0.2.1", Probes: 12, "Held for (ms)": 6800 },
    { IP: "192.0.2.2", Probes: 1, "Held for (ms)": null },
  ]);
  assert.deepEqual(lib.toObjects(["A", "B"], [["x"]]), [{ A: "x", B: null }]);
  assert.equal(lib.toJson(["A"], []), "[]\n");
});

test("a table cell is read by what its column holds", () => {
  assert.equal(lib.cellValue("n", "1234", "1,234"), 1234);
  assert.equal(lib.cellValue("n", "6800", "6.8s"), 6800);
  assert.equal(lib.cellValue("n", "", ""), null, "a blank in a column of numbers");
  assert.equal(lib.cellValue("n", undefined, "n/a"), "n/a");
  assert.equal(lib.cellValue("n", "=1+1", "x"), "=1+1", "not a number: kept as text, for csvCell to make safe");
  assert.equal(lib.csvCell(lib.cellValue("n", "=1+1", "x")), "'=1+1");
  assert.equal(lib.cellValue("t", "1797775200", "Dec 20, 2:00 PM"), "2026-12-20T14:00:00.000Z");
  assert.equal(lib.cellValue("t", "", "never"), "never");
  assert.equal(lib.cellValue("", undefined, "/.env"), "/.env");
  assert.equal(lib.cellValue("", "45% steady; 55% long", "45% steady55% long"), "45% steady; 55% long");
});

test("raw rows become a CSV with the same rules", () => {
  const text = [
    JSON.stringify({ time: "2026-12-20 14:00:00", ip: "192.0.2.1", path: "/.env", user_agent: "=cmd|' /C calc'!A0", held_ms: 6800, stayed: 1 }),
    "",
    "not json",
    "[1,2]",
    JSON.stringify({ time: "2026-12-20 14:00:05", ip: "192.0.2.2", path: '/a,"b"', user_agent: "curl/8.5.0", held_ms: 0, stayed: 0, extra: "ignored" }),
  ].join("\n");
  const found = lib.ndjsonRows(text + "\n");
  assert.deepEqual(found.headers, ["time", "ip", "path", "user_agent", "held_ms", "stayed"]);
  assert.equal(found.rows.length, 2);
  assert.equal(
    lib.toCsv(found.headers, found.rows),
    "time,ip,path,user_agent,held_ms,stayed\r\n" +
      "2026-12-20 14:00:00,192.0.2.1,/.env,'=cmd|' /C calc'!A0,6800,1\r\n" +
      '2026-12-20 14:00:05,192.0.2.2,"/a,""b""",curl/8.5.0,0,0\r\n'
  );
  assert.deepEqual(lib.ndjsonRows(""), { headers: [], rows: [] });
});

test("the page's script is safe to carry inline", () => {
  for (const script of [EXPORT_LIB, TABLE_JS, REPORT_JS]) {
    assert.ok(!/<\/script/i.test(script) && !script.includes("<!--"));
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/.test(script), "text goes in as text");
  }
  // It parses: a slip in it would otherwise only show in a browser.
  new Function(`${EXPORT_LIB}${TABLE_JS}`.replace(/\bawait\b/g, "void"));
  new Function(REPORT_JS);
});

// ---- the export page -------------------------------------------------------

const SECRET = "k".repeat(40);
const login = { LABYRINTH_ROLE: "dashboard", OIDC_ISSUER: "https://id.test", OIDC_CLIENT_ID: "c", OIDC_CLIENT_SECRET: "s", LABYRINTH_COOKIE_SECRET: SECRET };
// A session cookie as the dashboard signs it.
function sessionCookie(session = { email: "owner@site.test", exp: Math.floor(Date.now() / 1000) + 600 }) {
  const payload = Buffer.from(JSON.stringify(session)).toString("base64url");
  return `labyrinth_session=${encodeURIComponent(`${payload}.${createHmac("sha256", SECRET).update(payload).digest("base64url")}`)}`;
}
// Stands in for the SQL API for one call, and keeps what was sent to it.
async function withSqlApi(answer, run) {
  const real = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, init) => {
    sent.push({ url: String(url), ...init });
    return answer();
  };
  try {
    return [await run(), sent];
  } finally {
    globalThis.fetch = real;
  }
}

test("the export page is listed with the dashboard's other addresses", () => {
  assert.equal(dashboardPages("/lab").export, "/lab/export");
  assert.equal(dashboardPages("").export, "/export");
});

test("a request for the raw data without a session is refused, and asks nothing", async () => {
  const env = { ...login, CF_ACCOUNT_ID: "acct", LABYRINTH_AE_TOKEN: "t" };
  for (const cookie of ["", "labyrinth_session=forged.signature", sessionCookie({ email: "owner@site.test", exp: 1 })]) {
    const [res, sent] = await withSqlApi(
      () => new Response("{}"),
      () => dashboard(new Request("https://s.test/lab/export?what=probes&range=7d", { headers: cookie ? { cookie } : {} }), env)
    );
    assert.equal(res.status, 403, cookie);
    assert.match(await res.text(), /session has ended/);
    assert.equal(res.headers.get("location"), null, "not sent to sign in");
    assert.deepEqual(sent, [], "no query, and no call to the login provider");
  }
  // Without the login configured it stays locked, like every other page.
  assert.equal((await dashboard(new Request("https://s.test/lab/export?what=probes&range=7d"), {})).status, 403);
  // It takes no form.
  const posted = await dashboard(new Request("https://s.test/lab/export?what=probes&range=7d", { method: "POST", body: "x" }), env);
  assert.deepEqual([posted.status, posted.headers.get("allow")], [405, "GET"]);
});

test("the export page checks what, range and site before it asks anything", async () => {
  const env = { ...login, CF_ACCOUNT_ID: "acct", LABYRINTH_AE_TOKEN: "t" };
  const headers = { cookie: sessionCookie() };
  const bad = [
    "",
    "?what=probes",
    "?range=7d",
    "?what=everything&range=7d",
    "?what=probes&range=1y",
    "?what=probes&range=7d%27%20OR%201=1",
    "?what=__proto__&range=7d",
    "?what=probes&range=constructor",
    "?what=probes&range=7d&site=a%27%20OR%20%271%27=%271",
    "?what=probes&range=7d&site=Example.com",
    "?what=misses&range=7d&site=a%20b",
    `?what=probes&range=7d&site=${"a".repeat(101)}`,
  ];
  for (const query of bad) {
    const [res, sent] = await withSqlApi(() => new Response("{}"), () => dashboard(new Request(`https://s.test/lab/export${query}`, { headers }), env));
    assert.equal(res.status, 400, query);
    assert.deepEqual(sent, [], query);
  }
  assert.ok(exportQuery({}, { what: "probes", range: "7d", site: "x'y" }).error);
  assert.ok(exportQuery({}, { what: "probes", range: "7d", site: "" }).text);
});

test("the export page sends one fixed query and hands the answer straight on", async () => {
  const env = { ...login, CF_ACCOUNT_ID: "acct", LABYRINTH_AE_TOKEN: "token", LABYRINTH_IGNORE_IPS: "192.0.2.9, 2001:db8::1" };
  const headers = { cookie: sessionCookie() };
  const lines = '{"time":"2026-12-20 14:00:00","ip":"192.0.2.1","path":"/.env"}\n{"time":"2026-12-20 14:00:05","ip":"192.0.2.2","path":"<script>"}\n';
  const [res, sent] = await withSqlApi(
    () => new Response(lines),
    () => dashboard(new Request("https://s.test/lab/export?what=probes&range=30d&site=shop.example", { headers }), env)
  );
  assert.equal(res.status, 200);
  assert.equal(await res.text(), lines, "the body is passed on untouched");
  assert.equal(res.headers.get("content-type"), "application/x-ndjson; charset=utf-8");
  assert.match(res.headers.get("content-disposition"), /^attachment; filename="labyrinth-probes-30d-shop\.example-\d{4}-\d\d-\d\d\.ndjson"$/);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("x-robots-tag"), "noindex");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, "https://api.cloudflare.com/client/v4/accounts/acct/analytics_engine/sql");
  assert.equal(sent[0].method, "POST");
  assert.equal(sent[0].headers.authorization, "Bearer token");
  assert.equal(
    sent[0].body,
    "SELECT timestamp AS time, index1 AS ip, blob9 AS site, blob1 AS path, blob2 AS decoy, blob3 AS tool, blob4 AS user_agent, blob5 AS asn, " +
      "blob6 AS as_organization, blob7 AS country, blob8 AS city, blob10 AS bot_kind, blob11 AS pacing, blob12 AS client_signature, " +
      "blob13 AS stack_signature, blob14 AS header_names, blob15 AS transport, blob16 AS trap_version, blob17 AS lures_shown, blob18 AS note_token, blob19 AS came_through_token, blob20 AS sent, double2 AS held_ms, double3 AS stayed, " +
      "double4 AS planned_ms, double5 AS doors_passed, double6 AS came_through_lure, double7 AS lure_flags, double8 AS lure_depth, double9 AS lure_weeks_old, double10 AS unknown_name, double11 AS header_values, double12 AS key_shown, double13 AS network_number, double14 AS key_used, double15 AS key_shown_to, double16 AS page_tests, double17 AS lookup_ms, double18 AS parts_named, double19 AS distance, double20 AS payload, double1 AS spot, _sample_interval AS sample_interval FROM labyrinth " +
      "WHERE timestamp > NOW() - INTERVAL '30' DAY AND index1 NOT IN ('192.0.2.9', '2001:db8::1', 'labyrinth-check') AND blob9 IN ('shop.example', 'www.shop.example') ORDER BY time FORMAT JSONEachRow"
  );

  // Misses come from the other dataset, where the site is stored elsewhere;
  // the dataset names come from the settings, checked as plain identifiers.
  const misses = exportQuery({ LABYRINTH_MISS_DATASET: "my_misses", LABYRINTH_DATASET: "x; DROP" }, { what: "misses", range: "24h", site: "example.com" });
  assert.equal(
    misses.text,
    "SELECT timestamp AS time, index1 AS ip, blob8 AS site, blob1 AS path, blob2 AS method, blob3 AS bot_kind, blob4 AS user_agent, blob5 AS asn, " +
      "blob6 AS as_organization, blob7 AS country, blob9 AS client_signature, blob10 AS stack_signature, blob11 AS says_crawler, blob12 AS trap_version, blob13 AS near_lure, " +
      "double2 AS header_values, double3 AS payload, _sample_interval AS sample_interval FROM my_misses WHERE timestamp > NOW() - INTERVAL '1' DAY AND index1 NOT IN ('labyrinth-check') AND blob8 IN ('example.com', 'www.example.com') ORDER BY time FORMAT JSONEachRow"
  );
  assert.match(exportQuery({ LABYRINTH_DATASET: "x; DROP" }, { what: "probes", range: "90d" }).text, / FROM labyrinth WHERE timestamp > NOW\(\) - INTERVAL '90' DAY AND index1 NOT IN \('labyrinth-check'\) ORDER BY /);
  for (const range of Object.keys(RANGES)) assert.ok(exportQuery({}, { what: "probes", range }).text.endsWith("FORMAT JSONEachRow"));

  // At the root of a host of its own, and asked only for the headers: no query.
  const [head, none] = await withSqlApi(
    () => new Response(lines),
    () => dashboard(new Request("https://lab.test/export?what=misses&range=7d", { method: "HEAD", headers }), { ...env, LABYRINTH_DASHBOARD_PATH: "/" })
  );
  assert.equal(head.status, 200);
  assert.match(head.headers.get("content-disposition"), /labyrinth-misses-7d-\d{4}/);
  assert.deepEqual(none, []);
});

test("an export that cannot be fetched says so, as a page and not as a file", async () => {
  const env = { ...login, CF_ACCOUNT_ID: "acct", LABYRINTH_AE_TOKEN: "token" };
  const request = () => new Request("https://s.test/lab/export?what=probes&range=7d", { headers: { cookie: sessionCookie() } });
  const [refused] = await withSqlApi(() => new Response("<b>bad token</b>", { status: 401 }), () => dashboard(request(), env));
  assert.equal(refused.status, 502);
  assert.equal(refused.headers.get("content-disposition"), null);
  const html = await refused.text();
  assert.match(html, /SQL 401/);
  assert.ok(!html.includes("<b>bad token</b>"), "the upstream's words are escaped");
  const [down] = await withSqlApi(() => Promise.reject(new Error("network down")), () => dashboard(request(), env));
  assert.equal(down.status, 502);
  const [unset, sent] = await withSqlApi(() => new Response(""), () => dashboard(request(), login));
  assert.equal(unset.status, 503);
  assert.deepEqual(sent, []);
});

// ---- the pages -------------------------------------------------------------

const now = Math.floor(Date.UTC(2026, 11, 20, 14) / 1000);
const madeUp = (extra = []) => {
  const probes = [...world({ now, probes: 120 }), ...extra];
  return { key: "7d", range: RANGES["7d"], site: "", results: answers(probes) };
};

test("every table on the activity page can be sorted, filtered and saved", () => {
  const html = render(madeUp(), { base: "/lab", exportBase: "/lab/export", now });
  assert.ok(!html.includes("Could not show") && !html.includes("Query failed"));
  const tables = [...html.matchAll(/<table id="([a-z]+)" class="sortable" data-file="(labyrinth-[a-z0-9.-]+)">/g)].map((m) => m[1]);
  assert.deepEqual(tables, ["timeline", "wasted", "lures", "recent", "sources"]);
  for (const id of tables) {
    const tools = html.slice(html.indexOf(`data-for="${id}"`)).split("</div>")[0];
    assert.match(tools, /<input type="search"[^>]*aria-label="Filter this list">/, id);
    assert.match(tools, /role="status">[\d,]+ of [\d,]+ rows</, id);
    assert.match(tools, /<button type="button" class="btn" data-as="csv"[^>]*>CSV<\/button><button type="button" class="btn" data-as="json"[^>]*>JSON<\/button>/, id);
  }
  // Sorting is by real buttons, and the column a table arrives sorted by says so.
  assert.equal((html.match(/<th[^>]*><button type="button"/g) || []).length, (html.match(/<th[ >]/g) || []).length);
  assert.equal((html.match(/aria-sort="(ascending|descending)"/g) || []).length, 5);
  // Times and time spans are saved as values, under a name that gives the unit.
  assert.match(html, /<th data-x="t" data-key="Time \(UTC\)" aria-sort="descending">/);
  assert.match(html, /<th class="num" data-x="n" data-key="Held for \(ms\)">/);
  // The charts keep their text: the timeline as a picture with a name and a
  // table under it, the meter with its number.
  assert.match(html, /role="img" aria-label="Probes per 6 hours; the same numbers are in the table below"/);
  assert.match(html, /class="meter" role="img" aria-label="\d+% of timed probes stayed to the end"/);
  // The headline comes first, then the charts, then the tables, then the raw data.
  const order = ["Bot time wasted", "Probes per 6 hours", "Latest probes", "Busiest IPs", "Raw data, for research"].map((title) => html.indexOf(`<h2>${title}</h2>`));
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), String(order));
});

test("a list the server cut short says so next to its buttons", () => {
  const many = madeUp(world({ now, probes: 400, wide: true, seed: 3 }));
  const html = render(many, { base: "/lab", exportBase: "/lab/export", now });
  assert.match(html, /<span class="cut">Only the latest 300 probes are listed here\./);
  assert.match(html, /<span class="cut">Only the 100 IPs with the most probes are listed here\./);
  assert.ok(!render(madeUp(), { base: "/lab", now }).includes(`class="cut"`));
});

test("the raw data card links to the export page for the range and site in view", () => {
  const data = { ...madeUp(), key: "30d", range: RANGES["30d"], site: "shop.example" };
  const html = render(data, { base: "/", exportBase: "/export", now });
  assert.match(html, /<a class="btn" href="\/export\?what=probes&amp;range=30d&amp;site=shop\.example">NDJSON<\/a>/);
  assert.match(html, /<button type="button" class="btn" data-raw="\/export\?what=misses&amp;range=30d&amp;site=shop\.example" data-file="labyrinth-misses-30d-shop\.example">CSV<\/button>/);
  assert.ok(!render(madeUp(), { base: "/lab", now }).includes("Raw data"), "left out when there is no export page to link to");
});

test("what scanners sent is escaped wherever the activity page shows it", () => {
  const evil = '"><script>alert(1)</script>';
  const probe = { ...world({ now, probes: 1 })[0], path: `/${evil}`, ua: evil, org: evil, city: evil, country: evil, kind: evil, tool: evil, asn: "64999", t: now - 60 };
  const html = render(madeUp([probe, { ...probe, ip: "203.0.113.200" }]), { base: "/lab", exportBase: "/lab/export", now });
  assert.ok(html.includes("&lt;script&gt;alert(1)"));
  assert.ok(!html.includes("<script>alert"));
  assert.ok(!/data-v="[^"]*<script/.test(html));
});

test("report() is collect() then render(), and a failed question only breaks its own card", async () => {
  const results = answers(world({ now, probes: 60 }));
  const options = { dataset: "labyrinth", base: "/lab", exportBase: "/lab/export", range: "7d", site: "", now };
  const whole = await report(runner(results), options);
  assert.equal(whole, render(await collect(runner(results), options), options));
  const data = await collect(async (sql) => {
    if (sql.includes("intDiv(")) throw new Error("<b>boom</b>");
    return runner(results)(sql);
  }, options);
  assert.equal(data.key, "7d");
  const html = render(data, options);
  assert.match(html, /Query failed: &lt;b&gt;boom&lt;\/b&gt;/);
  assert.match(html, /<table id="recent"/);
  // The two made-up followers, told apart by what the record says of them.
  assert.match(html, /<b>1<\/b> of \d+ bots followed a written hint/);
  assert.match(html, /Followed a hint</);
  assert.match(html, /Used a link shown to someone else/);
  // An unknown range or a site that is not a host name falls back, as before.
  const odd = await collect(runner(results), { ...options, range: "1y", site: "x' OR 1=1" });
  assert.deepEqual([odd.key, odd.site], ["7d", ""]);
});

test("the navigation is built in one place, for both layouts", () => {
  const session = { email: 'owner@site.test"><i>' };
  const inSite = heading(session, "/lab", "learn", { learn: 3 });
  assert.match(inSite, /<a href="\/lab">Activity<\/a><a href="\/lab\/live">Live<\/a><a href="\/lab\/learn" aria-current="page">Learning<span class="count">3<\/span><\/a>/);
  assert.match(inSite, /<a href="\/lab\/logout">Sign out<\/a>/);
  assert.match(inSite, /<a href="\/lab\/settings" class="gear" aria-label="Settings"/);
  assert.ok(!inSite.includes("/lab/setup"));
  const bare = heading({ ...session, bare: true, setup: 2 }, "/lab", "setup");
  assert.match(bare, /<nav[^>]*><a href="\/lab\/setup" aria-current="page">Setup<span class="count">2<\/span><\/a><\/nav>/);
  assert.match(heading({ ...session, setup: 1 }, "/lab", "home"), /Sites<\/a><a href="\/lab\/setup">Setup<span class="count">1</);
  assert.match(heading({ ...session, refused: 5 }, "/lab", "home"), /The key stopped working\./);
  assert.ok(inSite.includes("owner@site.test&quot;&gt;&lt;i&gt;") && !inSite.includes("<i>"));
  const ownHost = heading(session, "", "home");
  assert.match(ownHost, /<a href="\/" aria-current="page">Activity<\/a><a href="\/live">Live<\/a><a href="\/learn">Learning<\/a>/);
  assert.match(ownHost, /<a href="\/logout">Sign out<\/a>/);
  assert.ok(!ownHost.includes(`class="count"`));
});

test("a page's script may fetch from its own site and nowhere else", () => {
  assert.match(secure("abc", true)[1], /script-src 'nonce-abc'; connect-src 'self'; /);
  assert.ok(!secure("abc")[1].includes("connect-src"));
  assert.ok(!secure(undefined, true)[1].includes("connect-src"), "no script, nothing to connect");
  for (const policy of [secure()[1], secure("abc")[1], secure("abc", true)[1]]) {
    assert.match(policy, /^default-src 'none'; /);
    assert.ok(!/https?:|\*/.test(policy));
  }
  assert.ok(!plain("Signed out.").includes("<script"));
});

test("the table controls carry only what they are given", () => {
  assert.ok(!tableTools("pacing", 4, { filter: false }).includes("<input"));
  assert.match(tableTools("pacing", 4, { filter: false }), /^<div class="tools" data-for="pacing"><span class="shown" role="status">4 of 4 rows<\/span>/);
});

test("the column guide names every column of every file, and says what it is", () => {
  const rows = columnRows();
  for (const row of rows) assert.ok(row.meaning && row.meaning.length > 8, `${row.file} ${row.column}`);
  const named = (file) => rows.filter((r) => r.file === file).map((r) => r.column);
  for (const file of ["probes", "misses"]) assert.deepEqual(named(file), columnsOf(file).split(", ").map((c) => c.split(" AS ")[1]));
  assert.deepEqual(named("addresses"), ADDRESSES);
});

test("one row per address, joined from what was worked out, without the owner's own", () => {
  const gangs = { v: 1, gangs: [{ id: 3, name: "=1+1", first: 1, last: 2, probes: 5, ms: 5, why: ["marker"], members: { "192.0.2.1": 2, "192.0.2.9": 2 } }] };
  const known = { v: 1, bots: [{ name: "Example", kind: "Scanning service", ips: { "198.51.100.7": ["fake", 1] } }] };
  const badges = { v: 1, ips: { "192.0.2.1": [3, 1], "203.0.113.5": [2, 1] } };
  const returning = { networks: { "192.0.2": 3 } };
  const others = { ips: { "192.0.2.1": { abuse: { score: 100 } } } };
  const rows = addressRows({ gangs, known, badges, returning, others }, (ip) => ip === "192.0.2.9");
  assert.deepEqual(rows.map((r) => r.ip), ["192.0.2.1", "198.51.100.7", "203.0.113.5"]);
  for (const row of rows) assert.deepEqual(Object.keys(row), ADDRESSES, "the same columns in the same order");
  assert.deepEqual(rows[0], { ip: "192.0.2.1", network: "192.0.2", gang_id: 3, gang: "=1+1", gang_why: "marker", known_bot: "", known_kind: "", known_verdict: "", tor_exit: 1, spamhaus_drop: 1, returning_stage: 3 });
  assert.equal(rows[1].known_verdict, "fake");
  assert.deepEqual([rows[2].tor_exit, rows[2].spamhaus_drop], [0, 1]);
  assert.ok(!/abuse|score/.test(JSON.stringify(rows)), "nothing an outside service said");
  const { headers, rows: read } = lib.ndjsonRows(rows.map((r) => JSON.stringify(r)).join("\n"));
  assert.ok(lib.toCsv(headers, read).includes(",'=1+1,"), "a name cannot run in a spreadsheet");
  assert.deepEqual(addressRows({}), []);
});

test("the two small files come from what is stored, to the owner only", async () => {
  const docs = { "labyrinth/badges": { v: 1, ips: { "192.0.2.1": [1, 1], "192.0.2.77": [1, 1] } } };
  const env = { ...login, LABYRINTH_IGNORE_IPS: "192.0.2.77", LABYRINTH_KV: { get: async (key) => docs[key] || null } };
  const ask = (what, headers) => dashboard(new Request(`https://s.test/lab/export?what=${what}`, { headers }), env);
  for (const what of ["addresses", "columns"]) {
    assert.equal((await ask(what, {})).status, 403, what);
    const res = await ask(what, { cookie: sessionCookie() });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-disposition"), new RegExp(`^attachment; filename="labyrinth-${what}-[0-9-]+\\.ndjson"$`));
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    const text = await res.text();
    for (const line of text.trim().split("\n")) JSON.parse(line);
    assert.ok(!text.includes("192.0.2.77"), "the owner's own address is left out");
    if (what === "addresses") assert.ok(text.includes("192.0.2.1"));
  }
});

test("what was chosen on Activity last counts where the address says nothing", async () => {
  const env = { ...login, CF_ACCOUNT_ID: "acct", LABYRINTH_AE_TOKEN: "token" };
  const show = async (query, view) => {
    const cookie = [sessionCookie(), ...(view === undefined ? [] : [`labyrinth_view=${encodeURIComponent(view)}`])].join("; ");
    const [res, sent] = await withSqlApi(() => Response.json({ data: [] }), () => dashboard(new Request(`https://s.test/lab${query}`, { headers: { cookie } }), env));
    assert.equal(res.status, 200);
    return { html: await res.text(), asked: sent.map((s) => String(s.body)).join("\n") };
  };
  const range = (html) => (html.match(/aria-label="Time range">.*?<\/nav>/s)[0].match(/range=(\w+)[^>]*aria-current/) || [])[1];
  assert.equal(range((await show("")).html), "7d", "nothing chosen yet");
  assert.equal(range((await show("", "range=24h")).html), "24h");
  assert.equal(range((await show("?range=30d", "range=24h")).html), "30d", "an address that names one wins");
  const both = await show("", "range=24h&site=shop.example&known=hide");
  assert.match(both.html, /range=24h&amp;site=shop\.example&amp;known=hide" aria-current/);
  assert.ok(!(await show("?range=24h", "range=30d&site=shop.example")).asked.includes("shop.example"), "and wins as a whole");
  for (const bad of ["range=<script>&site=x'%20OR%201", "%", "=".repeat(5000), "range=constructor"]) {
    const { html, asked } = await show("", bad);
    assert.equal(range(html), "7d", bad.slice(0, 20));
    assert.ok(!asked.includes(" OR 1"));
  }
});
