// UI checks for a seeded, disposable demo. No saves or model calls.
import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
const base = process.env.CRM_TEST_URL || "http://localhost:3000";
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const post = async (method, data = {}) =>
    (
      await page.request.post(base + "/api/" + method, {
        headers: { "x-crm": "1" },
        data,
      })
    ).json();
  assert.equal((await post("config")).demo, true);
  await post("login", { name: "Dev Malik", password: "demo1234" });
  const db = await post("data");
  await page.goto(base, { timeout: 90000 });
  page.setDefaultTimeout(10000);
  const nav = async (id) => {
    if (!(await page.locator("nav").isVisible()))
      await page.getByLabel("Navigation", { exact: true }).click();
    await page.locator("#nav-" + id).click();
  };
  const checkWidth = async () => {
    const widths = await page.evaluate(() =>
      [
        document.documentElement,
        document.querySelector("main"),
        document.querySelector("section header"),
      ].map((el) => el.scrollWidth - el.clientWidth),
    );
    assert.ok(
      widths.every((w) => w <= 1),
      JSON.stringify(widths),
    );
  };
  await page.locator(".stats").waitFor();
  assert.equal(await page.locator(".stats .stat").count(), 5);
  assert.equal(
    Number(await page.locator(".stat strong").first().innerText()),
    db.patients.length,
  );
  assert.equal(
    await page.locator(".event").count(),
    db.appointments.filter(
      (a) => a.day === db.today && a.status !== "Cancelled",
    ).length,
  );
  await page.getByLabel("Trend period").selectOption("14");
  assert.equal(await page.locator(".plot button").count(), 14);
  await page.getByLabel("Next month").click();
  assert.equal(
    await page.locator(".month-grid [aria-pressed=true]").innerText(),
    "1",
  );
  await page.getByLabel("Previous month").click();
  await page.getByLabel(db.today, { exact: true }).click();
  await page.getByLabel("Search workspace").fill("Cardiology");
  await page.locator(".lookup .header-popup button").first().click();
  assert.equal(await page.locator(".doctor-card").count(), 1);
  await page.getByLabel("Clear search").click();
  assert.equal(await page.locator(".doctor-card").count(), db.doctors.length);
  await page
    .getByLabel("Department", { exact: true })
    .selectOption("Cardiology");
  assert.equal(
    await page.locator(".doctor-card").count(),
    db.doctors.filter((d) => d.department === "Cardiology").length,
  );
  await page.getByRole("button", { name: "Add doctor" }).click();
  await page.locator(".staff-fields").waitFor();
  assert.equal(await page.inputValue("[name=role]"), "Doctor");
  assert.equal(await page.inputValue("[name=department]"), "Cardiology");
  await nav(1);
  await page.getByLabel("Next page").click();
  assert.ok(
    (await page.locator(".pagination span").innerText()).startsWith("11"),
  );
  await page.getByLabel("Rows per page").selectOption("50");
  assert.equal(
    await page.locator("tbody tr").count(),
    Math.min(50, db.patients.length),
  );
  await nav(2);
  await page.getByLabel("Status filter").selectOption("Scheduled");
  assert.equal(
    await page.locator("tbody tr").count(),
    Math.min(
      10,
      db.appointments.filter(
        (a) => a.day === db.today && a.status === "Scheduled",
      ).length,
    ),
  );
  for (const width of [1280, 900, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    for (const id of [0, 2, 3, 1, 7, 4, 5, 6]) {
      await nav(id);
      await checkWidth();
    }
  }
  assert.deepEqual(errors, []);
  await post("logout");
  console.log(
    "PASS live dashboard counts, calendar, global search, filters, pagination, doctor form and responsive layouts",
  );
} finally {
  await browser.close();
}
