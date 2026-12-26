// What the owner chose on the Settings page: the typeface, the colours, where alerts go,
// and whether the feed may be read. No key or token is ever in here: those are
// secrets of the Worker, which this document could not keep.
import { KEYS, readDoc, readDocForChange, writeDoc } from "./store.js";

export const FONTS = { today: "Monospace", inter: "Inter" };
export const THEMES = { system: "System", light: "Light", dark: "Dark" };
const TOPIC = /^[-_A-Za-z0-9]{1,64}$/;

// The address of an ntfy server, or "": https, and nothing but the host.
export function serverOf(value) {
  try {
    const url = new URL(String(value || "").trim());
    return url.protocol === "https:" && !url.username && !url.password && url.hostname.includes(".") ? url.origin : "";
  } catch {
    return "";
  }
}
export const topicOf = (value) => (TOPIC.test(String(value || "").trim()) ? String(value).trim() : "");

export function normalizeOptions(doc) {
  const had = doc && typeof doc === "object" ? doc : {};
  const ntfy = had.ntfy && typeof had.ntfy === "object" ? had.ntfy : {};
  const server = serverOf(ntfy.server);
  const topic = topicOf(ntfy.topic);
  return {
    v: 1,
    // The setup was seen finished once, and is not looked at again on every page.
    ready: had.ready === true,
    font: Object.hasOwn(FONTS, had.font || "") ? had.font : "today",
    theme: Object.hasOwn(THEMES, had.theme || "") ? had.theme : "system",
    ntfy: { on: ntfy.on === true && Boolean(server && topic), server, topic },
    feed: { on: Boolean(had.feed && had.feed.on === true) },
  };
}
export const readOptions = async (env) => normalizeOptions(await readDoc(env, KEYS.settings));

// Changes one thing and saves it; returns what is wrong, or "".
export async function setOption(env, what, value) {
  const now = normalizeOptions(await readDocForChange(env, KEYS.settings));
  if (what === "ready") {
    if (now.ready === Boolean(value)) return "";
    now.ready = Boolean(value);
  } else if (what === "font") {
    if (!Object.hasOwn(FONTS, value)) return "There is no such typeface.";
    now.font = value;
  } else if (what === "theme") {
    if (!Object.hasOwn(THEMES, value)) return "There are no such colours.";
    now.theme = value;
  } else if (what === "feed") {
    if (value && !feedKey(env)) return "The feed needs its key first, in the secret LABYRINTH_FEED_KEY: at least 32 characters.";
    now.feed.on = Boolean(value);
  } else if (what === "ntfy") {
    if (value && !(now.ntfy.server && now.ntfy.topic)) return "Fill in the server and the topic first.";
    now.ntfy.on = Boolean(value);
  } else if (what === "server") {
    const server = serverOf(value.server);
    const topic = topicOf(value.topic);
    if (!server) return "The server is an address that starts with https://, such as https://ntfy.example.com.";
    if (!topic) return "A topic is letters, numbers, dashes and underscores, 64 at most.";
    now.ntfy = { ...now.ntfy, server, topic };
  } else return "There is no such setting.";
  await writeDoc(env, KEYS.settings, now);
  return "";
}

// The feed's key, when there is one long enough to be worth anything.
export function feedKey(env) {
  const key = String((env && env.LABYRINTH_FEED_KEY) || "").trim();
  return key.length >= 32 ? key : "";
}
