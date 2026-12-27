// The owner's own tests from somewhere else than home. A request that carries
// a seal only the owner can make, with the secret LABYRINTH_TEST_KEY, is
// trapped like any other but not recorded, looked up or counted. The modules of a
// made-up company do remember it, under no bot's name, or they could not be tried. A name in the
// user agent would not do, as any bot could go by it.
//
// The seal is for one site and lasts ten to twenty minutes, so the key itself is
// never sent, and a seal somebody finds in a log is worth nothing.
export const TEST_HEADER = "x-labyrinth-test";
const STEP = 600;
const te = new TextEncoder();
const mine = new WeakSet();

const keyOf = (env) => {
  const key = String((env && env.LABYRINTH_TEST_KEY) || "").trim();
  return key.length >= 32 ? key : "";
};
export async function sealFor(secret, host, now = Date.now(), step = 0) {
  const key = await crypto.subtle.importKey("raw", te.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, te.encode(`own test|${String(host).toLowerCase()}|${Math.floor(now / 1000 / STEP) + step}`)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
function same(a, b) {
  let differs = a.length ^ b.length;
  for (let i = 0; i < a.length && i < b.length; i++) differs |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return differs === 0;
}

// Looks once at a request that says it is a test; costs the others nothing.
export async function spotTest(request, env, host, now = Date.now()) {
  const shown = request.headers.get(TEST_HEADER);
  const secret = shown && keyOf(env);
  if (!secret || !/^[0-9a-f]{64}$/.test(shown)) return false;
  try {
    for (const step of [0, -1]) if (same(shown, await sealFor(secret, host, now, step))) return Boolean(mine.add(request));
  } catch {
    // Then it is a request like any other.
  }
  return false;
}
export const isTest = (request) => mine.has(request);
