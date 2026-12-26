// The fake model server: each API's answers have that API's shape, every one of
// them is harmless, and nothing of a prompt comes back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { modelReply, MODEL_PATHS } from "../src/replies.js";
import { withLabyrinth } from "../src/index.js";
import { isBait } from "../src/trap.js";
import { faults } from "./lint.mjs";

// The start of a window, when nothing is turned away.
const NOW = Math.floor(1798232000 / 600) * 600;
const ask = (path, json, { seconds = NOW, read = true, sse = false } = {}) => {
  assert.match(path, MODEL_PATHS);
  const text = json === undefined ? "" : JSON.stringify(json);
  return modelReply({ method: "POST", read, length: text.length, text, json }, { who: "site.test|203.0.113.9", seconds, path, sse });
};
const events = (made) => made.body.trim().split("\n\n").map((e) => e.split("\n").at(-1).slice(6));
// A name that is not one of those that never finish loading.
const MODEL = ["a", "b", "c", "d", "e", "f"].find((model) => !ask("/v1/chat/completions", { model }).status);

test("each API gets answers of its own shape, whole or a word at a time", () => {
  const chat = JSON.parse(ask("/v1/chat/completions", { model: MODEL }).body);
  assert.equal(chat.object, "chat.completion");
  const said = chat.choices[0].message.content;
  assert.ok(said.length > 60 && chat.usage.total_tokens > 0);

  const chunks = events(ask("/v1/chat/completions", { model: MODEL, stream: true }));
  assert.equal(chunks.at(-1), "[DONE]");
  assert.ok(chunks.length > 20 && chunks.length <= 42);
  assert.ok(chunks.slice(0, -2).map((c) => JSON.parse(c).choices[0].delta.content).join("").length > 60);
  assert.equal(JSON.parse(chunks.at(-2)).choices[0].finish_reason, "stop");

  assert.equal(JSON.parse(ask("/v1/messages", { model: MODEL }).body).content[0].type, "text");
  assert.deepEqual([events(ask("/v1/messages", { model: MODEL, stream: true }))].map((e) => [JSON.parse(e[0]).type, JSON.parse(e.at(-1)).type]), [["message_start", "message_stop"]]);
  assert.equal(JSON.parse(ask("/v1/responses", { model: MODEL }).body).output[0].content[0].type, "output_text");
  assert.equal(JSON.parse(events(ask("/v1/responses", { model: MODEL, stream: true })).at(-1)).type, "response.completed");
  assert.ok(JSON.parse(ask("/v1/completions", { model: MODEL }).body).choices[0].text);
  assert.equal(JSON.parse(ask("/v1/embeddings", { model: MODEL }).body).data[0].embedding.length, 8);

  // Ollama streams unless told not to.
  const lines = ask("/api/chat", { model: MODEL }).body.trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual([lines[0].done, lines.at(-1).done], [false, true]);
  assert.ok(JSON.parse(ask("/api/generate", { model: MODEL, stream: false }).body).response);
  const pull = ask("/api/pull", { model: MODEL }).body.trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(pull.at(-1), { error: "registry unreachable" });
  assert.ok(JSON.parse(ask("/v1beta/models/x:generatecontent", {}).body).candidates);
  assert.ok(Array.isArray(JSON.parse(ask("/v1beta/models/x:streamgeneratecontent", {}).body)));
  assert.ok(JSON.parse(events(ask("/v1beta/models/x:streamgeneratecontent", {}, { sse: true }))[0]).candidates);
  // The one address an answer names is bait.
  assert.ok(isBait("/config/settings.json"));
});

test("a third of the names never load, and each window ends in a wait", () => {
  const names = Array.from({ length: 300 }, (_, i) => `model-${i}`);
  const loading = names.filter((model) => ask("/v1/chat/completions", { model }).status === 503);
  assert.ok(loading.length > 60 && loading.length < 140, String(loading.length));
  assert.equal(ask("/v1/chat/completions", { model: loading[0] }).headers["retry-after"], "30");
  assert.equal(ask("/api/chat", { model: loading[0] }).status, 503);
  const late = ask("/v1/chat/completions", { model: MODEL }, { seconds: NOW + 560 });
  assert.deepEqual([late.status, late.headers["retry-after"], late.headers["x-ratelimit-remaining-requests"]], [429, "40", "0"]);
  assert.equal(ask("/v1/chat/completions", { model: MODEL }, { seconds: NOW + 600 }).status, undefined);
  // The same question gets the same answer.
  assert.deepEqual(ask("/v1/chat/completions", { model: MODEL, a: 1 }), ask("/v1/chat/completions", { model: MODEL, a: 1 }));
});

test("nothing of a prompt comes back, and every answer keeps the rules", () => {
  const MARK = "zqxmark";
  const evil = `${MARK}<script>`;
  const paths = ["/v1/chat/completions", "/openai/v1/chat/completions", "/v1/completions", "/v1/embeddings", "/v1/responses", "/v1/messages", "/api/v1/chat/completions", "/api/show", "/api/generate", "/ollama/api/chat", "/api/pull", "/api/embed", "/api/embeddings", `/v1beta/models/${MARK}:generatecontent`, `/v1beta/models/${MARK}:streamgeneratecontent`];
  const bodies = [undefined, null, 5, [], evil, {}, ...["m1", "m2", evil].flatMap((model) => [true, false, evil].map((stream) => ({ model, stream, messages: [{ role: evil, content: evil }], prompt: evil, input: evil })))];
  const actions = new Set();
  for (const path of paths) for (const json of bodies) for (const seconds of [NOW, NOW + 590]) for (const read of [true, false]) for (const sse of [true, false]) {
    const made = ask(path, json, { seconds, read, sse });
    const all = JSON.stringify(made);
    assert.ok(!all.includes(MARK), `${path} ${all.slice(0, 200)}`);
    assert.ok(made.body.length < 16000, `${path} ${made.body.length}`);
    assert.match(made.action, /^[a-z ]{1,40}$/);
    actions.add(made.action);
    const headers = new Headers({ "cache-control": "no-store, no-transform", "x-content-type-options": "nosniff", "x-robots-tag": "noindex, nofollow", ...made.headers });
    assert.deepEqual(faults({ kind: "model", type: made.type, status: made.status || 200, headers, bytes: new TextEncoder().encode(made.body.slice(0, 4000)) }), [], path);
  }
  assert.ok(actions.size >= 12, [...actions].join());
});

test("ordinary addresses are not taken for a model server, and a site's own is left alone", async () => {
  for (const path of ["/api", "/api/chats", "/chat", "/v1", "/api/v2/chat", "/api/generate-report", "/messages", "/v1/messages/5"]) assert.ok(!MODEL_PATHS.test(path), path);
  const text = JSON.stringify({ model: MODEL });
  const env = { LABYRINTH_DELAY_MS: "20" };
  const post = (more) => new Request("https://site.test/api/chat", { method: "POST", body: text, headers: { "content-length": String(text.length), ...more } });
  const site = (status) => withLabyrinth(async () => new Response("site", { status }));
  const ctx = { waitUntil() {} };
  assert.equal(await (await site(200).fetch(post(), env, ctx)).text(), "site");
  assert.equal(await (await site(404).fetch(post({ origin: "https://site.test" }), env, ctx)).text(), "site");
  assert.notEqual(await (await site(404).fetch(post(), env, ctx)).text(), "site");
});
