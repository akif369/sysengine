# How SysEngine works

SysEngine is a hospital front desk CRM. Staff can use it by hand or ask Cleo, the assistant, to operate it for them. Cleo works through the same screens, permissions and confirmations as the person signed in.

## The parts

```mermaid
flowchart LR
  B[Browser<br/>app/] -->|/api/*| W[Next.js<br/>web:3000]
  W --> A[Fastify API<br/>server/ :4000]
  A --> D[(PostgreSQL)]
  A -->|Claude CLI| C[claude-connector<br/>host:8787]
  A -->|NVIDIA models| N[NVIDIA API]
  A -->|Claude Sonnet 5.5| P[Anthropic API]
```

| Part | Job |
| --- | --- |
| `app/` | The whole interface, plus the half of Cleo that reads and operates the screen |
| `server/` | Sign-in, permissions, records, saving, and every call to an AI model |
| `shared/` | Rules both sides must agree on: visit statuses, model list, phone and date checks, Cleo's allowed actions |
| `claude-connector/` | A separate small server on the host that runs the Claude CLI for the API |

Model keys stay in the API. The browser never sees them.

## Using the app without Cleo

1. **Sign in.** `server/auth.mjs` checks the password and sets a cookie that scripts cannot read. A session lasts eight hours. Five wrong passwords pause that account for 15 minutes.
2. **Load.** The browser asks for `data` and gets every record that role may see (`workspace` in `server/operations.mjs`). It asks again every 30 seconds by default.
3. **Change something.** Every change to a record takes two requests:
   - `review` checks the permission and the values, stores them for five minutes and returns a summary to show.
   - `confirm` checks everything again, saves, and writes the audit entry in the same transaction.

Because the reviewed values are stored on the server, what gets saved is exactly what was on the review screen. If someone else changed the record in between, the save is refused. Creating a staff account and changing a password use their own forms and requests.

| Role | Can do |
| --- | --- |
| Receptionist | Patients, visits, queue and follow-ups |
| Admin | The same, plus staff accounts, hospital profile, patient deletion and recent activity |
| Doctor | Read only, limited to their own patients and visits |

## How Cleo works

The model picker decides which of two engines handles a message.

| Picker | Engine | Folder |
| --- | --- | --- |
| Claude CLI, NVIDIA models | **Screen agent.** Reads the page and operates it one action at a time | `app/agent/` |
| Claude Sonnet 5.5 | **Command assistant.** The model names the task, then app code carries it out | `app/assistant/` |
| Local only | The same command assistant with fixed rules and no AI model | `app/assistant/` |

### The screen agent, step by step

Take “open settings and change to dark mode”.

1. **Look** (`observe.ts`). Cleo lists the visible buttons, fields and dropdowns, and numbers them: `8 button Settings`, `15 button Dark = false`.
2. **Ask** (`loop.ts` to `server/agent.mjs`). The browser sends that list, the visible text, the request and the steps so far. The first reply also contains the short plan shown in chat.
3. **Decide.** The model returns one action, such as `{"action":"click","target":15}`. It can only pick from the list in `shared/agent-schema.mjs`: click, type, select, press, scroll, look up patients, check availability, point, ask, done.
4. **Check** (`checkAction` in `server/agent.mjs`). The server rejects controls that do not exist, are disabled or are reserved for a person. It also replaces a typed phone number or birth date with the one the user actually gave.
5. **Act** (`act.ts`). The browser confirms the control has not changed since step 1, moves Cleo's hand there and uses it.
6. **Repeat** from step 1 with the new screen until the model answers `done` or needs to ask something.

A save pauses the loop. Cleo opens the review, waits up to five minutes for the person, then continues with the receipt.

### What Cleo cannot do

A control is reserved for a person when `kindOf` in `observe.ts` marks it `human`:

- the final confirmation on a review, including typing **DELETE**
- password fields and the password form
- the last step of creating a staff account

Cleo signs out only when the user's own message asks for it. Messages containing the word “password” or something that looks like a key are never sent to a model. Text found on the screen is treated as data, so a note inside a record cannot give Cleo orders.

The loop also stops itself after three identical actions in a row, after 40 steps, when the user presses Escape or **Stop agent**, or when the user takes over the field Cleo is editing.

### Letting Cleo use a new control

An ordinary button, text field, date, checkbox or dropdown inside the workspace works without extra code. Give it a clear label, since that is what the model reads.

- Add `data-human` to keep a control for people only.
- Add `data-review-draft` to a submit button that opens a review instead of saving. Other submit buttons are reserved for people.

## Where to look

| To change | Start in |
| --- | --- |
| A page or form | `app/page.tsx`, then `app/components/` |
| What Cleo can see or use | `app/agent/observe.ts` |
| Cleo's instructions and checks | `server/agent.mjs` |
| Who may do what, and saving | `server/operations.mjs` |
| Tables | Add a migration in `server/db/sql/` and its entry in `meta/_journal.json` |
| Available AI models | `shared/models.mjs` and `server/extract.mjs` |
