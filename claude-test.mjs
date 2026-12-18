// Opt-in live check. Sends only a greeting to Claude on the demo workspace.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { claude } from "./app/models.mjs";

const base = process.env.CRM_TEST_URL || "http://localhost:3000";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(60000);
  const post = (method, data = {}) =>
    page.request.post(base + "/api/" + method, {
      headers: { "x-crm": "1" },
      data,
    });
  assert.equal((await (await post("config")).json()).demo, true);
  assert.ok(
    (await post("login", { name: "Anika Rao", password: "demo1234" })).ok(),
  );
  try {
    await page.goto(base);
    await page.getByRole("button", { name: "Toggle assistant" }).click();
    const picker = page.getByLabel("Assistant model");
    assert.equal(await picker.inputValue(), claude);
    await page.getByText(/Chats go to Anthropic/).waitFor();
    const requests = [];
    page.on("request", (req) => {
      if (req.url().endsWith("/api/parse"))
        requests.push(req.postDataJSON().model);
    });
    const response = page.waitForResponse((r) =>
      r.url().endsWith("/api/parse"),
    );
    await page.fill("textarea", "hi");
    await page.locator("textarea").press("Enter");
    const result = await response;
    if (result.status() === 402) {
      await page.getByText(/Anthropic API credits/).waitFor();
      await page.getByRole("button", { name: "Retry request" }).waitFor();
      assert.equal(await page.locator(".turn p, .dialog").count(), 0);
      console.log(
        "PASS billing notice and retry without a fabricated reply. Live Claude reply blocked by low credits.",
      );
      process.exitCode = 2;
    } else {
      assert.equal(result.status(), 200);
      const answer = await result.json();
      assert.equal(answer.intent, "Chat");
      assert.ok(answer.reply);
      await page.getByText(answer.reply, { exact: true }).waitFor();
      await page
        .locator(".provider-badge")
        .filter({ hasText: "Claude" })
        .waitFor();
      console.log("PASS live Claude reply");
    }
    assert.deepEqual(requests, [claude]);
    await picker.selectOption("");
    assert.equal(await page.locator(".provider-info").count(), 0);
  } finally {
    await post("logout");
  }
} finally {
  await browser.close();
}
