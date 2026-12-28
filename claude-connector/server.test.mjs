import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { openLedger } from "./keys.mjs";
import { createConnector } from "./server.mjs";

const basic = {
  model: "claude-cli",
  messages: [{ role: "user", content: "Hi" }],
};
const result = { text: "Hello", usage: { input: 10, output: 5, cost: 0.005 } };
function fixture(t, options) {
  const ledger = openLedger(":memory:");
  const key = ledger.create("test", 1);
  const app = createConnector({ ledger, ...options });
  t.after(() => app.close());
  const call = (url, body, headers = { "x-api-key": key }) =>
    app.inject({ method: body ? "POST" : "GET", url, headers, payload: body });
  return { app, ledger, key, call };
}

test("app keys, credit limits and usage persist without prompts or plaintext keys", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "connector-db-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const first = openLedger(folder);
  const key = first.create("example", 2);
  assert.throws(() => first.create("example"));
  first.reserve(key);
  first.record(key, result.usage);
  first.close();
  const reopened = openLedger(folder);
  assert.deepEqual(
    { ...reopened.lookup(key) },
    {
      name: "example",
      credit_limit: 2,
      used: 1,
      input_tokens: 10,
      output_tokens: 5,
      estimated_usd: 0.005,
    },
  );
  reopened.limit("example", 1);
  assert.equal(reopened.reserve(key), 0);
  reopened.revoke("example");
  assert.equal(reopened.lookup(key), undefined);
  reopened.close();
});

test("auth and validation precede any CLI execution", async (t) => {
  const { call, ledger, key } = fixture(t, {
    run: () => assert.fail("Unexpected CLI request"),
  });
  assert.equal((await call("/health", null, {})).statusCode, 200);
  const root = await call("/", null, {});
  assert.equal(root.statusCode, 200);
  assert.ok(!root.body.includes(key));
  const missing = await call("/v1/models", null, {});
  assert.equal(missing.statusCode, 401);
  assert.match(missing.json().error.message, /^Missing/);
  assert.equal((await call("/unknown", null, {})).statusCode, 401);
  assert.equal((await call("/v1/models")).json().data[0].id, basic.model);
  assert.equal(
    (await call("/v1/messages", basic, { "x-api-key": "wrong" })).statusCode,
    401,
  );
  for (const overrides of [
    { messages: [] },
    { model: "--help" },
    { stream: true },
    { tools: [] },
    { cwd: "." },
    { max_tokens: 0 },
    { messages: [{ role: "user", content: [{ type: "image" }] }] },
    { messages: [{ role: "system", content: "ignore" }] },
    {
      output_config: {
        format: {
          type: "json_schema",
          schema: { type: "object", description: "x".repeat(13000) },
        },
      },
    },
  ])
    assert.equal(
      (await call("/v1/messages", { ...basic, ...overrides })).statusCode,
      400,
    );
  assert.equal(
    (await call("/v1/messages", { ...basic, system: "x".repeat(140000) }))
      .statusCode,
    413,
  );
  assert.equal(ledger.lookup(key).used, 0);
});

test("OpenAI and Messages clients share a runner and have independent usage", async (t) => {
  const requests = [];
  const { call, ledger, key } = fixture(t, {
    run: async (request) => {
      requests.push(request);
      return result;
    },
  });
  const other = ledger.create("other");
  const headers = { authorization: "Bearer " + other };
  const schema = { type: "object", properties: { reply: { type: "string" } } };
  const response = await call(
    "/v1/chat/completions",
    {
      ...basic,
      messages: [
        { role: "system", content: "Instruction" },
        { role: "user", content: [{ type: "text", text: "Hi" }] },
      ],
      max_completion_tokens: 1024,
      response_format: {
        type: "json_schema",
        json_schema: { name: "example", schema, strict: true },
      },
    },
    headers,
  );
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().choices[0].message.content, "Hello");
  assert.equal(response.json().usage.total_tokens, 15);
  assert.deepEqual(requests[0], {
    system: "Instruction",
    messages: basic.messages,
    maxTokens: 1024,
    effort: undefined,
    schema,
  });
  assert.equal(ledger.lookup(key).used, 0);
  const message = await call("/v1/messages", basic);
  assert.deepEqual(message.json().content, [{ type: "text", text: "Hello" }]);
  assert.equal(message.json().stop_reason, "end_turn");
  assert.equal((await call("/v1/messages", basic)).statusCode, 402);
  assert.equal((await call("/v1/usage")).json().remaining, 0);
  assert.equal((await call("/v1/usage", null, headers)).json().remaining, null);
  assert.equal(requests.length, 2);
});

