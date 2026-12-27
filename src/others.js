// "Threat score", on the page of one bot: the score (score.js) in a ring, from
// what Labyrinth saw and what others say, then who it is, where, and what it
// runs, and at the bottom what each source said. Pressing the ring shows why the
// score is what it is. Much of this came from outside, so all of it is escaped,
// and an unknown word is shown as it is.
import { esc } from "./shell.js";
import { fmt, when } from "./report.js";
import { OWN, sharedBy } from "./score.js";

const times = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;

// AbuseIPDB's own names for how an address is used.
const USED = [
  [/data ?cent|hosting|transit/i, "rented server"],
  [/content delivery/i, "content delivery network"],
  [/mobile/i, "mobile phone network"],
  [/fixed line|residential/i, "home or office connection"],
  [/universit|college|school/i, "school or university"],
  [/search engine|spider/i, "search engine"],
  [/government/i, "government network"],
  [/military/i, "military network"],
  [/commercial/i, "company network"],
  [/library/i, "library"],
  [/reserved/i, "reserved address"],
];
export const usedAs = (usage) => (USED.find(([test]) => test.test(String(usage || ""))) || ["", ""])[1];

const PORTS = {
  20: "files (FTP)", 21: "files (FTP)", 22: "remote login (SSH)", 23: "old remote login (Telnet)", 25: "mail", 53: "names (DNS)", 80: "web", 110: "mail", 111: "RPC", 123: "time",
  135: "Windows", 139: "Windows file sharing", 143: "mail", 161: "device management (SNMP)", 179: "routing (BGP)", 389: "user directory (LDAP)", 443: "web", 445: "Windows file sharing",
  465: "mail", 500: "VPN", 587: "mail", 636: "user directory (LDAP)", 873: "rsync, files", 993: "mail", 995: "mail", 1080: "proxy", 1194: "VPN", 1433: "SQL Server database", 1521: "Oracle database",
  1723: "VPN", 1883: "smart devices (MQTT)", 2049: "files (NFS)", 2082: "cPanel", 2083: "cPanel", 2222: "often SSH", 2375: "open control (Docker)", 2376: "Docker", 3000: "web app", 3128: "proxy",
  3306: "MySQL database", 3389: "Windows remote desktop", 5000: "web app", 5060: "internet phone", 5432: "PostgreSQL database", 5601: "Kibana", 5672: "message queue", 5900: "remote desktop (VNC)",
  5985: "Windows remote control", 6379: "Redis database", 6443: "Kubernetes", 7547: "router management", 8000: "web", 8006: "Proxmox", 8080: "web", 8081: "web", 8443: "web", 8888: "web",
  9000: "web app", 9090: "web app", 9100: "printer", 9200: "Elasticsearch database", 10000: "Webmin", 11211: "Memcached", 11434: "AI models (Ollama)", 27017: "MongoDB database", 51820: "VPN",
};
const TAGS = {
  cloud: "at a cloud company", "self-signed": "makes its own certificates", starttls: "mail or other service that can encrypt", "eol-product": "runs software that gets no more updates", vpn: "VPN", proxy: "proxy", tor: "Tor", scanner: "known to scan the internet",
  compromised: "looks hacked", malware: "linked to malware", c2: "controls hacked machines", honeypot: "looks like a trap itself", iot: "smart device", ics: "industrial equipment", database: "open database", cdn: "content delivery network",
  devops: "developer tools", videogame: "game server", crypto: "cryptocurrency", "self-hosted": "self-hosted", doublepulsar: "hacked, with a known backdoor", pqc: "newer encryption, safe from quantum computers",
};
const worded = (table, word, shown) => (Object.hasOwn(table, word) ? shown(table[word]) : esc(word));

// The next hour at which the hourly run compares visitors with the lists.
export function nextLists(now) {
  const at = new Date(now * 1000);
  at.setUTCMinutes(17, 0, 0);
  while (at.getTime() / 1000 <= now) at.setTime(at.getTime() + 3600000);
  return at.getTime() / 1000;
}

