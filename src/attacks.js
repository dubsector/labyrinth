// The kinds of attack a request can carry, told apart by their shape. All of it is
// written here: nothing is looked up, and a request only ever chooses among these.
// Which product an attack is made for is worked out on the dashboard (explain.js).

// Opened as often as an attack is wrapped to slip past a filter.
export function opened(text) {
  let out = text;
  for (let i = 0; i < 2; i++) {
    try {
      out = decodeURIComponent(out.replace(/\+/g, " "));
    } catch {
      // One stray "%" is no reason to leave the rest closed.
      const next = out.replace(/\+/g, " ").replace(/%([2-7][0-9a-f])/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
      if (next === out) break;
      out = next;
    }
  }
  return out;
}

// id: { name, to: what it is after, attck: MITRE ATT&CK, how: in plain words }
export const KINDS = {
  log4j: { name: "Log4j lookup", to: "Run a command", attck: "T1190", how: "Text that a careless logging program looks up when it writes it down. The lookup makes the server fetch a program from the attacker and run it." },
  object: { name: "Object in disguise", to: "Run a command", attck: "T1190", how: "A packed object where the program expects plain data. When it is unpacked, it runs what the attacker put inside." },
  xml: { name: "XML trick", to: "Read a file", attck: "T1190", how: "XML that tells the program reading it to put a file of the server, or another address, in its place." },
  upload: { name: "Program sent as a file", to: "Leave a back door", attck: "T1505.003", how: "A small program uploaded as if it were an ordinary file. Opening its address later runs it, which lets the attacker come back at any time." },
  code: { name: "Program code in a request", to: "Run a command", attck: "T1190", how: "Lines of a programming language where the site expects a value. A page that runs them hands over the server." },
  command: { name: "Command in a field", to: "Run a command", attck: "T1190", how: "A command hidden behind a separator in a value. A program that passes the value on to the system runs both." },
  template: { name: "Template trick", to: "Run a command", attck: "T1190", how: "The marks a page template uses for its blanks. A server that fills them in works out whatever stands between them." },
  database: { name: "Database trick", to: "Read the database", attck: "T1190", how: "A piece of a database question inside a value. A site that pastes it into its own question answers the attacker's as well." },
  folder: { name: "Way out of the folder", to: "Read a file", attck: "T1190", how: "Steps up out of the folder the site serves, to files that were never meant to be public." },
  fetch: { name: "Address for the server to open", to: "Reach inside", attck: "T1190", how: "An address inside the server's own network. If the server opens it, the attacker sees what only the server can." },
  script: { name: "Script in a page", to: "Attack visitors", attck: "T1059.007", how: "A script that a careless site would show to its next visitor, whose browser then runs it." },
  tool: { name: "Tool call", to: "Use a connected tool", attck: "T1190", how: "A request to an AI tool server to run one of its tools, as if the sender were allowed to." },
  model: { name: "Model request", to: "Use AI for free", attck: "T1496", how: "A question for an AI model that somebody else pays for." },
  prompt: { name: "Message to an assistant", to: "Talk an assistant round", attck: "T1190", how: "Typed into the fake support chat. Such messages try to make an assistant leave its rules, or show what it was told." },
  pair: { name: "Factory sign-in", to: "Get in", attck: "T1078.001", how: "A name and password a product is delivered with. It works wherever nobody changed them." },
  guess: { name: "Password guess", to: "Get in", attck: "T1110", how: "A name and password tried on a login, usually one of a long list." },
  test: { name: "Test for a hole", to: "Find a weak server", attck: "T1595.002", how: "A harmless request that only a weak server answers in a certain way. The attack itself goes to those that do." },
  look: { name: "Look around", to: "See what is there", attck: "T1595", how: "A question that any visitor may ask, about what a server offers. No attack by itself." },
  other: { name: "Something else", to: "Not clear", attck: "T1595", how: "Sent to a trap, without the marks of an attack that is known here." },
  hole: { name: "Known weak spot", to: "Get in", attck: "T1190", how: "A request to an address where a certain product is known to have a hole." },
};

// Every one is short work, also on text made to be slow: no part that repeats
// holds another that does. The text is opened and in lower case.
const SHAPES = [
  ["log4j", /\$\{(jndi|lower|upper|env|sys|::-|date)\b|\$\{::-/],
  ["object", /ro0ab[a-z0-9+/]|aced0005|\bo:\d{1,5}:\\?"|aaeaaad\/\/\/\/|!!(javax|python)\b|_memberaccess|@type\\?"\s{0,3}:|__proto__\\?"?\s{0,3}[:\]]/],
  ["xml", /<!entity\b|<!doctype [^>\[]{0,200}\[/],
  ["upload", /filename="[^"\n]{0,200}\.(php\d?|phtml|phar|jspx?|aspx?|ashx|war|cgi)\b|<\?php\b|<%@ ?page\b/],
  ["code", /allow_url_include|auto_prepend_file|php:\/\/(input|filter)|invokefunction|think\\app|\beval\(|\bbase64_decode\(|\b(system|passthru|shell_exec|proc_open)\(|child_process|java\.lang\.(runtime|processbuilder)|__import__\(/],
  ["command", /([;|`\n]|&&)\s{0,9}(wget|curl|busybox|tftp|ftpget|chmod|nslookup|ping|id|whoami|uname|cat|sh|bash|nc|echo|rm|cd)\b(?!\s{0,9}[=:])|\$\((wget|curl|id|whoami|cat|echo|uname)\b|\b(wget|curl)\b[^\n&]{0,80}https?:\/\/|\/bin\/(ba)?sh\b|\bpowershell\b[^\n]{0,40}-e|\bcertutil\b[^\n]{0,40}-urlcache/],
  ["template", /\{\{[^{}\n]{1,120}\}\}|\$\{\d+\s?[*+-]\s?\d+\}|%\{[^}\n]{0,80}[#@]|\bognl\.|#\{[^}\n]{1,80}\}|<%=/],
  ["database", /\bunion\b[^\n]{1,40}\bselect\b|\b(sleep|benchmark|pg_sleep|extractvalue|updatexml)\(|\bwaitfor delay\b|'\s{0,5}(or|and)\s{1,5}['\d(]|\binformation_schema\b/],
  ["folder", /((\.\.|%2e%2e|%%32%65%%32%65|%c0%ae%c0%ae)([/\\]|%2f|%5c)){2}|\/etc\/(passwd|shadow|hosts)\b|\bwin\.ini\b|\/proc\/self\//],
  ["fetch", /\b(gopher|dict|file):\/\/|[=:"'\s](https?:)?\/\/(127\.|localhost\b|169\.254\.|metadata\.|0\.0\.0\.0|\[::1?\])/],
  ["script", /<script\b|\bonerror\s?=|<svg[^>\n]{0,60}\bonload|javascript:[^\s"']{0,20}\(/i],
];
const MOST = 12000;
// What was sent without the marks of an attack, and only asks what there is.
export const isLook = (text) => {
  const some = String(text || "").slice(0, MOST);
  return /\b__schema\b|\b__type\s{0,3}\(/i.test(some) && !/\bmutation\b\s{0,5}[\w({]/i.test(some);
};

// A server action (exploits.js) carries an attack or only asks who would answer one.
export const actionKind = (text) => (/_prefix|_response|\bconstructor\b|\$[0-9a-f]*:/i.test(text) ? "object" : "test");
// Which kind a text carries, or "".
export function kindIn(text) {
  const raw = String(text || "").slice(0, MOST).toLowerCase();
  if (!raw) return "";
  const plain = /[%+]/.test(raw) ? opened(raw) : raw;
  for (const [id, shape] of SHAPES) if (shape.test(raw) || (plain !== raw && shape.test(plain))) return id;
  return "";
}

// What products are delivered with. Only these are ever told apart from a password
// somebody chose.
const PAIRS = new Set(
  ("admin:admin admin:password admin:123456 admin:1234 admin:12345 admin:admin123 admin: admin:changeme admin:default admin:pass root:root root:admin root:password root:toor root:123456 root: " +
    "user:user guest:guest test:test administrator:administrator administrator:password administrator:admin support:support ubnt:ubnt pi:raspberry tomcat:tomcat tomcat:s3cret manager:manager " +
    "postgres:postgres mysql:mysql sa:sa oracle:oracle elastic:changeme guest: cisco:cisco operator:operator admin:airflow airflow:airflow minioadmin:minioadmin rabbitmq:rabbitmq").split(" ")
);
export const isFactoryPair = (user, password) => PAIRS.has(`${String(user).toLowerCase()}:${password}`);
export const isFactoryName = (user) => user !== "" && [...PAIRS].some((p) => p.startsWith(`${String(user).toLowerCase()}:`));
