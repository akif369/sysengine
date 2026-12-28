import assert from "node:assert/strict";
import { chromium } from "playwright";
const base = process.env.CRM_TEST_URL || "http://localhost:3000";
function client() {
  let cookie = "";
  return async (method, body = {}, status = 200) => {
    const r = await fetch(base + "/api/" + method, {
      method: "POST",
      headers: { "x-crm": "1", "Content-Type": "application/json", cookie },
      body: JSON.stringify(body),
    });
    if (r.headers.has("set-cookie"))
      cookie = r.headers.get("set-cookie").split(";")[0];
    const json = await r.json();
    assert.equal(r.status, status, method + " " + (json.error || r.status));
    return json;
  };
}
const desk = client(),
  admin = client(),
  doctor = client(),
  staff = client();
assert.equal((await desk("config")).demo, true);
await desk("data", {}, 401);
await desk("demo", {}, 401);
const login = (request, name, password = "demo1234") =>
  request("login", { name, password });
await login(desk, "Anika Rao");
await login(admin, "Dev Malik");
await login(doctor, "Anjali Shah");
const restricted = await doctor("data");
assert.ok(
  restricted.appointments.length &&
    restricted.appointments.every(
      (a) => a.doctor === restricted.user.doctor_id,
    ),
);
assert.ok(
  restricted.patients.every((p) =>
    restricted.appointments.some((a) => a.patient === p.id),
  ),
);
assert.deepEqual(restricted.staff, []);
await doctor("review", {}, 403);
await desk("staff", {}, 403);
const name = "Test " + Date.now(),
  password = crypto.randomUUID();
await admin(
  "staff",
  { action: "create", name, role: "Receptionist", password },
  400,
);
await admin("staff", {
  action: "create",
  phrase: "CONFIRM",
  name,
  role: "Receptionist",
  password,
});
await login(staff, name, password);
const id = (await staff("data")).user.id;
await admin("staff", { action: "access", id, active: false }, 400);
const access = await admin("review", {
  action: "Access",
  data: { id, version: 1, active: false },
});
await admin("confirm", { key: access.key }, 400);
await staff("data");
await admin("confirm", { key: access.key, phrase: "CONFIRM" });
await staff("data", {}, 401);
const initial = await desk("data");
const patient = initial.patients[0];
const review = async (action, data) =>
  desk("review", { action, data, ack: true });
const first = await review("Patient", patient);
const second = await review("Patient", patient);
await admin("confirm", { key: first.key }, 410);
await desk("confirm", { key: first.key }, 400);
const saved = await desk("confirm", { key: first.key, phrase: "confirm" });
assert.deepEqual(await desk("confirm", { key: first.key }), saved);
await desk("confirm", { key: second.key, phrase: "confirm" }, 409);
const old = await review("Follow-up", {
  day: "2026-01-01",
  owner: initial.user.name,
  patient: patient.id,
  title: "Discard test",
});
await desk("discard", { key: old.key });
await desk("confirm", { key: old.key }, 410);
const time = {
  day: initial.today,
  slot: "09:00",
  doctor: initial.doctors[0].id,
  patient: patient.id,
  status: "Scheduled",
};
await desk(
  "review",
  { action: "Appointment", data: { ...time, day: "2000-01-01" } },
  400,
);
const booked = initial.appointments.find(
  (a) => a.status === "Scheduled" && a.day > initial.today,
);
if (booked) {
  const conflict = await review("Appointment", {
    ...time,
    day: booked.day,
    slot: booked.slot,
    doctor: initial.doctors.find((d) => d.id !== booked.doctor).id,
    patient: booked.patient,
  });
  await desk("confirm", { key: conflict.key }, 409);
}
console.log(
  "PASS staff access, doctor scope, expired sessions, stale writes, idempotency, discard, schedule validation",
);
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => console.error(e.message));
  await page.goto(base);
  const click = (t) =>
    page.getByRole("button", { name: t, exact: true }).first().click();
  await page.getByText(/Demo workspace/).waitFor();
  await page.fill("[name=password]", "demo1234");
  await click("Sign in");
  await click("Visit queue");
  await page.screenshot({ path: "cache/queue.png" });
  const checkIn = page
    .getByRole("button", { name: "Check in", exact: true })
    .first();
  const person = (
    await checkIn.locator("xpath=ancestor::tr").locator(".person").innerText()
  )
    .split("\n")
    .pop();
  for (const step of ["Check in", "Start visit", "Complete"]) {
    const row = page.getByRole("row").filter({ hasText: person }).first();
    await row.getByRole("button", { name: step, exact: true }).click();
    await click("Review details");
    await click("Confirm and save");
    await page.locator(".dialog").waitFor({ state: "hidden" });
  }
  await click("Patients");
  await page.getByLabel("Search Patients").fill(person);
  await page.locator("td button").filter({ hasText: person }).first().click();
  await page
    .locator(".entry .status")
    .getByText("Completed", { exact: true })
    .or(page.locator(".entry .status.t3"))
    .first()
    .waitFor();
  await page.screenshot({ path: "cache/history.png" });
  await click("Add follow-up");
  await page.fill("#field-title", "Confirm return visit");
  await page.fill("#field-day", "2026-01-01");
  await click("Review details");
  await click("Confirm and save");
  await page.locator(".dialog").waitFor({ state: "hidden" });
  await page
    .getByRole("button", { name: /Overdue/ })
    .first()
    .click();
  await page.getByText("Confirm return visit").first().waitFor();
  await click("Mark done");
  await click("Review details");
  await click("Confirm and save");
  await page.locator(".dialog").waitFor({ state: "hidden" });
  console.log(
    "PASS queue progression, patient history and follow-up completion",
  );
} finally {
  await browser.close();
}
