import assert from "node:assert/strict";
import { phoneDigits, phoneKey } from "../shared/patient-details.mjs";

// Run against a freshly seeded, disposable demo. This changes today's queue.
const base = process.env.CRM_TEST_URL || "http://localhost:3000";
async function signIn(name) {
  let cookie = "";
  async function post(method, body = {}, expected = 200) {
    const r = await fetch(base + "/api/" + method, {
      method: "POST",
      headers: { "x-crm": "1", "Content-Type": "application/json", cookie },
      body: JSON.stringify(body),
    });
    if (r.headers.has("set-cookie"))
      cookie = r.headers.get("set-cookie").split(";")[0];
    const data = await r.json();
    assert.equal(r.status, expected, method + " " + (data.error || r.status));
    return data;
  }
  assert.equal((await post("config")).demo, true);
  await post("login", { name, password: "demo1234" });
  return post;
}

const admin = await signIn("Dev Malik");
const desk = await signIn("Anika Rao");
const doctor = await signIn("Anjali Shah");
const { hospital, today, appointments, patients } = await desk("data");
const confirm = (post, { key }, expected) =>
  post("confirm", { key, confirmed: true }, expected);

assert.equal(phoneDigits("(+91) 91000-00000"), "919100000000");
assert.equal(phoneKey("+91 (91) 0000 0000"), "9100000000");
assert.equal(phoneKey("9100000000"), "9100000000");
assert.equal(phoneKey("91000000000"), "91000000000");
assert.equal(phoneKey("+44 91000 00000"), "449100000000");
const patientReview = (name, phone, expected) =>
  desk(
    "review",
    {
      action: "Patient",
      data: { name, phone, dob: "1995-03-05" },
    },
    expected,
  );
for (const phone of [
  "123456",
  "1234567890123456",
  "91+0000000000",
  "+91 (00000-00000",
  "0000000000 ext 1",
  "00000/00000",
]) {
  const { error } = await patientReview("Invalid phone", phone, 400);
  assert.match(error, /phone/i);
}
const seeded = patients.find((p) => p.phone.length === 10);
await patientReview("Local duplicate", "+91 " + seeded.phone, 409);
const local = "000" + Date.now().toString().slice(-7);
const formatted = "+91 " + local.slice(0, 5) + "-" + local.slice(5);
const localReview = await patientReview("Local " + local, local);
const fullReview = await patientReview("Full " + local, formatted);
assert.equal(fullReview.data.phone, "91" + local);
const created = await confirm(desk, fullReview);
await confirm(desk, localReview, 409);
await patientReview("International duplicate", local, 409);
const patient = (await desk("data")).patients.find((p) => p.id === created.id);
assert.equal(patient.phone, "91" + local);
console.log(
  "PASS formatted phone validation, storage and +91 duplicate detection",
);

const profileEdits = async () =>
  (await admin("data")).audit.filter(
    (a) => a.action === "Updated hospital profile",
  ).length;
const previousEdits = await profileEdits();
const profile = (data) => ({ action: "Hospital", data });
const updated = {
  ...hospital,
  name: "OPD Test Hospital",
  address: "Test Road, Pune",
  phone: "+91 00000-00001",
};
await desk("review", profile(updated), 403);
await doctor("review", profile(updated), 403);
for (const invalid of [
  { name: " " },
  { name: "x".repeat(101) },
  { address: "x".repeat(201) },
  { phone: "+91 wrong" },
  { phone: "12-34" },
  { phone: "1234567890123456" },
  { phone: "1" + "-".repeat(14) + "234567" },
]) {
  const result = await admin(
    "review",
    profile({ ...updated, ...invalid }),
    400,
  );
  assert.match(result.error, /name|address|phone/i);
}
const review = await admin("review", profile(updated));
const stale = await admin("review", profile(updated));
assert.deepEqual(review.data, updated);
assert.ok(review.approval);
await admin("confirm", { key: review.key }, 400);
await desk("confirm", { key: review.key, confirmed: true }, 410);
assert.deepEqual((await desk("data")).hospital, hospital);
await confirm(admin, review);
await confirm(admin, review);
await confirm(admin, stale, 409);
const saved = { ...updated, version: hospital.version + 1 };
assert.deepEqual((await doctor("data")).hospital, saved);
assert.deepEqual((await desk("data")).hospital, saved);
assert.equal(await profileEdits(), previousEdits + 1);
await confirm(
  admin,
  await admin("review", profile({ ...hospital, version: saved.version })),
);
console.log(
  "PASS hospital profile authorization, validation, review and audit",
);

const byDay = new Map();
for (const a of appointments) {
  if (a.status === "Scheduled") assert.equal(a.opd_token, null);
  if (a.status !== "Waiting" || !a.checked_in)
    assert.equal(a.wait_minutes, null);
  if (
    a.opd_token === null &&
    !a.checked_in &&
    !["Waiting", "In consultation", "Completed"].includes(a.status)
  )
    continue;
  assert.ok(Number.isInteger(a.opd_token) && a.opd_token > 0);
  if (!byDay.has(a.day)) byDay.set(a.day, []);
  byDay.get(a.day).push(a.opd_token);
}
assert.ok(byDay.size > 1);
for (const tokens of byDay.values())
  assert.deepEqual(
    tokens.sort((a, b) => a - b),
    tokens.map((_, i) => i + 1),
  );

const scheduled = appointments.filter(
  (a) => a.day === today && a.status === "Scheduled",
);
assert.ok(scheduled.length >= 3, "Need three scheduled visits on a fresh demo");
const transition = (a, status) =>
  desk("review", {
    action: "Appointment",
    data: { ...a, status, opd_token: 9999, checked_in: "2000-01-01" },
  });
const first = await transition(scheduled[0], "Waiting");
const second = await transition(scheduled[1], "Waiting");
const retry = await transition(scheduled[0], "Waiting");
await Promise.all([
  confirm(desk, first),
  confirm(desk, second),
  confirm(desk, first),
]);
await confirm(desk, retry, 409);
const next = byDay.get(today).length + 1;
const find = (rows, visit) => rows.find((a) => a.id === visit.id);
const visits = (await desk("data")).appointments;
const pair = scheduled
  .slice(0, 2)
  .map((a) => find(visits, a))
  .sort((a, b) => a.opd_token - b.opd_token);
assert.deepEqual(
  pair.map((a) => a.opd_token),
  [next, next + 1],
);
for (const visit of pair) {
  assert.equal(visit.status, "Waiting");
  assert.ok(visit.checked_in);
  assert.ok(
    Number.isInteger(visit.wait_minutes) &&
      visit.wait_minutes >= 0 &&
      visit.wait_minutes < 5,
  );
}
await confirm(desk, await transition(pair[1], "Cancelled"));
await confirm(desk, await transition(pair[0], "In consultation"));
await confirm(desk, await transition(scheduled[2], "Waiting"));
const after = (await desk("data")).appointments;
for (const visit of pair) {
  const row = find(after, visit);
  assert.equal(row.opd_token, visit.opd_token);
  assert.equal(row.wait_minutes, null);
}
assert.equal(find(after, scheduled[2]).opd_token, next + 2);
console.log(
  "PASS daily OPD tokens, concurrent check-ins, retries, wait times and cancellation",
);
