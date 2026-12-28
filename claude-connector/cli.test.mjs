// Exercise the installed CLI against a loopback-only Messages API fixture.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runClaude } from "./cli.mjs";

function respond(res, model, structured) {
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const send = (type, data = {}) =>
    res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  send("message_start", {
    message: {
      id: "msg_synthetic",
      type: "message",
      role: "assistant",
      model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 12, output_tokens: 0 },
    },
  });
  send("content_block_start", {
    index: 0,
    content_block: structured
      ? {
          type: "tool_use",
          id: "toolu_synthetic",
          name: "StructuredOutput",
          input: {},
        }
      : { type: "text", text: "" },
  });
  send("content_block_delta", {
    index: 0,
    delta: structured
      ? {
          type: "input_json_delta",
          partial_json: JSON.stringify({ reply: "Fixture answer" }),
        }
      : { type: "text_delta", text: "Fixture answer" },
  });
  send("content_block_stop", { index: 0 });
  send("message_delta", {
    delta: {
      stop_reason: structured ? "tool_use" : "end_turn",
      stop_sequence: null,
    },
    usage: { output_tokens: 4 },
  });
  send("message_stop");
  res.end();
}

test(
  "official CLI isolates prompts and supports text, structured output and billing failures",
  { timeout: 60000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "test-connector-"));
    t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
    const requests = [];
    let fail = false;
    const server = createServer(async (req, res) => {
      if (!req.url.startsWith("/v1/messages")) return res.writeHead(404).end();
      let json = "";
      for await (const part of req) json += part;
      const body = JSON.parse(json);
      requests.push(body);
      if (fail)
        return res.writeHead(400, { "Content-Type": "application/json" }).end(
          JSON.stringify({
            type: "error",
            error: {
              type: "invalid_request_error",
              message: "Credit balance is too low.",
            },
          }),
        );
      respond(
        res,
        body.model,
        body.tools?.some((tool) => tool.name === "StructuredOutput") &&
          !body.messages.some((m) => JSON.stringify(m).includes("tool_result")),
      );
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    t.after(() => server.close());
    const env = {
      ...process.env,
      CLAUDE_BIN: "",
      CLAUDE_CONFIG_DIR: dir,
      ANTHROPIC_API_KEY: "sk-ant-fixture",
      ANTHROPIC_BASE_URL: "http://127.0.0.1:" + server.address().port,
      CONNECTOR_MODEL: "sonnet",
    };
    const run = (input) =>
      runClaude(
        {
          messages: [{ role: "user", content: "Hello" }],
          system: "Test instructions",
          maxTokens: 2048,
          effort: "low",
          ...input,
        },
        AbortSignal.timeout(15000),
        env,
      );
    const simple = await run();
    assert.equal(simple.text, "Fixture answer");
    assert.equal(simple.usage.input, 12);
    assert.equal(simple.usage.output, 4);
    assert.equal(requests[0].tools?.length ?? 0, 0);
    assert.match(JSON.stringify(requests[0].system), /Test instructions/);
    assert.equal(requests[0].max_tokens, 2048);
    const formatted = await run({
      messages: [
        { role: "user", content: "Earlier turn" },
        { role: "assistant", content: "Prior answer" },
        { role: "user", content: "More" },
      ],
      schema: {
        type: "object",
        properties: { reply: { type: "string" } },
        required: ["reply"],
      },
    });
    assert.deepEqual(JSON.parse(formatted.text), { reply: "Fixture answer" });
    assert.deepEqual(
      requests[1].tools.map((tool) => tool.name),
      ["StructuredOutput"],
    );
    assert.match(JSON.stringify(requests[1].messages), /Earlier turn/);
    const deltas = [];
    const streamed = await run({ onText: (text) => deltas.push(text) });
    assert.equal(deltas.join(""), "Fixture answer");
    assert.equal(streamed.text, deltas.join(""));
    fail = true;
    await assert.rejects(run(), { status: 402, type: "billing_error" });
  },
);
