// @ts-check
// Reading and checking the signed tokens a login hands over.
const te = new TextEncoder();
const td = new TextDecoder();

export function b64urlToBytes(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export const b64urlJson = (s) => JSON.parse(td.decode(b64urlToBytes(s)));

// Whether the third part of a token is that key's signature over the first two.
export async function signedBy(jwk, parts) {
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlToBytes(parts[2]), te.encode(`${parts[0]}.${parts[1]}`));
}
