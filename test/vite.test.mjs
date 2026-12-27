// The attack on Vite's development server, and a question that only looks like one.
import test from "node:test";
import assert from "node:assert/strict";
import { exploitOf } from "../src/exploits.js";
import { explain } from "../src/explain.js";
import { isLook } from "../src/attacks.js";
import { targetFor } from "../src/classify.js";

const of = (path, method = "GET") => {
  const request = new Request(`https://shop.example${path}`, { method });
  return exploitOf(request, new URL(request.url));
};
// The shape alone: what stands in for the program is no program.
const SHAPES = ["/@id/__vite-browser-external:`+x+`", "/@id/__vite-browser-external:%60);x(", "/@id/__vite-optional-peer-dep:a:b%0Ax", "/app/@id/__vite-browser-t=1111111111111&external:%60);x/y("];

test("program code in the name of a module is known as the attack on Vite", () => {
  for (const path of SHAPES) assert.equal(of(path), "Vite", path);
  assert.equal(of("/tools/_sw_rpc", "POST"), "Vite back door");
  for (const path of ["/@id/__vite-browser-external:fs", "/@vite/client", "/@id/react", "/node_modules/vite/package.json", "/sw_rpc", "/_sw_rpc/x"]) assert.equal(of(path), "", path);
  assert.equal(targetFor("/@id/__vite-browser-external:fs"), "Break-in attempts");
});

test("and explained with its number", () => {
  for (const path of SHAPES) {
    const it = explain({ kind: "hole", text: `GET ${new URL(`https://shop.example${path}`).pathname}` });
    assert.deepEqual(it.cves, ["CVE-2026-140097"], path);
    assert.equal(it.serious, "Critical, 9.1 of 10");
    assert.equal(it.since, "2026-12-11");
    assert.match(it.goes, /^Vite/);
  }
  const later = explain({ kind: "hole", text: "POST /assets/_sw_rpc\n\nx" });
  assert.deepEqual(later.cves, []);
  assert.match(later.is, /helper/);
});

test("the question what a GraphQL server offers is a survey, not an attack", () => {
  const text = 'POST /graphql\ncontent-type: application/json\n\n{"query":"query IntrospectionQuery { __schema { types { name } } }"}';
  assert.ok(isLook(text) && isLook("POST /graphql\n\n{ __type(name: \"User\") { name } }"));
  assert.ok(!isLook('POST /graphql\n\n{"query":"{ customers { name __typename } }"}'));
  const it = explain({ kind: "look", text });
  assert.match(it.goes, /^GraphQL/);
  assert.match(it.is, /not an attack/);
  assert.equal(it.cves.length, 0);
});
