// Exercise the actual Sysengine parser over HTTP without a database or paid request.
import assert from "node:assert/strict";
import { test } from "node:test";
import { claude, claudeCLI, lightning } from "../shared/models.mjs";
import { openLedger } from "../claude-connector/keys.mjs";
import { createConnector } from "../claude-connector/server.mjs";

test("Sysengine uses the CLI only when configured and selected", async (t) => {
  const ledger = openLedger(":memory:");
  const key = ledger.create("sysengine", 2);
  const requests = [];
  const app = createConnector({
    ledger,
    run: async (request) => {
      requests.push(request);
      const answer = request.schema.required.includes("intent")
        ? { intent: "Availability", delivery: "reply" }
        : { reply: "Two open slots." };
      return {
        text: JSON.stringify(answer),
        usage: { input: 80, output: 10, cost: 0.001 },
      };
    },
  });
  t.after(() => app.close());
  process.env.CLAUDE_CLI_URL = await app.listen({ host: "127.0.0.1", port: 0 });
  process.env.CRM_LOCAL_ONLY = "false";
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.NVIDIA_API_KEY;
  delete process.env.NVIDIA_MODEL;
  delete process.env.CLAUDE_CLI_KEY;
  assert.deepEqual((await import("../server/extract.mjs?no-cli-key")).models, []);
  process.env.CLAUDE_CLI_KEY = key;
  const only = await import("../server/extract.mjs?cli-only");
  assert.equal(only.model, claudeCLI);
  assert.deepEqual(only.models, [claudeCLI]);
  process.env.ANTHROPIC_API_KEY = "fixture-direct";
  process.env.NVIDIA_API_KEY = "fixture-nvidia";
  const all = await import("../server/extract.mjs?all");
  assert.equal(all.model, lightning);
  assert.ok(all.models.includes(claude));
  assert.ok(all.models.includes(claudeCLI));

  const user = { role: "Receptionist" };
  const query = { message: "How many slots?", model: claudeCLI };
  const history = [{ question: "Hello", answer: "Hi" }];
  assert.deepEqual(await all.extract({ ...query, history }, user), {
    intent: "Availability",
    delivery: "reply",
  });
  assert.deepEqual(
    requests[0].messages.map((msg) => msg.role),
    ["user", "assistant", "user"],
  );
  assert.match(requests[0].system, /Signed-in role: Receptionist/);
  assert.equal(requests[0].maxTokens, 2048);
  assert.equal(requests[0].effort, "low");
  assert.ok(requests[0].schema.properties.intent.enum.includes("Patient"));
  const result = { tool: "Availability", outcome: "matches", open: 2 };
  assert.deepEqual(await only.extract({ ...query, result }, user), {
    reply: "Two open slots.",
  });
  assert.match(requests[1].system, /"open":2/);
  assert.deepEqual(requests[1].schema.required, ["reply"]);
  assert.ok(!JSON.stringify(requests).includes(key));
  await assert.rejects(all.extract({ ...query, message: key }, user), {
    publicStatus: 400,
  });
  await assert.rejects(all.extract(query, user), { publicStatus: 402 });
  process.env.CRM_LOCAL_ONLY = "true";
  const local = await import("../server/extract.mjs?cli-local");
  assert.deepEqual(local.models, []);
  await assert.rejects(local.extract({ message: "Hi" }, user), {
    publicStatus: 503,
  });
  assert.equal(requests.length, 2);
});

test("Claude CLI operates the workspace through the screen agent", async (t) => {
  const ledger = openLedger(":memory:");
  const key = ledger.create("sysengine");
  const requests = [];
  let action;
  const app = createConnector({
    ledger,
    run: async (request) => {
      requests.push(request);
      return {
        text: JSON.stringify(action),
        usage: { input: 80, output: 10, cost: 0.001 },
      };
    },
  });
  t.after(() => app.close());
  process.env.CLAUDE_CLI_URL = await app.listen({ host: "127.0.0.1", port: 0 });
  process.env.CLAUDE_CLI_KEY = key;
  process.env.CRM_LOCAL_ONLY = "false";
  const { agent } = await import("../server/agent.mjs");
  const run = (more = {}) =>
    agent(
      {
        model: claudeCLI,
        message: "Open Doctors",
        history: [],
        steps: [],
        screen: {
          page: "Dashboard",
          text: "Dashboard",
          controls: [
            { id: 1, kind: "button", label: "Doctors" },
            { id: 2, kind: "human", label: "Create account" },
          ],
        },
        ...more,
      },
      { id: 7, role: "Receptionist" },
      new AbortController().signal,
    );
  action = { action: "click", target: 1, plan: ["Open Doctors"] };
  assert.deepEqual(await run(), action);
  const { schema, system } = requests[0];
  assert.deepEqual(schema.required, ["action"]);
  assert.ok(schema.properties.action.enum.includes("click"));
  assert.ok(!schema.properties.intent);
  assert.match(system, /Role: Receptionist/);
  // The schema offers every tool's fields. Local checks still apply.
  for (action of [
    { action: "click", target: 2 },
    { action: "click", target: 99 },
    { action: "scroll", target: 1 },
  ])
    await assert.rejects(run(), { publicStatus: 502, message: /^Claude CLI/ });
  const before = requests.length;
  await assert.rejects(run({ model: claude }));
  await assert.rejects(run({ message: "password: never-send-this" }));
  assert.equal(requests.length, before);
  ledger.revoke("sysengine");
  await assert.rejects(run(), { publicStatus: 503, message: /^Claude CLI/ });
});
