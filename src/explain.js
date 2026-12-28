// What a payload is, in plain words: the product it is made for, the weakness it
// tries, how serious that is, and what it would have done on a machine that has
// it. All of it is written here, and only the dashboard reads it.
//
// A CVE is only ever named when the payload matches the exploit for it. The kind
// of attack alone never gets a number, however likely one is.
import { KINDS, kindIn, opened } from "./attacks.js";

// CVE: [how serious, of 10, since when it is on CISA's list of holes used in real
// attacks, or ""]. From the U.S. National Vulnerability Database, 2026-12-27.
export const CVES = {
  "CVE-2012-1823": [9.8, "2022-03-25"],
  "CVE-2014-6271": [9.8, "2022-01-28"],
  "CVE-2015-2051": [8.8, "2022-02-10"],
  "CVE-2016-20016": [9.8, ""],
  "CVE-2017-10271": [7.5, "2022-02-10"],
  "CVE-2017-17215": [8.8, ""],
  "CVE-2017-18368": [9.8, "2023-08-07"],
  "CVE-2017-5638": [9.8, "2021-11-03"],
  "CVE-2017-9841": [9.8, "2022-02-15"],
  "CVE-2018-10561": [9.8, "2022-03-31"],
  "CVE-2018-10562": [9.8, "2022-03-31"],
  "CVE-2018-13379": [9.8, "2021-11-03"],
  "CVE-2018-20062": [9.8, "2021-11-03"],
  "CVE-2018-7600": [9.8, "2021-11-03"],
  "CVE-2019-16759": [9.8, "2021-11-03"],
  "CVE-2019-18935": [9.8, "2021-11-03"],
  "CVE-2019-19781": [9.8, "2021-11-03"],
  "CVE-2019-2725": [9.8, "2022-01-10"],
  "CVE-2019-9082": [8.8, "2021-11-03"],
  "CVE-2020-14882": [9.8, "2021-11-03"],
  "CVE-2020-17496": [9.8, "2021-11-03"],
  "CVE-2020-25213": [9.8, "2021-11-03"],
  "CVE-2020-5902": [9.8, "2021-11-03"],
  "CVE-2021-21972": [9.8, "2021-11-03"],
  "CVE-2021-26084": [9.8, "2021-11-03"],
  "CVE-2021-26855": [9.1, "2021-11-03"],
  "CVE-2021-3129": [9.8, "2023-09-18"],
  "CVE-2021-34473": [9.1, "2021-11-03"],
  "CVE-2021-41773": [9.8, "2021-11-03"],
  "CVE-2021-42013": [9.8, "2021-11-03"],
  "CVE-2021-44228": [10, "2021-12-10"],
  "CVE-2022-1388": [9.8, "2022-05-10"],
  "CVE-2022-22947": [10, "2022-05-16"],
  "CVE-2022-22963": [9.8, "2022-08-25"],
  "CVE-2022-22965": [9.8, "2022-04-04"],
  "CVE-2022-26134": [9.8, "2022-06-02"],
  "CVE-2022-40684": [9.8, "2022-10-11"],
  "CVE-2022-41040": [8.8, "2022-09-30"],
  "CVE-2023-1389": [8.8, "2023-05-01"],
  "CVE-2023-20198": [10, "2023-10-16"],
  "CVE-2023-22515": [9.8, "2023-10-05"],
  "CVE-2023-22527": [9.8, "2024-01-24"],
  "CVE-2023-38646": [9.8, ""],
  "CVE-2023-46805": [8.2, "2024-01-10"],
  "CVE-2024-21887": [9.1, "2024-01-10"],
  "CVE-2024-23897": [9.8, "2024-08-19"],
  "CVE-2024-27198": [9.8, "2024-03-07"],
  "CVE-2024-3721": [6.3, ""],
  "CVE-2024-4577": [9.8, "2024-06-12"],
  "CVE-2025-53770": [9.8, "2025-07-20"],
  "CVE-2025-55182": [10, "2025-12-05"],
  "CVE-2026-140097": [9.1, "2026-12-11"],
};

