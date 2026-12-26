// The made-up company's mail server, as far as a scanner looks: the redirects,
// headers, offers to sign in and the one public file of an on-premises Exchange.
// Only for a company that is all made up (LABYRINTH_COMPANY_HOSTS), and only on
// its name mail.example.com once that is on the list; its other names send bots
// there. A real site never answers any of this, since scanning services publish
// lists of the mail servers they find.
//
// It never acts like one with a hole in it. The build it gives is a setting with
// the day somebody checked that it is the newest (LABYRINTH_MAIL_BUILD), and runs
// out: after 45 days there is no version to be had here. The old holes get what a
// patched server says.
//
// Nobody gets in. What is typed into the form is not even read; of a header it is
// only looked at which kind it is. No name, password or answer to a challenge is
// kept. The page is the company's own and no copy of any product's.
import { hmac } from "./hmac.js";
import { HTML, escapeHtml } from "./decoys.js";
import { world } from "./world.js";

export const VERSION_FILE = "/ecp/current/exporttool/microsoft.exchange.ediscovery.exporttool.application";
const LOGON = "/owa/auth/logon.aspx";
const FORM = "/owa/auth.owa";
// What sends the visitor to the sign-in page, and what for.
const FRONT = { "/owa": "owa", "/owa/": "owa", "/ecp": "ecp", "/ecp/": "ecp", [FORM]: "owa" };
// Those that ask for a sign-in of their own, and whether a plain one will do.
const SERVICES = new Map([
  ["/autodiscover/autodiscover.xml", true],
  ["/microsoft-server-activesync", true],
  ["/ews/exchange.asmx", false],
  ["/mapi/emsmdb", false],
  ["/mapi/nspi", false],
  ["/rpc", false],
  ["/rpc/rpcproxy.dll", false],
  ["/oab", false],
  ["/powershell", false],
]);
// Asked for by those who try a hole that was closed years ago.
const HOLES = new Set(["/autodiscover/autodiscover.json", "/owa/auth/x.js", "/ecp/y.js", "/ecp/default.flt", "/ecp/program.js", "/ecp/proxylogon.ecp", "/ecp/ddi/ddiservice.svc/getobject", "/ecp/ddi/ddiservice.svc/setobject"]);

const cut = (lower) => (lower.length > 1 ? lower.replace(/\/$/, "") : lower);
export const isExchange = (pathname) => {
  const lower = pathname.toLowerCase();
  return lower === VERSION_FILE || lower === LOGON || Object.hasOwn(FRONT, lower) || SERVICES.has(cut(lower)) || HOLES.has(lower);
};
// Such a server sends whoever asks for anything else in its two folders to the
// sign-in page, save for the folder that page is in.
const inside = (lower) => /^\/(ecp|owa)\//.test(lower) && !lower.startsWith("/owa/auth/");
export const mayBeExchange = (pathname) => isExchange(pathname) || inside(pathname.toLowerCase());
// The same for a request that sends something (sent.js).
export const EXCHANGE_SENDS = { test: mayBeExchange };
// Mail programs ask with an OPTIONS what there is, and are asked to sign in first.
export const isService = (pathname) => SERVICES.has(cut(pathname.toLowerCase()));
// Where it has nothing, it says so in a line of its own and not with a page.
export const nothingHere = () => new Response(null, { status: 404, headers: { "x-powered-by": "ASP.NET", "cache-control": "no-store" } });

// The same for what is bait anywhere else, which such a server has never heard of. It
// is still a probe, and written down as one.
export const NOT_ON_MAIL = { kind: "mail", status: 404, type: "", body: "", full: true, plain: true, late: true, headers: { "x-powered-by": "ASP.NET" } };

const FRESH = 45 * 86400000;
// "15.2.1234.5 2026-12-26": the build, and the day it was checked.
export function buildFrom(said, now) {
  const m = /^\s*(15\.\d{1,2}\.\d{1,5}\.\d{1,4})\s+(\d{4}-\d{2}-\d{2})\s*$/.exec(String(said || ""));
  const age = m ? now - Date.parse(`${m[2]}T00:00:00Z`) : NaN;
  return age >= -86400000 && age <= FRESH ? m[1] : "";
}

// The server's name, the same as on the intranet if one there is for the mail.
const serverName = () => ((world.servers.find(([, use]) => /\bmail\b/i.test(use)) || [`${world.app}-mail-1`])[0]).toUpperCase().slice(0, 15);
const domainName = (home) => home.split(".")[0].toUpperCase().slice(0, 15);