export const LEVELS = { critical: "Critical", high: "High", medium: "Medium", low: "Low", unknown: "Unknown", known: "Known bot" };

// The headline: the most telling thing that is known, and never more than that.
export function headline({ level, score, reasons }, { abuse, mark, known, used, shared }) {
  if (known && known.verdict === "real") return known.name;
  if (known && (known.verdict === "fake" || known.role === "network")) return known.name;
  if (used) return "Used a stolen password";
  if (abuse && abuse.reports && abuse.score >= 75 && !shared) return "Known attacker";
  if (mark & 2) return "Its network is on a list of criminal ones";
  if (level === "critical" || level === "high") return abuse && !abuse.reports ? "New attacker, not reported yet" : "Acts like an attacker";
  if (mark & 1) return "Hides behind Tor";
  if (abuse && abuse.reports) return abuse.score >= 25 ? "Often reported" : "Reported before";
  // A name nobody can check, once there is nothing worse to say.
  if (known && known.verdict === "open") return known.name;
  if (level === "unknown") return "Too little to say";
  return score >= 25 ? "Looks suspicious" : reasons.length ? "Little against it" : "Nothing against it";
}

// With a badge where the headline is a name: whether that name is true. A bot that
// is known to be itself needs no word for how dangerous it is.
const NAMED = { real: ["sure", "Verified"], fake: ["false", "Fake"], open: ["", "Not verified"] };
function titled(rated, more) {
  const { known } = more;
  const said = headline(rated, more);
  const [cls, word] = (known && said === known.name && (known.role === "network" ? ["", "From its network"] : NAMED[known.verdict])) || [];
  const how = !word ? "" : known.verdict === "real" ? (Object.hasOwn(PROOF, known.proof) ? `Proven by ${PROOF[known.proof]}` : "Proven to be who it says it is") : known.role === "network" ? "It comes from this company's own network. That says where it runs, not who sent it" : known.verdict === "fake" ? "It says it is this bot, and it is not" : "That is what it says, and nothing proves it";
  return `${rated.level === "known" ? "" : `<span class="level">${LEVELS[rated.level]}</span>`}<strong>${esc(said)}${word ? ` <span class="badge${cls && ` ${cls}`}" title="${how}">${word}</span>` : ""}</strong>`;
}

// Whether the address may be many people's, in which case what is said of it counts less.
const manyOn = ({ mark, shodan, abuse, network }) => sharedBy({ tor: Boolean(mark & 1), shodan, abuse, network }) < 1;

const PROOF = { owner: "its network, which belongs to its maker", list: "the list of addresses its maker publishes", name: "its host name, which only its maker can give" };

// The full circle is a hundred. A number of nothing is still a dot.
export const ring = ({ score, level }) =>
  `<svg class="ring" viewBox="0 0 100 100" role="img" aria-label="Score ${score} of 100"><circle cx="50" cy="50" r="43"/><circle class="part" cx="50" cy="50" r="43" pathLength="100" stroke-dasharray="${Math.max(0.01, level === "critical" && score >= 99 ? 100 : score)} 100" transform="rotate(-90 50 50)"/>` +
  `<text x="50" y="55" class="n">${score}</text><text x="50" y="70" class="of">OF 100</text></svg>`;

const BARS = { strong: 3, medium: 2, weak: 1 };
const reason = (r) => `<li><span class="bars ${r.strength}" aria-hidden="true">${[1, 2, 3].map((n) => `<i${n <= BARS[r.strength] ? ' class="on"' : ""}></i>`).join("")}</span><div>${esc(r.text)}<small>${esc(r.from)} · ${r.strength}</small></div></li>`;
// What nobody knows is said, so that the panel is always the same shape.
const tile = (name, big, small) => `<div class="tile"><h3>${name}</h3><b>${big || "Unknown"}</b>${small.filter(Boolean).length ? `<small>${small.filter(Boolean).join(" · ")}</small>` : ""}</div>`;
const first = (word) => word.charAt(0).toUpperCase() + word.slice(1);

