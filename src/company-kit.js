// Makes the made-up company for Daedalus mode (daedalus.js): people, products,
// numbers, servers and six pages, all picked by the owner's own secret seed, so
// that no two owners get the same one. Also the two checks that go with it:
// whether a name may be used at all, and whether pages ask anything of a
// visitor. Only the wizard (wizard.js) loads this. Pure logic; what it makes is
// saved, so a later version of these tables changes nothing that exists.
import { hmac, utf8 } from "./hmac.js";
import { NAMES, numbers, readStory } from "./world.js";
import { esc } from "./shell.js";
import { LAYOUTS as FULL_LAYOUTS, TEXTS, makeSite, pastOf, siteFaults } from "./company-site.js";

const list = (text) => text.split(" ");

// ---- the name -----------------------------------------------------------------------

export const NAME_MAX = 40;
// Trades that the law keeps for those who are allowed to use the word, or that
// people trust with their money, health or safety.
const PROTECTED =
  /\b(bank\w*|credit ?union|insur\w*|assurance|mortgage\w*|loans?|lending|invest\w*|securities|brokers?|pension\w*|trust|trustee\w*|clinic\w*|hospital\w*|pharma\w*|medic\w*|health\w*|doctors?|dental|dentists?|nurs\w*|police|sheriff|courts?|council|ministry|government|federal|national|state|county|city|municipal|embassy|army|navy|military|schools?|college\w*|universit\w*|academy|charit\w*|foundation|church|red cross|law|legal|lawyers?|attorneys?|notary|solicitors?|crypto\w*|wallets?|exchange|casino\w*|bet\w*|lottery|election\w*|votes?|voting|fire department|ambulance|emergency|royal|olympic\w*|chartered)\b/i;
// Well-known companies and brands. It cannot name them all, and the page says so.
const KNOWN = list(
  "microsoft google alphabet apple amazon facebook instagram whatsapp netflix twitter linkedin youtube tiktok snapchat pinterest reddit discord telegram spotify paypal stripe shopify ebay etsy alibaba aliexpress walmart target costco kroger tesco lidl aldi carrefour ikea lowes homedepot bestbuy wayfair zalando rakuten mercadolibre uber lyft airbnb booking expedia tripadvisor doordash grubhub instacart " +
    "oracle salesforce adobe intuit quickbooks servicenow workday atlassian jira confluence slack zoom dropbox docusign hubspot zendesk freshworks freshdesk mailchimp twilio sendgrid okta auth0 cloudflare fastly akamai digitalocean linode vultr hetzner godaddy namecheap squarespace wordpress wix github gitlab bitbucket docker kubernetes hashicorp terraform datadog splunk elastic mongodb redis snowflake databricks palantir cisco juniper fortinet paloalto crowdstrike sophos norton mcafee kaspersky bitdefender avast eset trendmicro proofpoint mimecast barracuda sonicwall ubiquiti netgear tplink dlink mikrotik aruba solarwinds connectwise kaseya datto ninjaone teamviewer anydesk logmein citrix vmware broadcom redhat canonical ubuntu debian suse veeam veritas commvault acronis nutanix " +
    "intel nvidia qualcomm samsung sony panasonic toshiba hitachi fujitsu lenovo dell asus acer logitech philips siemens bosch schneider honeywell emerson rockwell johnson abb omron mitsubishi yokogawa danfoss legrand eaton generalelectric whirlpool dyson garmin fitbit gopro nikon canon epson xerox ricoh lexmark brother kyocera zebra motorola nokia ericsson huawei xiaomi oppo vivo realme oneplus " +
    "tesla toyota honda nissan hyundai volkswagen mercedes porsche ferrari chrysler chevrolet cadillac subaru mazda volvo scania caterpillar komatsu deere boeing airbus lockheed raytheon northrop spacex fedex dhl maersk usps verizon comcast vodafone telefonica tmobile sprint orange telekom " +
    "accenture deloitte kpmg pwc capgemini cognizant infosys wipro atos unisys leidos booz mckinsey bain gartner forrester " +
    "chase citigroup citibank wellsfargo barclays hsbc santander deutsche mastercard visa americanexpress discover square venmo revolut klarna adyen coinbase binance kraken robinhood fidelity vanguard schwab blackrock " +
    "cocacola pepsi nestle unilever kraft heinz kellogg starbucks mcdonalds subway dominos nike adidas puma reebok levis gucci prada chanel hermes rolex disney warner paramount universal nintendo playstation xbox steam roblox epicgames ubisoft activision blizzard lego hasbro mattel pfizer moderna novartis roche bayer merck sanofi astrazeneca " +
    "openai anthropic perplexity mistral huggingface wikipedia mozilla firefox shodan censys greynoise spamhaus rapid7 tenable qualys wazuh",
);
const known = new Set(KNOWN);
const ENDINGS = /\b(inc|llc|ltd|limited|corp|corporation|company|co|gmbh|plc|group|holdings|systems|software|technologies|technology|tech|labs|solutions|services|support|devices|global|international|online|digital)\b/g;