const bytesOf = (text) => {
  const out = [];
  for (const c of text) out.push(c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8);
  return out;
};
const two = (n) => [n & 255, n >> 8];
const four = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24];

// The second message of a Windows sign-in: a number to work with, and the names of
// the server and its domain, which is what those who send the first one are after.
function challenge(home, number) {
  const target = bytesOf(domainName(home));
  const machine = serverName();
  const info = [
    [2, domainName(home)],
    [1, machine],
    [4, `ad.${home}`],
    [3, `${machine.toLowerCase()}.ad.${home}`],
  ].flatMap(([id, value]) => [...two(id), ...two(value.length * 2), ...bytesOf(value)]);
  info.push(0, 0, 0, 0);
  const at = 56;
  const said = [...[..."NTLMSSP"].map((c) => c.charCodeAt(0)), 0, ...four(2), ...two(target.length), ...two(target.length), ...four(at), ...four(0xa2898205), ...number, 0, 0, 0, 0, 0, 0, 0, 0];
  said.push(...two(info.length), ...two(info.length), ...four(at + target.length), 10, 0, ...two(20348), 0, 0, 0, 15, ...target, ...info);
  return btoa(String.fromCharCode(...said));
}

// What sort of sign-in a header is. Only its first bytes are looked at.
function triedWith(request) {
  const [, scheme = "", value = ""] = /^(\w+)\s+(\S{1,16})/.exec(request.headers.get("authorization") || "") || [];
  if (/^basic$/i.test(scheme)) return { how: "plain" };
  if (!/^(ntlm|negotiate)$/i.test(scheme)) return { how: scheme ? "other" : "" };
  let start = "";
  try {
    start = atob(value.slice(0, 16));
  } catch {}
  const step = start.startsWith("NTLMSSP\0") ? start.charCodeAt(8) : 0;
  return { how: step === 1 ? "first" : "second", scheme: /^ntlm$/i.test(scheme) ? "NTLM" : "Negotiate" };
}

const TEXT = "text/plain; charset=utf-8";
const STYLE =
  "body{margin:0;background:#f3f4f6;color:#1f2933;font:16px/1.5 system-ui,sans-serif}main{max-width:22rem;margin:12vh auto;padding:2rem;background:#fff;border:1px solid #d5dae0;border-radius:6px}h1{font-size:1.2rem;margin:0}label{display:block;margin-top:1rem}input{box-sizing:border-box;width:100%;padding:.5rem;font:inherit}button{margin-top:1.2rem;padding:.5rem 1.2rem;font:inherit}.bad{color:#a61b1b}";
function signInPage(host, build, wrong) {
  const name = escapeHtml(world.name);
  // The site itself may have a picture there; there is none here.
  const icon = build ? `<link rel="icon" href="/owa/auth/${build.split(".").slice(0, 3).join(".")}/themes/resources/favicon.ico">\n` : "";
  return (
    `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="robots" content="noindex, nofollow">\n<title>Mail sign-in - ${name}</title>\n${icon}<style>${STYLE}</style>\n</head>\n<body>\n<main>\n<h1>${name}</h1>\n<p>Mail sign-in</p>\n` +
    (wrong ? `<p class="bad">Sign-in failed.</p>\n` : "") +
    `<form method="post" action="${FORM}">\n<input type="hidden" name="destination" value="https://${host}/owa/">\n<input type="hidden" name="flags" value="4">\n<input type="hidden" name="forcedownlevel" value="0">\n` +
    `<label for="username">User name</label>\n<input id="username" name="username" autocomplete="off">\n<label for="password">Password</label>\n<input id="password" name="password" type="password" autocomplete="off">\n<input type="hidden" name="isUtf8" value="1">\n<button type="submit">Sign in</button>\n</form>\n</main>\n</body>\n</html>\n`
  );
}
const versionFile = (build) =>
  `<?xml version="1.0" encoding="utf-8"?>\n<asmv1:assembly xmlns="urn:schemas-microsoft-com:asm.v2" xmlns:asmv1="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">\n` +
  `  <assemblyIdentity name="microsoft.exchange.ediscovery.exporttool.application" version="${build}" publicKeyToken="" language="neutral" processorArchitecture="msil" xmlns="urn:schemas-microsoft-com:asm.v1" />\n  <description asmv2:publisher="Microsoft Corporation" asmv2:product="Microsoft Exchange Server eDiscovery Export Tool" xmlns:asmv2="urn:schemas-microsoft-com:asm.v2" xmlns="urn:schemas-microsoft-com:asm.v1" />\n  <deployment install="false" />\n` +
  `  <dependency>\n    <dependentAssembly dependencyType="install" codebase="microsoft.exchange.ediscovery.exporttool.exe.manifest">\n      <assemblyIdentity name="microsoft.exchange.ediscovery.exporttool.exe" version="${build}" publicKeyToken="" language="neutral" processorArchitecture="msil" type="win32" />\n    </dependentAssembly>\n  </dependency>\n</asmv1:assembly>\n`;

