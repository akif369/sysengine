// Offline contract tests. No external calls or database operations.
import assert from "node:assert/strict";
import { test } from "node:test";
import { claude, lightning, bolt } from "./app/models.mjs";

const user = { role: "Receptionist" };
const chat = { intent: "Chat", reply: "A synthetic answer" };
const completed = (value) =>
  Response.json({
    stop_reason: "end_turn",
    content: [
      { type: "thinking", thinking: "ignored" },
      { type: "text", text: JSON.stringify(value) },
    ],
  });
test("Claude contract, validated CRM actions and provider isolation", async (t) => {
  process.env.ANTHROPIC_API_KEY = "fixture-a";
  process.env.NVIDIA_API_KEY = "fixture-n";
  process.env.CRM_LOCAL_ONLY = "false";
  delete process.env.NVIDIA_MODEL;
  const { model, models, extract } = await import("./extract.mjs");
  assert.equal(model, claude);
  assert.deepEqual(models, [claude, lightning, bolt]);
  let reply = completed(chat);
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url, ...init, body: JSON.parse(init.body) });
    return reply;
  });
  const message = "hi";
  const history = [{ question: "Earlier", answer: "Answer" }];
  assert.deepEqual(await extract({ message, history }, user), chat);
  const first = calls[0];
  assert.equal(first.url, "https://api.anthropic.com/v1/messages");
  assert.equal(first.redirect, "error");
  assert.equal(first.headers["x-api-key"], "fixture-a");
  assert.equal(first.headers.Authorization, undefined);
  assert.equal(first.body.model, claude);
  assert.match(first.body.system, /Signed-in role: Receptionist/);
  assert.deepEqual(first.body.messages, [
    { role: "user", content: "Earlier" },
    { role: "assistant", content: "Answer" },
    { role: "user", content: message },
  ]);
  const format = first.body.output_config.format;
  assert.equal(format.type, "json_schema");
  assert.equal(format.schema.additionalProperties, false);
  assert.deepEqual(format.schema.required, ["intent"]);
  assert.ok(format.schema.properties.intent.enum.includes("Patient"));
  assert.ok(format.schema.properties.steps.items.properties.tip);
  assert.ok(Object.keys(format.schema.properties).length - 1 <= 24);
  const result = {
    tool: "Availability",
    outcome: "matches",
    open: 7,
    booked: 5,
  };
  reply = completed({ reply: "Seven slots remain." });
  assert.deepEqual(await extract({ message: "How many?", result }, user), {
    reply: "Seven slots remain.",
  });
  assert.match(calls.at(-1).body.system, /"open":7/);
  assert.deepEqual(calls.at(-1).body.output_config.format.schema.required, [
    "reply",
  ]);
  const search = { intent: "Search", target: "DoctorSearch", query: "hello" };
  reply = completed(search);
  assert.deepEqual(await extract({ message: "type hello" }, user), search);
  reply = completed(search);
  await assert.rejects(extract({ message: "type something else" }, user), {
    publicStatus: 502,
  });
  reply = completed({
    intent: "Guide",
    steps: [{ target: "AddStaff", tip: "Create an account" }],
  });
  await assert.rejects(extract({ message: "walk me through" }, user), {
    publicStatus: 502,
  });
  reply = completed({
    intent: "Patient",
    name: "Test",
    phone: "0000000000",
    phrase: "CONFIRM",
  });
  assert.deepEqual(await extract({ message: "register Test" }, user), {
    intent: "Patient",
    name: "Test",
  });
  const before = calls.length;
  await assert.rejects(
    extract({ message: "sk-ant-fake-test-credential" }, user),
    { publicStatus: 400 },
  );
  await assert.rejects(extract({ message, model: "unknown" }, user));
  await assert.rejects(
    extract({ message, result: { ...result, records: ["private"] } }, user),
  );
  assert.equal(calls.length, before);
  reply = Response.json({ stop_reason: "max_tokens", content: [] });
  await assert.rejects(extract({ message }, user), { publicStatus: 502 });
  reply = Response.json({ stop_reason: "refusal", content: [] });
  await assert.rejects(extract({ message }, user), { publicStatus: 422 });
  reply = Response.json(
    { error: { message: "Your credit balance is too low." } },
    { status: 400 },
  );
  await assert.rejects(extract({ message }, user), { publicStatus: 402 });
  assert.ok(calls.every((c) => c.url === first.url));
  reply = Response.json({
    choices: [
      { finish_reason: "stop", message: { content: JSON.stringify(chat) } },
    ],
  });
  assert.deepEqual(await extract({ message, model: bolt }, user), chat);
  assert.equal(calls.at(-1).headers.Authorization, "Bearer fixture-n");
  assert.equal(calls.at(-1).headers["x-api-key"], undefined);
  assert.equal(calls.at(-1).body.model, bolt);
  delete process.env.ANTHROPIC_API_KEY;
  const nvidia = await import("./extract.mjs?nvidia");
  assert.equal(nvidia.model, lightning);
  await assert.rejects(nvidia.extract({ message, model: claude }, user));
  process.env.ANTHROPIC_API_KEY = "fixture-a";
  delete process.env.NVIDIA_API_KEY;
  const only = await import("./extract.mjs?claude");
  assert.deepEqual(only.models, [claude]);
  await assert.rejects(only.extract({ message, model: bolt }, user));
  process.env.CRM_LOCAL_ONLY = "true";
  const local = await import("./extract.mjs?local");
  assert.equal(local.model, null);
  assert.deepEqual(local.models, []);
  await assert.rejects(local.extract({ message }, user), { publicStatus: 503 });
  assert.equal(calls.length, before + 4);
});
