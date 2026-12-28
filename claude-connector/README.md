# Claude CLI connector

Run one local HTTP server for your own applications. Each backend gets a separate connector key. The server starts the official Claude Code CLI for each generation and returns an OpenAI Chat Completions or Anthropic Messages response. The folder has its own package and lock file and can run outside Sysengine.

## Start on the host

Use Node.js 24.2 or later and npm. Run the following from this folder. On Windows, install Git for Windows if the CLI requests Git Bash.

```powershell
npm ci
npm run status
```

For personal local use, sign in through the official CLI with `npm run login` if needed. Run it under the same OS account as the server. For API billing, set `ANTHROPIC_API_KEY` in this folder's `.env` or the connector process environment. When present, the connector uses the CLI's [bare mode](https://code.claude.com/docs/en/headless#start-faster-with-bare-mode). It never reads Sysengine's direct provider key files.

Use API billing for applications serving others. Do not share or proxy a personal subscription for other users. See [Anthropic's authentication and credential guidance](https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use). Local keys meter access to this connector. Upstream billing and limits still apply.

```powershell
# Optional. Change the port, model or billing key here.
Copy-Item .env.example .env

# Once, for the Sysengine demo only. Skip if the file already exists.
npm run setup

# Leave this running. Use Ctrl+C to stop.
npm start
```

Open `http://127.0.0.1:8787/` for a status page or `/health` for server liveness. Neither needs a key, makes a model call or validates your Claude account. A browser cannot send an app key, so opening a `/v1` address there returns 401. Run `npm test` for offline tests including the real CLI against a local fixture.

## Connect Sysengine

Setup creates a random key for `sysengine` and writes `~/.config/sysengine/claude-cli.env` without overwriting an existing file. Docker Desktop uses `http://host.docker.internal:8787` to reach the host. From a second terminal in the Sysengine root, run `docker compose up -d`. For a running demo, `docker compose up -d --no-deps --force-recreate api` reloads the credentials. Refresh the browser and select **Claude CLI** in Cleo.

- To use another demo credentials file, set `CLAUDE_CLI_ENV_FILE`. Private Compose reads `CLAUDE_CLI_URL` and `CLAUDE_CLI_KEY` from its own `.env.private`.
- When running the API directly on the host use `CLAUDE_CLI_URL=http://127.0.0.1:8787` and the generated key. Use an origin without a path. For a remote host use HTTPS. On Docker Engine without Docker Desktop configure an equivalent host route and a reachable private listener.
- Only the Sysengine API needs the connector key. Keep it out of browser configuration. The CLI model operates the workspace through Sysengine's screen agent with the same action validation, role checks and confirmations as the NVIDIA models. NVIDIA and direct Claude keep their default priority. `CRM_LOCAL_ONLY=true` disables all three.
- Use fictional data only. Chat, history, role and visible workspace data, including names, phone numbers and birth dates, can reach Claude. The connector supplies the conversation as a transcript and starts a fresh CLI session per call.

## Connect another application

Run this once from the connector folder to issue a new key with a limit of 100 completed requests. Save the printed key in that application's server-side secret store as `CONNECTOR_KEY`. Omit the number for unlimited local usage.

```powershell
npm run key -- create reports 100
```

For an OpenAI client, set the base URL to `http://127.0.0.1:8787/v1`, use the new key and choose `claude-cli`. Use Chat Completions. For an Anthropic client set its base URL to `http://127.0.0.1:8787` and call Messages. Any backend with HTTP and JSON can call the connector directly.

```js
const base = "http://127.0.0.1:8787/v1";
const headers = {
  Authorization: "Bearer " + process.env.CONNECTOR_KEY,
  "Content-Type": "application/json",
};
const response = await fetch(base + "/chat/completions", {
  method: "POST",
  headers,
  body: JSON.stringify({
    model: "claude-cli",
    messages: [{ role: "user", content: "Reply with a short greeting." }],
    max_tokens: 128,
  }),
});
const data = await response.json();
if (!response.ok) throw new Error(data.error.message);
console.log(data.choices[0].message.content);
console.log(await (await fetch(base + "/usage", { headers })).json());
```

Send either `Authorization: Bearer <key>` or `x-api-key: <key>` to the following endpoints.

| Endpoint | Supported behavior |
| --- | --- |
| `GET /v1/models` | Lists the `claude-cli` alias. The host selects the underlying model. |
| `GET /v1/usage` | Shows this app's limit, used and remaining credits, token totals and estimated USD. A null limit means unlimited. |
| `POST /v1/chat/completions` | Text chat with system, developer, user and assistant roles. Supports `max_completion_tokens` or `max_tokens`, `response_format` with text, json_object or json_schema, and `stream: true` with optional `stream_options.include_usage`. Structured responses wait for validation before streaming. |
| `POST /v1/messages` | Non-streaming text with optional `system`, user and assistant turns, `max_tokens`, `output_config.effort` and `output_config.format` for JSON Schema. The result is in `content[0].text`. |

Both formats accept strings or arrays of text blocks. End with a user turn. Send at most 128 messages, 128 KiB total and 12,000 bytes of object schema. The output token setting defaults to 4,096 and accepts 1–16,384 per CLI model call. Images, application tools, sampling controls and the OpenAI Responses API are unsupported. Each process allows four concurrent requests with a 50-second timeout.

## Manage credits

```powershell
npm run key -- list
npm run key -- limit reports 250
npm run key -- limit sysengine unlimited
npm run key -- revoke reports
```

The limit is a lifetime ceiling. Set it to 0 to pause an app or raise it to allow more requests. Revoking deletes the key and its totals. Changes apply to new requests immediately. One completed generation uses one local credit. A single Sysengine interaction can make several calls. A credit is reserved during generation and released on handled failures or disconnects. A forced process exit can leave a reservation counted.

The connector stores key hashes and aggregate counters in `~/.config/claude-connector/usage.sqlite`. It keeps no chat history in that database. Token totals include cached inputs. Estimates come from CLI results for successful requests. Check the provider account for actual charges, including work done before cancellation.

## Host settings and errors

Set these in `.env` or the environment before starting the server. Shell values take priority over `.env`. `npm start`, `npm run setup` and `npm run key` read the file. Restart the server after a change. `CONNECTOR_MODEL` defaults to `sonnet`, `CONNECTOR_HOST` to `127.0.0.1`, and `CONNECTOR_PORT` to `8787`. Use the same port at setup and startup. Set `CONNECTOR_HOME` consistently for key commands and the server to relocate the ledger. `CLAUDE_BIN` can point to another trusted native executable. No shell command strings are accepted.

Keep the listener private. For access across machines use a private network with HTTPS and restrict inbound access. The connector disables CLI workspace tools, slash commands, MCP tools and session persistence. It passes prompts over stdin and uses a temporary system prompt file. Schemas appear in process arguments, so keep secrets out of them.

| Status | What to check |
| --- | --- |
| 400 / 413 | Request format, unsupported fields or size |
| 401 | Connector key for this app. The message says whether it was missing or invalid. |
| 402 | `credit_limit` means the local limit was reached. `billing_error` comes from Claude. |
| 422 / 429 | Claude declined the request, or a concurrency or provider limit was reached |
| 502 / 503 / 504 | CLI response, installation, sign-in or timeout. Run `npm run status` on the host. |
