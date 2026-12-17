# Hospital CRM implementation plan

## First release

Build a hospital front desk CRM that a receptionist can use manually or with a text assistant. The first milestone is an end-to-end workflow from patient registration to a booked appointment, backed by PostgreSQL. The assistant fills the same editable forms staff use manually. A staff member reviews and confirms each change.

Start with one hospital, a configurable hospital time zone, fixed appointment slots, and fictional development records. Keep clinical charting, prescriptions, billing, outbound messaging, and voice input for later releases.

## Walkthrough

> Register Maya Rao, date of birth 12 March 1990, and book her with Dr Shah tomorrow at 10 am.

1. The agent opens **Patients → Register patient** and fills the name and date of birth. It asks for a missing required phone number. The receptionist can type it in chat or directly into the form.
2. The API searches for possible matches within the hospital. If several people match, the receptionist selects an existing patient or explicitly continues with a new registration. A shared family phone number alone never merges patients.
3. For a new patient, the agent highlights **Save patient**. The receptionist can edit any value, cancel, or confirm. On success, the API returns the generated patient number and record ID.
4. The agent opens **Appointments → New appointment** with the selected or newly saved patient ID. It resolves "tomorrow" using hospital time and displays the actual date. It asks which doctor if more than one matches and offers alternatives if the requested slot is full.
5. The receptionist reviews the patient, doctor, date, and time and clicks **Confirm booking**. The API rechecks availability and saves the booking. The dashboard and appointment list update from the API.
6. If booking fails or is cancelled, the patient record remains available. Retrying booking reuses the patient ID. The assistant reports which steps succeeded and which are pending.

## Docker Compose

| Service | Responsibility | Startup condition |
| --- | --- | --- |
| db | PostgreSQL with a named volume for data | Database health check passes |
| migrate | One-time Drizzle schema migrations | Database ready |
| api | Fastify with TypeScript, authentication, business rules, audit events, and server-side AI integration | Migrations succeed |
| web | Next.js with TypeScript, shadcn/ui, dashboard, forms, and agent sidebar | API ready |

Use a separate, explicitly invoked development seed task for fictional staff, departments, doctors, schedules, and patients. Running it twice must leave the same seed records. Regular startup must preserve existing records. Keep database credentials and the AI provider key on the server. The manual CRM must start and operate without an AI key.

Planned repository layout uses `apps/web`, `apps/api`, and shared packages for database migrations, validation schemas, and the agent action engine.

## PostgreSQL model

| Area | Tables and constraints |
| --- | --- |
| Access | Hospitals, users, and hospital memberships with roles. Derive the current hospital and permissions from the authenticated session. |
| Patients | Patients with a hospital-specific unique patient number, full name, date of birth, phone, and optional contact details. Index normalized phone and name for search. |
| Scheduling | Departments, doctors, and appointment slots with start and end times. Prevent overlapping slots for the same doctor. |
| Appointments | Link patient and slot within the same hospital. Enforce one active booking per slot in PostgreSQL. Retain cancelled appointments for history. |
| Follow-ups | Tasks with patient, staff owner, due date, and status. |
| Accountability | Audit events, short-lived confirmation requests, and request keys for retry protection. Keep identifiers and outcomes in audit history, excluding raw chats and patient form contents. |

## How the agent works

- Use CopilotKit for the sidebar and a server-side model integration for interpreting commands. Expose specific actions such as preparing a patient registration, searching for a doctor, checking available slots, and preparing an appointment. Keep record lookups inside the authorized API.
- A reusable TypeScript action engine maps these actions to registered pages, dialogs, and fields. React Hook Form updates real form values. Shared Zod schemas validate input in the browser and API. A Motion cursor and Driver.js highlights show the current step. Users can skip animation, stop a running action, or continue manually.
- Preserve existing edits. If a request would replace an unsaved value, ask before overwriting it. Ask for missing or ambiguous information and never invent patient details. Treat text from records as data.
- The agent can prepare a draft and request review. It has no tool to approve a write, run SQL, or execute arbitrary browser code. For an assisted write, the server binds a short-lived, single-use review request to the user, hospital, operation, and reviewed values. Editing the draft invalidates that request.
- On confirmation, the API checks permissions, data, and current record availability again. Save the change and audit event in one transaction. Repeated requests with the same key return the prior result. A conflicting booking leaves the draft open and refreshes available times.
- Use fictional data for the initial AI integration. Before using real patient information, review the provider, data sent in prompts, retention, access controls, backup restoration, and applicable hospital privacy requirements.

## Build sequence and acceptance tests

| Phase | Deliverable | Acceptance check |
| --- | --- | --- |
| 1. Foundation | Compose, migrations, seed task, sign-in, and admin, receptionist, and doctor roles | A clean start works. A restart retains data. Unauthorized requests and cross-hospital lookups fail. |
| 2. Manual workflow | Patient search, registration, editing, doctor schedules, booking, and daily dashboard | Register and book without AI. Two simultaneous requests for one slot produce exactly one active booking. |
| 3. Assisted registration | Sidebar, registered form actions, animated cursor, missing-field questions, duplicate review, and confirmation | A command fills the visible form. Cancelling creates no patient. Editing and confirming saves exactly the reviewed values once. |
| 4. Assisted scheduling | Patient selection, date resolution, slot search, booking, rescheduling, and cancellation | The walkthrough succeeds. Ambiguous doctors require selection. A slot taken during review prompts a fresh choice without duplicating the patient. |
| 5. Follow-ups and verification | Staff task queue, overdue counts, audit history, API integration tests against PostgreSQL, and browser tests | A receptionist can assign a follow-up. Verify interrupted flows, expired approvals, retries, provider outages, and backup restoration. |

The first demo is complete when a receptionist can issue the example command, review both forms, restart the Compose stack, and find the saved patient and appointment in the dashboard and search results.
