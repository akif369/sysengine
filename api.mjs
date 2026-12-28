import Fastify from "fastify";
import { q, demo, mode, reject } from "./common.mjs";
import {
  login,
  session,
  logout,
  manageStaff,
  changePassword,
} from "./auth.mjs";
import { prepare, confirm, workspace } from "./operations.mjs";
import { extract, model } from "./extract.mjs";
import { agent } from "./agent.mjs";
import { analyzeImage } from "./vision.mjs";
const app = Fastify({ bodyLimit: 16384 });
const [install] = await q`select mode from installation`;
if (install?.mode !== mode) throw Error("Deployment mode mismatch");
app.addHook("onRequest", async (req, reply) => {
  reply.header("Cache-Control", "no-store");
});
app.setErrorHandler((e, r, s) => {
  if (e.publicStatus) return s.code(e.publicStatus).send({ error: e.message });
  if (e.code === "23505")
    return s.code(409).send({
      error:
        e.constraint_name === "reserved"
          ? "This doctor’s slot is taken. Choose another time."
          : e.constraint_name === "patient_slot"
            ? "This patient has another appointment at this time."
            : "This name is already in use.",
    });
  if (
    e.name === "ZodError" ||
    e.code === "23503" ||
    e.statusCode === 400 ||
    e.statusCode === 413
  )
    return s.code(400).send({ error: "Check the fields and try again." });
  console.error(e.code || e.name);
  s.code(500).send({ error: "Request failed. Please try again." });
});
app.get("/health", async () => {
  await q`select 1`;
  return { ok: true };
});
app.addHook("preHandler", async (r) => {
  if (
    r.method === "POST" &&
    (r.headers["x-crm"] !== "1" || r.headers["sec-fetch-site"] === "cross-site")
  )
    reject("Invalid request", 403);
});
function assistedRequest(handler) {
  return async (r, s) => {
    const { user } = await session(r);
    const controller = new AbortController();
    const abort = () => controller.abort();
    s.raw.once("close", abort);
    try {
      return await handler(r.body, user, controller.signal);
    } finally {
      s.raw.off("close", abort);
    }
  };
}
app.post("/agent", { bodyLimit: 256 * 1024 }, assistedRequest(agent));
app.post("/vision", { bodyLimit: 1536 * 1024 }, assistedRequest(analyzeImage));
if (model) app.post("/parse", assistedRequest(extract));
app.post("/:method", async (r, s) => {
  const b = r.body || {},
    m = r.params.method;
  if (m === "config") return { demo };
  if (m === "login") return login(b, s);
  const { token, user } = await session(r);
  if (m === "logout") return logout(token, s);
  if (m === "password") return changePassword(user, b, s);
  if (m === "staff") return manageStaff(user, b);
  if (m === "data") return workspace(user);
  if (m === "review") return prepare(user, token, b);
  if (m === "discard") {
    await q`delete from reviews where token=${b.key} and session=${token}`;
    return { ok: true };
  }
  if (m === "confirm") return confirm(user, token, b);
  reject("Unknown action", 404);
});
const sweep = setInterval(
  () =>
    q
      .begin(async (db) => {
        await db`delete from reviews where expiry<=now()`;
        await db`delete from sessions where expiry<=now()`;
      })
      .catch(() => console.error("Session cleanup failed")),
  60000,
);
await app.listen({ host: "0.0.0.0", port: 4000 });
for (const event of ["SIGINT", "SIGTERM"])
  process.once(event, async () => {
    clearInterval(sweep);
    await app.close();
    await q.end();
  });
