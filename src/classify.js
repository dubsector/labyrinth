// Sorts Labyrinth probes by what they were after, what sent them, and gives
// clients their fingerprints. Dependency-free. It runs when the dashboard is read, so changing
// a rule here also relabels the probes already recorded, and when a probe
// arrives, where the kind of bot decides how it is paced. These are readings of
// what little a request gives away, so the labels claim no more than that.
import { keptFor } from "./kept.js";
import { selfName } from "./self-name.js";
import { labelFor, learnedBait } from "./rules.js";
import { makerIn } from "./makers.js";

// First match wins, so the more telling patterns come first.
const TARGETS = [
  // Known holes, by the address each is reached through.
  [/;\/(web|meta)-inf\/|\/eval-stdin\.php$|\/_ignition\/execute-solution|\/_layouts\/(\d+\/)?toolpane\.aspx|\/@id\/__vite-browser|\/@fs\/|\/telerik\.web\.ui|\/proc\/self\//, "Break-in attempts"],
  // Programs other attackers leave behind on a site they got into, by the names those are known for.
  [/(^|\/)(spinstall\d*|spinstaller|alfa(-rex)?|alfacgiapi|wso\d*|c99|r57|b374k|0byt3m1n1|mah|ioxi-o|lufix|goods|radio|lock360|gecko|gel|epinyins|randkeyword|hehe|ok|mini|tiny|simple|shell|cmd|up|upload(er)?|bs\d*|sx|st|xx)\.(php\d?|phtml|aspx?|jspx?)$/, "Planted backdoors"],
  [/(^|\/)\.(git|svn|hg|bzr|github\/workflows|gitlab|circleci|vite|vscode|idea)(\/|$)|(^|\/)\.(gitmodules|gitconfig|gitignore|gitattributes|gitlab-ci\.yml|dockerignore|travis\.yml)$|(^|\/)[a-z0-9_.-]*\.git(\.bak)?(\/|$)|(^|\/)(cvs\/(root|entries|repository)$|_darcs\/)|\.(js|css|ts)\.map$/, "Source code"],
  [/(^|\/)(wp-|xmlrpc\.php)/, "WordPress"],
  [/^\/(owa|ecp|ews|mapi|oab|autodiscover|microsoft-server-activesync)(\/|$)/, "Mail server"],
  [
    /(^|\/)(([a-z0-9_-]+)?\.env\d*([._-][a-z0-9.]+)?~?$|\.envs\/|_environment$|\.(dev\.vars|envrc|flaskenv|firebaserc|ftpconfig|my\.cnf|dockercfg|composer-auth\.json|s3cfg|boto|pypirc|e?smtprc|msmtprc|vault-token)$|\.(aws|ssh|docker|composer|terraform|dbeaver|kube|azure)(\/|$)|\.[a-z]*_history$|(boto\.cfg|robomongo\.json|sftp-config\.json|credentials\.yml\.enc|(client[-_]?secrets?|credentials|secrets?|tokens?|passwords?|api[-_]?keys?)\.(json|txt|js|ya?ml)[-_~a-z0-9]*|[a-z0-9_-]*(key|keyfile|(^|_)sa)\.json|(ssh|logins|vps|servers|dedi)\.txt|(wp2shell_)?opt_woocommerce_stripe\w*)$|(^|\/)((auth|keys?|tokens?|account|[a-z0-9_-]*api[-_]?keys?)\.(json|ya?ml|txt|php))$|((aws|s3|gcp|sendgrid|mailgun|twilio|stripe|smtp|ses)[a-z0-9_-]*)\.(json|ya?ml|config|ini|txt)$|(aws|s3)\/|\.(htpasswd|htaccess|netrc|npmrc|pgpass|git-credentials)$|id_(rsa|dsa|ecdsa|ed25519)|([a-z0-9]+[-_.])*(credentials|secrets?|passwords?|service[-_]?account([-_]?key)?|firebase-adminsdk[a-z0-9-]*)(\.[a-z0-9]+)?$)|\.(pem|key|p12|pfx|jks|tfstate)$/,
    "Passwords and keys",
  ],
  [/\.(zip|tar|tgz|gz|rar|7z|sql|bak|old|orig|save|swp|dump)$/, "Backups and database dumps"],
  [/(^|\/)(mcp|sse|\.?mcp\.json|\.(cursor|claude|codex|continue|aider)[^/]*)(\/|$)|(^|\/)(v\d+(beta)?\/(models?|chat|completions|messages|embeddings|responses)|api\/(tags|generate|chat))([/:]|$)/, "AI tools and models"],
  [/(^|\/)((agents|claude|gemini|copilot-instructions)\.md|\.cursorrules|llms(-full)?\.txt|(claude|opencode|mcp(_config)?|vertex|gemini|openai|anthropic|azure-openai|google-ai|(aws-)?bedrock)\.(json|ya?ml|toml|config))$/, "AI tools and models"],
  [/(^|\/)(graphi?ql|swagger[^/]*|openapi[^/]*|api-docs?|redoc|postman[^/]*|wsdl|_catalog)(\/|\.[a-z]+$|$)/, "API details"],
  [/(^|\/)([a-z0-9]*[-_]?php_?info[-_]?\d*|phpversion|debug|info|test|i|pi|status|server-status|server-info|nginx_status)(\.php\d?)$|(^|\/)phpinfo$|\.log$|(^|\/)_ignition(\/|$)|(^|\/)(error_log|_debugbar|sugar_version\.json|sitecore\.version\.xml|license\.txt)$|^\/(solr|zabbix|cgi-bin|jolokia|httptrace|trace)(\/|$)|^\/(manage|mgmt|management)\/(health|env|info|metrics)$|actuator;|;actuator|gateway\/routes$|(^|\/)(server-status|server-info|nginx_status|\.ds_store|actuator|debug|telescope|_profiler|trace\.axd|elmah\.axd|@vite|metrics)(\/|$)/, "Server details"],
  [/(^|\/)(web|app|application|config|configuration|settings|database|db|parameters)\.config$|(^|\/)(app-?settings|appconfig|(runtime|app|site|web)[-_.]?(config|settings)|config|configuration|settings|database|db|env|environment|parameters)([._-](dev|development|prod|production|local|staging|test|backup|default))?(\.(php|m?js|ts|ya?ml|toml|json|ini|xml|properties|conf|cfg))?$/, "Config files"],
  [/(^|\/)(docker-)?compose([._-][a-z0-9]+)*\.ya?ml$/, "Config files"],
  [/(^|\/)(web-inf\/|app\/etc\/|config\/[^/]+\.(js|json|ya?ml|toml|php|ini|xml)$|(firebase|firebase-config|google-services|vercel|wrangler|netlify|fly|railway|render|aws-exports|amplifyconfiguration|launchsettings|conf|deploy|azure|(local\.)?settings|init)\.(json|toml|ya?ml|js|xml)$|(nuget|web)\.config(\.[a-z]+)?$|ansible\.cfg$|(ansible|helm)\/|(serverless|sam-template|amplify|samconfig|cdk|strapi-config)\.(json|toml|ya?ml)$|redis\.conf$|\.htaccess|(__|runtime-?|app-?)?env(-config)?\.js$|env-config\.js$|(config|configuration|settings)\.(php|ya?ml|json|js)\.[a-z]+$|[a-z]+[.-]config\.(js|ts|mjs|cjs)(\.[a-z]+)?$)/, "Config files"],
  [/(^|\/)(administrator|admin|phpmyadmin|pma|adminer|dbadmin|mysql|console|login|signin|sso)(\/|$)|(^|\/)(admin|adminer)\.php$|(^|\/)(login|signin|showlogin|login_up|authlogin|install|setup)\.[a-z]+$|(^|\/)(realms\/[^/]+\/|openid-connect(\/|$)|\.auth\/me$|webinterface(\/|$)|saml\d?\/|shibboleth\.sso\/|aspera\/|identity$)|(^|\/)___proxy_subdomain_(cpanel|whm|webmail)/, "Admin logins"],
  [/(^|\/)(readme|changelog)(\.[a-z]+)?$|^\/vendor\/$|(^|\/)node_modules(\/|$)|(^|\/)((package|package-lock|composer|tsconfig)\.json|(composer|yarn|poetry|gemfile|cargo)\.lock|gemfile|requirements\.txt|pom\.xml|build\.gradle|dockerfile|makefile|jenkinsfile|bitbucket-pipelines\.yml|\.?azure-pipelines\.yml|pipfile\.lock|bun\.lock|pnpm-lock\.yaml|(mix|asset|webpack|build)-manifest\.json)$/, "Source code"],
  // The site under another name, or a copy somebody put aside.
  [/^\/(wordpress|wp)\/?$/, "WordPress"],
  [/^\/(old|bak|bk|bac|bc|backups?|old-?site|site-?old|www-?old)\/?$/, "Backups and database dumps"],
  // Last, as an address under /api/ often says more about what it is after.
  [/^\/(rest-?)?api([-_.]?v?\d+(beta|alpha)?)?(\/|$)|(^|\/)(rest|api)\/(v?\d+|latest)(\/|$)|^\/v\d+(beta|alpha)?\/./, "API details"],
];
// A program nobody knows by name, on a site that has none: looked for in case another
// attacker left it there. It says less than the trap that answered, where that is sure.
const PROGRAM = /\.(php\d?|phtml|phar)$/;
const ORDINARY = /^\/([a-z-]+\/)?(index|home|default|contact|about-us|search|news|blog|page|pages|product|products|category|cart|checkout|register|account|profile|download|gallery|events?|faq|sitemap|feed|rss)\.php$/;
// A folder that holds pictures, styles or a feed has no program of its own.
const NO_PLACE = /(^|\/)(images?|img|css|js|fonts?|assets|uploads?|files|media|feed|templates?|tmp|temp|cache|\.well-known)\/(.*\/)?[^/]+\.(php\d?|phtml|phar)$/;
const SURE_TRAP = new Set(["company", "trail", "front", "locked", "part", "mail", "exploit", "login"]);
// Where the address says nothing, the trap that answered may: each one that only
// answers to one kind of question has it here. The rest, null, answer to any name.
export const EXPLORING = "Fake company";
export const BY_TRAP = {
  company: EXPLORING, trail: EXPLORING, front: EXPLORING, locked: EXPLORING, part: EXPLORING,
  mail: "Mail server", exploit: "Break-in attempts", login: "Admin logins", git: "Source code", html: "WordPress",
  rest: "API details", graphql: "API details", api: "API details", queue: "API details",
  stream: "AI tools and models", call: "AI tools and models", model: "AI tools and models",
  sql: "Backups and database dumps", gz: "Backups and database dumps", big: "Backups and database dumps", tar: "Backups and database dumps", zip: "Backups and database dumps",
  store: "Backups and database dumps", ask: "Backups and database dumps", builds: "Source code", map: "Source code", registry: "Source code", health: "Config files", folder: "Config files", old: "Config files", shell: "Planted backdoors", vite: "Break-in attempts", cloud: "Passwords and keys", circle: "Passwords and keys", renew: "Passwords and keys", import: "API details", assist: "AI tools and models", blog: "WordPress",
  yml: "Config files", toml: "Config files", php: "Config files", settings: "Config files", key: "Passwords and keys",
  env: null, json: null, index: null, note: null, onward: null,
};
// Those two say what a bot wanted here, and not what it wants from others.
export const UNSAID = new Set(["Other", EXPLORING]);
// As it stands in a sentence, "mostly after ...", and "" for those that say nothing.
export const wantedAs = (what) => (UNSAID.has(what) ? "" : /^(A[IP]|Word)/.test(what) ? what : what.toLowerCase());

// Letters written as %2e are read as what they stand for, and a copy an editor
// left (config.php~) as the file itself.
function plain(path) {
  const p = String(path || "").toLowerCase().replace(/~$/, "");
  try {
    return p.includes("%") ? decodeURIComponent(p).toLowerCase() : p;
  } catch {
    return p;
  }
}

const SPLIT = "\n";
const sortedAs = keptFor((key) => {
  const at = key.indexOf(SPLIT);
  return targetOf(key.slice(at + 1), key.slice(0, at));
});
export const targetFor = (path, kind = "") => sortedAs(`${kind}${SPLIT}${path || ""}`);
function targetOf(path, kind) {
  const p = plain(path);
  const hit = TARGETS.find(([re]) => re.test(p));
  if (hit) return hit[1];
  const trap = Object.hasOwn(BY_TRAP, kind) ? BY_TRAP[kind] : "";
  if (!SURE_TRAP.has(kind) && (NO_PLACE.test(p) || (PROGRAM.test(p) && !ORDINARY.test(p)))) return "Planted backdoors";
  return trap || "Other";
}
// The same with what the owner said and what Labyrinth sorted by itself (sort.js), for
// an address that says nothing.
export function afterFor(rules) {
  const sorted = new Map(((rules && rules.sorts) || []).map((s) => [s.path, s.target]));
  return (path, kind) => {
    const what = targetFor(path, kind);
    if (what !== "Other") return what;
    const bait = learnedBait(rules, path);
    return (bait && bait.target !== "Other" && bait.target) || sorted.get(String(path || "").toLowerCase()) || what;
  };
}

export const MADE_UP = "Nuclei-style fake browser";
const NAMED = { artex: "Artex", openhack: "OpenHack" };
// One sign of a tool, which is no proof (signs.js). Any better name goes first.
const LIKE = { "openhack-like": "Looks like OpenHack", "nuclei-like": "Looks like Nuclei", "agent-like": "Looks like an AI pentest agent" };
// The tool a probe is sorted by for its pacing, which stays what it was before
// there were such signs.
export const firmTool = (tool) => (tool === "openhack-like" ? "openhack" : Object.hasOwn(LIKE, String(tool)) ? null : tool);
// Tools, and the services that scan the whole internet, that give their own
// name in the user agent. First match wins. The name is their claim: a bot
// can put anything there.
const CLIENTS = [
  [/zgrab/i, "ZGrab"],
  [/nuclei/i, "Nuclei"],
  [/masscan/i, "masscan"],
  [/nmap/i, "Nmap"],
  [/sqlmap/i, "sqlmap"],
  [/nikto/i, "Nikto"],
  [/wpscan/i, "WPScan"],
  [/acunetix/i, "Acunetix"],
  [/openvas/i, "OpenVAS"],
  [/(gobuster|dirbuster|feroxbuster|dirsearch|ffuf|wfuzz)/i, "Path brute-forcer"],
  [/censys/i, "Censys"],
  [/(leakix|\bl9(scan|explore|tcpid))/i, "LeakIX"],
  [/(palo ?alto ?networks|\bexpanse\b|xpanse)/i, "Palo Alto Xpanse"],
  [/internet-?measurement/i, "InternetMeasurement"],
  [/driftnet/i, "Driftnet"],
  [/netcraft/i, "Netcraft"],
  [/onyphe/i, "Onyphe"],
  [/zoomeye/i, "ZoomEye"],
  [/binaryedge/i, "BinaryEdge"],
  [/shadowserver/i, "Shadowserver"],
  [/getodin/i, "Odin"],
  [/\bmodat\b/i, "Modat"],
  [/bitsight/i, "BitSight"],
  [/recorded ?future/i, "Recorded Future"],
  [/(curl|wget|python|aiohttp|httpx|go-http-client|okhttp|java|libwww|perl|ruby|axios|node|undici|php|guzzle|scrapy|rust|reqwest)/i, "Generic script"],
  // Names short or common enough to turn up inside others count only in front.
  [/^(ureq|hyper|isahc|attohttpc|surf|fasthttp|go-resty|req|got|needle|superagent|unirest|http\.rb|faraday|typhoeus|mechanize|httpie|aria2|dart|apache-httpclient|jersey|restsharp|winhttp|powershell|urllib3?|lwp|mojolicious|libsoup|lua-resty-http|git)\b/i, "Generic script"],
  // The public list that Nuclei and others pick a browser from has made-up ones:
  // a distribution or a placeholder where a real browser on Linux says X11.
  [/^mozilla\/5\.0 \((zz|ss|fedora|kubuntu|centos|ubuntu|knoppix|debian); linux/i, "Nuclei-style fake browser"],
  [/(bot|crawl|spider|scan)/i, "Other self-named bot"],
  [/^mozilla\//i, "Claims to be a browser"],
];
// Of those, the ones that are one company or project each, scanning for a
// living, and not a program that anybody can run.
export const SERVICES = new Set(["Censys", "LeakIX", "Palo Alto Xpanse", "InternetMeasurement", "Driftnet", "Netcraft", "Onyphe", "ZoomEye", "BinaryEdge", "Shadowserver", "Odin", "Modat", "BitSight", "Recorded Future"]);
// Who a client says it works for: one of those, or the address in its user
// agent. "" for a client that does not say. It is its own claim.
export function serviceFor(userAgent) {
  const ua = String(userAgent || "").slice(0, KEPT);
  const known = CLIENTS.find(([re]) => re.test(ua));
  return known && SERVICES.has(known[1]) ? known[1] : declared(ua);
}

// Families that say "we do not really know what this is".
export const VAGUE = new Set(["Unknown", "Generic script", "Claims to be a browser", "No user agent", "Other self-named bot"]);

// As much of a user agent as is ever stored. Everything here reads no further,
// so a probe is sorted the same way when it arrives and when it is read back.
const KEPT = 400;

const familyOf = keptFor((ua) => (ua ? (CLIENTS.find(([re]) => re.test(ua)) || [0, "Unknown"])[1] : "No user agent"));

// The kind of bot: a tool the trap fingerprinted, else a name the owner has
// approved for this client (rules and its signatures are optional), else the
// family its user agent puts it in.
export function clientFor(tool, userAgent, rules, sig, stack) {
  const like = tool && Object.hasOwn(LIKE, tool) ? LIKE[tool] : "";
  if (tool && !like) return Object.hasOwn(NAMED, tool) ? NAMED[tool] : String(tool);
  const ua = String(userAgent || "").slice(0, KEPT);
  const learned = rules ? labelFor(rules, sig, stack, ua) : null;
  if (learned) return learned;
  const family = familyOf(ua);
  if (like && (VAGUE.has(family) || family === MADE_UP || tool === "agent-like")) return like;
  // Names Labyrinth gave by itself (decide.js) only fill in for a client that
  // is otherwise nobody in particular.
  const given = rules && rules.named && VAGUE.has(family) ? labelFor({ labels: rules.named }, sig, stack, ua) : null;
  return given || family;
}

// Who a user agent says runs the bot: the host of the link it carries, as in
// "(compatible; ExampleBot/1.0; +https://example.org/bot)", or of a mail address,
// as in "ExampleBot/1.0; +bot@example.org". No mail is ever sent there. This is the bot's
// own claim, and anyone can write any link there, so it is only ever shown as
// a claim ("Says: example.org") and the link itself is never fetched. Returns
// a plain lower-case host name, or a repository on a code host
// ("github.com/owner/name"), or "" when there is nothing usable.
const LINK = /https?:\/\/([a-z0-9.-]{4,80})((?:\/[a-z0-9._-]{1,40}){0,2})/i;
const MAIL = /@([a-z0-9.-]{4,80})/i;
// Where anybody has an address, which says nothing about who that is.
const FREE_MAIL = /^(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|aol|icloud|me|mac|proton|protonmail|pm|gmx|web|mail|yandex|qq|163|126|zoho|tutanota|tuta|fastmail|hey)\.[a-z.]{2,6}$/;
const HOST_LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const CODE_HOSTS = new Set(["github.com", "gitlab.com", "codeberg.org", "bitbucket.org"]);
const trimmed = (value) => {
  let end = value.length;
  while (end > 0 && ".-_".includes(value[end - 1])) end--;
  return value.slice(0, end);
};
export function declared(userAgent) {
  const ua = String(userAgent || "").slice(0, KEPT);
  const link = LINK.exec(ua);
  const found = link || MAIL.exec(ua);
  if (!found) return "";
  let host = trimmed(found[1].toLowerCase());
  if (host.startsWith("www.")) host = host.slice(4);
  const labels = host.split(".");
  // A name, not a number: at least two labels, and letters in the last one.
  if (host.length > 60 || labels.length < 2 || !labels.every((label) => HOST_LABEL.test(label)) || !/[a-z]/.test(labels[labels.length - 1])) return "";
  if (!link && (FREE_MAIL.test(host) || CODE_HOSTS.has(host))) return "";
  if (!CODE_HOSTS.has(host)) return host;
  // A code host says nothing by itself; the repository on it does.
  const repo = trimmed(found[2].toLowerCase());
  const parts = repo.split("/");
  return parts.length === 3 && parts[1] && parts[2] && host.length + repo.length <= 60 ? host + repo : "";
}

// Which tool a script was written with, by the name that tool gives by itself. How
// long scripts are held is learned for all of them together, as "Generic script".
const SCRIPTS = [
  [/curl/i, "curl"], [/wget/i, "wget"],
  [/python|aiohttp|httpx|scrapy|^urllib|^httpie/i, "Python script"],
  [/go-http-client|^fasthttp|^go-resty|^req\b/i, "Go program"],
  [/axios|node|undici|^(got|needle|superagent|unirest)\b/i, "Node.js script"],
  [/php|guzzle/i, "PHP script"],
  [/okhttp|java|^(apache-httpclient|jersey)\b/i, "Java program"],
  [/perl|libwww|^(lwp|mojolicious)\b/i, "Perl script"],
  [/ruby|^(http\.rb|faraday|typhoeus|mechanize)\b/i, "Ruby script"],
  [/rust|reqwest|^(ureq|hyper|isahc|attohttpc|surf)\b/i, "Rust program"],
  [/^powershell\b/i, "PowerShell script"], [/^restsharp\b/i, ".NET program"], [/^dart\b/i, "Dart program"], [/^git\//i, "Git client"],
];
const ANY_SCRIPT = "Generic script";
const selfNamed = keptFor(selfName);
const OTHER_SCRIPT = "Other script";
const scriptIn = (ua) => (SCRIPTS.find(([re]) => re.test(ua)) || [0, OTHER_SCRIPT])[1];
export const isScript = (label) => label === ANY_SCRIPT || label === OTHER_SCRIPT || SCRIPTS.some(([, name]) => name === label);
// What a kind of bot is called on a page, where all scripts are taken together.
export const kindLabel = (kind) => (kind === ANY_SCRIPT ? "Scripts" : kind);

// For showing a probe: like clientFor, but a bot nothing else names, whose
// user agent has a maker's name, carries a link or is no browser's and has a name of its
// own in it, is shown as what it says it is.
export function shownAs(tool, userAgent, rules, sig, stack) {
  const kind = clientFor(tool, userAgent, rules, sig, stack);
  if (!VAGUE.has(kind)) return kind;
  const ua = String(userAgent || "").slice(0, KEPT);
  const maker = makerIn(ua);
  const says = maker && maker.at.length ? maker.name : declared(ua) || (kind === ANY_SCRIPT ? "" : selfNamed(ua));
  return says ? `Says: ${says}` : kind === ANY_SCRIPT ? scriptIn(ua) : kind;
}

// Search engines and other crawlers that say who they are. A path one of them
// asks for is never suggested as bait: if it is being crawled, something links
// to it.
const CRAWLERS =
  /(googlebot|google-inspectiontool|googleother|google-extended|storebot-google|apis-google|adsbot-google|mediapartners-google|feedfetcher-google|bingbot|bingpreview|msnbot|adidxbot|duckduckbot|duckassistbot|yandex(bot|images|mobilebot|accessibilitybot)|baiduspider|applebot|slurp|sogou|seznambot|petalbot|qwant|naverbot|yeti\/|gptbot|chatgpt-user|oai-searchbot|claudebot|claude-user|claude-searchbot|anthropic-ai|perplexitybot|perplexity-user|ccbot|bytespider|amazonbot|meta-externalagent|facebookexternalhit|facebookbot|twitterbot|linkedinbot|slackbot|slack-imgproxy|discordbot|telegrambot|whatsapp|pinterestbot|redditbot|ahrefsbot|semrushbot|mj12bot|dotbot|rogerbot|blexbot|dataforseobot|archive\.org_bot|ia_archiver|uptimerobot|pingdom|statuscake|site24x7|betteruptime|better uptime|hetrixtools|freshping|cloudflare-healthchecks|w3c_validator|lighthouse|pagespeed|gtmetrix)/i;
export const isCrawler = (userAgent) => CRAWLERS.test(String(userAgent || ""));

// A short fingerprint of how a client presents itself. FNV-1a, run twice with
// different starting values to give 16 hex digits. It is made here from text a
// scanner sent, and what comes out is hex only, so it is safe wherever it goes.
function hex16(text) {
  let a = 0x811c9dc5;
  let b = 0x01234567;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x85ebca6b);
    b ^= b >>> 13;
  }
  return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}

// Two fingerprints of one request: `stack` is the software underneath (which
// headers it sends, its HTTP version, how it greets a TLS server), and `sig` is
// that plus the user agent. A tool that changes its user agent on every request
// keeps its stack; two tools built on the same library share a stack but not a
// sig.
export function signatures({ userAgent, headerNames, protocol, tls }) {
  const stack = hex16([headerNames || "", protocol || "", tls || ""].join("\n"));
  return { stack, sig: hex16(`${stack}\n${userAgent || ""}`) };
}