// The answer, or null where such a server has nothing either.
//   mail: { host, here, build } - its address, whether this is it, and the build
//   ctx: { secret, home, ip, now, sent } - sent: something came with the request
export function exchangeDecoy(request, url, mail, { secret, home, ip, now, sent = false }) {
  const lower = url.pathname.toLowerCase();
  const front = lower === "/" && mail.here;
  if (!front && !(mail.here ? mayBeExchange(lower) : isExchange(lower))) return null;
  const base = { "x-feserver": serverName(), "request-id": crypto.randomUUID(), "x-powered-by": "ASP.NET" };
  const made = (status, type, body, more = {}) => ({ kind: "mail", family: "exchange", status, type, body, full: true, plain: status !== 200, ...more, headers: { ...base, ...more.headers } });
  const goTo = (where, more = {}) => made(302, HTML, `<html><head><title>Object moved</title></head><body>\n<h2>Object moved to <a href="${escapeHtml(where)}">here</a>.</h2>\n</body></html>\n`, { quick: true, ...more, headers: { location: where } });
  const signIn = (to, reason) => `https://${mail.host}${LOGON}?url=${encodeURIComponent(`https://${mail.host}/${to}/`)}&reason=${reason}`;

  if (!mail.here) return goTo(`https://${mail.host}${lower}`, { action: "sent on to the mail server" });
  if (front) return goTo("/owa/", { action: "opened the front page" });
  if (lower === FORM && sent) return goTo(signIn("owa", 2), { quick: false, slow: true, late: true, action: "sign-in refused: the form" });
  if (Object.hasOwn(FRONT, lower)) return goTo(signIn(FRONT[lower], 0), { action: "opened the mail" });
  if (lower === LOGON) return made(200, HTML, signInPage(mail.host, mail.build, url.searchParams.get("reason") === "2"), { styled: true, form: true, leads: 0, action: "opened the sign-in page", headers: mail.build ? { "x-owa-version": mail.build } : {} });
  if (lower === VERSION_FILE) return mail.build ? made(200, "application/x-ms-application", versionFile(mail.build), { leads: 0, action: "read the version" }) : null;
  if (inside(lower)) return goTo(signIn(lower.slice(1, 4), 0), { action: HOLES.has(lower) ? "tried an old hole" : "asked for more of the mail" });
  if (HOLES.has(lower)) return lower.endsWith(".json") ? made(400, TEXT, "Bad Request\n", { action: "tried an old hole" }) : made(404, TEXT, "", { late: true, action: "tried an old hole" });
  const plain = SERVICES.get(cut(lower));
  const { how, scheme } = triedWith(request);
  const refused = (offers, more) => made(401, "", "", { offers, late: true, ...more });
  if (how === "first") {
    const number = Array.from(hmac(secret, new TextEncoder().encode(`mail|${ip}|${Math.floor(now / 3600000)}`)).subarray(0, 8));
    return refused([`${scheme} ${challenge(home, number)}`], { quick: true, action: "asked for the server's name" });
  }
  const offers = ["Negotiate", "NTLM", ...(plain ? [`Basic realm="${mail.host}"`] : [])];
  if (!how) return refused(offers, { quick: true, action: "asked how to sign in" });
  return refused(offers, { slow: true, action: `sign-in refused: ${{ plain: "plain", second: "Windows", other: "another kind" }[how]}` });
}
export const exchangeReply = (sent, ctx) => (ctx.mail ? exchangeDecoy(ctx.request, ctx.url, ctx.mail, { secret: ctx.secret, home: ctx.host, ip: ctx.request.headers.get("cf-connecting-ip") || "", now: ctx.seconds * 1000, sent: true }) : null);
