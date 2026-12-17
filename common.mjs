import postgres from "postgres";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
export const demo =
  process.env.CRM_DEMO === "true" && process.env.NODE_ENV !== "production";
export const mode = demo ? "demo" : "private";
export const q = postgres(process.env.DATABASE_URL || undefined, {
  connect_timeout: 6,
  idle_timeout: 30,
  onnotice: () => {},
});
export function reject(message, status = 400) {
  throw Object.assign(new Error(message), { publicStatus: status });
}
export const nameSchema = z.string().trim().min(1).max(100);
export const newPassword = z.string().min(15).max(128);
const derive = promisify(scrypt);
const params = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
export async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = await derive(password, salt, 64, params);
  return "s1:" + salt + ":" + hash.toString("hex");
}
export async function matchesPassword(password, user) {
  const [version, salt, hash] = (user?.hash || "").split(":");
  if (demo && user && version !== "s1") {
    const old = await derive(password, user.name, 64);
    return timingSafeEqual(old, Buffer.from(version, "hex"));
  }
  const actual = await derive(
    password,
    salt || "unknown-user-salt",
    64,
    params,
  );
  return version === "s1" && timingSafeEqual(actual, Buffer.from(hash, "hex"));
}
export async function logEvent(
  db,
  user,
  action,
  record,
  source = "Staff",
  key = crypto.randomUUID(),
) {
  await db`insert into audit(token,actor,action,record,source) values(${key},${user.name},${action},${record},${source})`;
}
