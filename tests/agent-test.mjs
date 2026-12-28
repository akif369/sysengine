// Playwright fixture. Even the optional live model sees only these invented records.
// No real review, confirmation, staff change, or password request leaves this page.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import {
  agentModels,
  bolt,
  claudeCLI,
  lightning,
  superVL,
} from "../shared/models.mjs";
const base = process.env.CRM_TEST_URL || "http://localhost:3000";
const live = process.argv.includes("--live");
const visual = process.argv.includes("--visual");
let analyses = 0;
const conditional = process.argv.includes("--conditional");
const dayFirst = process.argv.includes("--day-first");
const labeled = process.argv.includes("--labeled");
const model = process.argv.includes("--super-vl")
  ? superVL
  : process.argv.includes("--bolt")
    ? bolt
    : process.argv.includes("--claude-cli")
      ? claudeCLI
      : lightning;
const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const tomorrow = new Date(Date.parse(today) + 86400000)
  .toISOString()
  .slice(0, 10);
const db = {
  user: { role: "Admin", name: "Dev Malik", id: 1 },
  demo: true,
  today,
  time: "08:00",
  ai: true,
  models: agentModels,
  model: lightning,
  patients: [
    {
      id: 20,
      name: "Akif",
      phone: "0000001234",
      dob: "1992-04-09",
      created: today,
      version: 1,
    },
  ],
  doctors: [
    { id: 3, name: "Anjali Shah", department: "Cardiology", active: true },
  ],
  staff: [{ id: 1, name: "Dev Malik", role: "Admin", active: true }],
  appointments: [],
  tasks: [],
  audit: [],
};
const dismiss = process.argv.includes("--dismiss");
if (dismiss) {
  for (const id of [21, 22])
    db.patients.push({
      ...db.patients[0],
      id,
      name: "Sam",
      phone: "00000000" + id,
    });
}
if (conditional) {
  db.patients[0].name = "Robert";
  db.doctors.push({
    id: 6,
    name: "Sarah Thomas",
    department: "Pediatrics",
    active: true,
  });
}
const settings = process.argv.includes("--settings");
if (settings) {
  db.hospital = { name: "City Hospital", address: "", phone: "", version: 1 };
  db.appointments.push({
    id: 8,
    patient: 20,
    doctor: 3,
    day: today,
    slot: "09:00",
    status: "Waiting",
    wait_minutes: 5,
    opd_token: 7,
    version: 1,
  });
}
let signedOut = false;
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  reducedMotion:
    process.argv.includes("--cursor") || process.argv.includes("--focus")
      ? "no-preference"
      : "reduce",
});
page.setDefaultTimeout(live ? 120000 : 10000);
let error,
  review,
  confirmed = 0;
const calls = [],
  script = [];