// What it would have done: only ever one of these.
export const WOULD = {
  command: "Run the attacker's commands on the machine.",
  load: "Made the machine download a program from the address below and run it. Programs fetched this way usually turn it into another bot, or mine coins on it.",
  test: "Only shown that the hole is there. The real attack comes later, on the machines that answered.",
  call: "Made the machine open a line back to the attacker, who can then type commands on it.",
  read: "Handed over a file of the server, such as its list of users or its settings.",
  database: "Shown or changed what is in the database.",
  door: "Left a page on the server through which the attacker can come back at any time.",
  admin: "Given the attacker an administrator's account.",
  inside: "Made the server open an address that only it can reach, such as the cloud's own list of keys.",
  visitors: "Run the attacker's script in the browser of whoever opens the page next.",
  tool: "Used a tool of the server in the owner's name.",
  model: "Used up AI time that the owner pays for.",
  look: "Shown what there is to ask for. What an attacker does with it comes later.",
  guess: "Let the attacker in, had the password been right.",
  other: "Not clear from what was sent.",
};
const OF_KIND = { log4j: "command", object: "command", xml: "read", upload: "door", code: "command", command: "command", template: "command", database: "database", folder: "read", fetch: "inside", script: "visitors", tool: "tool", model: "model", pair: "admin", guess: "guess", look: "look", prompt: "other", other: "other", hole: "command", test: "test" };