// who: { network, networks, registered, place, city, country, asn, hosts } in
// words; only networks is markup already, and hosts is null where nobody asked.
// listed(bit) is true, false or null for not looked at yet. look(when, again) is
// the button. A shared page draws the same panel, from its copy. rated is what score() gave, or null for a gang. used says that it
// used a marked password. verdictWord says whether a known bot is who it says.
export function othersPanel({ ip, gang, who, mark = 0, listed, known, verdictWord, on, said, ipsum = null, rated = null, used = false, look = () => "", now = Date.now() / 1000 }) {
  const { shodan, abuse } = said || {};
  const asked = { shodan: on.shodan && shodan, abuse: on.abuse && abuse };
  const compared = [[1, "Tor", on.tor !== false], [2, "Spamhaus", on.drop !== false]];
  const lists = gang ? [] : compared.filter(([, , is]) => is).map(([bit, name]) => [name, listed(bit)]);
  const kind = asked.abuse ? usedAs(abuse.usage) || String(abuse.usage || "") : "";

  let top = "";
  if (rated && !gang) {
    const shared = manyOn({ mark, ...asked, network: who.network });
    const sub = asked.abuse
      ? abuse.reports ? `${times(abuse.people, "person", "people")} reported it ${times(abuse.reports, "time", "times")} in 30 days.` : "Nobody has reported it in 30 days."
      : on.abuse ? "Not looked up yet, so this is only what Labyrinth saw." : rated.reasons.some((r) => r.from !== OWN) ? "From what Labyrinth saw and what others know." : "This is only what Labyrinth saw.";
    const snooped = rated.reasons.find((r) => r.text.startsWith("Verified, but "));
    const names = (state) => [...lists.filter(([, is]) => is === state).map(([name]) => name)];
    const clean = [...(on.ipsum && ipsum === 0 ? ["IPsum"] : []), ...names(false)];
    const waiting = [...(on.abuse && !asked.abuse ? ["AbuseIPDB"] : []), ...(on.shodan && !asked.shodan ? ["Shodan"] : []), ...(on.ipsum && ipsum === null ? ["IPsum"] : []), ...names(null)];
    const off = [["AbuseIPDB", on.abuse], ["Shodan", on.shodan], ["IPsum", on.ipsum], ...compared.map(([, name, is]) => [name, is])].filter(([, is]) => !is).map(([name]) => name);
    const tags = asked.shodan ? shodan.tags.map((t) => worded(TAGS, t, (w) => `${w} (${esc(t)})`)) : [];
    const line = (name, html) => (html ? `<p><b>${name}:</b> ${html}.</p>` : "");
    const more =
      line("Host name", who.hosts && who.hosts.length ? who.hosts.slice(0, 2).map(esc).join(", ") : "") +
      line("Registered to", who.registered) +
      line("Shodan's tags", tags.join(", ")) +
      line("Says it is", known && known.role !== "network" && !["real", "fake"].includes(known.verdict) ? `${esc(known.name.replace(/^Says it's /, ""))}, which ${verdictWord}` : "") +
      line("What is known of it", known && known.role === "network" ? "It comes from this company's own network, and gives no name of the company's bots. That says where it runs, not who sent it" : known && known.verdict === "real" && ["asked", "agent"].includes(known.role) ? "A person is behind it, so it is judged by what it does, like anybody" : "") +
      line("Verified by", known && known.verdict === "real" && Object.hasOwn(PROOF, known.proof) ? PROOF[known.proof] : "") +
      line("Seen but not counted", `${asked.shodan && shodan.ports.length ? "open ports, " : ""}the country, the network's name`) +
      line("Checked and clean", clean.join(", ")) +
      line("Not checked yet", waiting.length ? `${waiting.join(", ")}${names(null).length ? `. Lists are compared around ${when(nextLists(now))}` : ""}` : "") +
      line("Switched off", off.join(", ")) +
      line("From Labyrinth's own findings alone", `${rated.open} of 100`);
    top =
      `<details class="rated ${rated.level}"><summary>${ring(rated)}<span class="say">${titled(rated, { abuse: asked.abuse, mark, known, used, shared })}<span class="told">${snooped ? `${esc(snooped.text)}. ` : ""}${sub}</span><span class="why"><span class="shut">Why ${rated.score}?</span><span class="open">Close</span></span></span></summary>` +
      `<div class="reasons"><h3>Why ${rated.score}</h3>${rated.reasons.length ? `<ul>${rated.reasons.map(reason).join("")}</ul>` : ""}${rated.held ? "<p>It is who it says it is, so its score is held at 15 or less.</p>" : ""}${rated.level === "unknown" ? "<p>Unknown is not the same as harmless: there is just too little to go on.</p>" : ""}${more}</div></details>`;
  }

  // What it runs: the plain words, then the numbers.
  let runs = "";
  if (!gang && on.shodan) {
    if (!asked.shodan) runs = tile("Runs", "Not looked up yet", []);
    else {
      const words = [...new Set(shodan.ports.map((p) => (Object.hasOwn(PORTS, p) ? PORTS[p] : "")).filter(Boolean))];
      const { length } = shodan.ports;
      runs = length
        ? tile("Runs", first(words.slice(0, 2).join(", ")) || "Something unusual", [`${times(length, "open port", "open ports")}`, `${shodan.ports.slice(0, 4).join(", ")}${length > 4 ? ", …" : ""}`, shodan.vulns ? times(shodan.vulns, "known hole", "known holes") : ""])
        : tile("Runs", "Nothing visible", ["No open ports seen"]);
    }
  }
  const tiles =
    tile("Who", gang ? who.networks : esc(who.network), gang ? [] : [esc(first(kind)), who.asn ? `AS${who.asn}` : ""]) +
    tile("Where", gang ? who.place : esc(who.city || who.country), gang || !who.city ? [] : [esc(who.country)]) +
    runs;

  const chip = (name, value, bad, url) => {
    const inner = `${name} <b>${value}</b>`;
    const cls = `chip${bad ? " bad" : ""}`;
    return url ? `<a class="${cls}" href="${url}${encodeURIComponent(ip)}" target="_blank" rel="noopener noreferrer">${inner}</a>` : `<span class="${cls}">${inner}</span>`;
  };
  const chips = gang
    ? ""
    : (on.abuse ? chip("AbuseIPDB", asked.abuse ? abuse.score : "?", asked.abuse && abuse.score >= 75, "https://www.abuseipdb.com/check/") : "") +
      (on.shodan ? chip("Shodan", asked.shodan ? (shodan.ports.length ? times(shodan.ports.length, "port", "ports") : "none") : "?", false, "https://www.shodan.io/host/") : "") +
      (on.ipsum ? chip("IPsum", ipsum === null ? "?" : ipsum ? `${ipsum}+ lists` : "no", Boolean(ipsum), "") : "") +
      lists.map(([name, is]) => chip(name, is === null ? "?" : is ? "yes" : "no", is === true)).join("");
  const at = Math.max(asked.shodan ? shodan.at : 0, asked.abuse ? abuse.at : 0);
  return `${top}<div class="tiles">${tiles}</div>${gang ? "" : `<div class="sources"><div class="chips">${chips}</div>${look(at ? when(at, "minute") : "", Boolean(at))}</div>`}`;
}

