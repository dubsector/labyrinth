// The makers of search engines, AI crawlers and the like: what their bots call
// themselves, and how each can be told from one that only says so (known.js). A
// probe gets its name from here when it arrives (classify.js).
const SEARCH = "Search engine";
const AI = "AI crawler";
const LINKS = "Link previews";
const SEO = "Search marketing";
const UP = "Site monitoring";
const GOOGLE = ["https://developers.google.com/static/search/apis/ipranges/googlebot.json", "https://developers.google.com/static/search/apis/ipranges/special-crawlers.json"];
// First match wins. `at` is the operator's own domains. `own` is what its networks
// are registered as, only for one that rents none of them out: a customer of
// Google's or Amazon's cloud is not Google or Amazon.
export const BOTS = [
  { name: "Google", kind: SEARCH, re: /googlebot|google-inspectiontool|googleother|google-extended|storebot-google|apis-google|adsbot-google|mediapartners-google/i, about: "Reads pages for Google search and ads", at: ["googlebot.com", "google.com"], lists: GOOGLE, strict: true },
  { name: "Bing", kind: SEARCH, re: /bingbot|bingpreview|msnbot|adidxbot/i, about: "Reads pages for Microsoft's search", at: ["search.msn.com"], lists: ["https://www.bing.com/toolbox/bingbot.json"], strict: true },
  { name: "DuckDuckGo", kind: SEARCH, re: /duckduckbot|duckassistbot/i, about: "Reads pages for DuckDuckGo", at: ["duckduckgo.com"], lists: ["https://duckduckgo.com/duckduckbot.json"] },
  { name: "Apple", kind: SEARCH, re: /applebot/i, about: "Reads pages for Siri and Spotlight", at: ["applebot.apple.com"], lists: ["https://search.developer.apple.com/applebot.json"], strict: true, own: /^apple\b/i },
  { name: "Yandex", kind: SEARCH, re: /yandex(bot|images|mobilebot|accessibilitybot)/i, about: "Reads pages for a Russian search engine", at: ["yandex.ru", "yandex.net", "yandex.com"], strict: true },
  { name: "Baidu", kind: SEARCH, re: /baiduspider/i, about: "Reads pages for a Chinese search engine", at: ["baidu.com", "baidu.jp"], strict: true },
  { name: "Petal", kind: SEARCH, re: /petalbot/i, about: "Reads pages for Huawei's search", at: ["petalsearch.com"] },
  { name: "Other search engine", kind: SEARCH, re: /slurp|sogou|seznambot|qwant|naverbot|yeti\//i, about: "A smaller search engine", at: [] },
  { name: "OpenAI", kind: AI, re: /gptbot|chatgpt-user|oai-searchbot/i, about: "Reads pages for ChatGPT", at: ["openai.com"], lists: ["https://openai.com/gptbot.json", "https://openai.com/searchbot.json", "https://openai.com/chatgpt-user.json"], strict: true },
  { name: "Anthropic", kind: AI, re: /claudebot|claude-user|claude-searchbot|anthropic-ai/i, about: "Reads pages for Claude", at: ["anthropic.com"], lists: ["https://claude.com/crawling/bots.json"], own: /^anthropic\b/i },
  { name: "Perplexity", kind: AI, re: /perplexitybot|perplexity-user/i, about: "Reads pages for an AI search engine", at: ["perplexity.ai"], lists: ["https://www.perplexity.com/perplexitybot.json"] },
  { name: "Common Crawl", kind: AI, re: /ccbot/i, about: "Copies the web for research and AI training", at: ["commoncrawl.org"], lists: ["https://index.commoncrawl.org/ccbot.json"] },
  { name: "Amazon", kind: AI, re: /amazonbot/i, about: "Reads pages for Alexa and Amazon's AI", at: ["amazonbot.amazon"] },
  { name: "ByteDance", kind: AI, re: /bytespider/i, about: "Reads pages for the makers of TikTok", at: ["bytedance.com"] },
  { name: "Meta", kind: LINKS, re: /meta-externalagent|facebookexternalhit|facebookbot|whatsapp/i, about: "Looks at links shared on Facebook, Instagram and WhatsApp", at: ["facebook.com", "fbsv.net"], own: /^(facebook|meta platforms)\b/i },
  { name: "Link preview", kind: LINKS, re: /twitterbot|linkedinbot|slackbot|slack-imgproxy|discordbot|telegrambot|pinterestbot|redditbot/i, about: "Looks at a link somebody shared in a chat or a post", at: [] },
  { name: "Ahrefs", kind: SEO, re: /ahrefsbot/i, about: "Maps who links to whom, and sells it", at: ["ahrefs.com", "ahrefs.net"], lists: ["https://api.ahrefs.com/v3/public/crawler-ip-ranges"], own: /^ahrefs\b/i },
  { name: "Semrush", kind: SEO, re: /semrushbot/i, about: "Maps search results and links, and sells it", at: ["semrush.com"] },
  { name: "Other marketing bot", kind: SEO, re: /mj12bot|dotbot|rogerbot|blexbot|dataforseobot/i, about: "Collects links for a marketing tool", at: [] },
  { name: "Internet Archive", kind: SEARCH, re: /archive\.org_bot|ia_archiver/i, about: "Keeps old copies of pages", at: ["archive.org"], own: /^internet archive\b/i },
  { name: "Uptime check", kind: UP, re: /uptimerobot|pingdom|statuscake|site24x7|better ?uptime|hetrixtools|freshping|cloudflare-healthchecks/i, about: "Checks that a site is up", at: [] },
];

// Which of them a user agent says it is. Not by the address it gives: a bot of
// example.org/claudebot is not Anthropic's.
export function makerIn(userAgent) {
  const said = userAgent.replace(/https?:\/\/\S+/gi, " ").replace(/\S{0,100}@\S+/g, " ");
  return BOTS.find((b) => b.re.test(said)) || null;
}
