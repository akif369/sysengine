import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execute = promisify(execFile);
const binary = fileURLToPath(
  new URL(
    "./node_modules/@anthropic-ai/claude-code/bin/claude.exe",
    import.meta.url,
  ),
);

export class ConnectorError extends Error {
  constructor(status, type, message) {
    super(message);
    this.status = status;
    this.type = type;
  }
}

function cliError(result) {
  const status = result?.api_error_status;
  const message = typeof result?.result === "string" ? result.result : "";
  if (status === 402 || /credit balance is too low/i.test(message))
    return new ConnectorError(
      402,
      "billing_error",
      "Claude reports insufficient API credits.",
    );
  if (status === 429 || /rate limit|usage limit/i.test(message))
    return new ConnectorError(
      429,
      "rate_limit_error",
      "Claude usage limit reached.",
    );
  if (
    status === 401 ||
    status === 403 ||
    /not logged in|login required|please run \/login|invalid api key/i.test(
      message,
    )
  )
    return new ConnectorError(
      503,
      "cli_auth_error",
      "Check Claude CLI authentication on the connector host.",
    );
  return new ConnectorError(
    502,
    "api_error",
    "Claude CLI failed to complete the request.",
  );
}

function readResult(result, failed, schema) {
  if (result?.stop_reason === "refusal")
    throw new ConnectorError(422, "refusal", "Claude declined the request.");
  if (
    failed ||
    result?.type !== "result" ||
    result.is_error ||
    result.subtype !== "success"
  )
    throw cliError(result);
  if (
    result.stop_reason === "max_tokens" ||
    result.stop_reason === "model_context_window_exceeded"
  )
    throw new ConnectorError(
      502,
      "incomplete_output",
      "Claude reached the output limit.",
    );
  const text = schema
    ? JSON.stringify(result.structured_output)
    : result.result;
  if (
    typeof text !== "string" ||
    !text.trim() ||
    (schema && !result.structured_output)
  )
    throw new ConnectorError(502, "invalid_output", "Missing Claude output.");
  const usage = result.usage || {};
  const count = (value) =>
    Number.isSafeInteger(value) && value >= 0 ? value : 0;
  return {
    text,
    usage: {
      input:
        count(usage.input_tokens) +
        count(usage.cache_creation_input_tokens) +
        count(usage.cache_read_input_tokens),
      output: count(usage.output_tokens),
      cost: Number.isFinite(result.total_cost_usd) ? result.total_cost_usd : 0,
    },
  };
}

function cliEnvironment(env, maxTokens) {
  // Do not give the subprocess the caller's app key, database or other provider credentials.
  const child = {
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    CLAUDE_CODE_MAX_RETRIES: "0",
    CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(maxTokens),
  };
  for (const name of [
    "PATH",
    "HOME",
    "USER",
    "USERPROFILE",
    "USERNAME",
    "SYSTEMROOT",
    "WINDIR",
    "COMSPEC",
    "PATHEXT",
    "APPDATA",
    "LOCALAPPDATA",
    "TEMP",
    "TMP",
    "TMPDIR",
    "LANG",
    "CLAUDE_CONFIG_DIR",
    "CLAUDE_CODE_GIT_BASH_PATH",
    "ANTHROPIC_API_KEY",
  ]) {
    if (env[name]) child[name] = env[name];
  }
  if (env.ANTHROPIC_API_KEY && env.ANTHROPIC_BASE_URL)
    child.ANTHROPIC_BASE_URL = env.ANTHROPIC_BASE_URL;
  return child;
}

// Only forward reply text. CLI diagnostics, reasoning, tool events and session IDs stay local.
function listenForText(stdout, onText) {
  const lines = createInterface({ input: stdout, crlfDelay: Infinity });
  let result;
  lines.on("line", (line) => {
    let item;
    try {
      item = JSON.parse(line);
    } catch {
      return;
    }
    if (item.type === "result") result = item;
    if (
      item.type === "stream_event" &&
      item.event?.delta?.type === "text_delta"
    )
      onText(item.event.delta.text);
  });
  return () => result;
}

export async function runClaude(
  { system, messages, maxTokens, schema, effort, onText },
  signal,
  env = process.env,
) {
  const cwd = await mkdtemp(join(tmpdir(), "claude-connector-"));
  try {
    // Preserve role boundaries without persisting or resuming a shared CLI session.
    const history = messages.length > 1;
    const instructions = [
      system || "You are a helpful assistant.",
      history &&
        "The input is a JSON chat transcript. Use earlier turns as context and answer the final user message.",
    ]
      .filter(Boolean)
      .join("\n\n");
    const prompt = history ? JSON.stringify(messages) : messages[0].content;
    const file = join(cwd, "system.txt");
    await writeFile(file, instructions, { mode: 0o600 });
    const args = [
      "--print",
      env.ANTHROPIC_API_KEY ? "--bare" : "--safe-mode",
      "--setting-sources",
      "",
      "--no-session-persistence",
      "--tools",
      "",
      "--strict-mcp-config",
      "--disallowedTools",
      "mcp__*",
      "--disable-slash-commands",
      "--output-format",
      onText ? "stream-json" : "json",
      "--model",
      env.CONNECTOR_MODEL || "sonnet",
      "--system-prompt-file",
      file,
    ];
    if (onText) args.push("--verbose", "--include-partial-messages");
    if (effort) args.push("--effort", effort);
    if (schema) args.push("--json-schema", JSON.stringify(schema));
    const task = execute(env.CLAUDE_BIN || binary, args, {
      cwd,
      windowsHide: true,
      signal,
      killSignal: "SIGKILL",
      env: cliEnvironment(env, maxTokens),
      maxBuffer: 2 * 1024 * 1024,
    });
    const streamedResult = onText && listenForText(task.child.stdout, onText);
    // Early exit (missing executable or invalid configuration) can close stdin.
    task.child.stdin.on("error", () => {}).end(prompt);
    const result = await task.catch((error) => {
      if (signal.aborted) throw signal.reason;
      if (error.code === "ENOENT" || error.code === "EACCES")
        throw new ConnectorError(
          503,
          "cli_unavailable",
          "Check the Claude CLI installation.",
        );
      return { stdout: error.stdout, failed: true };
    });
    let output;
    try {
      output = streamedResult ? streamedResult() : JSON.parse(result.stdout);
    } catch {
      throw cliError();
    }
    return readResult(output, result.failed, schema);
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 3 });
  }
}