// What shows over an address in Activity: the top of the same panel, with who it is
// and the first reason. who is text.
export function peekOf({ rated, on, said, mark = 0, known, used = false, network = "", who }) {
  const { shodan, abuse } = said || {};
  const asked = { shodan: on.shodan && shodan, abuse: on.abuse && abuse };
  const [main] = rated.reasons;
  return `<div class="rated ${rated.level}">${ring(rated)}<span class="say">${titled(rated, { abuse: asked.abuse, mark, known, used, shared: manyOn({ mark, ...asked, network }) })}<span>${esc(who)}.</span>${main ? `<span class="told">${esc(main.text)}</span>` : ""}</span></div>`;
}

export const RATED_CSS =
  `.rated{--tone:var(--dim)}.rated.critical,.rated.high{--tone:var(--bad)}.rated.medium{--tone:var(--warn)}.rated.known{--tone:var(--link)}.rated summary{display:flex;align-items:center;gap:1.25rem;min-height:0;color:var(--text);list-style:none}.rated summary::-webkit-details-marker{display:none}.rated[open] summary{margin:0}` +
  `.ring{flex:0 0 7rem;width:7rem;height:7rem}.ring circle{fill:none;stroke:var(--raised);stroke-width:9}.ring .part{stroke:var(--tone);stroke-linecap:round}.ring text{text-anchor:middle;fill:var(--tone)}.ring .n{font-size:27px;font-weight:700}.ring .of{font-size:10px;fill:var(--dim)}` +
  `.say{display:flex;flex-direction:column;align-items:flex-start;min-width:0}.say strong{font-size:1.3rem;line-height:1.3;margin:.4rem 0 .15rem;overflow-wrap:anywhere}.say .badge{vertical-align:middle}.say .told{color:var(--dim)}.why{color:var(--link);text-decoration:underline;text-underline-offset:.2em;margin-top:.25rem}.rated[open] .shut,.rated:not([open]) .open{display:none}` +
  `.level{border:1px solid var(--tone);border-radius:999px;color:var(--tone);padding:.1rem .8rem;font-size:.85rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em}.level::before{content:"";display:inline-block;width:.5rem;height:.5rem;border-radius:50%;background:var(--tone);margin-right:.5rem;vertical-align:.06em}.critical .level{background:color-mix(in srgb,var(--bad) 20%,transparent)}`;