function near(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 5) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  // Two letters that changed places are as close as one that was changed.
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}
// Why a name may not be used, or "". A name that passes may still be somebody's:
// the wizard has the owner search for it.
export function nameFault(value) {
  const name = String(value || "").trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9 .-]*$/.test(name) || !/[A-Za-z]{2}/.test(name)) return "Use letters, digits, spaces, dots and hyphens, starting with a letter or digit.";
  if (name.length > NAME_MAX) return `Keep it to ${NAME_MAX} characters.`;
  const plain = name.toLowerCase().replace(/[.-]/g, " ").replace(/\s+/g, " ").trim();
  const kept = PROTECTED.exec(plain);
  if (kept) return `"${kept[0]}" is a word people trust with their money, health or rights. Pick a name without it.`;
  const bare = plain.replace(ENDINGS, " ").replace(/\s+/g, " ").trim();
  if (!bare) return "That is only the end of a company's name. Add something of its own.";
  const tries = new Set([bare.replace(/ /g, ""), plain.replace(/ /g, ""), ...bare.split(" ")]);
  for (const one of tries) {
    if (known.has(one)) return "That is a real company's name, or has one in it. Make one up.";
    for (const real of known) if (near(one, real)) return "That is one letter away from a real company's name. Make one up.";
  }
  return "";
}

// ---- the tables ---------------------------------------------------------------------