// [product, what the weakness is, its CVE numbers, how the payload looks, what it would have done,
// and what the sender did in one line, where plain.js could not say it from the rest].
// The look is matched against the whole payload in lower case, opened and as it came.
// Several numbers mean that they share an address and the payload does not say which.
const REACT = ["React and Next.js servers", "React2Shell. A packed message for the server's own functions that makes it run what is inside.", ["CVE-2025-55182"], /__proto__[\s\S]{0,300}then|_response[\s\S]{0,200}_prefix|^(?=[\s\S]*?\nnext-action: )[\s\S]*?:constructor\b/, "command"];
const RULES = [
  ["Apache Log4j 2, built into many Java programs", "Log4Shell. A Java program that writes this text to its log with an old Log4j looks up the address in it and loads code from there.", ["CVE-2021-44228"], /\$\{(jndi:|::-j|lower:j|upper:j|env:[^}]{0,40}:-j)/, "command"],
  REACT,
  ["React and Next.js servers", "A look for React2Shell, without an attack in it. A server with that hole answers this request in its own way.", ["CVE-2025-55182"], /\nnext-action: /, "test"],
  ["Vite, a server for building websites, left open to the internet", "Program code in the name of a module. The server runs it while it looks the module up, with everything the developer may do on that machine.", ["CVE-2026-140097"], /\/@id\/__vite-(browser|optional-peer-dep)[^\n]{0,400}?(`|%60|%0a)[^\n]{0,2000}?glob/, "command"],
  ["Vite, a server for building websites, left open to the internet", "Program code in the name of a module. This one opens the lock that keeps the server to its own folder. The requests after it can then read any file of the machine.", ["CVE-2026-140097"], /\/@id\/__vite-(browser|optional-peer-dep)[^\n]{0,400}?(`|%60|%0a)/, "read"],
  ["Vite, a server for building websites, left open to the internet", "A look for the helper that an earlier attack leaves behind. If it is there, it runs whatever it is sent.", [], /^\w+ [^\n ]{0,200}\/_sw_rpc\b/, "command", "Looked for what an earlier attack left behind"],
  ["GraphQL servers, which answer questions about their data", "The standard question for everything such a server offers: its lists, their fields, and what can be changed. A survey, not an attack. Some scanners send it to every site.", [], /^(?![\s\S]*\bmutation\b\s{0,5}[\w({])[\s\S]*?(\b__schema\b|\b__type\s{0,3}\()/, "look", "Asked what a GraphQL server offers"],
  ["A back door on a website that somebody broke into earlier", "A page that runs whatever stands in its address. The sender did not put it there: many bots go around looking for the ones that others left.", [], /^\w+ [^\n ?]{0,200}\.(php\d?|phtml|aspx?|jspx?)\?((cmd|execute|command|shell)=|(c|exec)=(id|whoami|hostname|uname|echo|ls|cat|dir|wget|curl|ping|nslookup|sh|bash|cd|rm|powershell)\b)/, "command", "Looked for a back door that somebody else left"],
  ["WordPress", "An old service of the site that opens any address it is given. It is used to look around inside a network, or to flood somebody else.", [], /^\w+ [^\n ?]{0,200}\/xmlrpc\.php[\s\S]*\bpingback\.ping\b/, "inside"],
  ["WordPress", "The old door for programs that write to the site. It takes many passwords in one request, so it is the favorite place to guess them.", [], /^\w+ [^\n ?]{0,200}\/xmlrpc\.php[\s\S]*\b(wp|metaweblog|blogger|mt)\.\w|^\w+ [^\n ?]{0,200}\/xmlrpc\.php[\s\S]*\bsystem\.multicall\b/, "guess"],
  ["WordPress", "The question which orders the old door for programs takes. Whoever asks usually comes back to guess passwords there.", [], /^\w+ [^\n ?]{0,200}\/xmlrpc\.php[\s\S]*\bsystem\.listmethods\b/, "look", "Asked what the old door of WordPress takes"],
  ["Ethereum wallets and nodes left open", "The question which accounts a wallet holds, or how far it is. Where it answers, somebody tries to send its money away.", [], /"method"\s{0,3}:\s{0,3}"(eth_(accounts|blocknumber|chainid|syncing|getbalance|coinbase)|web3_clientversion|net_(version|listening|peercount))"/, "look", "Looked for an open Ethereum wallet"],
  ["Jenkins, a server that builds software", "Its own page for running program code. It stands open where nobody set a sign-in.", [], /^\w+ \/(jenkins\/)?script(text)?[ ?]/, "command"],
  ["PHPUnit, a testing tool left on a live site", "A test file that runs whatever program code it is sent.", ["CVE-2017-9841"], /\/eval-stdin\.php/, "command"],
  ["Laravel, with its error page Ignition left on", "The error page offers to fix the site by itself, and can be told to change any file.", ["CVE-2021-3129"], /\/_ignition\/(execute-solution|update-config)/, "command"],
  ["Spring Cloud Gateway", "Anybody may add a route, and what is written in a route is run.", ["CVE-2022-22947"], /\/actuator\/gateway\/routes/, "command"],
  ["Spring Cloud Function", "A header that names what to do next is run as program code.", ["CVE-2022-22963"], /spring\.cloud\.function\.routing-expression/, "command"],
  ["Spring, on Java 9 or later", "Spring4Shell. A form field reaches into the program itself and has it write a file.", ["CVE-2022-22965"], /class\.module\.classloader/, "door"],
  ["Apache Struts 2", "A broken content type is put into an error message, and the message is run.", ["CVE-2017-5638"], /content-type: [^\n]{0,200}[%$]\{/, "command"],
  ["Atlassian Confluence", "The address itself is run as a page template.", ["CVE-2022-26134"], /^\w+ \/(\$|%24)(\{|%7b)/, "command"],
  ["Atlassian Confluence", "A form field for creating pages is run as a page template.", ["CVE-2021-26084"], /\/pages\/(createpage|doenterpagevariables|templates2)/, "command"],
  ["Atlassian Confluence", "A page template that takes program code from anybody.", ["CVE-2023-22527"], /\/template\/aui\/text-inline\.vm/, "command"],
  ["Atlassian Confluence", "The first setup can be started again, by anybody, to make a new administrator.", ["CVE-2023-22515"], /\/setup\/setupadministrator|bootstrapstatusprovider/, "admin"],
  ["D-Link home routers", "The router's own setup service runs a command that stands in a header.", ["CVE-2015-2051"], /\/hnap1/, "command"],
  ["Fiber routers with the GPON web page", "The sign-in can be skipped, and the page for testing the line runs commands.", ["CVE-2018-10561", "CVE-2018-10562"], /\/gponform\//, "command"],
  ["TP-Link Archer routers", "The country setting is passed on as a command.", ["CVE-2023-1389"], /\/cgi-bin\/luci\/;stok=[^\n]{0,20}\/locale/, "command"],
  ["TBK video recorders, sold under many names", "A field of the recorder's setup page is passed on as a command.", ["CVE-2024-3721"], /\/device\.rsp\?[^\n]{0,80}mdb/, "command"],
  ["MVPower video recorders", "An address that runs any command it is given.", ["CVE-2016-20016"], /^\w+ \/shell\?/, "command"],
  ["Zyxel routers from some internet providers", "The page that forwards logs passes a field on as a command.", ["CVE-2017-18368"], /\/viewlog\.asp/, "command"],
  ["Huawei home routers", "The service for updates passes a field on as a command.", ["CVE-2017-17215"], /\/ctrlt\/deviceupgrade/, "command"],
  ["Tenda home routers", "Pages of the router that pass their fields on without looking at them. Many models and many holes share these addresses.", [], /^\w+ \/goform\//, "command"],
  ["Fiber modems with a Boa web server", "The sign-in page of the modem, with a name and a password in the address.", [], /^\w+ \/boaform\/admin\/formlogin\b[^\n]{0,300}\b(psd|password)=/, "guess"],
  ["Fiber modems with a Boa web server", "Pages of the modem that pass their fields on without looking at them. Many makers and many holes share these addresses.", [], /^\w+ \/boaform\//, "command"],
  ["Netgear home routers", "A setup page that runs a command given in the address.", [], /^\w+ \/setup\.cgi\?/, "command"],
  ["Oracle WebLogic", "A service that unpacks an object it is sent, without a sign-in.", ["CVE-2017-10271"], /\/wls-wsat\//, "command"],
  ["Oracle WebLogic", "A service that unpacks an object it is sent, without a sign-in.", ["CVE-2019-2725"], /^\w+ \/_async\//, "command"],
  ["Oracle WebLogic", "The console opens without a sign-in when the address is written in a roundabout way.", ["CVE-2020-14882"], /\/console\/(css|images)\/[^\n]{0,40}console\.portal/, "command"],
  ["Microsoft SharePoint, on a company's own server", "ToolShell. A page that unpacks an object it is sent, without a sign-in.", ["CVE-2025-53770"], /\/_layouts\/1[56]\/toolpane\.aspx/, "command"],
  ["Microsoft Exchange, on a company's own server", "The mail server passes a request on to its inner services in its own name.", ["CVE-2021-26855"], /x-beresource|x-anonresource/, "admin"],
  ["Microsoft Exchange, on a company's own server", "The address for setting up mail programs passes requests on to the server's inner services.", ["CVE-2021-34473", "CVE-2022-41040"], /\/autodiscover\/autodiscover\.json[^\n]{0,20}(@|\[mail address)/, "command"],
  ["Telerik parts of older .NET sites", "An upload field that unpacks any object it is sent.", ["CVE-2019-18935"], /telerik\.web\.ui\.webresource\.axd[^\n]{0,20}type=rau/, "command"],
  ["Apache web server 2.4.49 and 2.4.50", "Written in a roundabout way, an address leads out of the folder that is served, to a program that then runs what was sent.", ["CVE-2021-41773", "CVE-2021-42013"], /^\w+ \/(cgi-bin|icons)\/[^\n]{0,20}(%2e|%%32%65|\.%)[^\n]{0,300}\/bin\/\w{0,4}sh\b/, "command"],
  ["PHP's own installer, reached through a careless page", "A page that opens any file by its name is led to the installer, which then writes a file the attacker chose.", [], /pearcmd\b/, "door"],
  ["Apache web server 2.4.49 and 2.4.50", "Written in a roundabout way, an address leads out of the folder that is served.", ["CVE-2021-41773", "CVE-2021-42013"], /^\w+ \/(cgi-bin|icons)\/[^\n]{0,20}(%2e|%%32%65|\.%)/, "read"],
  ["Citrix gateways", "Steps up out of the folder reach files that write to the gateway.", ["CVE-2019-19781"], /\/vpns?\/[^\n]{0,12}\/vpns\//, "command"],
  ["F5 BIG-IP", "The management service lets anybody run commands who sends the right headers.", ["CVE-2022-1388"], /\/mgmt\/tm\/util\/bash/, "command"],
  ["F5 BIG-IP", "Written in a roundabout way, the address of the sign-in opens the pages behind it.", ["CVE-2020-5902"], /\/tmui\/login\.jsp\/\.\.;/, "command"],
  ["Ivanti VPN gateways", "Steps up out of one address skip the sign-in, and a second hole runs commands.", ["CVE-2023-46805", "CVE-2024-21887"], /\/api\/v1\/totp\/user-backup-code\/\.\./, "command"],
  ["Fortinet VPN gateways", "The page for choosing a language hands over any file, with the passwords of who is signed in.", ["CVE-2018-13379"], /\/remote\/fgt_lang\?lang=/, "read"],
  ["PHP on Windows", "A special dash slips settings into PHP from the address, and PHP then runs what was sent.", ["CVE-2024-4577"], /%add\+?|%ad(d|%64)/, "command"],
  ["PHP run in an old way, as CGI", "Settings in the address reach PHP itself, which then runs what was sent.", ["CVE-2012-1823"], /\?-d[+ ]|\?%2dd/, "command"],
  ["ThinkPHP, a toolkit for Chinese websites", "The address can name any function of the program and have it run.", ["CVE-2018-20062", "CVE-2019-9082"], /invokefunction|think\\app/, "command"],
  ["Drupal", "Drupalgeddon 2. A form field that builds part of the page can also have a function run.", ["CVE-2018-7600"], /#post_render|#lazy_builder/, "command"],
  ["vBulletin forums", "A part of the page that runs the code it is given.", ["CVE-2019-16759", "CVE-2020-17496"], /widget_(php|tabbedcontainer)/, "command"],
  ["WordPress with the File Manager plugin", "A test file of the plugin lets anybody upload files.", ["CVE-2020-25213"], /wp-file-manager\/lib\/php\/connector/, "door"],
  ["Old servers that run Bash for a page", "Shellshock. Bash runs what follows a function written in a header.", ["CVE-2014-6271"], /\(\)\s?\{\s?[^}]{0,20}\}\s?;/, "command"],
  ["Metabase", "The key from the first setup still works later, and lets anybody have commands run.", ["CVE-2023-38646"], /\/api\/setup\/validate/, "command"],
  ["TeamCity", "Written in a roundabout way, an address skips the sign-in.", ["CVE-2024-27198"], /\?jsp=\/app\/rest|;\.jsp/, "admin"],
  ["Cisco IOS XE", "The web page of the router lets anybody make an administrator, and what they left answers at this address.", ["CVE-2023-20198"], /\/webui\/logoutconfirm\.html\?logon_hash/, "admin"],
  ["VMware vCenter", "An upload for a plugin that asks for no sign-in.", ["CVE-2021-21972"], /\/ui\/vropspluginui\/rest\/services\/uploadova/, "door"],
  ["Hadoop clusters without a sign-in", "The cluster takes jobs from anybody who can reach it.", [], /\/ws\/v1\/cluster\/apps/, "command"],
  ["Docker without a sign-in", "The service that starts programs takes orders from anybody who can reach it.", [], /^\w+ \/(v1\.\d{1,2}\/)?containers\/create/, "command"],
  ["Selenium without a sign-in", "The service that drives browsers can be told to start any program.", [], /\/wd\/hub\/session/, "command"],
  ["Kubernetes without a sign-in", "The service that runs a cluster takes orders from anybody who can reach it.", [], /^\w+ \/api\/v1\/namespaces/, "command"],
];

const ONLY_ASKS = /^\w+ [^\n ?]{0,200}\?(cmd|c|exec|execute|command|shell)=(id|whoami|hostname|uname( -a)?|echo [\w-]{1,40})( http\/[\d.]+)?(\n|$)/;
// Program code that only makes itself seen: a page with the settings, or a word printed.
// Between the brackets there may only be nothing, a number or one plain word.
const PLAIN = String.raw`(\d{1,20}|'[^'$\x60\\]{0,80}'|"[^"$\x60\\]{0,80}")`;
const ONLY_SHOWS = new RegExp(String.raw`^((<\?(php)?\s{0,9})?phpinfo\(\s{0,3}\d{0,3}\s{0,3}\)|(<\?=|(<\?(php)?\s{0,9})?(echo|print|die|exit|var_dump|print_r)\b)[\s(]{0,5}((md5|sha1|strrev|intval|phpversion|php_uname|getcwd)\(\s{0,3}${PLAIN}?\s{0,3}\)|${PLAIN}|\d[\d\s*+-]{0,20})[\s)]{0,5})\s{0,9};?\s{0,9}(\?>)?$`);
// How a request makes PHP read the body as its program: no attack beside it.
const READS_BODY = /allow_url_include|auto_prepend_file|php:\/\/input/g;
// Of a request without its body: does it carry something itself?
const beside = (raw) => kindIn(raw.split("\n\n")[0].replace(READS_BODY, "")) !== "";
const bodyOf = (text) => (text.split("\n\n").slice(1).join("\n\n") || "").trim();
// A command that does nothing but call a testing service: no other one beside it, and
// nothing of the machine sent along.
const CALLERS = new Set(["curl", "wget", "nslookup", "ping", "dig", "host"]);
const SENDS = /\s-(d|f|t)\b|--(data|form|upload|post|body)|\s-\w{0,6}[dft]\s?@|@[/\w.~-]|\$\(|\x60|\$\{(env|sys|java|hostname|main|ctx)\b|<\(|\/etc\/|\/proc\/|\.env\b|\$[a-z_]\w{2,}/;
// How an address may go on after its host, and nothing glued to it.
const ENDS = /^(?!.*:\/\/)[\w./:?=&%~-]{0,200}[}'")]{0,3}$/;
function onlyCalls(plain, fetches) {
  const hosts = fetches.map((f) => String(f.host).toLowerCase());
  if (SENDS.test(plain) || fetches.some((f) => f.role !== "test")) return false;
  const other = /(?:[;|\n]|&&)\s{0,9}(?:\/\w{1,9}){0,3}\/?([a-z][\w.-]{0,30})(?!\s{0,3}[=:]|[\w.-])/g;
  if (![...plain.matchAll(other)].every(([, word]) => CALLERS.has(word))) return false;
  // Without the call itself, and the word before it, nothing may be left that is an attack.
  const rest = plain.split(/(\s)/).map((word) => (hosts.some((host) => ENDS.test((word.split(host)[1] ?? "<"))) ? "" : word)).join("").replace(/\b(curl|wget|nslookup|ping|dig|host)\b(\s{1,9}-[a-z]{1,3}(\s{0,3}\d{1,3})?){0,4}/g, "");
  return kindIn(rest) === "";
}
// What a rule calls harmless is only believed of a request that carries no attack.
const SOFT = new Set(["look", "test", "guess"]);
const MILD = new Set(["look", "test", "guess", "pair", "prompt", "model", "other", "hole"]);
const fitsKind = (rule, kind) => !SOFT.has(rule[4]) || MILD.has(kind);
// Whether somebody is there, asked with nothing in it: no body, no question, no trick in the way.
const ONLY_KNOCKS = /^(get|head|options|post) \/[\w./~@+-]{0,300}( http\/[\d.]+)?$/;

const words = (score) => (score >= 9 ? "Critical" : score >= 7 ? "High" : score >= 4 ? "Medium" : "Low");

// The rule that fits a request in lower case, or null. Of several the first, and one
// with a number before one without.
function ruleFor(raw, plain, kind = "other") {
  const fits = RULES.filter((rule) => fitsKind(rule, kind) && (rule[3].test(raw) || rule[3].test(plain)));
  // An attack sent the way React takes one, written so that its own rule does not see it.
  if (!fits.length && !MILD.has(kind) && /\nnext-action: /.test(raw)) return REACT;
  return fits.find((r) => r[2].length) || fits[0] || null;
}

// The attacks that do not show in the address alone, by the name they are recorded
// under (exploits.js).
export const BY_NAME = { "React server action": ["React and Next.js servers", ["CVE-2025-55182"]], Log4j: ["Apache Log4j 2", ["CVE-2021-44228"]], ThinkPHP: ["ThinkPHP", ["CVE-2018-20062", "CVE-2019-9082"]] };
// { goes, cves }: the product and the hole a request is for, or null. text is all of what
// was sent. Of a request that was only recorded, path is its address and name what
// the trap took it for.
export function holeOf({ text = "", path = "", name = "" }) {
  const known = Object.keys(BY_NAME).find((word) => String(name).includes(`break-in ${word}`));
  if (known) return { goes: BY_NAME[known][0], cves: BY_NAME[known][1] };
  const raw = (text || `get ${path} `).toLowerCase();
  const rule = ruleFor(raw, opened(raw));
  return rule && rule[2].length ? { goes: rule[0], cves: rule[2] } : null;
}

// A rule by a number that stays the same however many others there are, for what is
// kept or sent on in place of what a bot sent (copy.js). 0: none.
const numberOf = (rule) => {
  let h = 0x811c9dc5;
  for (const c of `${rule[0]}|${rule[3].source}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
  return h || 1;
};
let numbers = null;
const byNumber = () => (numbers ||= new Map(RULES.map((rule) => [numberOf(rule), rule])));
// Another number as soon as any rule is.
export const rulesNumber = () => [...byNumber().keys()].reduce((h, n) => Math.imul(h ^ n, 0x01000193) >>> 0, 0x811c9dc5) || 1;
// What else can be said of one, in a word each.
export const HOW = ["", "shows", "knocks", "theirs", "looks", "tool"];

// row: { kind, text, inner, fetches }. What it is, worked out from the text:
// { kind, outcome, how, rule }, and nothing of the text is in that.
// whole: whether text holds all that was sent. What was cut off could be anything.
export function judged({ kind, text = "", inner = "", fetches = [], said = null, whole = true }) {
  const raw = `${text}\n${inner}`.slice(0, 12000).toLowerCase();
  const plain = opened(raw);
  const rule = ruleFor(raw, plain, kind);
  let did = rule ? rule[4] : OF_KIND[kind] || "command";
  if (did === "command") {
    if (fetches.some((f) => f.role === "load")) did = "load";
    else if (fetches.some((f) => f.role === "test") && whole && onlyCalls(plain, fetches)) did = "test";
    else if (kind !== "log4j" && fetches.some((f) => f.role === "call")) did = "call";
  }
  // Asking a machine for its name or its user does nothing yet.
  const small = text.toLowerCase();
  if (whole && did === "command" && kind === "command" && ONLY_ASKS.test(plain) && !bodyOf(small) && !kindIn(small.split("\n").slice(1).join("\n"))) did = "test";
  const shows = whole && did === "command" && (kind === "code" || kind === "upload") && ONLY_SHOWS.test(bodyOf(small)) && !beside(small);
  const knocks = whole && kind === "hole" && Boolean(rule) && !SOFT.has(did) && ONLY_KNOCKS.test(small.trim()) && !/\.\./.test(small);
  if (shows || knocks) did = "test";
  // An address that leads to its sender asks whether the server opens addresses at all.
  const theirs = !rule && kind === "fetch" && fetches.length > 0 && fetches.every((f) => f.role === "call" || f.role === "test");
  if (theirs) did = "test";
  const how = said && !rule && said.looks ? "looks" : said && !rule && did === "tool" ? "tool" : shows ? "shows" : knocks ? "knocks" : theirs ? "theirs" : "";
  return { kind, outcome: did, how, rule: rule ? numberOf(rule) : 0 };
}

// The words for it. dates: CISA's list as it is now (cisa.js), if there is one.
// Returns { outcome, title, is, goes, cves, did, serious, since }.
const TALKS = {
  looks: "The greeting that AI programs send to a server with tools for them, and the question which tools there are. Asking uses none of them. Scanners do this to find such servers left open.",
  tool: "The language AI programs use with their tools. This one went on after the greeting and used what it was shown.",
};
export function told({ kind, outcome, how = "", rule: number = 0 }, dates = null) {
  const rule = byNumber().get(number) || null;
  const did = Object.hasOwn(WOULD, outcome) ? outcome : "other";
  const known = Object.hasOwn(KINDS, kind) ? KINDS[kind] : KINDS.hole;
  const cves = rule ? rule[2] : [];
  const top = cves.map((id) => CVES[id]).filter(Boolean).sort((a, b) => b[0] - a[0])[0];
  const since = cves.map((id) => (dates ? dates[id] : (CVES[id] || [])[1])).filter(Boolean).sort()[0] || "";
  return {
    outcome: did,
    // Only of one that did no more than that.
    title: rule && rule[5] && SOFT.has(did) ? rule[5] : rule && how === "knocks" ? "knocks" : "",
    is: Object.hasOwn(TALKS, how) ? TALKS[how] : how === "shows" ? `${rule ? rule[1] : "Program code sent to the server."} This one only makes the server show that it ran, and changes nothing. Where it works, the real attack usually follows.` : rule && how === "knocks" ? `${rule[1]} This one only asked whether it is there.` : rule ? rule[1] : how === "theirs" ? "An address of the sender's own, to see whether the server opens it." : known.how,
    goes: rule ? rule[0] : "",
    cves,
    did: WOULD[did],
    serious: top ? `${words(top[0])}, ${top[0].toFixed(1)} of 10` : "",
    since,
  };
}
export const explain = (row, dates = null) => told(judged(row), dates);