page.on("pageerror", (e) => {
  error = e;
  console.error(e);
});
try {
  if (live) {
    const post = async (method, data = {}) =>
      page.request.post(base + "/api/" + method, {
        headers: { "x-crm": "1" },
        data,
      });
    assert.equal((await (await post("config")).json()).demo, true);
    assert.ok(
      (await post("login", { name: "Dev Malik", password: "demo1234" })).ok(),
    );
  }
  await page.route("**/api/*", async (route) => {
    const path = route.request().url().split("/").at(-1);
    const b = route.request().postDataJSON();
    const send = (json) => route.fulfill({ json });
    try {
      if (path === "data" && signedOut)
        return route.fulfill({ status: 401, json: { error: "Sign in" } });
      if (path === "data") return send(db);
      if (path === "config") return send({ demo: true });
      if (path === "logout") {
        signedOut = true;
        return send({});
      }
      if (path === "discard") return send({});
      if (path === "vision" && visual) {
        analyses++;
        assert.match(b.image, /^\/9j\//);
        assert.deepEqual(Object.keys(b).sort(), ["image", "question"]);
        if (live) {
          const response = await route.fetch({ timeout: 45000 });
          console.log("Vision", response.status(), await response.json());
          return route.fulfill({ response });
        }
        if (analyses === 3)
          return send({
            summary: "The registration card is for Leena Rao.",
            request:
              "Register a new patient Leena Rao, phone 0000000038, DOB 1996-04-09.",
          });
        return send(
          analyses === 1
            ? { summary: "There is one patient.", request: "" }
            : {
                summary: "The doctor is Anjali Shah.",
                request: "Open Doctors and search for Anjali Shah.",
              },
        );
      }
      if (path === "review") {
        assert.equal(b.assisted, true);
        review = b;
        return send({
          key: "demo-review",
          data: b.data,
          approval:
            b.action === "Patient"
              ? {
                  title: "Register patient",
                  detail: "Check all fields.",
                }
              : settings
                ? { title: "Approve " + b.action, detail: "Check this." }
                : undefined,
        });
      }
      if (path === "confirm") {
        assert.equal(b.key, "demo-review");
        if (review.action === "Patient") {
          assert.equal(b.confirmed, true);
          assert.equal(b.phrase, undefined);
          db.patients.unshift({
            ...review.data,
            created: today,
            id: 21 + confirmed,
            version: 1,
          });
        }
        confirmed++;
        return send({
          id: review.action === "Patient" ? db.patients[0].id : 42,
        });
      }
      assert.equal(path, "agent");
      calls.push(b);
      assert.equal(b.model, model);
      assert.doesNotMatch(JSON.stringify(b), /demo-review|never-send-this/);
      if (live) {
        const response = await route.fetch({ timeout: 50000 });
        const action = await response.json();
        console.log(
          b.screen.page,
          response.status(),
          action,
          b.screen.controls.find((c) => c.id === action.target)?.label,
          b.steps.at(-1),
        );
        return route.fulfill({ response });
      }
      const action = script.shift();
      assert.ok(action, "Unexpected model request");
      const result = await action(b);
      if (result) return send(result);
      return route.abort();
    } catch (e) {
      error = e;
      console.error(e);
      await route.abort().catch(() => {});
    }
  });
  await page.goto(base, { timeout: 90000 });
  await page.getByRole("button", { name: "Toggle assistant" }).click();
  const picker = page.getByLabel("Assistant model");
  await picker.selectOption(model);
  assert.equal(await picker.inputValue(), model);
  const send = async (text) => {
    await page.fill("textarea", text);
    await page.locator("textarea").press("Enter");
  };
  const idle = async () => {
    await page.locator(".stop-agent").waitFor({ state: "hidden" });
    if (error) throw error;
    assert.equal(script.length, 0);
  };
  const step =
    (label, action = "click", value) =>
    (b) => {
      const c = b.screen.controls.find((c) => c.label === label);
      assert.ok(c, JSON.stringify(b.screen.controls));
      return {
        action,
        target: c.id,
        ...(value !== undefined ? { value } : {}),
      };
    };
  const done = () => ({ action: "done", message: "Finished." });
  const ask = (message) => () => ({ action: "ask", message });
  const submit = step("Review details");
  const patientReview = page.locator(".review-focus .approval");
  const confirm = async () => {
    await page
      .locator("#field-review")
      .filter({ hasText: "Confirm and save" })
      .click();
  };
  if (process.argv.includes("--spotlight")) {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const dialog = page.locator(".dialog");
    const composer = page.locator(".composer textarea");
    const textStyle = () =>
      composer.evaluate((el) => {
        const style = getComputedStyle(el);
        return { color: style.color, weight: Number(style.fontWeight) };
      });
    const normal = await textStyle();
    await composer.fill("confirm");
    assert.deepEqual(await textStyle(), normal);
    const backdrop = () =>
      page
        .locator(".review-focus")
        .evaluate((el) => getComputedStyle(el).backdropFilter);
    const focused = async () =>
      assert.ok(
        await composer.evaluate(
          (el) => el === document.activeElement && !el.dataset.blurred,
        ),
      );
    await composer.evaluate((el) =>
      el.addEventListener("blur", () => (el.dataset.blurred = "yes")),
    );
    const submitButton = page.locator("#field-review");
    const animation = (el) =>
      el.evaluate((node) => getComputedStyle(node).animationName);
    const shot = async (name) => {
      if (process.argv.includes("--snapshots"))
        await page.screenshot({ path: "cache/spotlight-" + name + ".png" });
    };
    script.push(
      step("Patients"),
      step("Add patient"),
      step("Full name", "type", "Ira Lin"),
      step("Phone number", "type", "0000000123"),
      step("Date of birth", "type", "1998-08-15"),
      submit,
      done,
    );
    await send("Register patient Ira Lin, phone 0000000123, DOB 15-08-1998");
    await composer.fill("unsent message");
    await composer.press("Shift+ArrowLeft");
    await patientReview.waitFor();
    await page.waitForTimeout(500);
    await focused();
    assert.equal(await composer.inputValue(), "unsent message");
    assert.deepEqual(
      await composer.evaluate((el) => [el.selectionStart, el.selectionEnd]),
      [13, 14],
    );
    assert.equal(await page.locator("#approval-phrase").count(), 0);
    assert.equal(await backdrop(), "none");
    assert.equal(await animation(dialog), "review-enter");
    assert.equal(await animation(submitButton), "none");
    await submitButton.evaluate((button) => button.click());
    await dialog.evaluate((form) => form.requestSubmit());
    assert.equal(
      await page.locator("nav[inert], main[inert], aside[inert]").count(),
      2,
    );
    assert.deepEqual(await page.locator(".review-focus").boundingBox(), {
      x: 0,
      y: 0,
      width: (await page.locator("aside").boundingBox()).x,
      height: 900,
    });
    await shot("initial");
    await page.waitForTimeout(8800);
    assert.equal(await dialog.getAttribute("data-reminder"), null);
    assert.equal(await backdrop(), "none");
    await page.locator(".dialog[data-reminder]").waitFor({ timeout: 2000 });
    await page.waitForTimeout(400);
    assert.match(await backdrop(), /grayscale\(1\)/);
    assert.equal(await animation(submitButton), "review-remind");
    await focused();
    assert.equal(confirmed, 0);
    await shot("idle");
    await composer.fill("confirm everything");
    assert.deepEqual(await textStyle(), normal);
    await composer.press("Enter");
    assert.equal(await composer.inputValue(), "confirm everything");
    await composer.fill("CONFIRM");
    const highlighted = await textStyle();
    assert.notEqual(highlighted.color, normal.color);
    assert.equal(highlighted.weight, 700);
    await focused();
    await shot("confirm");
    await composer.dispatchEvent("keydown", { key: "Enter" });
    assert.equal(await composer.inputValue(), "CONFIRM");
    await composer.press("Enter");
    await idle();
    await focused();
    assert.equal(await composer.inputValue(), "");
    assert.deepEqual(await textStyle(), normal);
    assert.ok(
      calls.every((call) => call.message.startsWith("Register patient")),
    );
    assert.equal(confirmed, 1);
    assert.equal(await page.locator(".review-focus,aside[inert]").count(), 0);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 390, height: 660 });
    script.push(
      step("Navigation"),
      step("Appointments"),
      step("New appointment"),
      step("Patient", "select", "20"),
      step("Doctor", "select", "3"),
      step("Date", "type", tomorrow),
      step("Time · IST", "select", "09:00"),
      submit,
      done,
    );
    await send("Book Akif with Anjali Shah tomorrow at 9 AM");
    await page.locator(".review-focus").waitFor();
    await focused();
    const overlay = await page.locator(".review-focus").boundingBox();
    assert.ok(overlay.y + overlay.height <= (await composer.boundingBox()).y);
    assert.equal(await animation(dialog), "none");
    assert.equal(await animation(submitButton), "none");
    await shot("mobile");
    await composer.fill("confirm");
    assert.deepEqual(await textStyle(), highlighted);
    await composer.press("Backspace");
    assert.deepEqual(await textStyle(), normal);
    await composer.press("m");
    assert.deepEqual(await textStyle(), highlighted);
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await focused();
    await idle();
    assert.equal(confirmed, 2);
    console.log(
      "PASS review spotlight, idle reminder, keyboard interaction and reduced motion",
    );
  } else if (process.argv.includes("--sequential")) {
    const people = [
      { name: "Ira Lin", phone: "0000000123", dob: "1998-08-15" },
      { name: "Asha Roy", phone: "0000000456", dob: "2001-04-23" },
      { name: "Jo Day", phone: "0000000789", dob: "1999-12-10" },
    ];
    const request =
      people
        .map(
          ({ name, phone, dob }) =>
            "Name: " +
            name +
            "\nPhone: " +
            phone +
            "\nDOB: " +
            dob.split("-").reverse().join("-"),
        )
        .join("\n\n\n") + " add this 3 patients";
    if (!live) {
      script.push(step("Patients"));
      for (const p of people)
        script.push(
          step("Add patient"),
          step("Full name", "type", p.name),
          step("Phone number", "type", p.phone),
          step("Date of birth", "type", p.dob),
          submit,
        );
      script.push(done);
    }
    if (process.argv.includes("--resume")) {
      await page.locator("#nav-1").click();
      await page
        .getByRole("button", { name: "Add patient", exact: true })
        .click();
      await page.fill("#field-name", people[0].name);
      if (!live) script.splice(0, 3);
    }
    await send(request);
    for (let i = 0; i < people.length; i++) {
      const approval = patientReview;
      await approval
        .or(page.locator(".turn .fallback, .turn .tool-note, .turn p"))
        .first()
        .waitFor();
      assert.ok(
        await approval.isVisible(),
        await page.locator(".turn").last().innerText(),
      );
      assert.equal(await page.locator("#approval-phrase").count(), 0);
      assert.deepEqual(review.data, people[i]);
      assert.equal(review.ack, false);
      assert.equal(confirmed, i);
      assert.equal(calls.at(-1).registered ?? 0, i);
      if (i < 2) await send("confirm");
      else {
        await page.locator("textarea").fill("next request");
        await confirm();
      }
      await approval.waitFor({ state: "hidden" });
      assert.ok(
        await page
          .locator("textarea")
          .evaluate((el) => document.activeElement === el),
      );
    }
    await idle();
    assert.equal(confirmed, 3);
    assert.equal(await page.locator("textarea").inputValue(), "next request");
    assert.equal(calls.at(-1).registered, 3);
    assert.equal(await page.locator(".dialog").count(), 0);
    console.log(
      "PASS three registrations through separate agent actions and human approvals",
    );
  } else if (dismiss) {
    const button = (name) => page.getByRole("button", { name, exact: true });
    const dialog = page.locator(".dialog");
    const field = page.locator("#field-patient");
    const last = page.locator(".turn").last();
    const openForm = async () => {
      await button("New appointment").click();
      await field.waitFor();
    };
    const closed = async (text) => {
      const before = calls.length;
      await send(text);
      await dialog.waitFor({ state: "hidden" });
      await idle();
      assert.equal(calls.length, before);
      assert.equal(await page.getByText("Waiting for your answer").count(), 0);
      assert.equal(await page.locator(".image-preview").count(), 0);
      assert.equal(await page.locator("textarea").inputValue(), "");
    };
    await page.locator("#nav-2").click();
    await openForm();
    await send("select patient akif");
    await last.locator("p").filter({ hasText: "Selected Patient" }).waitFor();
    await idle();
    assert.equal(await field.inputValue(), "20");
    assert.equal(await page.inputValue("#field-doctor"), "");
    assert.equal(await page.inputValue("#field-slot"), "");
    await page.selectOption("#field-doctor", "3");
    await page.selectOption("#field-slot", "09:00");
    for (const [query, reply] of [
      ["Sam", "More than one patient"],
      ["Missing", "No matching patient"],
      ["#20", "already selected"],
    ]) {
      await send("select patient " + query);
      await last.locator("p").filter({ hasText: reply }).waitFor();
      await idle();
      assert.equal(await field.inputValue(), "20");
      assert.equal(await page.inputValue("#field-slot"), "09:00");
    }
    console.log(
      "PASS ambiguous, missing and repeated selections preserve the slot",
    );
    assert.equal(calls.length, 0);
    await send("open doctors");
    await last.getByText(/kept your draft/).waitFor();
    assert.equal(await field.inputValue(), "20");
    if (!live) {
      script.push(
        () => ({ action: "patients", query: "Akif" }),
        ask("Which doctor would you like?"),
      );
      await send("continue the booking");
      await last.getByText("Waiting for your answer").waitFor();
      await idle();
    }
    await closed("close");
    for (const text of [
      "close and do nothing",
      "close menu",
      "close the menu",
    ]) {
      await openForm();
      if (text === "close the menu") {
        await button("Screenshot").click();
        await button("Preview image").waitFor();
      }
      await closed(text);
    }
    console.log(
      "PASS patient selection, draft protection and local close with screenshot",
    );
    if (!live) {
      // A late model click must not reopen the dialog.
      let release;
      const delayed = new Promise((resolve) => (release = resolve));
      script.push(async (b) => {
        await delayed;
        return step("New appointment")(b);
      });
      await send("start another appointment");
      await page.locator(".stop-agent").waitFor();
      for (let i = 0; script.length && i < 200; i++)
        await page.waitForTimeout(25);
      await closed("close and do nothing");
      release();
      await page.waitForTimeout(300);
      assert.equal(await dialog.count(), 0);
      await openForm();
      script.push(ask("Which doctor would you like?"));
      await send("help me book");
      await last.getByText("Waiting for your answer").waitFor();
      await button("Cancel").click();
      script.push((b) => {
        assert.deepEqual(b.history, []);
        assert.deepEqual(b.taskMessages, ["check the page"]);
        return ask("Which doctor?")();
      });
      await send("check the page");
      await last.getByText("Waiting for your answer").waitFor();
      script.push(step("Doctors"));
    } else {
      await openForm();
    }
    await send("open doctors");
    await page.getByLabel("Search Doctors").waitFor();
    await idle();
    assert.deepEqual(calls.at(-1).taskMessages, ["open doctors"]);
    assert.deepEqual(calls.at(-1).history, []);
    assert.deepEqual(calls.at(-1).patientSearches, []);
    assert.deepEqual(calls.at(-1).steps, []);
    assert.equal(confirmed, 0);
    assert.equal(review, undefined);
    console.log("PASS fresh navigation after dismissal, no review or save");
  } else if (settings) {
    const theme = () =>
      page.evaluate(() => document.documentElement.dataset.theme);
    const find = (b, label) => b.screen.controls.find((c) => c.label === label);
    const start = async (text) => {
      await send(text);
      await page.getByText(text, { exact: true }).waitFor();
    };
    const approve = (action) =>
      page.getByRole("button", { name: "Approve " + action }).click();
    await page.evaluate(() => {
      window.printed = 0;
      window.print = () => window.printed++;
    });

    assert.equal(await theme(), "light");
    script.push(step("Switch to dark mode"), (b) => {
      assert.equal(find(b, "Switch to light mode").kind, "button");
      return done();
    });
    await start("confirm and click change to dark mode");
    await idle();
    assert.equal(await theme(), "dark");
    console.log("PASS theme from the header");

    script.push(
      step("Settings"),
      (b) => {
        assert.equal(find(b, "Dark").value, "true");
        assert.equal(find(b, "Compact table rows").value, "false");
        return step("Light")(b);
      },
      step("Compact table rows"),
      (b) => {
        assert.equal(find(b, "Light").value, "true");
        assert.equal(find(b, "Compact table rows").value, "true");
        return step("Long wait alert", "select", "45")(b);
      },
      step("Visit time · IST", "select", "24"),
      done,
    );
    await start("open settings and set up my preferences");
    await approve("ViewAudit");
    await idle();
    assert.equal(await theme(), "light");
    const saved = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("sysengine.preferences.1")),
    );
    assert.equal(saved.compact, true);
    assert.equal(saved.waitAlert, 45);
    assert.equal(saved.clock24, true);
    console.log("PASS theme choice, switches and dropdowns in Settings");

    const approvals = confirmed;
    script.push(
      step("Edit hospital"),
      step("Hospital name", "type", "Lake Hospital"),
      step("Phone (optional)", "type", "+91 44 0000 0000"),
      step("Review changes"),
      (b) => {
        assert.match(b.steps.at(-1), /^Confirmed by user/);
        return done();
      },
    );
    await start("rename the hospital to Lake Hospital");
    await page.getByRole("button", { name: "Approve Hospital" }).waitFor();
    assert.deepEqual(review.data, {
      name: "Lake Hospital",
      address: "",
      phone: "+91 44 0000 0000",
      version: 1,
    });
    assert.equal(confirmed, approvals, "only a person can approve the change");
    await approve("Hospital");
    await idle();
    assert.equal(confirmed, approvals + 1);
    console.log("PASS hospital profile stops for human approval");

    script.push(
      step("Visit queue"),
      step("Token display"),
      (b) => {
        assert.match(b.screen.text, /007/);
        assert.ok(!find(b, "Settings"), "the board covers the workspace");
        return step("Close token display")(b);
      },
      step("Print slip for appointment #8"),
      step("Slip language", "select", "hi"),
      step("Print / Save PDF"),
      async (b) => {
        const hand = page.locator(".opd-preview .cleo-hand");
        assert.ok(await hand.isVisible());
        await page.emulateMedia({ media: "print" });
        assert.ok(!(await hand.isVisible()), "the cursor never prints");
        await page.emulateMedia({ media: "screen" });
        return step("Close preview")(b);
      },
      done,
    );
    await start("show the token display, then print the slip");
    await idle();
    assert.equal(await page.evaluate(() => window.printed), 1);
    assert.equal(await page.locator("dialog[open]").count(), 0);
    console.log("PASS token display and slip printing");

    // Signing out reloads the page, which can beat the next model request.
    script.push(step("Settings"), step("Sign out"), done);
    await start("sign me out");
    await approve("ViewAudit");
    await page.getByRole("heading", { name: "Staff sign in" }).waitFor();
    assert.ok(signedOut);
    console.log("PASS sign out on request");
  } else if (process.argv.includes("--focus")) {
    const composer = page.getByRole("textbox", { name: "Ask assistant" });
    const search = page.getByLabel("Search Doctors");
    const focused = async (field) =>
      assert.ok(
        await field.evaluate((el) => document.activeElement === el),
        "Lost focus on " + (await field.getAttribute("aria-label")),
      );
    await composer.evaluate((el) => {
      el.addEventListener("blur", () => (el.dataset.blurred = "yes"));
    });
    if (!live) script.push(step("Doctors"));
    await send("open doctors tab");
    await search.waitFor();
    await idle();
    await focused(composer);
    assert.equal(await composer.getAttribute("data-blurred"), null);
    assert.equal(calls.length, 1);
    assert.match(
      await page.locator(".turn").last().innerText(),
      /Opened Doctors/,
    );
    console.log("PASS opening Doctors keeps the chat caret");

    await composer.fill("Open Doctors and search for Anjali Shah");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await page.locator(".stop-agent").waitFor();
    await focused(composer);
    await page.keyboard.type("next message");
    await composer.hover();
    await page.mouse.wheel(0, 160);
    await composer.click();
    await page.keyboard.press("End");
    await page.keyboard.press("Shift+ArrowLeft");
    await idle();
    await focused(composer);
    assert.equal(await composer.inputValue(), "next message");
    assert.deepEqual(
      await composer.evaluate((el) => [el.selectionStart, el.selectionEnd]),
      [11, 12],
    );
    assert.equal(await search.inputValue(), "Anjali Shah");
    console.log(
      "PASS Send, selection, mouse and keyboard during directory search",
    );
    if (!live) {
      // The agent follows its own Tab order, even if the user types in the composer.
      const virtualTarget = (b) =>
        b.screen.controls.filter((c) => c.focused).map((c) => c.label);
      script.push(
        (b) => {
          assert.deepEqual(virtualTarget(b), []);
          return step("Search Doctors", "type", "separate agent keystrokes")(b);
        },
        (b) => {
          assert.deepEqual(virtualTarget(b), ["Search Doctors"]);
          const { target } = step("Search Doctors")(b);
          return { action: "press", key: "Tab", target };
        },
        (b) => {
          assert.deepEqual(virtualTarget(b), ["Clear search"]);
          return done();
        },
      );
      await send("exercise virtual keyboard");
      await page.waitForFunction(() =>
        document.querySelector(".tools input").value.startsWith("sep"),
      );
      await focused(composer);
      await page.keyboard.type("private unsent draft");
      await page.keyboard.press("ArrowLeft");
      await page.mouse.move(20, 20);
      await page.mouse.wheel(0, 100);
      await idle();
      await focused(composer);
      assert.equal(await composer.inputValue(), "private unsent draft");
      assert.equal(await composer.evaluate((el) => el.selectionStart), 19);
      assert.equal(await search.inputValue(), "separate agent keystrokes");
      assert.doesNotMatch(JSON.stringify(calls), /private unsent draft/);
      console.log(
        "PASS independent virtual typing and Tab without leaking the unsent draft",
      );

      script.push(step("Department", "select", "Cardiology"), (b) => {
        assert.deepEqual(virtualTarget(b), ["Department"]);
        return done();
      });
      await send("select department");
      await page.locator(".cleo-hand").waitFor();
      await search.click();
      await search.fill("my search");
      await idle();
      await focused(search);
      assert.equal(await search.inputValue(), "my search");
      assert.equal(
        await page.getByLabel("Department", { exact: true }).inputValue(),
        "Cardiology",
      );

      script.push(step("Search Doctors", "type", "a long independent search"));
      await send("test takeover");
      await page.waitForFunction(() =>
        document.querySelector(".tools input").value.startsWith("a long"),
      );
      assert.notEqual(await search.inputValue(), "a long independent search");
      await search.click();
      await search.fill("user wins");
      await idle();
      assert.equal(await search.inputValue(), "user wins");
      await focused(search);
      console.log(
        "PASS manual edits to a different field continue, edits to the same field win",
      );
    }
  } else if (visual) {
    page.setDefaultTimeout(live ? 30000 : 10000);
    const button = (name) => page.getByRole("button", { name, exact: true });
    const tip = page.locator(".cleo-tip");
    const chapter = page.getByLabel("Tour chapter");
    const shot = async (name) => {
      if (process.argv.includes("--snapshots"))
        await page.screenshot({ path: "cache/" + name + ".png" });
    };
    await shot("visual-start");
    await button("Walk me through SysEngine").click();
    await tip.waitFor();
    await shot("visual-tour");
    const count = Number(await tip.locator("progress").getAttribute("max"));
    assert.ok(count >= 20);
    for (let i = 1; i <= count; i++) {
      await tip.locator('progress[value="' + i + '"]').waitFor();
      assert.ok(await chapter.inputValue());
      if (i === 2) {
        await button("Back").click();
        await tip.locator('progress[value="1"]').waitFor();
        await button("Next").click();
        await tip.locator('progress[value="2"]').waitFor();
      }
      await tip.locator(".primary").click();
    }
    await page.getByText("Walkthrough finished").waitFor();
    assert.equal(calls.length, 0);
    console.log("PASS full guided tour", count, "steps");
    await send("Walk me through booking an appointment");
    await chapter.waitFor();
    assert.equal(await chapter.inputValue(), "Appointments");
    await page.keyboard.press("Escape");
    await tip.waitFor({ state: "hidden" });
    await page.locator("#nav-0").click();
    await button("New chat").click();
    await button("Screenshot").click();
    await button("Preview image").waitFor();
    await button("Preview image").click();
    await shot("visual-preview");
    await button("Close preview").click();
    assert.equal(analyses, 0);
    await send(
      "How many patients does the Patients tile show? Answer with the digit.",
    );
    await page.getByText("Image analyzed", { exact: true }).waitFor();
    assert.match(await page.locator(".turn p").last().innerText(), /1|one/i);
    assert.equal(calls.length, 0);
    const card = await page.locator(".roster").first().screenshot();
    await page.locator('input[type="file"]').setInputFiles({
      name: "doctor.png",
      mimeType: "image/png",
      buffer: card,
    });
    await button("Preview image").waitFor();
    await send(
      "Open Doctors and search for the doctor's full name shown in this image. Omit the Dr. prefix.",
    );
    const suggested = page.getByLabel("Suggested action");
    await suggested.waitFor();
    assert.match(await suggested.inputValue(), /Anjali Shah/i);
    assert.equal(calls.length, 0);
    await shot("visual-action");
    await button("Run in workspace").click();
    await page.getByLabel("Search Doctors").waitFor();
    await idle();
    assert.match(
      await page.getByLabel("Search Doctors").inputValue(),
      /Anjali Shah/i,
    );
    assert.equal(confirmed, 0);
    assert.equal(await page.locator(".dialog").count(), 0);
    assert.equal(calls.length, 0);
    console.log("PASS screenshot, image analysis and reviewed action");
    const input = page.getByLabel("Ask assistant");
    await input.evaluate(async (el) => {
      const canvas = document.createElement("canvas");
      canvas.width = 750;
      canvas.height = 270;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, 750, 270);
      ctx.fillStyle = "#173166";
      ctx.font = "32px Arial";
      [
        "Patient registration",
        "Full name    Leena Rao",
        "Phone    0000000038",
        "Date of birth    1996-04-09",
      ].forEach((text, i) => ctx.fillText(text, 24, 48 + i * 60));
      const file = new File(
        [await new Promise((resolve) => canvas.toBlob(resolve))],
        "card.png",
        { type: "image/png" },
      );
      const clipboardData = new DataTransfer();
      clipboardData.items.add(file);
      el.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await button("Preview image").waitFor();
    await send(
      "Register a new patient with the full name, exact phone number and birth date on this card.",
    );
    await suggested.waitFor();
    const draft = await suggested.inputValue();
    assert.match(draft, /Leena Rao/i);
    assert.match(draft, /0000000038/);
    assert.equal(review, undefined);
    if (!live)
      script.push(
        step("Patients"),
        step("Add patient"),
        step("Full name", "type", "Leena Rao"),
        step("Phone number", "type", "0000000038"),
        step("Date of birth", "type", "1996-04-09"),
        submit,
      );
    await button("Run in workspace").click();
    await patientReview.waitFor();
    assert.equal(review.action, "Patient");
    assert.equal(review.data.name.toLowerCase(), "leena rao");
    assert.equal(review.data.phone, "0000000038");
    assert.equal(review.data.dob, "1996-04-09");
    assert.equal(confirmed, 0);
    assert.equal(await page.locator("#approval-phrase").count(), 0);
    await page.locator(".stop-agent").click();
    console.log(
      "PASS paste, registration from an image and human-only confirmation",
    );
    db.user.role = "Doctor";
    db.user.doctor_id = 3;
    await page.setViewportSize({ width: 375, height: 760 });
    await page.reload();
    await button("Toggle assistant").click();
    await picker.selectOption("");
    await send("Walk me through SysEngine");
    await chapter.waitFor();
    assert.doesNotMatch(await chapter.innerText(), /Staff|Follow-ups/);
    await chapter.selectOption("Appointments");
    await page
      .locator(".workspace-header h1")
      .getByText("Appointments")
      .or(page.getByRole("heading", { name: "Appointments", exact: true }))
      .first()
      .waitFor();
    await chapter.waitFor();
    await shot("visual-mobile");
    await button("Close walkthrough").click();
    await tip.waitFor({ state: "hidden" });
    console.log("PASS local mobile tour and doctor permissions");
  } else if (live && conditional) {
    if (!process.argv.includes("--dashboard"))
      await page.locator("#nav-1").click();
    const started = performance.now();
    const patientName = dayFirst ? "Ronaldo Cristpher" : "Maxwell Robert";
    const phone = dayFirst ? "000000038" : "0000000038";
    const dob = dayFirst ? "2004-01-07" : "1996-04-09";
    await send(
      dayFirst
        ? "book appointmen for ronaldo cristpher if no record create new patient and book appointment for dr sarah thomas"
        : "book appointment for maxwell robert if no record create new paitnent and book for dr sarah thomas",
    );
    const turn = page.locator(".turn").last();
    const waitForQuestion = async (pattern) => {
      await turn
        .locator("p,.fallback")
        .or(page.locator("#field-review:has-text('Confirm and save')"))
        .first()
        .waitFor();
      assert.equal(
        await turn.locator("p,.fallback").count(),
        1,
        "Unexpected review before collecting all fields",
      );
      const reply = await turn.locator("p,.fallback").first().innerText();
      assert.doesNotMatch(
        reply,
        /kept trying|limit and stopped|Retry request/i,
      );
      assert.match(reply, pattern);
    };
    await waitForQuestion(/phone|birth|DOB|mobile|contact/i);
    assert.ok(
      (await turn
        .locator(".agent-actions li")
        .filter({ hasText: /Searched patients/i })
        .count()) === 1,
    );
    if (dayFirst && process.argv.includes("--split")) {
      await send(phone);
      await waitForQuestion(/birth|DOB/i);
      assert.doesNotMatch(
        await turn.locator("p").first().innerText(),
        /phone|mobile/i,
      );
      await send("07-01-2004");
    } else
      await send(
        dayFirst
          ? labeled
            ? "phone number is " + phone + ", DOB is 07-01-2004"
            : phone + ", 07-01-2004"
          : "Phone 0000000038, DOB 1996-04-09",
      );
    await patientReview.or(turn.locator("p,.fallback")).first().waitFor();
    assert.equal(review?.action, "Patient", await turn.innerText());
    assert.equal(review.data.name.toLowerCase(), patientName.toLowerCase());
    assert.equal(review.data.phone, phone);
    assert.equal(review.data.dob, dob);
    assert.equal(confirmed, 0);
    await confirm();
    await patientReview.waitFor({ state: "hidden" });
    await waitForQuestion(/time|when|date|day/i);
    await send("Tomorrow at 2 PM");
    await page
      .locator("#field-review:has-text('Confirm and save')")
      .or(turn.locator("p,.fallback"))
      .first()
      .waitFor();
    assert.equal(review?.action, "Appointment", await turn.innerText());
    assert.equal(+review.data.patient, 21);
    assert.equal(+review.data.doctor, 6);
    assert.equal(review.data.day, tomorrow);
    assert.equal(review.data.slot, "14:00");
    assert.equal(confirmed, 1);
    console.log(
      "PASS conditional registration and booking",
      model,
      calls.length,
      "agent requests",
      ((performance.now() - started) / 1000).toFixed(1),
      "seconds",
    );
  } else if (live && process.argv.includes("--cursor")) {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await send("Open Doctors and search for hello.");
    await page.locator(".cleo-hand").waitFor();
    await idle();
    assert.equal(await page.getByLabel("Search Doctors").inputValue(), "hello");
    console.log("PASS live navigation and search", model);
  } else if (live && process.argv.includes("--journey")) {
    await send(
      "create new patient akif anvar and book appointment for him for doctor anjali for tommarow 10 pm",
    );
    for (let turn = 0; turn < 8; turn++) {
      await page
        .locator(
          ".dialog #field-review:enabled:has-text('Confirm and save'),.turn .fallback",
        )
        .or(page.locator(".turn").last().locator("p"))
        .first()
        .waitFor();
      if (await patientReview.count()) {
        assert.match(review.data.name, /akif anvar/i);
        assert.equal(review.data.phone, "0000000038");
        assert.equal(review.data.dob, "1996-04-09");
        await confirm();
        await patientReview.waitFor({ state: "hidden" });
      } else if (
        await page.locator("#field-review:has-text('Confirm and save')").count()
      ) {
        assert.equal(+review.data.patient, 21);
        assert.equal(+review.data.doctor, 3);
        assert.equal(review.data.day, tomorrow);
        assert.equal(review.data.slot, "16:30");
        assert.equal(confirmed, 1);
        break;
      } else {
        const answer = await page.locator(".turn").last().innerText();
        assert.equal(await page.locator(".fallback").count(), 0, answer);
        assert.doesNotMatch(answer, /kept trying|limit and stopped/);
        await send(
          /4:30|16:30|unavailable|outside|10 pm/i.test(
            answer.split("Cleo").at(-1),
          )
            ? "Yes, use 4:30 PM tomorrow instead. He is a different patient, phone 0000000038, DOB 1996-04-09."
            : "He is a different new patient. His phone is 0000000038 and date of birth is 1996-04-09. Continue the original request.",
        );
        await page.locator(".stop-agent").waitFor();
      }
    }
    assert.equal(review.action, "Appointment");
    assert.equal(review.data.slot, "16:30");
    console.log("PASS live journey", model);
  } else if (live) {
    await send(
      "Register a new patient named Leena Rao, phone 0000000038, date of birth 1996-04-09. Fill the form and click Review details.",
    );
    await page
      .locator(".review-focus .approval, .turn .fallback, .turn p")
      .first()
      .waitFor();
    assert.equal(
      await patientReview.count(),
      1,
      await page.locator(".turn").last().innerText(),
    );
    assert.equal(review.data.name, "Leena Rao");
    assert.equal(review.data.phone, "0000000038");
    assert.equal(review.data.dob, "1996-04-09");
    assert.equal(confirmed, 0);
    await page.locator(".stop-agent").click();
    console.log("PASS live", model);
  } else {
    const greet = async (message) => {
      const before = calls.length;
      await send(message);
      const turn = page.locator(".turn").last();
      await turn.getByText(message, { exact: true }).waitFor();
      await idle();
      assert.equal(calls.length, before);
      assert.match(await turn.locator("p").innerText(), /Hi|Hello/);
      assert.equal(await turn.locator(".agent-actions").count(), 0);
    };
    await greet("hi");
    assert.equal(await page.locator("h1").innerText(), "Dashboard");
    assert.equal(await page.locator(".dialog, .cleo-hand").count(), 0);
    console.log("PASS greeting stays in chat without screen access");
    script.push(
      () => ({ action: "patients", query: "Akif Anvar" }),
      step("Patients"),
      (b) => {
        assert.deepEqual(b.patientSearches, [
          { query: "Akif Anvar", total: 0, matches: [] },
        ]);
        assert.match(b.screen.text, /0000001234/);
        assert.match(b.screen.text, /1992/);
        return step("Add patient")(b);
      },
      step("Full name", "type", "Akif Anvar"),
      (b) => {
        assert.match(b.screen.text, /Possible matches/);
        return ask(
          "Is this a different patient? What are the phone and DOB?",
        )();
      },
    );
    await send(
      "create new patient akif anvar and book appointment for him for doctor anjali for tommarow 10 pm",
    );
    await page.getByText(/Is this a different patient/).waitFor();
    await idle();
    await greet("Hello, Cleo! 👋");
    assert.equal(await page.inputValue("#field-name"), "Akif Anvar");
    script.push(
      (b) => {
        assert.match(b.history[0].question, /tommarow/);
        assert.equal(b.patientSearches[0].total, 0);
        return step("Phone number", "type", "0000000038")(b);
      },
      step("Date of birth", "type", "1996-04-09"),
      submit,
      (b) => {
        assert.match(b.steps.join(" "), /Confirmed by user/);
        assert.equal(b.patientSearches[0].total, 1);
        assert.equal(b.patientSearches[0].matches[0].id, 21);
        return step("Appointments")(b);
      },
      step("New appointment"),
      step("Patient", "select", "21"),
      step("Doctor", "select", "3"),
      step("Date", "type", tomorrow),
      (b) => {
        const c = b.screen.controls.find((c) => c.label === "Time · IST");
        assert.match(c.choices, /16:30/);
        assert.doesNotMatch(c.choices, /22:00/);
        return ask("10 PM is unavailable. Would 4:30 PM work?")();
      },
    );
    await send("Different patient. 0000000038, 1996-04-09.");
    await patientReview.waitFor();
    await page.waitForTimeout(260);
    assert.equal(confirmed, 0);
    assert.equal(await page.locator("#approval-phrase").count(), 0);
    await confirm();
    await page.getByText(/10 PM is unavailable/).waitFor();
    await idle();
    script.push(step("Time · IST", "select", "16:30"), submit, done);
    await send("Yes, 4:30 PM");
    await page.getByText("Confirm and save", { exact: true }).first().waitFor();
    assert.equal(confirmed, 1);
    assert.equal(review.data.day, tomorrow);
    assert.equal(review.data.slot, "16:30");
    assert.equal(+review.data.patient, 21);
    assert.equal(+review.data.doctor, 3);
    await confirm();
    await idle();
    assert.equal(confirmed, 2);
    console.log(
      "PASS registration, duplicate, questions, linked booking and human reviews",
    );
    script.push(
      (b) => {
        assert.deepEqual(b.patientSearches, []);
        return step("Staff")(b);
      },
      step("Add staff"),
      step("Initial password", "type", "never-send-this"),
      step("Type CONFIRM to create this account", "type", "CONFIRM"),
      step("Create account"),
      done,
    );
    await send("test protected controls");
    await page.getByText("test protected controls").waitFor();
    await idle();
    assert.equal(await page.inputValue('[name="password"]'), "");
    assert.equal(await page.inputValue('[name="phrase"]'), "");
    await page.fill('[name="password"]', "never-send-this");
    script.push(done);
    await send("check redaction");
    await page.getByText("check redaction").waitFor();
    await idle();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    script.push(...Array(3).fill(step("Patients")));
    await send("repeat");
    await page.getByText(/kept trying/).waitFor();
    await idle();
    console.log("PASS protected fields and repetition limit");
    await page.setViewportSize({ width: 390, height: 844 });
    await greet("Hey there!");
    script.push(
      step("Navigation"),
      step("Doctors"),
      step("Search Doctors", "type", "test"),
      done,
    );
    await send("Hi, open Doctors and search for test");
    await page.getByText("Hi, open Doctors and search for test").waitFor();
    await idle();
    assert.ok(
      await page
        .locator(".composer textarea")
        .evaluate((el) => document.activeElement === el),
    );
    assert.equal(
      await page.inputValue('[aria-label="Search Doctors"]'),
      "test",
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    let release;
    script.push(async (b) => {
      await new Promise((r) => (release = r));
      return step("Patients")(b);
    });
    await send("stop this");
    await page.locator(".stop-agent").waitFor();
    for (let i = 0; !release && i < 200; i++) await page.waitForTimeout(25);
    assert.ok(release);
    await page.keyboard.press("Escape");
    release();
    await idle();
    assert.equal(await page.locator("h1").innerText(), "Doctors");
    console.log("PASS mobile navigation, keyboard and abort");
    const search = page.getByLabel("Search Doctors");
    script.push(
      async (b) => {
        await search.evaluate((el) =>
          el.setAttribute("aria-label", "Changed target"),
        );
        return step("Search Doctors", "type", "wrong target")(b);
      },
      (b) => {
        assert.match(b.steps.at(-1), /control changed/);
        return done();
      },
    );
    await send("stale");
    await page.getByText("stale", { exact: true }).waitFor();
    await idle();
    const changed = page.getByLabel("Changed target");
    assert.equal(await changed.inputValue(), "test");
    await changed.evaluate((el) =>
      el.setAttribute("aria-label", "Search Doctors"),
    );
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.reload();
    await page.locator("#nav-3").click();
    await page.getByRole("button", { name: "Toggle assistant" }).click();
    assert.equal(await picker.inputValue(), lightning);
    await picker.selectOption(model);
    script.push(step("Search Doctors", "type", "interrupt this long search"));
    await send("test incremental typing");
    await page.waitForFunction(() =>
      document.querySelector(".tools input")?.value.startsWith("int"),
    );
    await page.locator(".stop-agent").click();
    const partial = await search.inputValue();
    await page.waitForTimeout(300);
    assert.equal(await search.inputValue(), partial);
    assert.notEqual(partial, "interrupt this long search");
    await idle();
    await send("password: never-send-this");
    await page.getByText("[Private message withheld]").waitFor();
    await page.getByRole("button", { name: "New chat" }).click();
    script.push((b) => {
      assert.deepEqual(b.history, []);
      return null;
    });
    await send("simulate outage");
    await page.getByText("Retry request").waitFor();
    await idle();
    console.log(
      "PASS stale controls, interrupted typing, secret protection, new chat and outage",
    );
  }
  if (error) throw error;
} catch (e) {
  console.log(
    await page
      .locator(".turn")
      .last()
      .textContent({ timeout: 800 })
      .catch(() => ""),
  );
  throw error || e;
} finally {
  await browser.close();
}
