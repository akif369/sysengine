import assert from "node:assert/strict";
const url = "http://127.0.0.1:" + process.env.PRIVATE_PORT + "/api/";
let cookie = "";
const post = async (method, body = {}) => {
  const r = await fetch(url + method, {
    method: "POST",
    headers: { "x-crm": "1", "Content-Type": "application/json", cookie },
    body: JSON.stringify(body),
  });
  if (method === "login" && r.ok) {
    const header = r.headers.get("set-cookie");
    assert.match(header, /; Secure/i);
    cookie = header.split(";")[0];
  }
  return r;
};
assert.equal((await (await post("config")).json()).demo, false);
assert.equal((await post("demo")).status, 401);
assert.equal(
  (await post("login", { name: "Anika Rao", password: "demo1234" })).status,
  401,
);
assert.equal(
  (
    await post("login", {
      name: "Administrator",
      password: process.env.CRM_ADMIN_PASSWORD,
    })
  ).status,
  200,
);
const data = await (await post("data")).json();
assert.equal(data.staff.length, 1);
assert.equal(data.patients.length, 0);
assert.equal(data.user.role, "Admin");
console.log(
  "PASS private setup, no demo access, secure cookie, empty database",
);
assert.equal(
  (
    await post("staff", {
      action: "create",
      phrase: "CONFIRM",
      name: "Test Doctor",
      role: "Doctor",
      department: "Test department",
      password: crypto.randomUUID(),
    })
  ).status,
  200,
);
const test = await post("review", {
  action: "Patient",
  data: { name: "Fictional Person", phone: "0000000001", dob: "1988-04-04" },
});
assert.equal(test.status, 200);
const { key } = await test.json();
assert.equal((await post("confirm", { key })).status, 400);
assert.equal((await post("confirm", { key, phrase: "CONFIRM" })).status, 200);
assert.equal((await post("logout")).status, 200);
assert.equal((await post("data")).status, 401);
console.log("PASS private staff creation, patient review and logout");