const cross = (first, second) => (n, count) => {
  const [a, b] = [n.some(first, first.length), n.some(second, second.length)];
  const out = new Set();
  for (let i = 0; out.size < count && i < count * 20; i++) out.add(`${a[i % a.length]} ${b[(i + Math.floor(i / a.length)) % b.length]}`);
  return [...out];
};
const KIND_TABLES = {
  software: {
    label: "Software",
    said: "Software company",
    things: "products",
    products: cross(list("Dock Route Stock Shift Ledger Parcel Yard Crate Batch Depot Permit Roster Meter Asset Pallet Order Badge Lease Fleet Gate Claim Spare Tool Plant Shelf Return Store Freight"), list("Planner Board Count Desk Log Watch Book Sheet Tracker Queue Map Guide Bridge Monitor Keeper Register Finder Diary")),
    slugs: ["products", "software", "applications", "modules"],
    title: ["Products", "Our software", "Applications", "Modules"],
    lead: ["Software for the people who keep goods moving.", "Small programs for warehouses, yards and workshops.", "We write the programs behind the loading dock.", "Planning and counting software for busy storerooms.", "Tools for teams that still print their lists.", "Programs that replace the spreadsheet nobody dares to touch."],
    does: ["Each program does one job and shares its data with the others.", "Every module works by itself, and better next to another one.", "They run in a browser on a server in your own building.", "One set of records, and as many modules as a site needs.", "Customers start with one program and add the next when they are ready."],
    roles: ["Development", "Support", "Operations", "Testing", "Design", "Planning", "Finance", "Sales"],
    line: ["keeps the list everybody works from", "shows what is late before anybody asks", "replaces a paper form", "prints the labels and remembers them", "adds up the week", "tells two shifts the same thing", "finds what was put in the wrong place", "sends the figures on at night"],
  },
  support: {
    label: "IT support",
    said: "IT support company",
    things: "services",
    products: cross(list("Desktop Network Printer Server Backup Wireless Phone Laptop Office Remote Weekend Storage Cable Branch Workshop Update Account Monitor Rack Evening"), list("Care Watch Visit Setup Check Cover Line Review Move Refresh Rescue Handover Survey Plan")),
    slugs: ["services", "what-we-do", "support-plans", "coverage"],
    title: ["Services", "What we do", "Support plans", "Coverage"],
    lead: ["We look after the computers of small offices.", "The IT department for companies without one.", "Networks, printers and everything plugged into them.", "Support for offices that would rather think about something else.", "A few people who know your server room by heart.", "We keep small networks boring."],
    does: ["Every customer has one technician who knows the building.", "Most things are settled remotely before the coffee is cold.", "We write down what we change, so the next visit is shorter.", "Work on servers happens in the evening, never on a Monday.", "Plans can be combined, and most customers have three or four."],
    roles: ["Support", "Operations", "Field service", "Networks", "Planning", "Finance", "Purchasing", "Training"],
    line: ["for offices with up to forty desks", "once a month, on a fixed day", "with a written report afterward", "for one building or several", "done from here, without a visit", "with spare parts on the van", "after hours, so nobody has to wait", "for equipment of any age"],
  },
  devices: {
    label: "Device maker",
    said: "Device maker",
    things: "devices",
    products: cross(list("Door Flow Tank Pump Valve Level Pressure Freezer Boiler Vent Gate Cable Smoke Humidity Motion Current Voltage Belt Silo Filter Heater Damper"), list("Sensor Relay Counter Logger Switch Gauge Beacon Controller Probe Repeater Terminal Module Timer Display")),
    slugs: ["devices", "hardware", "range", "catalog"],
    title: ["Devices", "Hardware", "The range", "Catalog"],
    lead: ["Sensors and controllers for buildings that never close.", "Small boxes that measure, count and switch.", "We build the gray box next to the door.", "Measuring devices for plant rooms and cold stores.", "Hardware that is fitted once and forgotten.", "Controllers for pumps, vents and everything that hums."],
    does: ["All of them speak the same two wires and the same protocol.", "Every device is tested for a day before it leaves the bench.", "Firmware is the same across the range, so spares are simple.", "They fit a standard rail and run from a standard supply.", "Old models stay in the catalog for as long as we can get the parts."],
    roles: ["Development", "Assembly", "Testing", "Support", "Purchasing", "Logistics", "Quality", "Sales"],
    line: ["for rail mounting", "with a display you can read in the dark", "sealed against dust", "with two inputs and one output", "runs for years on one battery", "for indoor and outdoor use", "keeps a month of readings", "replaces the previous model screw for screw"],
  },
};
export const KINDS = Object.entries(KIND_TABLES).map(([id, { label, said }]) => ({ id, label, said }));
export const thingsOf = (kind) => KIND_TABLES[kind].things;

const PALETTES = [
  ["slate and teal", "#f6f8f9", "#1f2d36", "#0b6e6e", "#dfe6e9"],
  ["navy and amber", "#fbfaf6", "#17233f", "#8a5a00", "#e6e2d6"],
  ["charcoal and green", "#f7f8f6", "#262a26", "#2c6b35", "#dfe4dc"],
  ["ink and coral", "#fcf8f6", "#22202b", "#b03a2a", "#ecdfd9"],
  ["forest and sand", "#faf7f0", "#1f3326", "#76541f", "#e8e0cf"],
  ["plum and gray", "#f8f7f9", "#33243a", "#7a3372", "#e4dfe6"],
  ["steel and orange", "#f7f8fa", "#26323f", "#a34a08", "#dde3ea"],
  ["stone and blue", "#f8f7f4", "#2d2b28", "#1f5a96", "#e3e0d9"],
];
const FONTS = ["system-ui, sans-serif", "Georgia, 'Times New Roman', serif", "Verdana, Geneva, sans-serif", "'Trebuchet MS', 'Segoe UI', sans-serif"];
const LAYOUTS = 6;

