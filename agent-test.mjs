// Playwright fixture. Even the optional live model sees only these invented records.
// No real review, confirmation, staff change, or password request leaves this page.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { lightning, bolt, superVL, nvidiaModels } from "./app/models.mjs";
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
  models: nvidiaModels,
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
if (conditional) {
  db.patients[0].name = "Robert";
  db.doctors.push({
    id: 6,
    name: "Sarah Thomas",
    department: "Pediatrics",
    active: true,
  });
}
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  reducedMotion: process.argv.includes("--cursor") ? "no-preference" : "reduce",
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
      if (path === "data") return send(db);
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
                  word: "CONFIRM",
                  detail: "Check all fields.",
                }
              : undefined,
        });
      }
      if (path === "confirm") {
        assert.equal(b.key, "demo-review");
        if (review.action === "Patient") {
          assert.equal(b.phrase, "CONFIRM");
          db.patients.unshift({
            ...review.data,
            created: today,
            id: 21,
            version: 1,
          });
        }
        confirmed++;
        return send({ id: review.action === "Patient" ? 21 : 42 });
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
  const confirm = async () => {
    await page
      .locator("#field-review")
      .filter({ hasText: "Confirm and save" })
      .click();
  };
  if (visual) {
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
    await page.locator("#approval-phrase").waitFor();
    assert.equal(review.action, "Patient");
    assert.equal(review.data.name.toLowerCase(), "leena rao");
    assert.equal(review.data.phone, "0000000038");
    assert.equal(review.data.dob, "1996-04-09");
    assert.equal(confirmed, 0);
    assert.equal(await page.locator("#approval-phrase").inputValue(), "");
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
        .or(
          page.locator(
            "#approval-phrase,#field-review:has-text('Confirm and save')",
          ),
        )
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
    await page
      .locator("#approval-phrase")
      .or(turn.locator("p,.fallback"))
      .first()
      .waitFor();
    assert.equal(review?.action, "Patient", await turn.innerText());
    assert.equal(review.data.name.toLowerCase(), patientName.toLowerCase());
    assert.equal(review.data.phone, phone);
    assert.equal(review.data.dob, dob);
    assert.equal(confirmed, 0);
    await page.fill("#approval-phrase", "CONFIRM");
    await confirm();
    await page.locator("#approval-phrase").waitFor({ state: "hidden" });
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
    console.log("PASS live NVIDIA navigation and search");
  } else if (live && process.argv.includes("--journey")) {
    await send(
      "create new patient akif anvar and book appointment for him for doctor anjali for tommarow 10 pm",
    );
    for (let turn = 0; turn < 8; turn++) {
      await page
        .locator(
          ".dialog #field-review:enabled:has-text('Confirm and save'),#approval-phrase,.turn .fallback",
        )
        .or(page.locator(".turn").last().locator("p"))
        .first()
        .waitFor();
      if (await page.locator("#approval-phrase").count()) {
        assert.match(review.data.name, /akif anvar/i);
        assert.equal(review.data.phone, "0000000038");
        assert.equal(review.data.dob, "1996-04-09");
        await page.fill("#approval-phrase", "CONFIRM");
        await confirm();
        await page.locator("#approval-phrase").waitFor({ state: "hidden" });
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
    console.log("PASS live NVIDIA journey");
  } else if (live) {
    await send(
      "Register a new patient named Leena Rao, phone 0000000038, date of birth 1996-04-09. Fill the form and click Review details.",
    );
    await page
      .locator("#approval-phrase, .turn .fallback, .turn p")
      .first()
      .waitFor();
    assert.equal(
      await page.locator("#approval-phrase").count(),
      1,
      await page.locator(".turn").last().innerText(),
    );
    assert.equal(review.data.name, "Leena Rao");
    assert.equal(review.data.phone, "0000000038");
    assert.equal(review.data.dob, "1996-04-09");
    assert.equal(confirmed, 0);
    await page.locator(".stop-agent").click();
    console.log("PASS live NVIDIA", model);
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
    await page.locator("#approval-phrase").waitFor();
    await page.waitForTimeout(260);
    assert.equal(confirmed, 0);
    assert.equal(await page.inputValue("#approval-phrase"), "");
    await page.fill("#approval-phrase", "CONFIRM");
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
