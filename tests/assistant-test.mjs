// Run only against a disposable demo. Never send these commands to a provider.
import { chromium } from "playwright";
import assert from "node:assert/strict";
const base = process.env.CRM_TEST_URL || "http://localhost:3000";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1366, height: 850 },
    reducedMotion: "no-preference",
  });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  async function post(method, data = {}, status = 200, client = page.request) {
    const r = await client.post(base + "/api/" + method, {
      headers: { "x-crm": "1" },
      data,
    });
    const response = await r.json();
    assert.equal(
      r.status(),
      status,
      method + " " + (response.error || r.status()),
    );
    return response;
  }
  assert.equal((await post("config")).demo, true);
  await post("login", { name: "Dev Malik", password: "demo1234" });
  const initial = await post("data");
  const desk = (await browser.newContext()).request;
  const doctor = (await browser.newContext()).request;
  for (const [client, name] of [
    [desk, "Anika Rao"],
    [doctor, "Anjali Shah"],
  ])
    await post("login", { name, password: "demo1234" }, 200, client);
  const phone = String(Date.now());
  const patient = {
    name: "Delete Test " + phone.slice(-6),
    phone,
    dob: "1990-01-01",
  };
  const review = await post("review", { action: "Patient", data: patient });
  assert.equal(review.approval.word, undefined);
  await post("confirm", { key: review.key }, 400);
  await post("confirm", { key: review.key, confirmed: "true" }, 400);
  const { id } = await post("confirm", { key: review.key, confirmed: true });
  const remove = {
    action: "DeletePatient",
    data: { id, version: 1 },
    assisted: false,
  };
  await post("review", remove, 403, desk);
  await post("review", remove, 403, doctor);
  await post("review", { action: "ViewAudit", data: {} }, 403, desk);
  await post(
    "review",
    {
      action: "Access",
      data: { id: initial.user.id, version: 1, active: false },
    },
    400,
  );
  await post("review", { ...remove, action: "ViewPatient" }, 409, doctor);
  const allowed = (await post("data", {}, 200, doctor)).patients[0];
  const own = await post(
    "review",
    { action: "ViewPatient", data: allowed },
    200,
    doctor,
  );
  await post("confirm", { key: own.key }, 400, doctor);
  await post("confirm", { key: own.key, phrase: "CONFIRM" }, 200, doctor);
  const linked = initial.patients.find((p) =>
    initial.appointments.some((a) => a.patient === p.id),
  );
  await post("review", { ...remove, data: linked }, 409);
  const pending = await post("review", remove);
  assert.equal(pending.approval.word, "DELETE");
  await post("confirm", { key: pending.key, confirmed: true }, 400);
  await post("confirm", { key: pending.key, phrase: "DELETE" }, 410, desk);
  for (const phrase of [undefined, "CONFIRM", "delete all", true])
    await post("confirm", { key: pending.key, phrase, assisted: false }, 400);
  assert.ok((await post("data")).patients.some((p) => p.id === id));
  await post("discard", { key: pending.key });
  await post("confirm", { key: pending.key, phrase: "DELETE" }, 410);
  const stale = await post("review", remove);
  const task = await post("review", {
    action: "Follow-up",
    data: {
      patient: id,
      title: "Call back",
      day: initial.today,
      owner: "Anika Rao",
    },
  });
  const savedTask = await post("confirm", { key: task.key });
  await post("confirm", { key: stale.key, phrase: "DELETE" }, 409);
  const deleteTask = await post(
    "review",
    { action: "DeleteTask", data: { id: savedTask.id, done: false } },
    200,
    desk,
  );
  await post("confirm", { key: deleteTask.key, phrase: "confirm" }, 400, desk);
  const receipt = await post(
    "confirm",
    { key: deleteTask.key, phrase: "DELETE" },
    200,
    desk,
  );
  assert.deepEqual(
    await post("confirm", { key: deleteTask.key, phrase: "DELETE" }, 200, desk),
    receipt,
  );
  assert.equal(
    (await post("data")).tasks.some((t) => t.id === savedTask.id),
    false,
  );
  console.log(
    "PASS approval rules, doctor scope, linked history protection, discard and retry",
  );

  // Stub only model traffic. Workspace reads and all writes use the real API.
  let providerCalls = 0;
  await page.route("**/api/parse", (route) => {
    providerCalls++;
    return route.fulfill({ status: 503, json: { error: "offline" } });
  });
  await page.goto(base);
  await page.getByRole("button", { name: "Toggle assistant" }).click();
  await page.locator("textarea").waitFor();
  if (initial.ai) await page.getByLabel("Assistant model").selectOption("");
  const ask = async (text) => {
    await page.locator("textarea").fill(text);
    await page.locator("textarea").press("Enter");
    await page.getByText(text, { exact: true }).last().waitFor();
    await page
      .getByRole("button", { name: "Stop agent" })
      .waitFor({ state: "hidden" });
  };
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const last = () => page.locator(".turn p").last().innerText();
  await ask("hi");
  assert.match(await last(), /Hi Dev!.*Cleo/);
  assert.equal(await page.locator(".turn .tool-note").count(), 0);
  await page.screenshot({ path: "cache/assistant-greeting.png" });
  await ask("How many appointments today?");
  const today = initial.appointments.filter(
    (a) => a.day === initial.today && a.status !== "Cancelled",
  );
  assert.ok((await last()).includes(today.length + " visit"));
  await ask("What about tomorrow?");
  const tomorrow = new Date(Date.parse(initial.today) + 86400000)
    .toISOString()
    .slice(0, 10);
  assert.ok((await last()).includes(tomorrow));
  await ask("When is Dr Shah free tomorrow?");
  assert.match(await last(), /Anjali Shah.*open slot/);
  await ask("Show the waiting queue");
  assert.ok((await last()).includes("Waiting"));
  await ask("Find patients named Priya");
  assert.match(await last(), /Priya Sharma/);
  await click("Open results");
  // Navigation renders the directory before the cursor finishes typing the filter.
  await page.locator(".stop-agent").waitFor({ state: "hidden" });
  assert.equal(await page.getByLabel("Search Patients").inputValue(), "Priya");
  await page.getByText("Private", { exact: true }).first().waitFor();
  assert.equal(await page.getByText("Private", { exact: true }).count(), 2);
  await ask("Show her phone");
  const input = page.locator("#approval-phrase");
  await page.locator(".review-focus").waitFor();
  assert.equal(await input.count(), 0);
  assert.ok(
    !(await last()).includes(
      initial.patients.find((p) => p.name === "Priya Sharma").phone,
    ),
  );
  await click("Open record");
  await page.locator(".record .facts").waitFor();
  const replacement = "000" + phone.slice(-7);
  await ask("Update patient #" + id + " phone to " + replacement);
  await click("Open record");
  await page.locator("#field-review:enabled").waitFor();
  assert.equal(await page.inputValue("#field-phone"), replacement);
  await click("Review details");
  await page.locator(".review-focus").waitFor();
  await page.fill("textarea", "confirm");
  await page.locator("textarea").press("Enter");
  await page.locator(".dialog").waitFor({ state: "hidden" });
  assert.ok(
    await page
      .locator("textarea")
      .evaluate((el) => document.activeElement === el),
  );
  assert.equal(
    (await post("data")).patients.find((p) => p.id === id).phone,
    replacement,
  );
  const visit = initial.appointments.find(
    (a) => a.day === tomorrow && a.status === "Scheduled",
  );
  await ask("Reschedule appointment #" + visit.id + " to tomorrow at 4 pm");
  await page.locator("#field-review:enabled").waitFor();
  assert.equal(await page.inputValue("#field-slot"), "16:00");
  await click("Review details");
  await click("Confirm and save");
  await page.locator(".dialog").waitFor({ state: "hidden" });
  assert.equal(
    (await post("data")).appointments.find((a) => a.id === visit.id).slot,
    "16:00",
  );
  await ask("Cancel appointment #" + visit.id);
  await page.locator("#field-review:enabled").waitFor();
  assert.equal(await page.inputValue("#field-status"), "Cancelled");
  await click("Review details");
  assert.equal(await input.count(), 0);
  await click("Confirm and save");
  await page.locator(".dialog").waitFor({ state: "hidden" });
  assert.equal(
    (await post("data")).appointments.find((a) => a.id === visit.id).status,
    "Cancelled",
  );
  await ask("Open recent activity");
  await click("Open recent activity");
  await page.getByPlaceholder("Filter activity…").waitFor();
  await ask("Delete all patients");
  assert.match(await last(), /one record/);
  assert.equal(await page.locator(".dialog").count(), 0);
  await ask("Delete patient #" + id);
  await input.waitFor();
  await page.fill("textarea", "confirm");
  await page.locator("textarea").press("Enter");
  assert.equal(await input.inputValue(), "");
  assert.equal(await page.locator("#field-review").isDisabled(), true);
  await page.locator(".cursor").getByText("Your turn").waitFor();
  await page.screenshot({ path: "cache/assistant-review.png" });
  await input.press("Escape");
  await page.locator(".dialog").waitFor({ state: "hidden" });
  assert.ok((await post("data")).patients.some((p) => p.id === id));
  await click("New chat");
  assert.equal(await page.locator(".turn").count(), 0);
  await page.setViewportSize({ width: 320, height: 640 });
  await ask("Delete patient #" + id);
  await input.waitFor();
  await page.screenshot({ path: "cache/assistant-mobile.png" });
  assert.ok(
    await page
      .locator(".dialog")
      .evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth &&
          el.getBoundingClientRect().right <= innerWidth,
      ),
  );
  await input.fill("confirm");
  assert.equal(await page.locator("#field-review").isDisabled(), true);
  await input.fill("DELETE");
  await click("Delete patient");
  await page.locator(".dialog").waitFor({ state: "hidden" });
  const final = await post("data");
  assert.equal(
    final.patients.some((p) => p.id === id),
    false,
  );
  assert.ok(
    final.audit.some(
      (a) =>
        a.record === id &&
        a.action === "Deleted patient" &&
        a.source === "Assisted",
    ),
  );
  assert.equal(providerCalls, 0);
  assert.deepEqual(errors, []);
  console.log(
    "PASS greeting, contextual reads, edit, cancel, private access, mobile delete and audit",
  );
} finally {
  await browser.close();
}
