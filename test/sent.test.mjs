// Requests that send something: which are copied before the site is asked, and
// above all which are not.
import { test } from "node:test";
import assert from "node:assert/strict";
import { withLabyrinth } from "../src/index.js";
import { FAMILIES, takeCopy, readSent, neverSent, MOST_BYTES } from "../src/sent.js";

const ctx = { waitUntil() {} };
const body = JSON.stringify({ hello: "there" });
const post = (path, { headers = {}, text = body, method = "POST" } = {}) =>
  new Request(`https://site.test${path}`, { method, body: text, headers: { "content-length": String(Buffer.byteLength(text)), ...headers } });
const take = (request, env) => takeCopy(request, new URL(request.url), env);

async function withFamily(run) {
  FAMILIES.push({ name: "test", path: /^\/(played|webhooks\/played)$/, answer: () => null });
  try {
    await run();
  } finally {
    FAMILIES.pop();
  }
}

// A request that tells when it is copied.
function watched(request) {
  const real = request.clone.bind(request);
  const seen = { clones: 0, copy: null };
  request.clone = () => (seen.clones++, (seen.copy = real()));
  return [request, seen];
}

test("a request for an address that is not on the list is never copied", async () => {
  for (const path of ["/", "/messages", "/messages?sessionId=me", "/api/order", "/contact", "/mcp-guide"]) {
    const [request, seen] = watched(post(path));
    const site = withLabyrinth(async (r) => (assert.equal(r, request), new Response(await r.text(), { status: 201 })));
    const answer = await site.fetch(request, {}, ctx);
    assert.deepEqual([answer.status, await answer.text(), seen.clones], [201, body, 0], path);
  }
});

test("the site gets the request itself, whole, and its answer stands", async () => {
  await withFamily(async () => {
    for (const status of [200, 201, 302, 401, 500, 404]) {
      const [request, seen] = watched(post("/played"));
      const answer = new Response(null, { status });
      let got = "";
      const site = withLabyrinth(async (r) => (assert.equal(r, request), (got = await r.text()), answer));
      assert.equal(await site.fetch(request, {}, ctx), answer);
      assert.deepEqual([got, seen.clones], [body, 1]);
      // Let go of unread, unless nothing was there.
      if (status !== 404) assert.equal((await seen.copy.body.getReader().read().catch(() => ({ done: true }))).done, true, String(status));
    }
    const [other, seen] = watched(post("/not-played"));
    await withLabyrinth(async () => new Response(null, { status: 404 })).fetch(other, {}, ctx);
    assert.equal(seen.clones, 0);
    // A site that breaks still breaks as it did.
    await assert.rejects(withLabyrinth(async () => { throw new Error("site"); }).fetch(post("/played"), {}, ctx), /site/);
  });
});

test("payments, webhooks and the site's own pages are never touched", async () => {
  await withFamily(async () => {
    assert.ok(take(post("/played")));
    for (const headers of [{ "stripe-signature": "t=1" }, { "x-hub-signature-256": "a" }, { "x-github-event": "push" }, { "svix-id": "a" }, { "paypal-transmission-id": "a" }, { "sec-fetch-site": "same-origin" }, { "sec-fetch-site": "same-site" }, { origin: "https://site.test" }, { referer: "https://site.test/form" }, { "sec-fetch-mode": "navigate" }]) {
      const request = post("/played");
      const found = new Headers(request.headers);
      // Some of these a Request will not let a script set.
      for (const [name, value] of Object.entries(headers)) found.set(name, value);
      const like = { method: "POST", headers: found, body: request.body, bodyUsed: false, clone: () => assert.fail("copied") };
      assert.equal(takeCopy(like, new URL(request.url), {}), null, Object.keys(headers)[0]);
    }
    assert.equal(take(post("/webhooks/played")), null);
    for (const path of ["/api/webhook", "/stripe", "/checkout/session", "/auth/callback", "/pay/ipn", "/api/payment-intent", "/billing"]) assert.ok(neverSent(post(path), new URL(`https://site.test${path}`)), path);
    assert.ok(!neverSent(post("/mcp"), new URL("https://site.test/mcp")));
    assert.equal(take(post("/played"), { LABYRINTH_SENT: "off" }), null);
    assert.equal(take(post("/played"), { LABYRINTH_SENT_SKIP_HOSTS: "shop.test, SITE.test" }), null);
    assert.equal(take(post("/played"), { LABYRINTH_OFF: "1" }), null);
    assert.ok(take(post("/played"), { LABYRINTH_SENT_SKIP_HOSTS: "other.test" }));
    assert.equal(take(new Request("https://site.test/played")), null);
  });
});

test("only a short body of a stated length is read, and reading never throws", async () => {
  await withFamily(async () => {
    const read = async (request) => readSent(take(request), request.method);
    assert.deepEqual((await read(post("/played"))).json, { hello: "there" });
    assert.deepEqual((await read(post("/played", { text: "{broken" }))).json, undefined);
    const long = await read(post("/played", { text: "a".repeat(MOST_BYTES + 1) }));
    assert.deepEqual([long.read, long.length, long.text], [false, MOST_BYTES + 1, ""]);
    for (const said of ["", "abc", "-1"]) {
      const request = post("/played", { headers: { "content-length": said } });
      assert.deepEqual([(await read(request)).read, take(request).length], [false, -1], said);
    }
  });
});
