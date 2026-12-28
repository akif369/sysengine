// Live browser test. Synthetic messages, no form submissions or record changes.
import { claude } from "../shared/models.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { guideTargets } from "../shared/workflow.mjs";

if (!process.argv.includes("--claude")) {
  process.argv.push("--live", "--cursor");
  await import("./agent-test.mjs");
  process.exit(0);
}

const browser = await chromium.launch({ channel: "chrome" });
const base = process.env.CRM_TEST_URL || "http://localhost:3000";
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "no-preference",
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(12000);
  const api = async (method, data = {}) =>
    (
      await page.request.post(base + "/api/" + method, {
        headers: { "x-crm": "1" },
        data,
      })
    ).json();
  assert.equal((await api("config")).demo, true);
  await api("login", { name: "Anika Rao", password: "demo1234" });
  await page.goto(base, { timeout: 60000 });
  await page.getByRole("button", { name: "Toggle assistant" }).click();
  await page.getByLabel("Assistant model").selectOption(claude);
  const send = async (text) => {
    const model = page.waitForResponse(
      (r) => r.url().endsWith("/api/parse") && r.ok(),
      { timeout: 45000 },
    );
    await page.fill("textarea", text);
    await page.locator("textarea").press("Enter");
    return (await model).json();
  };
  const idle = () => page.locator(".stop-agent").waitFor({ state: "hidden" });
  const next = () => page.locator(".cleo-tip .primary").click();
  const tip = page.locator(".cleo-tip");
  const hand = page.locator(".cleo-hand");
  const search = page.getByRole("textbox", { name: "Search Doctors" });
  const model = await send("open doctors tab and search for hello");
  assert.equal(model.query, "hello");
  await hand.waitFor();
  const start = await hand.boundingBox();
  await search.waitFor();
  await page.waitForFunction(
    () => document.querySelector(".tools .search input").value.length > 0,
  );
  assert.notEqual((await hand.boundingBox()).x, start.x);
  assert.ok((await search.inputValue()).length < 5);
  await page.screenshot({ path: "cache/cursor-search.png" });
  await idle();
  assert.equal(await search.inputValue(), "hello");
  await page.getByText("No matching records").waitFor();
  console.log("PASS live cursor navigation and incremental search");
  const demonstration = await send("show me your cursor");
  assert.equal(demonstration.intent, "Guide");
  await tip.waitFor();
  await page.keyboard.press("Escape");
  await tip.waitFor({ state: "hidden" });
  await idle();
  const guide = await send(
    "Use your cursor to point out at least three useful controls across different pages with tooltips.",
  );
  assert.equal(guide.intent, "Guide");
  assert.ok(guide.steps.length >= 3);
  async function step(index) {
    const { target, tip: text } = guide.steps[index];
    await tip.getByText(text, { exact: true }).waitFor();
    const highlight = await page.locator(".cleo-focus").boundingBox();
    const actual = await page
      .locator(guideTargets[target][1])
      .first()
      .boundingBox();
    assert.ok(
      Math.abs(highlight.x - actual.x + 4) < 2 &&
        Math.abs(highlight.y - actual.y + 4) < 2,
    );
    const box = await tip.boundingBox();
    const { width, height } = page.viewportSize();
    assert.ok(
      box.x >= 0 &&
        box.x + box.width <= width &&
        box.y >= 0 &&
        box.y + box.height <= height,
    );
  }
  await step(0);
  await next();
  await step(1);
  await page.screenshot({ path: "cache/cursor-guide.png", animations: "disabled" });
  await tip.getByRole("button", { name: "Back" }).click();
  await step(0);
  for (let i = 1; i < guide.steps.length; i++) {
    await next();
    await step(i);
  }
  await next();
  await idle();
  await hand.waitFor({ state: "hidden" });
  console.log(
    "PASS model-written tips on real controls, Back, Next, Finish and Escape",
  );
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  if (!(await page.locator("textarea").isVisible()))
    await page.getByRole("button", { name: "Toggle assistant" }).click();
  const mobile = await send(
    "Use your cursor to show me where I can search for a doctor",
  );
  assert.equal(mobile.intent, "Guide");
  await tip.waitFor();
  await page.screenshot({
    path: "cache/cursor-guide-mobile.png",
    animations: "disabled",
  });
  await tip.getByRole("button", { name: "Close walkthrough" }).click();
  await hand.waitFor({ state: "hidden" });
  assert.deepEqual(errors, []);
  console.log("PASS mobile tour and reduced motion");
  await api("logout");
} finally {
  await browser.close();
}
