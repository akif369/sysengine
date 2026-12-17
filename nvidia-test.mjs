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
  page.setDefaultTimeout(26000);
  await page.goto(base);
  await page.getByText(/Demo workspace/).waitFor();
  await page.fill("[name=password]", "demo1234");
  await page.getByText("Sign in", { exact: true }).click();
  const select = page.getByLabel("Assistant model");
  await select.waitFor();
  const requestModels = [];
  page.on("request", (req) => {
    if (req.url().endsWith("/api/parse"))
      requestModels.push(req.postDataJSON().model);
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
  await select.selectOption("");
  await send("Register Maya Demo, phone 0000000001, DOB 1990-04-12");
  assert.equal(requestModels.length, 2);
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
  await page.route("**/api/parse", (route) =>
    route.fulfill({ status: 503, json: { error: "Offline" } }),
  );
  await send("Register Maya Demo, phone 0000000001, DOB 1990-04-12");
  assert.equal(await page.inputValue("#field-name"), "Maya Demo");
  await page.getByText(/NVIDIA unavailable/).waitFor();
  await cancel();
  console.log("PASS local mode, visible fallback and cancellation");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByText("Sign out", { exact: true }).click();
  await page.getByText(/Demo workspace/).waitFor();
} finally {
  await browser.close();
}
