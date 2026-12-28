import { chromium } from "playwright";
import assert from "node:assert/strict";
const base = process.env.CRM_TEST_URL || "http://localhost:3000";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1366, height: 840 },
  });
  page.setDefaultTimeout(15000);
  await page.goto(base, { timeout: 90000 });
  await page.getByText(/Demo workspace/).waitFor();
  await page.fill("[name=password]", "demo1234");
  await page.getByText("Sign in", { exact: true }).click();
  await page.getByRole("button", { name: "Toggle assistant" }).click();
  await page.locator("textarea").waitFor();
  const post = async (path, data = {}) =>
    page.request.post(base + "/api/" + path, {
      headers: { "x-crm": "1" },
      data,
    });
  const getData = async () => (await post("data")).json();
  const initial = await getData();
  if (initial.ai) await page.getByLabel("Assistant model").selectOption("");
  await page.route("**/api/parse", (route) => route.abort());
  const phone = "000" + Date.now().toString().slice(-7);
  const doctor = initial.doctors[0];
  let day = initial.today;
  do {
    day = new Date(Date.parse(day) + 86400000).toISOString().slice(0, 10);
  } while (
    initial.appointments.some(
      (a) => a.doctor === doctor.id && a.day === day && a.slot === "14:00",
    )
  );
  const click = async (t) =>
    page
      .locator(".dialog")
      .getByRole("button", { name: t, exact: true })
      .click();
  async function draft() {
    await page.fill(
      "textarea",
      "Register Tara Sen, phone " +
        phone +
        ", DOB 1991-03-12 and book with Dr " +
        doctor.name +
        " on " +
        day +
        " at 2 pm",
    );
    await page.keyboard.press("Enter");
    await page.waitForSelector(".cursor");
    await page.waitForTimeout(1300);
    await page.screenshot({ path: "cache/cursor.png" });
    await page.locator("#field-review:enabled").waitFor();
    assert.equal(await page.inputValue("#field-name"), "Tara Sen");
    assert.equal(await page.inputValue("#field-phone"), phone);
    assert.equal(await page.inputValue("#field-dob"), "1991-03-12");
  }
  await draft();
  await click("Cancel");
  assert.equal((await getData()).patients.length, initial.patients.length);
  await draft();
  await page.fill("#field-name", "Tara Sen Demo " + phone.slice(-6));
  await click("Review details");
  await page.locator(".review-focus").waitFor();
  assert.equal(await page.locator("#approval-phrase").count(), 0);
  await click("Confirm and save");
  // Cleo fills the linked booking and opens the review on its own.
  await page
    .locator(".dialog strong")
    .filter({ hasText: /^2:00 PM$/ })
    .waitFor();
  assert.ok((await page.locator(".dialog").innerText()).includes(day));
  await page.locator("#field-review:enabled").waitFor();
  await click("Confirm and save");
  await page.locator(".dialog").waitFor({ state: "hidden" });
  const result = await getData();
  const patient = result.patients.find((p) => p.phone === phone);
  assert.equal(patient.name, "Tara Sen Demo " + phone.slice(-6));
  const appointment = result.appointments.find((a) => a.patient === patient.id);
  assert.equal(appointment.doctor, doctor.id);
  const { id, ...data } = appointment;
  const review = await (
    await post("review", {
      action: "Appointment",
      data: { ...data, patient: initial.patients[0].id },
    })
  ).json();
  assert.match(
    (await (await post("confirm", { key: review.key })).json()).error,
    /taken/,
  );
  assert.equal(
    (await getData()).appointments.length,
    initial.appointments.length + 1,
  );
  console.log(
    "PASS cancellation, edited patient, linked appointment and booking conflict",
  );
} finally {
  await browser.close();
}