const SERVER_NAMES = [(a, k, i) => `${a}-${k}-${i}`, (a, k, i) => `${k}${i}-${a}`, (a, k, i) => `${a}${k}0${i}`, (a, k, i) => `srv-${k}-${i}`, (a, k, i) => `${k}-0${i}`];
const SERVER_ROLES = [[["db", "sql", "data"], "Main database"], [["db", "sql", "data"], "Copy of the database"], [["web", "www", "app"], "Website and intranet"], [["files", "share", "nas"], "Shared folders"], [["backup", "bak", "vault"], "Nightly backups"], [["build", "ci", "jobs"], "Builds and scheduled jobs"], [["print", "labels", "scan"], "Printers and scanners"]];

// ---- the story ----------------------------------------------------------------------

// draw counts how often the owner asked for other people, products or colors.
// Each has numbers of its own, so asking for one leaves the others as they are.
// `site`: "full" for the big one (company-site.js), which has a past counted back
// from the day it was `made`. `off`: parts of the maze it does without. `texts`: what
// the owner wrote. `given`: facts that a company had before it came here, which
// take the place of what would be picked.
export function makeStory(seed, host, { name, kind, draw = {}, site = "small", made = 0, off = [], on = [], texts = {}, given = null }) {
  const { look: hadLook, past: hadPast, ...had } = given || {};
  const table = KIND_TABLES[kind];
  const from = (part, times = 0) => {
    const b = hmac(seed, utf8(`company|${host}|${kind}|${part}|${times}`));
    return numbers(((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0);
  };
  const p = from("people", draw.people);
  const people = [...p.some(NAMES, p.between(9, 14))].map((one, i) => ({ name: one, role: i === 0 ? "Administrator" : p.one(table.roles) }));
  const t = from("products", draw.products);
  const products = table.products(t, t.between(24, 40)).map((one, i) => ({ name: one, line: table.line[(i + t.next(3)) % table.line.length] }));
  const letters = () => String.fromCharCode(65 + t.next(26));
  const numbered = (word) => ({ prefix: t.one([word, `${word}${letters()}`, `${letters()}${letters()}`]), start: t.between(10000, 890000) });
  const order = numbered("SO");
  const invoice = numbered("INV");
  const s = from("servers", draw.people);
  const app = s.one(list("floor core depot bench hub track portal ops base line works grid"));
  const scheme = s.one(SERVER_NAMES);
  const words = new Map();
  const seen = {};
  const servers = SERVER_ROLES.slice(0, s.between(5, 7)).map(([kinds, use]) => {
    if (!words.has(kinds[0])) words.set(kinds[0], s.one(kinds));
    const word = words.get(kinds[0]);
    seen[word] = (seen[word] || 0) + 1;
    return { name: scheme(app, word, seen[word]), use };
  });
  const l = from("look", draw.look);
  const look = { layout: l.between(1, LAYOUTS), palette: l.next(PALETTES.length), font: l.next(FONTS.length), words: l.next(1e9), ...hadLook };
  const full = site === "full" && made > 0;
  if (full) look.layout = 1 + (look.words % FULL_LAYOUTS);
  return {
    name,
    kind,
    app,
    people,
    servers,
    products,
    numbers: { order: `${order.prefix}-${order.start}`, invoice: `${invoice.prefix}-${invoice.start}` },
    ...had,
    look,
    off,
    on,
    texts,
    ...(full && { site, ...(hadPast || pastOf(from("past"), made)) }),
  };
}
// Facts from outside, or null when any of them cannot be used. A look and a past
// may come with them; without those they are picked as for any other.
const FACTS = ["app", "people", "servers", "products", "numbers"];
export function givenOf(facts) {
  if (!facts || typeof facts !== "object" || !FACTS.every((id) => facts[id])) return null;
  const lines = Array.isArray(facts.products) && facts.products.every((p) => p && typeof p.line === "string" && /^[A-Za-z][\x20-\x7e]{2,159}$/.test(p.line) && !pageFaults(`<meta name="robots" content="noindex, nofollow"><p>${esc(p.line)}</p>`).length);
  const { look = null, past = null } = facts;
  const { releases, incidents } = past || {};
  if (!lines || !readStory({ name: "A company", app: facts.app, people: facts.people, servers: facts.servers, products: facts.products.map((p) => p.name), numbers: facts.numbers, ...(past && { releases, incidents }) })) return null;
  const whole = (n, least, most) => Number.isInteger(n) && n >= least && n <= most;
  if (look && !(whole(look.layout, 1, LAYOUTS) && whole(look.palette, 0, PALETTES.length - 1) && whole(look.font, 0, FONTS.length - 1) && whole(look.words, 0, 1e9))) return null;
  if (past && !(releases && incidents && whole(past.founded, 1900, 2100) && whole(past.planned, 1e9, 1e10))) return null;
  return {
    ...(look && { look: { layout: look.layout, palette: look.palette, font: look.font, words: look.words } }),
    ...(past && { past: { founded: past.founded, planned: past.planned, releases: releases.map(({ version, at }) => ({ version, at })), incidents: incidents.map(({ at, what }) => ({ at, what })) } }),
    app: facts.app,
    people: facts.people.map(({ name, role }) => ({ name, role })),
    servers: facts.servers.map(({ name, use }) => ({ name, use })),
    products: facts.products.map(({ name, line }) => ({ name, line })),
    numbers: { order: facts.numbers.order, invoice: facts.numbers.invoice },
    // Its own sentences for the clues, which are checked where they are needed (clues.js).
    ...(facts.clues && typeof facts.clues === "object" && { clues: facts.clues }),
  };
}
// The part of it that the traps tell (readStory in world.js).
export const toldOf = (story) => {
  const { name, app, people, servers, products, numbers: n, off = [], on = [], releases, incidents, clues } = story;
  return { name, app, people, servers, products: products.map((p) => p.name), numbers: n, off, ...(on.length && { on }), ...(clues && { clues }), ...(releases && { releases, incidents, ...(!off.includes("website") && { frame: makePages(story).frame }) }) };
};
export const lookOf = ({ look, site }) => `Layout ${look.layout} of ${site === "full" ? FULL_LAYOUTS : LAYOUTS}, ${PALETTES[look.palette][0]}`;

// ---- the six pages ------------------------------------------------------------------

export function makePages(story) {
  if (story.site === "full") return makeSite(story, { palette: PALETTES[story.look.palette], font: FONTS[story.look.font], things: KIND_TABLES[story.kind].things });
  const table = KIND_TABLES[story.kind];
  const n = numbers(story.look.words + 1);
  const name = esc(story.name);
  const [, paper, ink, accent, soft] = PALETTES[story.look.palette];
  const { layout } = story.look;
  const which = n.next(table.slugs.length);
  const nav = {
    things: [table.slugs[which], table.title[which]],
    about: n.one([["about", "About"], ["company", "Company"], ["about-us", "About us"], ["who-we-are", "Who we are"]]),
    help: n.one([["support", "Support"], ["help", "Help"], ["customers", "For customers"], ["questions", "Questions"]]),
    news: n.one([["news", "News"], ["updates", "Updates"], ["notes", "Notes"], ["changes", "What changed"]]),
    staff: n.one([["staff", "Staff"], ["employees", "Employees"], ["team", "Team"], ["internal", "Internal"]]),
  };
  const order = n.some(["things", "about", "help", "news"], 4);
  const links = [...order, "staff"];
  const css =
    `*{box-sizing:border-box}body{margin:0;background:${paper};color:${ink};font:17px/1.6 ${FONTS[story.look.font]}}a{color:${accent}}main,.in{max-width:${n.one([880, 940, 1020])}px;margin:0 auto;padding:0 20px}h1{font-size:${n.one(["2rem", "2.3rem", "2.6rem"])};line-height:1.2}h2{margin-top:2rem}` +
    `header{${layout % 3 === 0 ? `background:${ink};color:${paper}` : layout % 3 === 1 ? `border-bottom:1px solid ${soft}` : `background:${soft}`}}header .in{display:flex;flex-wrap:wrap;gap:4px 24px;align-items:center;padding-top:14px;padding-bottom:14px${layout > 3 ? ";flex-direction:column;align-items:flex-start" : ""}}header b{font-size:1.15rem;margin-right:auto}header a{color:inherit;text-decoration:none}header nav{display:flex;flex-wrap:wrap;gap:4px 18px}header nav a:hover,header nav a[aria-current]{text-decoration:underline}` +
    `.list{list-style:none;padding:0;display:grid;gap:${n.one([10, 14, 18])}px;grid-template-columns:repeat(auto-fill,minmax(${layout % 2 ? 260 : 400}px,1fr))}.list li{border:1px solid ${soft};${layout % 2 ? "border-radius:6px;" : `border-width:0 0 1px;`}padding:12px 14px}.list span{display:block;opacity:.8}` +
    `.lead{font-size:1.2rem;max-width:44em}footer{margin-top:48px;border-top:1px solid ${soft};font-size:.9rem;opacity:.85}@media (max-width:460px){.list{grid-template-columns:1fr}}`;
  const draw = (title, current, body) =>
    `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="robots" content="noindex, nofollow">\n<title>${title === name ? name : `${title} - ${name}`}</title>\n<style>${css}</style>\n</head>\n<body>\n` +
    `<header><div class="in"><b><a href="/">${name}</a></b><nav>${links.map((id) => `<a href="/${nav[id][0]}"${id === current ? ' aria-current="page"' : ""}>${nav[id][1]}</a>`).join("")}</nav></div></header>\n<main>\n${body}\n</main>\n` +
    `<footer><div class="in"><p>${name}. ${own.footer ? esc(own.footer) : footer}</p></div></footer>\n</body>\n</html>\n`;
  const footer = n.one(["Made by the people who answer the questions.", "Pages last gone over this quarter.", "This site has no cookies.", "Nothing here needs an account.", "Written in the office, between two calls."]);
  const items = (some) => `<ul class="list">\n${some.map((p) => `<li><strong>${esc(p.name)}</strong><span>${p.line.charAt(0).toUpperCase()}${p.line.slice(1)}.</span></li>`).join("\n")}\n</ul>`;
  const link = (id, words) => `<a href="/${nav[id][0]}">${words}</a>`;
  // What the owner wrote takes the place of what was picked.
  const own = story.texts || {};
  const stock = { headline: n.one(table.lead) };
  const does = n.some(table.does, 3);
  const team = story.people.length;
  Object.assign(stock, { intro: does[0], offer: does[2], how: does[1], footer });
  const said = (id) => esc(own[id] || stock[id]);
  const roles = [...new Set(story.people.slice(1).map((p) => p.role))];

  const sections = n.some(
    [
      `<h2>${n.one(["A few of them", "To start with", "Often asked about", "In use most"])}</h2>\n${items(n.some(story.products, 6))}\n<p>${link("things", n.one(["See all of them", "The whole list", "Everything we have"]))}</p>`,
      `<h2>${n.one(["How we work", "The way we do it", "What to expect"])}</h2>\n<p>${said("how")} ${n.one(["We would rather say no than be late.", "Questions go to the person who did the work.", "What is agreed gets written down the same day.", "Nobody here works on more than two things at once."])}</p>`,
      `<h2>${n.one(["Lately", "This season", "Just now"])}</h2>\n<p>${n.one(["We are moving some of our own servers, so internal pages may be slow.", "The storeroom has been counted, and the numbers were nearly right.", "Two new people have started, and both already have a desk.", "The old intranet is still being tidied up."])} ${link("news", n.one(["More of this", "Read on", "Older notes"]))}</p>`,
    ],
    3,
  );
  const month = ["January", "March", "April", "June", "September", "October", "November"];
  const notes = n.some(
    [
      `A new version of ${esc(n.one(story.products).name)} is with the first customers.`,
      "The office is closed on public holidays, and somebody is on call all the same.",
      "Order numbers got longer. The old ones still work.",
      "We replaced the storage behind the shared folders. Nothing was lost.",
      `${esc(n.one(story.products).name)} has better instructions now, with pictures.`,
      "The list of servers was brought up to date.",
      "The kitchen has been painted. It took longer than the last release.",
      "Tickets are answered in the order they come in again.",
    ],
    5,
  );
  const pages = {
    "/": draw(name, "", `<h1>${said("headline")}</h1>\n<p class="lead">${said("intro")}</p>\n${sections.join("\n")}`),
    [`/${nav.things[0]}`]: draw(nav.things[1], "things", `<h1>${nav.things[1]}</h1>\n<p class="lead">${said("offer")}</p>\n${items(story.products)}`),
    [`/${nav.about[0]}`]: draw(
      nav.about[1],
      "about",
      `<h1>${nav.about[1]}</h1>\n<p class="lead">${n.one([`${name} is ${team} people and one large table.`, `There are ${team} of us, and most have done more than one job here.`, `${name} has stayed small on purpose: ${team} people at the last count.`])}</p>\n<p>${n.one(["It began with one customer who had a problem nobody else wanted.", "The first year was spent in a room without windows.", "We started by fixing what somebody else had left behind."])} ${n.one(["That customer is still with us.", "Some of that work is still running.", "We have windows now."])}</p>\n<h2>${n.one(["Who does what", "Departments", "The work"])}</h2>\n<ul>\n${roles.map((r) => `<li>${r}</li>`).join("\n")}\n</ul>`,
    ),
    [`/${nav.help[0]}`]: draw(
      nav.help[1],
      "help",
      `<h1>${nav.help[1]}</h1>\n<p class="lead">${n.one(["Customers reach us through the contact named in their agreement.", "Every customer has a contact here, whose name is on the first page of the agreement.", "Please go through your own contact, who knows your setup."])}</p>\n<h2>${n.one(["Have this ready", "What we will ask for", "Before you call"])}</h2>\n<ul>\n<li>${n.one(["The order number. It looks like", "Your order number, for example"])} <strong>${story.numbers.order}</strong>.</li>\n<li>${n.one(["For a question about an invoice, its number, such as", "The invoice number, if it is about one:"])} <strong>${story.numbers.invoice}</strong>.</li>\n<li>${n.one(["What changed since it last worked.", "When it started, as well as you remember.", "What the screen says, word for word."])}</li>\n</ul>`,
    ),
    [`/${nav.news[0]}`]: draw(nav.news[1], "news", `<h1>${nav.news[1]}</h1>\n${n.some(month, notes.length).map((m, i) => `<h2>${m}</h2>\n<p>${notes[i]}</p>`).join("\n")}`),
    [`/${nav.staff[0]}`]: draw(
      nav.staff[1],
      "staff",
      `<h1>${nav.staff[1]}</h1>\n<p class="lead">${n.one(["For people who work here.", "These links are for colleagues.", "Nothing on this page is of use to customers."])}</p>\n<ul>\n<li><a href="/intranet/">${n.one(["Intranet", "Internal pages", "The intranet"])}</a></li>\n<li><a href="/intranet/tickets/index.html">${n.one(["Tickets", "Open tickets", "Ticket list"])}</a></li>\n<li><a href="/intranet/servers.html">${n.one(["Servers", "List of servers", "Where things run"])}</a></li>\n</ul>`,
    ),
  };
  const missing = draw(n.one(["Not found", "No such page", "Page not found"]), "", `<h1>${n.one(["There is no page here", "That page does not exist", "Nothing at this address"])}</h1>\n<p>${n.one(["It may have moved.", "The address may have changed.", "Perhaps the link was old."])} <a href="/">${n.one(["Back to the start", "Home", "Go to the first page"])}</a></p>`);
  const robots = `User-agent: *\n${["/intranet/", "/login", ...n.some(["/admin/", "/.git/", "/wp-admin/", "/phpmyadmin/"], 2)].map((path) => `Disallow: ${path}\n`).join("")}`;
  const words = Object.fromEntries(Object.keys(stock).map((id) => [id, own[id] || stock[id]]));
  return { pages, missing, robots, words, titles: ["front", thingsOf(story.kind), "about", "support", "news", "staff"] };
}

// ---- the check ----------------------------------------------------------------------

// Everything about a page that would ask something of a visitor, load
// something from elsewhere, or could be taken for a real shop. Empty is good.
export function pageFaults(html) {
  const out = [];
  const say = (found, what) => found && out.push(what);
  const words = html.replace(/<style>[\s\S]*?<\/style>/g, " ").replace(/<[^>]*>/g, " ");
  say(/<\s*(form|input|button|textarea|select|script|iframe|frame|object|embed|video|audio|img|link|base)\b/i.test(html), "a form, a script, or something that is loaded");
  say(/\son[a-z]+\s*=/i.test(html) || /javascript:/i.test(html), "something that runs");
  say(/(?:https?:)?\/\/[a-z0-9]/i.test(html) || /url\(|@import/i.test(html), "an address on another host");
  say(/[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(html) || /mailto:|tel:/i.test(html), "an e-mail address or a phone link");
  say(/\+?\(?\d{2,4}\)?[ .-]\d{3}[ .-]\d{3,4}\b/.test(words), "a phone number");
  say(/\b\d{1,5} [A-Z][a-z]+ (Street|St|Road|Rd|Avenue|Ave|Lane|Drive|Boulevard|Blvd|Way)\b/.test(words), "a street address");
  say(/[$€£]\s?\d|\b\d+([.,]\d\d)? ?(USD|EUR|GBP|dollars|euros)\b/i.test(words), "a price");
  say(/\b(buy|purchase(?! orders?\b)|sign ?up|subscribe|apply now|donate|checkout|add to cart|free trial|log ?in|password)\b/i.test(words), "words that ask a visitor to do something");
  say(!/<meta name="robots" content="noindex, nofollow">/.test(html), "no line that keeps search engines away");
  return out;
}

// A well-known company that a text speaks of, or "". Some of their names are everyday
// words, which only count where a name would stand.
const EVERYDAY = new Set(list("target chase square discover orange brother zoom slack confluence apple subway sprint steam oracle elastic snowflake stripe universal paramount fidelity vanguard canonical booking booz workday visa zebra emerson sage suse wish shell kraft lego uber"));
export function realNameIn(text) {
  for (const m of String(text).matchAll(/[A-Za-z][A-Za-z0-9]+/g)) {
    const word = m[0].toLowerCase();
    if (!known.has(word)) continue;
    const before = text.slice(0, m.index).trimEnd();
    if (!EVERYDAY.has(word) || (/^[A-Z]/.test(m[0]) && before && !/[.!?:>]$/.test(before))) return m[0];
  }
  return "";
}
// Everything there is to check about a whole site. Empty is good.
export function allFaults(story, made = makePages(story)) {
  const texts = [...Object.entries(made.pages), ["not found", made.missing], ...(made.frame ? [["the frame", made.frame]] : [])];
  const out = texts.flatMap(([path, html]) => pageFaults(html).map((what) => `${path}: ${what}`));
  for (const [path, html] of texts) {
    const real = realNameIn(html.replace(/<style>[\s\S]*?<\/style>/g, " ").replace(/<[^>]*>/g, " "));
    if (real) out.push(`${path}: the name of a real company, ${real}`);
  }
  return story.site === "full" ? [...out, ...siteFaults(story, made)] : out;
}

// What the owner may write, and why a text is refused, or "".
export { TEXTS };
export function textFault(id, value) {
  const field = TEXTS.find((t) => t.id === id);
  const text = String(value || "").trim();
  if (!field) return "There is no such text.";
  if (!text) return "";
  if (text.length > field.max) return `${field.label}: keep it to ${field.max} characters.`;
  if (id === "product") return /^[A-Za-z][A-Za-z0-9 -]*$/.test(text) ? nameFault(text) : "The name of the product starts with a letter and has letters, digits, spaces and hyphens only.";
  const [fault] = pageFaults(`<meta name="robots" content="noindex, nofollow"><p>${esc(text)}</p>`);
  if (fault) return `${field.label} has ${fault} in it. Leave that out.`;
  if (/https?:|www\.|\b[a-z0-9-]+\.(com|net|org|io|dev|co|app)\b/i.test(text)) return `${field.label}: leave web addresses out.`;
  const real = realNameIn(text);
  return real ? `${field.label} names a real company, ${real}. Leave it out.` : "";
}
