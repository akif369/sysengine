import { chromium } from "playwright";
import assert from "node:assert/strict";

const base = process.env.CRM_TEST_URL || "http://localhost:3000";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(10000);
  const post = async (method) =>
    (
      await page.request.post(base + "/api/" + method, {
        headers: { "x-crm": "1" },
        data: {},
      })
    ).json();
  assert.equal((await post("config")).demo, true);
  await page.goto(base, { timeout: 90000 });
  await page.getByText(/Demo workspace/).waitFor();
  await page.fill("[name=password]", "demo1234");
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  await click("Sign in");
  await page.getByRole("button", { name: "Toggle assistant" }).click();
  await page.locator("textarea").waitFor();
  const initial = await post("data");
  if (initial.ai) await page.getByLabel("Assistant model").selectOption("");
  const turn = page.locator(".turn").last();
  async function ask(text) {
    await page.locator("textarea").fill(text);
    await page.locator("textarea").press("Enter");
    await turn
      .locator("article")
      .getByText(text, { exact: true })
      .or(turn.locator("article").filter({ hasText: text }))
      .first()
      .waitFor();
    await page.locator(".stop-agent").waitFor({ state: "hidden" });
  }
  const title = () => page.locator("h1").innerText();
  await ask("hi");
  assert.equal(await title(), "Dashboard");
  assert.equal(
    await turn.locator(".agent-wait,.schedule-card,.tool-note").count(),
    0,
  );
  await ask("i want check how many appoint avaible");
  assert.match(await turn.innerText(), /open slot/);
  assert.equal(await title(), "Dashboard");
  await ask("What about tomorrow?");
  const day = new Date(Date.parse(initial.today) + 86400000)
    .toISOString()
    .slice(0, 10);
  const reserved = initial.appointments.filter(
    (a) => a.day === day && !["No show", "Cancelled"].includes(a.status),
  );
  const count =
    initial.doctors.filter((d) => d.active).length * 16 - reserved.length;
  assert.ok((await turn.innerText()).includes(count + " open slot"));
  await page.screenshot({ path: "cache/chat-availability.png" });
  await turn.getByRole("button", { name: /Booked/ }).click();
  assert.equal(
    await turn.locator(".visit-result").count(),
    Math.min(4, reserved.length),
  );
  if (reserved.length > 4) {
    await turn.getByRole("button", { name: "Next results" }).click();
    assert.equal(
      await turn.locator(".visit-result").count(),
      Math.min(4, reserved.length - 4),
    );
  }
  await turn.getByRole("button", { name: /Available/ }).click();
  await turn.locator(".doctor-result").first().click();
  await turn.getByRole("button", { name: "16:30", exact: true }).click();
  await page.locator("#field-review:enabled").waitFor();
  assert.equal(
    await page.inputValue("#field-doctor"),
    String(initial.doctors[0].id),
  );
  assert.equal(await page.inputValue("#field-slot"), "16:30");
  assert.equal(await page.inputValue("#field-day"), day);
  await click("Cancel");
  await ask("Open dashboard");
  assert.equal(await title(), "Dashboard");
  assert.equal(await turn.locator("p").count(), 0);
  assert.match(await turn.innerText(), /Opened Dashboard/);
  await ask("Show appointments in chat");
  assert.equal(await title(), "Dashboard");
  assert.ok((await turn.locator(".visit-result").count()) > 0);
  await page.screenshot({ path: "cache/chat-visits.png" });
  await ask("Open appointments and tell me how many are booked today");
  assert.equal(await title(), "Appointments");
  assert.match(await turn.innerText(), /I found .* visit/);
  await ask("Add new patient");
  assert.equal(await page.locator(".dialog").count(), 0);
  assert.match(
    await turn.innerText(),
    /full name, phone number and date of birth/i,
  );
  await ask("Maya Rao");
  assert.match(
    await turn.locator("p").innerText(),
    /phone number and date of birth/,
  );
  await ask("0001112244");
  assert.match(
    await turn.locator("p").innerText(),
    /still need the patient’s date of birth/,
  );
  await ask("1991-02-30");
  assert.match(await turn.locator("p").innerText(), /valid birth date/);
  await page.screenshot({ path: "cache/chat-intake.png" });
  await ask("12 March 1991");
  await page.locator("#field-review:enabled").waitFor();
  assert.equal(await page.inputValue("#field-name"), "Maya Rao");
  assert.equal(await page.inputValue("#field-phone"), "0001112244");
  assert.equal(await page.inputValue("#field-dob"), "1991-03-12");
  await ask("Change the phone to 0009998899");
  await page.locator(".draft-choice").waitFor();
  await page.screenshot({ path: "cache/chat-decision.png" });
  await click("Keep draft");
  assert.equal(await page.inputValue("#field-phone"), "0001112244");
  await ask("Change the phone to 0009998899");
  await click("Use new details");
  await page.locator("#field-review:enabled").waitFor();
  assert.equal(await page.inputValue("#field-phone"), "0009998899");
  await click("Cancel");
  await ask("I want to add a new patient");
  await ask("Neela Sen, 0000000001, 1990-04-12");
  await page.locator("#field-review:enabled").waitFor();
  assert.equal(await page.inputValue("#field-name"), "Neela Sen");
  assert.equal(await page.inputValue("#field-phone"), "0000000001");
  assert.equal(await page.inputValue("#field-dob"), "1990-04-12");
  await click("Cancel");
  await ask("Add new patient");
  await ask("Name is Jules Roy");
  await click("Open form");
  await page.locator("#field-review:enabled").waitFor();
  assert.equal(await page.inputValue("#field-name"), "Jules Roy");
  await click("Cancel");
  await ask("Add new patient");
  await click("Cancel");
  await turn.getByText(/Registration cancelled/).waitFor();
  assert.equal(await page.locator(".intake").count(), 0);
  assert.equal((await post("data")).patients.length, initial.patients.length);
  // Verify visible progress and a stop while the read is in flight.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route(
    "**/api/data",
    async (route) => {
      await gate;
      await route.continue();
    },
    { times: 1 },
  );
  await page.locator("textarea").fill("How many appointments are available?");
  await page.locator("textarea").press("Enter");
  await turn.locator(".agent-wait").waitFor();
  assert.equal(
    await turn
      .locator(".pulses i")
      .first()
      .evaluate((el) => getComputedStyle(el).animationName),
    "cleotick",
  );
  await page.screenshot({ path: "cache/chat-wait.png" });
  await click("Stop agent");
  release();
  await turn.getByText(/Stopped/).waitFor();
  await click("New chat");
  await page.setViewportSize({ width: 320, height: 660 });
  await ask("Show tomorrow’s available appointments");
  assert.ok(
    await turn
      .locator(".schedule-card")
      .evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth &&
          el.getBoundingClientRect().right <= innerWidth,
      ),
  );
  await page.screenshot({ path: "cache/chat-mobile.png", animations: "disabled" });
  assert.deepEqual(errors, []);
  console.log(
    "PASS chat, navigation, combined requests, appointment capacity, slot selection, registration, cancellation, animation and mobile",
  );
} finally {
  await browser.close();
}
