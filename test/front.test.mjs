// The Worker that stands in front of a site: what it hands on and what it keeps.
import { test } from "node:test";
import assert from "node:assert/strict";

const VARS = { LABYRINTH_ROLE: "dashboard", LABYRINTH_DASHBOARD_HOST: "lab.test", LABYRINTH_DASHBOARD_PATH: "/", LABYRINTH_DELAY_MS: "20" };
const ctx = { waitUntil() {} };

async function withFetch(stub, run) {
  const real = globalThis.fetch;
  globalThis.fetch = stub;
  try {
    return await run((await import("../worker.js")).default);
  } finally {
    globalThis.fetch = real;
  }
}

test("a request for a site is handed on as it came, and its answer comes back as it is", async () => {
  const seen = [];
  const answers = { "/page": new Response("page"), "/moved": new Response(null, { status: 307, headers: { location: "/" } }), "/.env": new Response("no", { status: 403 }), "/boom": new Response("x", { status: 500 }) };
  await withFetch(
    async (request) => (seen.push(request), answers[new URL(request.url).pathname] || new Response(null, { status: 404 })),
    async (worker) => {
      for (const [path, init] of [["/page", {}], ["/moved", {}], ["/.env", {}], ["/boom", {}], ["/page", { method: "POST", body: "a=1" }], ["/page", { method: "HEAD" }]]) {
        const request = new Request(`https://shop.test${path}`, init);
        const response = await worker.fetch(request, VARS, ctx);
        assert.equal(seen.at(-1), request, `${path}: the very same request`);
        assert.equal(response, answers[path], `${path}: the very same answer`);
      }
      // a 404 from the site for something that is not bait stays the site's 404
      const miss = await worker.fetch(new Request("https://shop.test/nothing"), VARS, ctx);
      assert.equal(miss.status, 404);
    }
  );
});

test("the dashboard's own host is never handed on, and a site never gets the dashboard", async () => {
  let calls = 0;
  await withFetch(
    async () => (calls++, new Response(null, { status: 404 })),
    async (worker) => {
      for (const path of ["/", "/learn", "/robots.txt", "/zzz", "/.env"]) await (await worker.fetch(new Request(`https://lab.test${path}`), VARS, ctx)).text();
      assert.equal(calls, 0);
      assert.equal((await worker.fetch(new Request("https://lab.test./zzz"), VARS, ctx)).status, 404);
      assert.equal(calls, 0, "the host with its closing dot is the same host");
      const site = await worker.fetch(new Request("https://shop.test/learn"), VARS, ctx);
      assert.deepEqual([site.status, calls], [404, 1]);
    }
  );
});

test("a site that cannot be reached is a plain 502, and a missing host setting costs the dashboard, not the site", async () => {
  await withFetch(
    async () => {
      throw new Error("no route");
    },
    async (worker) => {
      const down = await worker.fetch(new Request("https://shop.test/page"), VARS, ctx);
      assert.deepEqual([down.status, down.headers.get("x-robots-tag")], [502, null]);
    }
  );
  for (const bad of [undefined, "", "  ", "https://lab.test", "lab.test:443"]) {
    let calls = 0;
    await withFetch(
      async () => (calls++, new Response("site")),
      async (worker) => {
        for (const host of ["shop.test", "lab.test"]) {
          const response = await worker.fetch(new Request(`https://${host}/`), { ...VARS, LABYRINTH_DASHBOARD_HOST: bad }, ctx);
          assert.equal(await response.text(), "site", `${bad} ${host}`);
        }
        assert.equal(calls, 2);
      }
    );
  }
});

test("a step the platform ends half way still counts as a try", async () => {
  const { tick, normalizeJob } = await import("../src/daily.js");
  const store = new Map();
  const kv = { get: async (k) => (store.has(k) ? store.get(k) : null), put: async (k, v) => void store.set(k, v) };
  const env = { CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_KV: kv };
  const real = globalThis.fetch;
  // The query never answers, as when the run is cut off.
  globalThis.fetch = () => new Promise(() => {});
  try {
    for (let hour = 0; hour < 3; hour++) {
      tick(env, { now: 1e12 + hour * 3600e3 });
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(normalizeJob(JSON.parse(store.get("labyrinth/job"))).tries, 3);
    globalThis.fetch = async () => Response.json({ data: [] });
    await tick(env, { now: 1e12 + 3 * 3600e3 });
    const job = normalizeJob(JSON.parse(store.get("labyrinth/job")));
    assert.ok(job.step >= 1, "the stuck step was passed over");
  } finally {
    globalThis.fetch = real;
  }
});

test("a dashboard page that breaks is a plain error, and is not handed on or trapped", async () => {
  await withFetch(
    async () => assert.fail("handed on"),
    async (worker) => {
      const broken = { url: "https://lab.test/learn", method: "GET", headers: { get() { throw new Error("broken"); } } };
      const response = await worker.fetch(broken, { ...VARS, OIDC_ISSUER: "https://auth.test", OIDC_CLIENT_ID: "c", OIDC_CLIENT_SECRET: "s", LABYRINTH_COOKIE_SECRET: "k" }, ctx);
      assert.deepEqual([response.status, await response.text()], [500, "Something went wrong.\n"]);
    }
  );
});