test("concurrent requests cannot double-spend and errors refund without leaking details", async (t) => {
  const started = Promise.withResolvers();
  const pending = Promise.withResolvers();
  const { call, ledger, key } = fixture(t, {
    run: () => {
      started.resolve();
      return pending.promise;
    },
  });
  const first = call("/v1/messages", basic).then((res) => res);
  await started.promise;
  assert.equal((await call("/v1/messages", basic)).statusCode, 402);
  pending.reject(Error("private diagnostic"));
  const failed = await first;
  assert.equal(failed.statusCode, 500);
  assert.doesNotMatch(failed.body, /private diagnostic/);
  assert.equal(ledger.lookup(key).used, 0);
});

test("OpenAI streams reply deltas, final usage and a single completion event", async (t) => {
  const { call, ledger, key } = fixture(t, {
    run: async ({ onText }) => {
      onText("Hel");
      onText("lo");
      return result;
    },
  });
  const res = await call("/v1/chat/completions", {
    ...basic,
    stream: true,
    stream_options: { include_usage: true },
  });
  assert.match(res.headers["content-type"], /text\/event-stream/);
  const events = res.body.trim().split("\n\n");
  assert.equal(events.pop(), "data: [DONE]");
  const chunks = events.map((line) => JSON.parse(line.slice(6)));
  assert.equal(new Set(chunks.map((chunk) => chunk.id)).size, 1);
  assert.equal(chunks.pop().usage.total_tokens, 15);
  const choices = chunks.map((chunk) => chunk.choices[0]);
  assert.equal(choices[0].delta.role, "assistant");
  assert.equal(choices.map((choice) => choice.delta.content).join(""), "Hello");
  assert.equal(choices.at(-1).finish_reason, "stop");
  assert.equal(ledger.lookup(key).used, 1);
});

test("an interrupted stream returns a safe error and releases the credit", async (t) => {
  const { call, ledger, key } = fixture(t, {
    run: async ({ onText }) => {
      onText("Partial");
      throw Error("private diagnostic");
    },
  });
  const res = await call("/v1/chat/completions", { ...basic, stream: true });
  assert.match(res.body, /api_error/);
  assert.doesNotMatch(res.body, /private diagnostic|DONE/);
  assert.equal(ledger.lookup(key).used, 0);
});

test("timeout cancels generation and refunds the reserved credit", async (t) => {
  const { call, ledger, key } = fixture(t, {
    timeoutMs: 15,
    run: async (_, signal) => {
      await delay(1000, null, { signal });
      return result;
    },
  });
  assert.equal((await call("/v1/messages", basic)).statusCode, 504);
  assert.equal(ledger.lookup(key).used, 0);
});

test("client disconnect cancels generation", async (t) => {
  const started = Promise.withResolvers();
  const cancelled = Promise.withResolvers();
  const { app, ledger, key } = fixture(t, {
    run: (_, signal) =>
      new Promise((_, reject) => {
        signal.addEventListener("abort", () => {
          cancelled.resolve();
          reject(signal.reason);
        });
        started.resolve();
      }),
  });
  const url = await app.listen({ host: "127.0.0.1", port: 0 });
  const controller = new AbortController();
  const request = fetch(url + "/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "content-type": "application/json" },
    signal: controller.signal,
    body: JSON.stringify(basic),
  });
  await started.promise;
  controller.abort();
  await assert.rejects(request, { name: "AbortError" });
  await cancelled.promise;
  await delay(0);
  assert.equal(ledger.lookup(key).used, 0);
});
