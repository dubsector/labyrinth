// The makers of search engines, AI crawlers and the like: what their bots call
// themselves, and how each can be told from one that only says so (known.js). A
// probe gets its name from here when it arrives (classify.js).
import { keptFor } from "./kept.js";
const SEARCH = "Search engine";
const AI = "AI crawler";
const LINKS = "Link previews";
const SEO = "Search marketing";
const UP = "Site monitoring";
const ranges = (...names) => names.map((name) => `https://developers.google.com/static/crawling/ipranges/${name}.json`);

// A maker's visits have different people behind them: a crawler goes around by
// itself, another client fetches a page because a person asked for it, and an agent
// acts for one. Each is a bot of its own here, with the names it gives and the list
// of addresses its maker publishes for it.
const ROLES = { crawler: ["Crawler", (name) => `${name} crawler`], asked: ["Sent by a person", (name) => `${name}, asked by a person`], agent: ["AI agent", (name) => `${name} agent`] };
const roles = (maker, common, each) =>
  Object.entries(each).map(([role, { names, ...own }]) => ({ ...common, ...own, name: ROLES[role][1](maker), kind: ROLES[role][0], maker, role, names, re: new RegExp(names.join("|").replaceAll(".", "\\."), "i") }));
// First match wins. `at` is the operator's own domains. `own` is what its networks
// are registered as, only for one that rents none of them out: a customer of
// Google's or Amazon's cloud is not Google or Amazon.
export const BOTS = [
  ...roles("Google", { at: ["googlebot.com", "google.com"] }, {
    crawler: {
      about: "Reads pages for Google search, ads and AI", strict: true, lists: ranges("common-crawlers", "special-crawlers"),
      names: ["Googlebot", "Google-InspectionTool", "GoogleOther", "Google-Extended", "Google-CloudVertexBot", "Storebot-Google", "APIs-Google", "AdsBot-Google", "Mediapartners-Google", "Google-Safety", "DuplexWeb-Google"],
    },
    agent: { about: "Google's AI, doing something for a person", lists: ranges("user-triggered-agents"), names: ["Google-Agent"] },
    asked: {
      about: "Fetches a page for somebody who uses a Google product", at: ["google.com", "gae.googleusercontent.com"], lists: ranges("user-triggered-fetchers-google", "user-triggered-fetchers"),
      names: ["Google-Read-Aloud", "Google-GeminiNotebook", "Google-NotebookLM", "Google-Pinpoint", "Google-Lens", "Google-CWS", "Google-Site-Verification", "FeedFetcher-Google", "GoogleImageProxy", "GoogleProducer", "GoogleMessages", "GoogleDocs", "Google-Apps-Script", "AppEngine-Google"],
    },
  }),
  { name: "Bing", kind: SEARCH, re: /bingbot|bingpreview|msnbot|adidxbot/i, about: "Reads pages for Microsoft's search", at: ["search.msn.com"], lists: ["https://www.bing.com/toolbox/bingbot.json"], strict: true },
  { name: "DuckDuckGo", kind: SEARCH, re: /duckduckbot|duckassistbot/i, about: "Reads pages for DuckDuckGo", at: ["duckduckgo.com"], lists: ["https://duckduckgo.com/duckduckbot.json"] },
  { name: "Apple", kind: SEARCH, re: /applebot/i, about: "Reads pages for Siri and Spotlight", at: ["applebot.apple.com"], lists: ["https://search.developer.apple.com/applebot.json"], strict: true, own: /^apple\b/i },
  { name: "Yandex", kind: SEARCH, re: /yandex(bot|images|mobilebot|accessibilitybot)/i, about: "Reads pages for a Russian search engine", at: ["yandex.ru", "yandex.net", "yandex.com"], strict: true },
  { name: "Baidu", kind: SEARCH, re: /baiduspider/i, about: "Reads pages for a Chinese search engine", at: ["baidu.com", "baidu.jp"], strict: true },
  { name: "Petal", kind: SEARCH, re: /petalbot/i, about: "Reads pages for Huawei's search", at: ["petalsearch.com"] },
  { name: "Other search engine", kind: SEARCH, re: /slurp|sogou|seznambot|qwant|naverbot|yeti\//i, about: "A smaller search engine", at: [] },
  ...roles("OpenAI", { at: ["openai.com"], strict: true }, {
    crawler: { about: "Reads pages for ChatGPT", lists: ["https://openai.com/gptbot.json", "https://openai.com/searchbot.json", "https://openai.com/adsbot.json"], names: ["GPTBot", "OAI-SearchBot", "OAI-AdsBot"] },
    asked: { about: "Fetches a page for somebody who uses ChatGPT", lists: ["https://openai.com/chatgpt-user.json"], names: ["ChatGPT-User"] },
  }),
  // One list for all of them: it proves the maker, and the name says which it is.
  ...roles("Anthropic", { at: ["anthropic.com"], lists: ["https://claude.com/crawling/bots.json"], own: /^anthropic\b/i, ai: true }, {
    crawler: { about: "Reads pages for Claude", names: ["ClaudeBot", "Claude-SearchBot", "anthropic-ai"] },
    asked: { about: "Fetches a page for somebody who uses Claude", names: ["Claude-User"] },
    agent: { about: "Claude, doing something for a person", names: ["Claude-Agent"] },
  }),
  ...roles("Perplexity", { at: ["perplexity.ai"] }, {
    crawler: { about: "Reads pages for an AI search engine", lists: ["https://www.perplexity.ai/perplexitybot.json"], names: ["PerplexityBot"] },
    asked: { about: "Fetches a page for somebody who uses Perplexity", lists: ["https://www.perplexity.ai/perplexity-user.json"], names: ["Perplexity-User"] },
  }),
  ...roles("Mistral", { at: ["mistral.ai"] }, {
    crawler: { about: "Reads pages for Mistral's AI", lists: ["https://mistral.ai/mistralai-index-ips.json"], names: ["MistralAI-Index", "MistralAI-Training"] },
    asked: { about: "Fetches a page for somebody who uses Mistral's AI", lists: ["https://mistral.ai/mistralai-user-ips.json"], names: ["MistralAI-User"] },
  }),
  { name: "Reflection AI", kind: AI, re: /reflectionbot/i, about: "Reads pages for Reflection AI's models", at: ["reflection.ai"], lists: ["https://reflection.ai/bot/ips.json"] },
  // It publishes no addresses, and signs what it asks for instead.
  { name: "Exa", kind: AI, re: /exasearchbot/i, about: "Reads pages for a search engine that AIs use", at: ["exa.ai"] },
  ...roles("Exa", { at: ["exa.ai"] }, { asked: { about: "Fetches a page for somebody who uses Exa", names: ["ExaUser"] } }),
  { name: "Common Crawl", kind: AI, re: /ccbot/i, about: "Copies the web for research and AI training", at: ["commoncrawl.org"], lists: ["https://index.commoncrawl.org/ccbot.json"] },
  { name: "Amazon", kind: AI, re: /amazonbot/i, about: "Reads pages for Alexa and Amazon's AI", at: ["amazonbot.amazon"] },
  { name: "ByteDance", kind: AI, re: /bytespider/i, about: "Reads pages for the makers of TikTok", at: ["bytedance.com"] },
  ...roles("Meta", { at: ["facebook.com", "fbsv.net"], own: /^(facebook|meta platforms)\b/i }, {
    crawler: { about: "Reads pages for Meta's search and AI", names: ["meta-externalagent", "meta-webindexer", "FacebookBot"] },
    asked: { about: "Looks at links that people share on Facebook, Instagram and WhatsApp, or ask its AI about", names: ["meta-externalfetcher", "facebookexternalhit", "WhatsApp"] },
  }),
  { name: "Link preview", kind: LINKS, re: /twitterbot|linkedinbot|slackbot|slack-imgproxy|discordbot|telegrambot|pinterestbot|redditbot/i, about: "Looks at a link somebody shared in a chat or a post", at: [] },
  { name: "Ahrefs", kind: SEO, re: /ahrefsbot/i, about: "Maps who links to whom, and sells it", at: ["ahrefs.com", "ahrefs.net"], lists: ["https://api.ahrefs.com/v3/public/crawler-ip-ranges"], own: /^ahrefs\b/i },
  { name: "Semrush", kind: SEO, re: /semrushbot/i, about: "Maps search results and links, and sells it", at: ["semrush.com"] },
  { name: "Other marketing bot", kind: SEO, re: /mj12bot|dotbot|rogerbot|blexbot|dataforseobot/i, about: "Collects links for a marketing tool", at: [] },
  { name: "Internet Archive", kind: SEARCH, re: /archive\.org_bot|ia_archiver/i, about: "Keeps old copies of pages", at: ["archive.org"], own: /^internet archive\b/i },
  { name: "Uptime check", kind: UP, re: /uptimerobot|pingdom|statuscake|site24x7|better ?uptime|hetrixtools|freshping|cloudflare-healthchecks/i, about: "Checks that a site is up", at: [] },
];

// Which of them a user agent says it is, with the name it gives. Not by the
// address it gives: a bot of example.org/claudebot is not Anthropic's.
export const makerIn = keptFor(function (userAgent) {
  let said = userAgent.replace(/https?:\/\/\S+/gi, " ");
  if (said.includes("@")) said = said.replace(/\S{0,100}@\S+/g, " ");
  for (const b of BOTS) {
    const hit = b.re.exec(said);
    if (hit) return { ...b, given: b.names ? b.names.find((name) => name.toLowerCase() === hit[0].toLowerCase()) : hit[0] };
  }
  return null;
});
// The bot of a company that makes AI that a user agent says it is, or null. Google and
// Meta send the same bots for search and for links that people share, so theirs are none.
const MAKES_AI = new Set(["OpenAI", "Anthropic", "Perplexity", "Mistral", "Exa"]);
export function aiBot(userAgent) {
  const bot = userAgent && makerIn(userAgent);
  return bot && (bot.kind === AI || MAKES_AI.has(bot.maker) || bot.names?.includes("Google-Agent")) ? bot : null;
}
// The names those bots give, to look for them in the records.
export const AI_NAMES = ["CCBot", "Amazonbot", "Bytespider", "Reflectionbot", "ExaSearchBot", "Google-Agent", ...BOTS.filter((b) => MAKES_AI.has(b.maker)).flatMap((b) => b.names || [])];
// Whose site a link leads to, if it is one of theirs.
export const makerAt = (host) => (BOTS.find((b) => b.maker && b.at.some((d) => host === d || host.endsWith(`.${d}`))) || { maker: "" }).maker;
// Whose own network this is. More than its crawlers may come from there: what
// customers have a company's AI do does too.
export const ownerOf = (org) => BOTS.find((b) => b.own && b.own.test(org)) || null;