export const PEEK_CSS = `#tip.peek{max-width:min(26rem,calc(100vw - 1rem));padding:.8rem 1rem}#tip .rated{display:flex;align-items:center;gap:1rem;color:var(--text)}#tip .ring{flex-basis:5rem;width:5rem;height:5rem}#tip .say{overflow-wrap:anywhere}`;
export const OTHERS_CSS =
  RATED_CSS +
  `.reasons,.tile{border:1px solid var(--line);border-radius:6px;background:var(--bg);padding:.8rem 1rem}.reasons{margin-top:1rem}.reasons h3,.tile h3{font-size:.8rem;font-weight:600;text-transform:uppercase;letter-spacing:.06em;color:var(--dim);margin:0 0 .35rem}.reasons ul{list-style:none;margin:0 0 .75rem;padding:0}.reasons li{display:flex;gap:1rem;padding:.55rem 0;border-top:1px solid var(--line)}.reasons li:first-child{border-top:0}.reasons li small,.tile small{display:block;font-size:.9rem;color:var(--dim)}.reasons p{margin:.3rem 0 0;color:var(--dim);overflow-wrap:anywhere}.reasons p b{color:var(--text);font-weight:600}` +
  `.bars{flex:none;display:flex;gap:4px;padding-top:.6rem}.bars i{width:18px;height:6px;border-radius:3px;background:var(--raised)}.bars.strong .on{background:var(--bad)}.bars.medium .on{background:var(--warn)}.bars.weak .on{background:var(--edge)}` +
  `.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,10rem),1fr));gap:.75rem;margin-top:1rem}@media (max-width:640px){.tiles{grid-template-columns:1fr}.ring{flex-basis:6rem;width:6rem;height:6rem}}.tile{min-width:0;overflow-wrap:anywhere}.tile b{display:block;font-weight:600;line-height:1.4}` +
  `.sources{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.6rem 1rem;border-top:1px solid var(--line);margin-top:1rem;padding-top:1rem}.chips{display:flex;flex-wrap:wrap;gap:.5rem}.chip{border:1px solid var(--line);border-radius:6px;padding:.2rem .6rem;font-size:.9rem;color:var(--dim);text-decoration:none}.chip b{color:var(--text);font-weight:600}a.chip:hover{border-color:var(--edge)}.chip.bad{border-color:var(--bad)}.chip.bad b{color:var(--bad)}`;
