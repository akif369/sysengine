import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { z } from "zod";
import { runClaude, ConnectorError } from "./cli.mjs";
import { openLedger } from "./keys.mjs";

const model = "claude-cli";
const text = z
  .union([
    z.string(),
    z
      .array(z.strictObject({ type: z.literal("text"), text: z.string() }))
      .transform((blocks) => blocks.map((block) => block.text).join("\n")),
  ])
  .refine((value) => value.trim().length > 0);
const tokens = z.int().min(1).max(16384);
const common = {
  model: z.literal(model),
  stream: z.literal(false).optional(),
  max_tokens: tokens.optional(),
};
const messages = (roles) =>
  z
    .array(
      z.strictObject({
        role: z.enum(roles),
        content: text,
      }),
    )
    .min(1)
    .max(128)
    .refine((items) => items.at(-1)?.role === "user");
// The CLI accepts a JSON Schema as one argument. Bound its size for Windows.
const schema = z
  .looseObject({ type: z.literal("object") })
  .refine((shape) => Buffer.byteLength(JSON.stringify(shape)) <= 12000);
const anthropic = z.strictObject({
  ...common,
  system: text.optional(),
  messages: messages(["user", "assistant"]),
  output_config: z
    .strictObject({
      effort: z.enum(["low", "medium", "high"]).optional(),
      format: z
        .strictObject({ type: z.literal("json_schema"), schema })
        .optional(),
    })
    .optional(),
});
const openai = z
  .strictObject({
    ...common,
    stream: z.boolean().optional(),
    stream_options: z
      .strictObject({ include_usage: z.boolean().optional() })
      .optional(),
    messages: messages(["system", "developer", "user", "assistant"]),
    max_completion_tokens: tokens.optional(),
    response_format: z
      .discriminatedUnion("type", [
        z.strictObject({ type: z.literal("text") }),
        z.strictObject({ type: z.literal("json_object") }),
        z.strictObject({
          type: z.literal("json_schema"),
          json_schema: z.strictObject({
            name: z.string(),
            schema,
            strict: z.boolean().optional(),
            description: z.string().optional(),
          }),
        }),
      ])
      .optional(),
  })
  .refine((body) => !(body.max_tokens && body.max_completion_tokens))
  .refine((body) => !body.stream_options || body.stream);

function normalize(body, chat) {
  const parsed = (chat ? openai : anthropic).safeParse(body);
  if (!parsed.success)
    throw new ConnectorError(
      400,
      "invalid_request_error",
      "Send text messages ending in a user turn, model claude-cli and supported options only.",
    );
  const data = parsed.data;
  const isSystem = (msg) => msg.role === "system" || msg.role === "developer";
  return {
    system:
      data.system ??
      data.messages
        .filter(isSystem)
        .map((msg) => msg.content)
        .join("\n\n"),
    messages: data.messages.filter((msg) => !isSystem(msg)),
    maxTokens: data.max_tokens ?? data.max_completion_tokens ?? 4096,
    effort: data.output_config?.effort,
    schema:
      data.response_format?.type === "json_object"
        ? { type: "object" }
        : (data.response_format?.json_schema?.schema ??
          data.output_config?.format?.schema),
  };
}

function response(chat, { text, usage }) {
  const id = randomUUID().replaceAll("-", "");
  return chat
    ? {
        id: "chatcmpl-" + id,
        object: "chat.completion",
        created: Math.floor(Date.now() / 1000),
        model,
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: text },
            finish_reason: "stop",
          },
        ],
        usage: {
          prompt_tokens: usage.input,
          completion_tokens: usage.output,
          total_tokens: usage.input + usage.output,
        },
      }
    : {
        id: "msg_" + id,
        type: "message",
        role: "assistant",
        model,
        content: [{ type: "text", text }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: usage.input, output_tokens: usage.output },
      };
}

// Wait for the first text delta so CLI startup and billing failures still return
// normal HTTP errors. After headers are sent, errors travel inside the stream.
function chatStream(reply, includeUsage) {
  const raw = reply.raw;
  const metadata = {
    id: "chatcmpl-" + randomUUID().replaceAll("-", ""),
    object: "chat.completion.chunk",
    created: Math.floor(Date.now() / 1000),
    model,
  };
  const send = (event) => raw.write("data: " + JSON.stringify(event) + "\n\n");
  const chunk = (delta, finish_reason = null) =>
    send({ ...metadata, choices: [{ index: 0, delta, finish_reason }] });
  let started = false;
  function onText(content) {
    if (!content || raw.destroyed) return;
    if (!started) {
      started = true;
      reply.hijack();
      raw.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Accel-Buffering": "no",
      });
      chunk({ role: "assistant", content: "" });
    }
    chunk({ content });
  }
  return {
    onText,
    end(text, usage) {
      if (!started) onText(text);
      chunk({}, "stop");
      if (includeUsage) send({ ...metadata, choices: [], usage });
      raw.end("data: [DONE]\n\n");
    },
    fail(error) {
      if (!started) throw error;
      if (raw.destroyed) return;
      send({
        error: {
          type: "api_error",
          message: "Claude stopped before finishing.",
        },
      });
      raw.end();
    },
  };
}

