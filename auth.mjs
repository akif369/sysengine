import { z } from "zod";
import {
  q,
  demo,
  hashPassword,
  matchesPassword,
  nameSchema,
  newPassword,
  logEvent,
  reject,
} from "./common.mjs";
const credentials = z.object({
  name: nameSchema,
  password: z.string().min(1).max(128),
});
const flags = "; Path=/; HttpOnly; SameSite=Strict" + (demo ? "" : "; Secure");
const cookieName = demo ? "crm" : "__Host-crm";
const tokenPattern = new RegExp(
  "(?:^|; )" + cookieName + "=([a-f0-9-]{36})(?:;|$)",
);
export async function login(body, reply) {
  const { name, password } = credentials.parse(body);
  const [staff] =
    await q`select *,blocked_until>now() blocked from staff where lower(name)=lower(${name})`;
  if (staff?.blocked)
    reject("Too many attempts. Try again in 15 minutes.", 429);
  const valid = await matchesPassword(password, staff);
  if (!valid || !staff?.active) {
    if (staff?.active)
      await q`update staff set failures=case when failures>=4 then 0 else failures+1 end,
   blocked_until=case when failures>=4 then now()+interval '15 minutes' else blocked_until end where id=${staff.id}`;
    reject("Invalid login", 401);
  }
  const token = crypto.randomUUID();
  await q.begin(async (db) => {
    const [ok] =
      await db`update staff set failures=0,blocked_until=null where id=${staff.id} and active and hash=${staff.hash} and (blocked_until is null or blocked_until<=now()) returning id`;
    if (!ok) reject("Please try again", 401);
    await db`delete from sessions where expiry<=now()`;
    await db`insert into sessions values(${token},${staff.name},now()+interval '8 hours')`;
    await logEvent(db, staff, "Sign in", staff.id);
  });
  reply.header(
    "set-cookie",
    cookieName + "=" + token + "; Max-Age=28800" + flags,
  );
  return { ok: true };
}
export async function session(request) {
  const token = request.headers.cookie?.match(tokenPattern)?.[1];
  if (!token) reject("Sign in to continue", 401);
  const [user] =
    await q`select id,name,role,doctor_id from staff join sessions on name=actor where token=${token} and active and expiry>now()`;
  if (!user) reject("Session expired. Sign in again.", 401);
  return { user, token };
}
export async function logout(token, reply) {
  await q`delete from sessions where token=${token}`;
  reply.header("set-cookie", cookieName + "=; Max-Age=0" + flags);
  return { ok: true };
}

export async function changePassword(user, body, reply) {
  const { password, replacement } = z
    .object({ password: z.string().max(128), replacement: newPassword })
    .parse(body);
  const [account] = await q`select hash,name from staff where id=${user.id}`;
  if (!(await matchesPassword(password, account)))
    reject("Current password is incorrect");
  if (password === replacement) reject("Choose a different password");
  const hash = await hashPassword(replacement);
  await q.begin(async (db) => {
    const [ok] =
      await db`update staff set hash=${hash} where id=${user.id} and hash=${account.hash} and active returning id`;
    if (!ok) reject("Account changed. Please sign in again.", 401);
    await db`delete from sessions where actor=${user.name}`;
    await logEvent(db, user, "Password changed", user.id);
  });
  reply.header("set-cookie", cookieName + "=; Max-Age=0" + flags);
  return { ok: true };
}
export async function manageStaff(user, body) {
  if (user.role !== "Admin") reject("Administrator access required", 403);
  if (body.action === "access") {
    const { id, active } = z
      .object({ id: z.number().int().positive(), active: z.boolean() })
      .parse(body);
    if (id === user.id) reject("You cannot change your own access");
    await q.begin(async (db) => {
      const [target] =
        await db`update staff set active=${active},failures=0,blocked_until=null where id=${id} and active!=${active} returning name`;
      if (!target) reject("Staff account changed. Refresh first.", 409);
      await db`delete from sessions where actor=${target.name}`;
      await logEvent(
        db,
        user,
        active ? "Enabled account" : "Disabled account",
        id,
      );
    });
  } else {
    const { name, role, department, password } = z
      .object({
        action: z.literal("create"),
        name: nameSchema,
        role: z.enum(["Doctor", "Admin", "Receptionist"]),
        department: nameSchema.optional(),
        password: newPassword,
      })
      .parse(body);
    if (role === "Doctor" && !department) reject("Enter a department");
    const hash = await hashPassword(password);
    await q.begin(async (db) => {
      let doctor = null;
      if (role === "Doctor") {
        const [entry] =
          await db`insert into doctors(name,department) values(${name},${department}) on conflict(name) do update set department=excluded.department returning id`;
        doctor = entry.id;
      }
      const [row] =
        await db`insert into staff(name,role,hash,doctor_id) values(${name},${role},${hash},${doctor}) returning id`;
      await logEvent(db, user, "Created " + role, row.id);
    });
  }
  return { ok: true };
}
