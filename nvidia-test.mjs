// Opt-in live test. Only synthetic commands are sent. Every form is cancelled.
import { chromium } from "playwright";
import assert from "node:assert/strict";
const base = process.env.CRM_TEST_URL || "http://localhost:3000";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1366, height: 850 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(48000);
  await page.goto(base);
  await page.getByText(/Demo workspace/).waitFor();
  await page.fill("[name=password]", "demo1234");
  await page.getByText("Sign in", { exact: true }).click();
  const select = page.getByLabel("Assistant model");
  await page.getByRole("button", { name: "Toggle assistant" }).click();
  await select.waitFor();
  const requestModels = [];
  const requests = [];
  const calls = [];
  page.on("response", async (res) => {
    if (res.url().endsWith("/api/parse")) calls.push(await res.json());
  });
  page.on("request", (req) => {
    if (req.url().endsWith("/api/parse")) {
      requests.push(req.postDataJSON());
      requestModels.push(req.postDataJSON().model);
    }
  });
  const send = async (command) => {
    await page.fill("textarea", command);
    await page.keyboard.press("Enter");
    await page.locator(".dialog").waitFor();
    await page.locator("#field-review:enabled").waitFor();
  };
  const cancel = () =>
    page.getByRole("button", { name: "Cancel", exact: true }).click();
  for (const label of ["Lightning", "Bolt"]) {
    await select.selectOption({ label: "NVIDIA · " + label });
    const model = await select.inputValue();
    const response = page.waitForResponse((r) =>
      r.url().endsWith("/api/parse"),
    );
    await send(
      "Please onboard Leena Rao as a new patient. Her contact number is 0000000038 and her date of birth is the ninth of April 1996.",
    );
    assert.equal((await response).status(), 200);
    assert.equal(requestModels.at(-1), model);
    assert.equal(await page.inputValue("#field-name"), "Leena Rao");
    assert.equal(await page.inputValue("#field-dob"), "1996-04-09");
    assert.equal(await page.inputValue("#field-phone"), "0000000038");
    await cancel();
    console.log("PASS", model);
  }
  const beforeLocal = requestModels.length;
  await select.selectOption("");
  await send("Register Maya Demo, phone 0000000001, DOB 1990-04-12");
  assert.equal(requestModels.length, beforeLocal);
  await cancel();
  await select.selectOption({ label: "NVIDIA · Lightning" });
  const greeting = page.waitForResponse((r) => r.url().endsWith("/api/parse"));
  await page.locator("textarea").fill("hi");
  await page.locator("textarea").press("Enter");
  const hello = await (await greeting).json();
  assert.equal(hello.intent, "Chat");
  assert.ok(hello.reply?.length);
  await page.getByText(hello.reply, { exact: false }).first().waitFor();
  assert.equal(await page.locator(".dialog").count(), 0);
  await page.getByRole("button", { name: "New chat" }).click();
  console.log("PASS conversational greeting");
  const chat = async (message) => {
    const before = calls.length;
    await page.locator("textarea").fill(message);
    await page.locator("textarea").press("Enter");
    await page
      .locator(".turn")
      .last()
      .locator("article")
      .filter({ hasText: message })
      .waitFor();
    await page.locator(".stop-agent").waitFor({ state: "hidden" });
    const response = calls.slice(before);
    assert.ok(response.length, "Expected a model request");
    const answer = response.at(-1);
    if (answer.reply)
      assert.equal(
        await page.locator(".turn").last().locator("p").textContent(),
        answer.reply,
      );
    return response;
  };
  for (const query of [
    "what can you do",
    "Hi, my name is Sam",
    "I have 20000 rs i want to appoint 2 doctor is it possible",
    "What is my name?",
  ]) {
    const replies = await chat(query);
    assert.equal(replies[0].intent, "Chat", JSON.stringify(replies));
    if (query.includes("20000"))
      assert.match(replies[0].reply, /cost|fee|pric|budget|charg/i);
    if (query.includes("my name?")) assert.match(replies[0].reply, /Sam/);
  }
  await page.screenshot({ path: "llm-chat.png" });
  const initialPage = await page.locator("h1").textContent();
  const counts = await chat("How many appointments are available tomorrow?");
  assert.equal(counts[0].intent, "Availability");
  assert.ok(counts.length >= 2);
  assert.deepEqual(Object.keys(requests.at(-1).result).sort(), [
    "booked",
    "day",
    "open",
    "outcome",
    "tool",
  ]);
  assert.equal(await page.locator("h1").textContent(), initialPage);
  await page.locator(".schedule-card").last().waitFor();
  const available = await page
    .locator(".result-switch")
    .last()
    .locator("b")
    .last()
    .textContent();
  assert.ok(
    counts.at(-1).reply.includes(available),
    "Expected the actual count in the model reply",
  );
  const combined = await chat(
    "Open the appointments page and tell me how many visits are booked today",
  );
  assert.equal(combined[0].delivery, "both");
  assert.equal(await page.locator("h1").textContent(), "Appointments");
  assert.ok(combined.at(-1).reply?.length);
  await chat("Navigate to the doctors page");
  assert.equal(await page.locator("h1").textContent(), "Doctors");
  console.log(
    "PASS real model answers, conversational context, budget question, grounded availability and navigation",
  );
  await page.getByRole("button", { name: "New chat" }).click();
  const beforeIntake = requestModels.length;
  await page.locator("textarea").fill("Add new patient");
  await page.locator("textarea").press("Enter");
  await page.locator(".intake").waitFor();
  assert.deepEqual(requests.at(-1).history, []);
  const partial = await chat("Anya Example");
  assert.equal(partial[0].intent, "Patient");
  assert.deepEqual(requests.at(-1).result.missing, ["phone", "dob"]);
  await send("0000000031, 1990-03-12");
  assert.ok(requestModels.length >= beforeIntake + 6);
  assert.equal(await page.inputValue("#field-name"), "Anya Example");
  assert.equal(await page.inputValue("#field-phone"), "0000000031");
  assert.equal(await page.inputValue("#field-dob"), "1990-03-12");
  await cancel();
  console.log("PASS model-driven registration and details collection");
  const beforeSecret = requestModels.length;
  await page.locator("textarea").fill("password: fictional");
  await page.locator("textarea").press("Enter");
  await page.getByText(/Private message withheld/).waitFor();
  assert.equal(requestModels.length, beforeSecret);
  await page.route("**/api/parse", (route) =>
    route.fulfill({ status: 503, json: { error: "Offline" } }),
  );
  await page
    .locator("textarea")
    .fill("Register Maya Demo, phone 0000000001, DOB 1990-04-12");
  await page.locator("textarea").press("Enter");
  await page.getByText(/NVIDIA unavailable/).waitFor();
  assert.equal(await page.locator(".dialog").count(), 0);
  console.log("PASS local mode, outage notice and no scripted fallback");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByText("Sign out", { exact: true }).click();
  await page.getByText(/Demo workspace/).waitFor();
  await page.unroute("**/api/parse");
  await page.fill("[name=name]", "Dev Malik");
  await page.fill("[name=password]", "demo1234");
  await page.getByText("Sign in", { exact: true }).click();
  await page.getByRole("button", { name: "Toggle assistant" }).click();
  await select.waitFor();
  await select.selectOption({ label: "NVIDIA · Lightning" });
  const account = await chat("Create a receptionist account named Anya Demo");
  assert.equal(account[0].intent, "CreateStaff");
  await page.locator(".staff-fields [name=name]").waitFor();
  assert.equal(await page.inputValue(".staff-fields [name=name]"), "Anya Demo");
  assert.equal(
    await page.inputValue(".staff-fields [name=role]"),
    "Receptionist",
  );
  assert.equal(await page.inputValue(".staff-fields [name=password]"), "");
  assert.equal(await page.inputValue(".staff-fields [name=phrase]"), "");
  await cancel();
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByText("Sign out", { exact: true }).click();
  await page.getByText(/Demo workspace/).waitFor();
  console.log("PASS admin staff drafting without passwords or approvals");
} finally {
  await browser.close();
}
