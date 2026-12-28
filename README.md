# SysEngine hospital CRM

Local development demo with fictional records. Run `docker compose up -d --build` and open [localhost:3000](http://localhost:3000). The first launch installs packages in a Docker volume, applies Drizzle migrations and runs the idempotent demo seed. Check `docker compose logs install migrate api web` if startup is slow. Stop with `docker compose down`. The PostgreSQL data volume survives this command.

## Project layout

```text
app/                 Interface (Next.js)
  page.tsx           The workspace: pages, forms and chat
  agent/             Cleo's screen agent: observe, act, loop
  assistant/         Command assistant used by Claude Sonnet 5.5 and Local only
  components/        Dashboard, settings, chat, queue, slips and other parts
  lib/               API client and schedule rules
  styles/            CSS and the demo portraits
server/              API (Fastify): sign-in, records, saving and AI model calls
  db/                Migrations, first-run setup and demo seed
shared/              Rules used by both the interface and the API
claude-connector/    Standalone server that runs the Claude CLI
tests/               Browser, API and offline checks. Run them from the project root
docs/                Architecture, design conventions and the original plan
```

[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) explains how the application and Cleo work. Test screenshots and logs belong in `cache/`, which Git ignores.

## Staff accounts

Sign in with **Anika Rao** and `demo1234` in the demo. Use **Dev Malik** for administration or **Anjali Shah** for read-only access to her own appointments and patients. The three demo accounts share the initial password. Settings includes sign out, password changes and the latest 200 audit events for administrators. Staff names are unique sign-in identifiers.

Administrators can create and disable accounts under Staff. A doctor account also creates a schedulable doctor with the selected department. Disabling a doctor keeps existing bookings for staff to handle. Disabling an account or changing its password revokes all its sessions. Login is paused for 15 minutes after five failed attempts. Sessions expire after eight hours.

## Front desk

- Open **Visit queue** to check in a patient, start a visit and mark it complete. Select a row to review all options, including no-show after the visit time. Visible records refresh every 30 seconds.
- Select a patient's name under **Patients** to review visit and follow-up history, edit details, book a visit or assign a follow-up.
- Filter **Follow-ups** by owner, due date or completion. A sidebar count shows overdue open items.
- New visits use future half-hour slots. Both patient and doctor are reserved. The server rechecks record versions on save. Reopen the latest version if another staff member changed a patient or visit.

## Working with Cleo

Choose **Open assistant** in the sidebar or the sparkle button in the header and say “hi” for a conversational greeting. Questions stay in chat. “Open appointments” takes you to the schedule, and “Open appointments and tell me how many are booked today” does both.

### Guided walkthroughs

Choose **Walk me through SysEngine** in a new chat or the book icon in the assistant header. Type “Walk me through booking an appointment” for a shorter lesson. The chapter menu jumps between topics. Use **Back**, **Next** and **Finish**, or press Escape to leave. Cleo points at real controls without submitting forms. The built-in tour runs locally in every model mode and only includes sections available to your role. Finish open drafts before starting.

### Screenshots and images

With an NVIDIA model selected, choose **Screenshot** to capture the visible SysEngine workspace without the assistant sidebar. You can also paste into the message box or choose **Attach image** for a PNG, JPEG or WebP up to 10 MB. Click the thumbnail to check it, or remove it with the × button. Use fictional data only. Check for private details and credentials before sending.

Ask “How many patients are waiting?” or “Find the doctor shown on this card in Doctors.” **Send** passes the image and your question to NVIDIA Super VL through the authenticated `/api/vision` endpoint, even when Lightning or Bolt is selected. The app does not save images in the database. The server re-encodes images without metadata and limits analysis to 10 requests per minute per signed-in user per process.

If Cleo suggests an action, verify the names, numbers and dates, edit the request as needed, then choose **Run in workspace**. The usual role restrictions and confirmation steps still apply. Image text alone cannot launch a workspace action.

### Screen control (NVIDIA and Claude CLI)

Select **NVIDIA · Lightning** or **Claude CLI** and try “Open Doctors and type hello” or “Register Akif Anvar and book with Dr Anjali tomorrow at 10 PM”. Cleo reads the active workspace or dialog, chooses one action, and reads the result before choosing again. It can click, type, select, press common keys, scroll, point, and look up patients or availability within your role. That includes the theme, preferences, hospital profile, token display and printed slips, so “Change to dark mode” works from any page. Cleo signs you out only when your own message asks for it. Passwords, creating a staff account and the final confirmation on a review stay with you. This is an in-app cursor. It cannot control the operating system, other tabs, the clipboard or arbitrary websites.

Watch the steps in chat. If Cleo asks for registration details, send the phone number (7–15 digits) and birth date together or in separate replies. Use DD-MM-YYYY or YYYY-MM-DD. For example, 07-01-2004 means 7 January 2004. If a time is unavailable, choose another available time. Check the actual form before confirming. A model can miss a detail or pick the wrong record. Each save requires a separate human review. Only a successful confirmation and refresh let Cleo continue a linked task.

Cleo has its own cursor and keyboard focus. You can scroll, select text and draft your next message while it works. Send the draft when the current turn finishes. You share the same workspace, so taking over the field Cleo is editing or starting another workspace action stops its run. You can also use **Stop agent** or Escape. Human approval prompts still require your attention. Stopping leaves edits in place and does not undo confirmed changes.

The browser sends a bounded description of visible controls, field values, options, table text and validation messages to the signed-in `POST /api/agent` endpoint. The server validates each JSON tool call. The browser rechecks the original target and its state before acting. The model cannot supply selectors, scripts or arbitrary API calls. The loop stops on a third identical consecutive proposal or after 40 decisions per message. A review expires after five minutes. The API allows 60 agent requests per user per minute per process. Large screens and lists are truncated. Use search, filters, or pagination to narrow them.

### Other modes

With Claude Sonnet 5.5, try “Open Doctors and type hello” or “Show me your cursor”. The model can choose a search field or point to controls available to your role. Reduced motion skips the movement and types the whole filter at once.

Ask “How many appointments are available tomorrow?” to compare **Booked** and **Available** in chat. Availability counts future half-hour slots per active doctor in hospital time. Two doctors free at the same time count as two slots. Select a doctor and time to start a draft. Cleo rechecks the slot first. A draft does not reserve a slot.

Booking is agentic. Say “Book Dr Anjali for John Smith tomorrow at 10 am” and Cleo finds the doctor and patient, checks the slot, fills the form and runs the server review itself. Your only step is **Confirm and save**. If the time is outside 9 AM–5 PM or already taken, Cleo shows that doctor’s open times; pick one and it prepares the booking again. If the patient isn’t registered, Cleo offers **Register … and book**, asks only for the phone number and date of birth, then books the visit for your confirmation. Names, dates and times are matched loosely: “Dr Anjli”, “pirya sharma”, “tommaorow”, “next monday”, “19 dec”, “10:00pm” and “at 3” all resolve. When the time is missing Cleo shows the doctor’s open times instead of opening an incomplete form. Confirm in the dialog or with **Confirm and save** right in the chat.

### Multi-step plans (Claude Sonnet 5.5)

Ask for several things at once, for example “Book Priya Sharma with Dr Shah tomorrow at 2 pm, add a follow-up to call her, then show the queue”. The model returns a plan; the **Cleo is working** card lists each step and ticks it off. Each step runs through the same checks as a typed request, and every change stops for your confirmation before the next step starts. If a step needs an answer (a missing time, an unregistered patient) the plan waits; answer, then press **Continue plan**. **Stop plan**, **Stop agent** or Escape stops it. The model still receives no database rows: names and times are resolved locally in the browser.

The engine lives in `app/assistant/engine.ts`: page, modal and form registries, tolerant resolvers, plan state and the step runner.

### Live reload on Windows

Docker Desktop doesn’t pass file changes from a Windows folder into containers. `compose.yaml` turns on polling for the web container. After editing anything in `server/` or `shared/`, run `docker compose restart api`.

In Local only and Claude Sonnet 5.5 modes, “Add a new patient” starts an in-chat checklist. Supply the full name, phone number and birth date together or across messages. Use YYYY-MM-DD for dates. Cleo asks only for missing details before filling the editable form. **Open form** lets you finish manually. **Cancel** discards the partial registration. Use **Keep draft** or **Use new details** when a chat instruction would replace an existing form field.

Try these requests with fictional demo records. Substitute record numbers from your demo.

- “How many appointments are there today?” then “What about tomorrow?”
- “Find patients named Priya” then “Show her history”
- “Show the waiting queue” or “Check in patient #4”
- “When is Dr Shah free tomorrow?”
- “Register Leena Jose, phone 0001112223, DOB 1992-04-16 and book with Dr Shah tomorrow at 2 pm”
- “Update patient #17 phone to 0001112299”
- “Reschedule appointment #8 to tomorrow at 4 pm” or “Cancel appointment #8”
- “Create a follow-up to call back for Priya Sharma tomorrow”, “Show overdue follow-ups”, “Complete task #1” or “Delete follow-up #1”
- Administrators can also ask “Create a receptionist account for Ana Demo”, “Open recent activity”, “Disable staff #4” or “Delete patient #17”.

Cleo uses the signed-in workspace. Doctors retain their existing restricted view. Record matching, counts, slot checks and status transitions use the CRM’s data. The thread keeps up to 20 exchanges in page memory. **New chat** clears it. **Stop agent** interrupts a request or form fill. You can edit the draft yourself. The on-screen pointer shows the field Cleo is filling. It never types an approval.

Review each change separately, including a registration and its linked booking. Check the details, then use the action button or send **confirm** in Cleo's chat. The app handles that message locally for the open review only. After 10 seconds without interaction with the review, the workspace dims and highlights the next control. Chat stays in color and keeps your typing position. On small screens the chat input sits below the form. Deleting a follow-up or unlinked patient still requires typing **DELETE** in the review dialog. Each server review binds the session, operation and validated values for five minutes. The API checks approval, permissions and current records at confirmation. Retrying a successful request returns the original receipt. Changes and audit events commit together.

Patient deletion is admin-only and blocked for patients with appointments or remaining follow-ups. Deleted patients and follow-ups are hidden with a deletion timestamp. There is no permanent erase or restore command. Removing a visit means cancelling it and retaining history. For staff creation, administrators can have Cleo open a prefilled account form. Check the name, role and department, enter the initial password in the form and type **CONFIRM** there. This form submits directly to the staff endpoint, which checks the administrator role and confirmation. Times use Asia/Kolkata and half-hour slots from 9 am to 5 pm.

The review for viewing private information is an assistant safeguard. The regular authenticated workspace still loads the fields each role can see and manual access works as before. The Assisted source on audit entries is a client label. The API decides when confirmation is required independently of that label.

## Claude and NVIDIA setup

**Claude CLI** is available as a separate model in Cleo. It operates the workspace through the same screen agent as the NVIDIA models. Image analysis still needs NVIDIA Super VL. Follow the [standalone connector setup](claude-connector/README.md) to issue an app key, start the host service and connect Sysengine or another backend. It supports OpenAI Chat Completions, Anthropic Messages and per-app usage limits. The demo API reads `~/.config/sysengine/claude-cli.env`. The private API accepts `CLAUDE_CLI_URL` and `CLAUDE_CLI_KEY` in `.env.private`. Run `node --test tests/connector-test.mjs` to check the Sysengine integration offline.

Cleo defaults to **NVIDIA · Lightning** when an NVIDIA key is configured. Claude Sonnet 5.5 remains available through the previous command and plan interface. Create `~/.config/sysengine/anthropic.env` in the host user's home directory with one line, `ANTHROPIC_API_KEY=your-key`. Use a funded Anthropic API account. Set `ANTHROPIC_ENV_FILE` to override the file path. Requests use the [Anthropic Messages API with structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs).

The picker below the message box lists configured providers and **Local only**. Select **NVIDIA · Super VL 120B** for [Nemotron 3.5 Super VL 120B A12B](https://build.nvidia.com/nvidia/nemotron-3.5-super-vl-120b-a12b/apireference). Cleo uses the same text description of the workspace for all NVIDIA models and Claude CLI. Model choices apply until the page reloads. To set a different default, use `NVIDIA_MODEL=nvidia/nemotron-3.5-super-vl-120b-a12b` or `NVIDIA_MODEL=nvidia/nemotron-3.5-bolt-e4b`.

The demo API reads `NVIDIA_API_KEY` from `~/.config/sysengine/nvidia.env` in the host user's home directory. Keep both files outside the repository and restrict access to your account. Set `NVIDIA_ENV_FILE` to override this location. After changing either key, run `docker compose up -d --no-deps --force-recreate api` and refresh the browser. Treat Docker environment and configuration dumps as sensitive.

**Use fictional data only with hosted models.** With an NVIDIA model or Claude CLI selected, that provider receives recent conversation context, workspace text, record names, phone numbers, dates of birth, editable values, dropdown options, lookup results and recent steps while you use Cleo. Password and approval inputs are excluded. Claude Sonnet 5.5 receives chat, page and role context, and limited tool summaries. Never type real patient details or credentials in chat. Starting a new chat or switching models clears the history sent on the next turn.

Choose **Local only** for rule-based commands within the CRM. Without a key, or with `CRM_LOCAL_ONLY=true` in the Compose environment, this is the only mode. If a hosted request fails, check the current workspace before retrying. Earlier steps may already have run. It never automatically sends the request to a second provider. The private deployment uses separate credentials and does not load the demo key files.

## Private Compose deployment

This is a separate single-hospital configuration for evaluation behind an HTTPS reverse proxy. It uses a compiled Next.js image, a separate PostgreSQL volume and a database login for the API with limited table grants. The default Compose project remains a local demo.

1. Copy `.env.example` to `.env.private` and generate three distinct random passwords of 15–128 characters. Keep this file private. The administrator name and password are used only to initialize a fresh installation. Set `ANTHROPIC_API_KEY` in `.env.private` to enable Claude. Leave both provider keys blank for local command handling.
2. Run `docker compose --env-file .env.private -f compose.private.yaml up -d --build --wait`. The web listener defaults to loopback port 3100. The API and database have no published ports.
3. Configure HTTPS on your own hostname and route it to the web listener. The private session cookie requires a secure context. Request `/api/health` to check database connectivity.
4. Sign in as the configured administrator. Add doctors and receptionists under Staff. Remove the bootstrap password from the environment file after setup and recreate the migration container. Keep database credentials for subsequent starts.
5. Use `docker compose --env-file .env.private -f compose.private.yaml down` to stop without removing data.

Before moving from synthetic data to hospital use, review access and retention policies, audit coverage, encryption, recovery and any external AI processing with the hospital. Set up monitored backups and verify restores. The current workspace fetches all records visible to the account on refresh. Load testing, pagination, multi-hospital separation, external identity integration and a compliance assessment are outside this release.

## Verification

Run `npm ci` and `npm run check` with Node 24. The browser suite requires Chrome. Run it on a **fresh disposable demo** since it adds accounts, edits fictional visits and writes follow-ups. The default suite runs local commands. From PowerShell run

```powershell
$env:CRM_LOCAL_ONLY="true"
$env:WEB_PORT="3199"
$env:CRM_TEST_URL="http://localhost:3199"
docker compose -p sysengine-test up -d --wait
npm test
docker compose -p sysengine-test down
```

The suite checks assistant drafts, cancellation, conflicts, role restrictions, disabled sessions, stale edits, repeated confirmations, visit progression, follow-ups, conversational lookups, typed approval, linked-record protection, deletion and mobile layout. `tests/private-check.mjs` is a separate integration test for a fresh disposable private stack. It requires `PRIVATE_PORT` and `CRM_ADMIN_PASSWORD` in the process environment, assumes the default administrator name and writes fictional records.

Run `node --test tests/provider-test.mjs` for offline provider checks. With a funded Anthropic key and the demo running, `node tests/claude-test.mjs` sends a single greeting, selects Claude and verifies that the reply came from the API. Insufficient credits produce a nonzero exit even if the billing notice works. Run `node tests/cursor-test.mjs --claude` for the live Claude search and walkthrough checks. Live checks use API credits.

Run `node tests/agent-test.mjs --super-vl` for browser checks with simulated responses. For an optional live Super VL registration check, use `node tests/agent-test.mjs --live --super-vl` against the NVIDIA-enabled demo. Run `node tests/nvidia-test.mjs` to check all three NVIDIA models. These live tests use API quota, fictional workspace data and simulated saves. Substitute `--claude-cli` for `--super-vl` to run the browser checks with Claude CLI. Live runs need the connector.

Run `node tests/agent-test.mjs --visual` for walkthrough, screenshot, upload, paste, search and registration checks with simulated responses. Add `--live --super-vl` for the live image and agent calls on fictional data.

Run `node tests/agent-test.mjs --settings` to test the theme, preferences, hospital profile, token display, slip printing and sign out with simulated responses.

Run `node tests/agent-test.mjs --focus` to test chat focus, simultaneous typing, virtual Tab, selection and manual edits. Add `--live` to check the Doctors tab request against NVIDIA.

To check registration followed by booking from the dashboard, run `node tests/agent-test.mjs --live --conditional --dashboard --day-first --bolt`. Substitute `--lightning` or `--super-vl` to compare models. The default reply contains a number and a day-first date. Add `--labeled` for an explicit phone and DOB reply or `--split` for separate replies. The test checks both review forms and reports elapsed time. Allow for the demo's 60 agent requests per minute per user when running several cases.

## Design

[DESIGN.md](./docs/DESIGN.md) records the hospital interface conventions adapted from the [Bitbucket analysis in awesome-design-md](https://github.com/VoltAgent/awesome-design-md/blob/main/design-md/bitbucket/DESIGN.md) and the hospital dashboard references. Generated portraits are limited to the six fictional demo doctors. The assistant starts collapsed. Open it from the sidebar or the sparkle button in the header.
