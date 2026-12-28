// What of a payload may go to somebody outside: a cleaned copy of its text, without
// passwords, prompts and names (cut.js), and without any address.
import { kindIn, opened } from "./attacks.js";
import { payloadOf } from "./cut.js";

const MOST = { text: 2000, body: 65536 };
const HOSTS = /\b(?:[a-z]{2,8}):\/\/[^\s"'<>;|&`)}]+|(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?(?!\d)|(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{0,4}/gi;
// Also where one is written with %20 and the like.
export function noHosts(text) {
  const out = text.replace(HOSTS, "[address]");
  const plain = opened(out);
  const cut = plain.replace(HOSTS, "[address]");
  return cut === plain ? out : cut;
}
// And where it is wrapped up as Base64 or in hexadecimals.
const hides = (pack) =>
  [pack, ...pack.split("/")].some((part) => {
    if (part.length < 12) return false;
    let plain = "";
    try {
      plain = /^([0-9a-f]{2})+$/i.test(part) ? part.replace(/../g, (h) => String.fromCharCode(parseInt(h, 16))) : atob(part.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "").replace(/^((?:.{4})*).$/, "$1"));
    } catch {}
    plain = plain.replace(/\0/g, "");
    return noHosts(plain) !== plain;
  });
export const noPacks = (text) => text.replace(/[A-Za-z0-9+/_-]{12,}={0,2}/g, (pack) => (hides(pack) ? "[wrapped up, with an address]" : pack));
// Values that no name goes with can be anything, a password too: only an attack stays.
const nameless = (value) => (!value || (value.length > 6 && kindIn(value)) ? value : `[a value, ${[...value].length} characters]`);
const namelessIn = (json, listed = false, depth = 0) => {
  if (depth > 12) return "[…]";
  if (typeof json === "string") return listed ? nameless(json) : json;
  if (typeof json === "number") return listed ? "[a number]" : json;
  if (Array.isArray(json)) return json.slice(0, 50).map((one) => namelessIn(one, true, depth + 1));
  return json && typeof json === "object" ? Object.fromEntries(Object.entries(json).slice(0, 60).map(([key, value]) => [key, namelessIn(value, false, depth + 1)])) : json;
};

// The cleaned text of one, or "" when it cannot be made.
export async function cleanedOf(row) {
  // What came without a mark of an attack may be somebody's own words.
  if ((row.kind === "other" || (row.said && row.said.method !== "tools/call")) && row.bytes.length) return "";
  try {
    const [line, ...heads] = row.text.split("\n\n")[0].split("\n");
    const [method, target] = line.split(" ");
    const headers = new Headers();
    for (const head of heads) {
      const at = head.indexOf(": ");
      if (at > 0) headers.append(head.slice(0, at), head.slice(at + 2));
    }
    const url = new URL(`https://${(headers.get("host") || "site.invalid").replace(/:\d+$/, "").replace(/[^\w.-]/g, "")}${target}`);
    const start = new TextDecoder().decode(row.bytes.subarray(0, 8192));
    // One that is cut off cannot be taken apart, so its fields cannot be told from each
    // other, and nothing of it goes out.
    const json = !row.file && /^\s*[[{]/.test(start) ? namelessIn(JSON.parse(new TextDecoder().decode(row.bytes.subarray(0, MOST.body)))) : undefined;
    const text = json === undefined ? start.replace(/<((?:[\w-]{1,20}:)?(?:string|value|param|data|item|arg\d{0,2}|int|i4))>([^<>]{1,8192})(?=<|$)/gi, (m, name, value) => `<${name}>${nameless(value)}`) : JSON.stringify(json);
    const made = await payloadOf({ method, headers }, url, { sent: row.bytes.length ? { text: row.file ? start : text, bytes: row.bytes, json } : null, attack: true });
    if (!made || made.kind === "model" || (made.inner && made.inner.more)) return "";
    const wrapped = made.inner && noHosts(made.inner.text) !== made.inner.text;
    let out = `${wrapped ? (made.text.includes(made.inner.pack) ? made.text : opened(made.text)).split(made.inner.pack).join("[wrapped up, with an address]") : made.text}${made.inner ? `\n\ndecoded:\n${made.inner.text}` : ""}`;
    for (const f of made.fetches) out = out.split(f.host).join("[address]");
    return noPacks(noHosts(out)).slice(0, MOST.text);
  } catch {
    return "";
  }
}
