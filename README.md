# SysEngine hospital CRM

Local development demo with fictional records. Run `docker compose up -d --build` and open [localhost:3000](http://localhost:3000). The first launch installs packages in a Docker volume, applies Drizzle migrations and runs the idempotent demo seed. Check `docker compose logs install migrate api web` if startup is slow. Stop with `docker compose down`. The PostgreSQL data volume survives this command.

## Staff accounts

Sign in with **Anika Rao** and `demo1234` in the demo. Use **Dev Malik** for administration or **Anjali Shah** for read-only access to her own appointments and patients. The three demo accounts share the initial password. Settings includes sign out, password changes and the latest 200 audit events for administrators. Staff names are unique sign-in identifiers.

Administrators can create and disable accounts under Staff. A doctor account also creates a schedulable doctor with the selected department. Disabling a doctor keeps existing bookings for staff to handle. Disabling an account or changing its password revokes all its sessions. Login is paused for 15 minutes after five failed attempts. Sessions expire after eight hours.

## Front desk

- Open **Visit queue** to check in a patient, start a visit and mark it complete. Select a row to review all options, including no-show after the visit time. Visible records refresh every 30 seconds.
- Select a patient's name under **Patients** to review visit and follow-up history, edit details, book a visit or assign a follow-up.
- Filter **Follow-ups** by owner, due date or completion. A sidebar count shows overdue open items.
- New visits use future half-hour slots. Both patient and doctor are reserved. The server rechecks record versions on save. Reopen the latest version if another staff member changed a patient or visit.

## Try the assistant

- Show the waiting queue
- Show overdue follow-ups
- Show history for Priya Sharma

- Register Leena Jose, phone 0001112223, DOB 1992-04-16 and book with Dr Shah tomorrow at 2 pm
- Find patients named Priya
- Show tomorrow's appointments
- Book Priya Sharma with Dr Patel tomorrow at 3 pm

Review and confirm the patient first. Check and confirm the appointment separately. The cursor is visual. React Hook Form controls the values. The server validates the draft and saves a snapshot for five minutes. The confirmation endpoint accepts its single-session key. A second confirmation with that key returns the existing result. Times use Asia/Kolkata and fixed half-hour slots from 9 am to 5 pm. Click a schedule row to change status, reschedule or cancel.

Local commands are rule-based. For optional OpenAI field extraction set OPENAI_API_KEY in a local .env file and run `docker compose up -d`. When enabled, form commands go to OpenAI. Keep all data fictional. The assistant never receives a database write tool. The Assisted label in the audit history is reported by the client. It is informational.

## Private Compose deployment

This is a separate single-hospital configuration for evaluation behind an HTTPS reverse proxy. It uses a compiled Next.js image, a separate PostgreSQL volume and a database login for the API with limited table grants. The default Compose project remains a local demo.

1. Copy `.env.example` to `.env.private` and generate three distinct random passwords of 15–128 characters. Keep this file private. The administrator name and password are used only to initialize a fresh installation. Leave `OPENAI_API_KEY` blank for local command handling.
2. Run `docker compose --env-file .env.private -f compose.private.yaml up -d --build --wait`. The web listener defaults to loopback port 3100. The API and database have no published ports.
3. Configure HTTPS on your own hostname and route it to the web listener. The private session cookie requires a secure context. Request `/api/health` to check database connectivity.
4. Sign in as the configured administrator. Add doctors and receptionists under Staff. Remove the bootstrap password from the environment file after setup and recreate the migration container. Keep database credentials for subsequent starts.
5. Use `docker compose --env-file .env.private -f compose.private.yaml down` to stop without removing data.

Before moving from synthetic data to hospital use, review access and retention policies, audit coverage, encryption, recovery and any external AI processing with the hospital. Set up monitored backups and verify restores. The current workspace fetches all records visible to the account on refresh. Load testing, pagination, multi-hospital separation, external identity integration and a compliance assessment are outside this release.

## Verification

Run `npm ci` and `npm run check` with Node 24. The browser suite requires Chrome. Run it on a **fresh disposable demo** since it adds accounts, edits fictional visits and writes follow-ups. Leave the OpenAI key unset. From PowerShell run

```powershell
$env:WEB_PORT="3199"
$env:CRM_TEST_URL="http://localhost:3199"
docker compose -p sysengine-test up -d --wait
npm test
docker compose -p sysengine-test down
```

The suite checks assistant drafts, cancellation, conflicts, role restrictions, disabled sessions, stale edits, repeated confirmations, visit progression and follow-ups. `private-check.mjs` is a separate integration test for a fresh disposable private stack. It requires `PRIVATE_PORT` and `CRM_ADMIN_PASSWORD` in the process environment, assumes the default administrator name and writes fictional records.

## Design

Adapted the [Linear guide from awesome-design-md](https://github.com/voltagent/awesome-design-md/blob/main/design-md/linear.app/DESIGN.md) with Inter, charcoal panels and lavender controls. Cleo uses a white-outlined pointer and an attached name tag inspired by the reference image. Motion respects reduced motion preferences.