export function createConnector({
  ledger = openLedger(),
  run = runClaude,
  timeoutMs = 50000,
  concurrency = 4,
} = {}) {
  const app = Fastify({ bodyLimit: 128 * 1024, requestTimeout: 15000 });
  const active = new Set();
  app.addHook("preClose", async () => {
    for (const controller of active) controller.abort();
  });
  app.addHook("onClose", async () => ledger.close());
  app.setErrorHandler((error, request, reply) => {
    let failure = error;
    if (!(error instanceof ConnectorError)) {
      const status = [400, 413, 415].includes(error.statusCode)
        ? error.statusCode
        : 500;
      failure =
        status === 500
          ? new ConnectorError(status, "api_error", "Connector unavailable.")
          : new ConnectorError(
              status,
              "invalid_request_error",
              "Expected a JSON request up to 128 KiB.",
            );
    }
    reply.code(failure.status).send({
      type: "error",
      error: { type: failure.type, message: failure.message },
    });
  });
  app.decorateRequest("appKey", null);
  app.addHook("onRequest", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    if (["/", "/health"].includes(request.routeOptions.url)) return;
    const key =
      request.headers["x-api-key"] ??
      request.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
    if (!key || !ledger.lookup(key))
      throw new ConnectorError(
        401,
        "authentication_error",
        key
          ? "Invalid connector API key."
          : "Missing connector API key. Send it as x-api-key or a Bearer token.",
      );
    request.appKey = key;
  });
  // A browser cannot send a key. Show that the server is up and what needs one.
  app.get("/", async () => ({
    ok: true,
    service: "Claude CLI connector",
    model,
    authentication: "Send x-api-key or Authorization: Bearer to /v1 endpoints.",
    endpoints: [
      "GET /health",
      "GET /v1/models",
      "GET /v1/usage",
      "POST /v1/messages",
      "POST /v1/chat/completions",
    ],
  }));
  app.get("/health", async () => ({ ok: true }));
  app.get("/v1/models", async () => ({
    object: "list",
    data: [{ id: model, object: "model", owned_by: "local", created: 0 }],
  }));
  app.get("/v1/usage", async ({ appKey }) => {
    const account = ledger.lookup(appKey);
    return {
      ...account,
      remaining:
        account.credit_limit === null
          ? null
          : Math.max(0, account.credit_limit - account.used),
    };
  });

  const generate = (chat) => async (request, reply) => {
    const input = normalize(request.body, chat);
    const stream =
      request.body.stream &&
      chatStream(reply, request.body.stream_options?.include_usage);
    // Structured output must validate first. Never stream intermediate tool input.
    if (stream && !input.schema) input.onText = stream.onText;
    if (active.size >= concurrency)
      throw new ConnectorError(
        429,
        "rate_limit_error",
        "Connector busy. Try again shortly.",
      );
    const key = request.appKey;
    if (!ledger.reserve(key))
      throw new ConnectorError(
        402,
        "credit_limit",
        "This app has no connector credits left.",
      );
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timer = setTimeout(
      () =>
        controller.abort(
          new ConnectorError(504, "timeout_error", "Claude CLI timed out."),
        ),
      timeoutMs,
    );
    active.add(controller);
    reply.raw.once("close", abort);
    try {
      const result = await run(input, controller.signal);
      controller.signal.throwIfAborted();
      const output = response(chat, result);
      ledger.record(key, result.usage);
      if (stream) return stream.end(result.text, output.usage);
      return output;
    } catch (error) {
      ledger.refund(key);
      if (stream) return stream.fail(controller.signal.reason ?? error);
      throw controller.signal.reason ?? error;
    } finally {
      active.delete(controller);
      clearTimeout(timer);
      reply.raw.off("close", abort);
    }
  };
  app.post("/v1/messages", generate(false));
  app.post("/v1/chat/completions", generate(true));
  return app;
}

if (import.meta.main) {
  const host = process.env.CONNECTOR_HOST || "127.0.0.1";
  const port = Number(process.env.CONNECTOR_PORT || 8787);
  const app = createConnector();
  const address = await app.listen({ host, port });
  console.log("Claude CLI connector listening at", address);
  for (const event of ["SIGINT", "SIGTERM"])
    process.once(event, () => app.close());
}
