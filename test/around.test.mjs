// What a question to Claude says about the paths a bot asked for: what else the same
// visitors asked for, and nothing that names the owner's sites or an address.
import { test } from "node:test";
import assert from "node:assert/strict";
import { askedAround, tellable, AROUND } from "../src/around.js";
import { pathsRequest } from "../src/looked.js";
import { KEYS } from "../src/store.js";

const docs = { [KEYS.sites]: { v: 1, sites: [{ host: "shop.example-harbor.com", name: "Harbor" }], gone: [] } };
const env = { CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_KV: { get: async (key) => docs[key] || null } };
const visit = (ip, paths, from = 1000) => paths.map((path, i) => ({ ip, path, at: from + i }));

async function around(paths, rows, answer = {}) {
  const real = globalThis.fetch;
  const queries = [];
  globalThis.fetch = async (url, { body }) => {
    queries.push(body);
    if (answer.fail) return new Response("no", { status: 500 });
    if (/AS path, index1 AS ip/.test(body)) return Response.json({ data: rows.filter((r) => paths.includes(r.path)) });
    return Response.json({ data: /labyrinth_misses/.test(body) ? rows : [] });
  };
  try {
    return { out: await askedAround(env, paths), queries };
  } finally {
    globalThis.fetch = real;
  }
}

test("what the same visitors asked for around a path, the most common first", async () => {
  const far = Array.from({ length: AROUND.near }, (_, i) => `/filler-${i}`);
  const rows = [...visit("192.0.2.1", ["/", "/auth/user/google", "/auth/user/github", "/store/carts"]), ...visit("192.0.2.2", ["/store/carts", "/auth/user/github", ...far, "/too-far"]), ...visit("192.0.2.3", ["/something/else"])];
  const { out } = await around(["/auth/user/github"], rows);
  assert.equal(out["/auth/user/github"][0], "/store/carts");
  assert.ok(out["/auth/user/github"].includes("/auth/user/google") && out["/auth/user/github"].length <= AROUND.most);
  for (const path of ["/", "/too-far", "/something/else", "/auth/user/github"]) assert.ok(!out["/auth/user/github"].includes(path), path);
});

test("no address and no name of the owner's sites goes along", async () => {
  const rows = visit("192.0.2.1", ["/example-harbor.zip", "/shop.example-harbor.com.sql", "/x?u=http://192.0.2.9/a", "/a", "/shop/cart"]);
  const { out } = await around(["/a"], rows);
  assert.deepEqual(out["/a"], ["/x?u=[address]", "/shop/cart"]);
  assert.ok(!/192\.0\.2|harbor/.test(JSON.stringify(pathsRequest("m", ["/a"], out).messages)));
  const may = await tellable(env);
  assert.deepEqual([may("/Example_Harbor/backup"), may("/ok")], ["", "/ok"]);
});

test("the question goes out without it when the numbers cannot be read", async () => {
  assert.deepEqual((await around(["/a"], [], { fail: true })).out, {});
  assert.deepEqual((await around(["/a"], [])).out, {});
  assert.deepEqual(await askedAround({}, ["/a"]), {});
  const [asked] = JSON.parse(/<paths>(.*)<\/paths>/s.exec(pathsRequest("m", ["/a"]).messages[0].content[0].text)[1]);
  assert.deepEqual(asked, { path_id: "p1", path: "/a" });
});

test("a path sent by a bot cannot leave its place in the query", async () => {
  for (const path of ["/a') OR 1=1 --", "/a\\", "/a\nb", "/a'"]) assert.deepEqual((await around([path], visit("192.0.2.1", [path]))).queries, [], path);
  assert.equal((await around(["/a'", "/@id/__v"], visit("192.0.2.1", ["/@id/__v"]))).queries.length, 3);
});
