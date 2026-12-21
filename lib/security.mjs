import { randomBytes, createHash, timingSafeEqual, scrypt } from "node:crypto";
import { promisify } from "node:util";
import { isIP } from "node:net";
export const passwordKey = (password, salt) =>
  promisify(scrypt)(password, salt, 64, {
    N: 131072,
    r: 8,
    p: 1,
    maxmem: 192 * 1024 * 1024,
  });
export function allowed(req) {
  const origin = req.headers.get("origin");
  if (req.headers.get("sec-fetch-site") === "cross-site") return false;
  if (!origin || origin === process.env.CALLSCRIBE_WEB_ORIGIN) return true;
  try {
    return (
      origin === new URL(req.url).origin ||
      (new URL(origin).host === req.headers.get("host") &&
        new URL(origin).protocol ===
          (process.env.VERCEL ? "https:" : new URL(req.url).protocol))
    );
  } catch {
    return false;
  }
}
export function ipBucket(req, kind) {
  const ip = process.env.VERCEL
    ? req.headers.get("x-forwarded-for")?.split(",")[0].trim()
    : process.env.TRUSTED_IP_HEADER
      ? req.headers.get(process.env.TRUSTED_IP_HEADER)
      : req.headers.get("x-forwarded-for")?.split(",").at(-1).trim();
  return createHash("sha256")
    .update(kind + ":" + (isIP(ip || "") ? ip : "unknown"))
    .digest("hex");
}
export const lifecycle = [
  "revoke",
  "restore",
  "reset",
  "password",
  "profile",
  "delete",
];
export const removedPrefix = "!deleted:";
export async function accountChange(actor, target, b) {
  const { action, password, name, admin } = b;
  const self = action === "password";
  if (
    !actor ||
    !target ||
    target.login.startsWith(removedPrefix) ||
    !lifecycle.includes(action)
  )
    return null;
  if (self) {
    if (
      actor.id !== target.id ||
      !target.password ||
      typeof b.current !== "string" ||
      b.current.length > 256
    )
      return null;
    const key = await passwordKey(b.current, target.salt);
    if (!timingSafeEqual(key, Buffer.from(target.password, "hex"))) return null;
  } else if (!actor.admin || actor.id === target.id) return null;
  if (action === "profile") {
    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 60 ||
      typeof admin !== "boolean" ||
      (!target.password && admin)
    )
      return null;
    return { name: name.trim(), admin };
  }
  if (!self && target.admin) return null;
  if (action === "delete")
    return {
      login: removedPrefix + target.id,
      name: "Former agent",
      password: null,
      salt: "",
    };
  if (action === "revoke") return { password: null };
  if (
    (action === "restore") !== !target.password ||
    typeof password !== "string" ||
    password.length < 12 ||
    password.length > 256
  )
    return null;
  const salt = randomBytes(16).toString("hex");
  return {
    salt,
    password: (await passwordKey(password, salt)).toString("hex"),
  };
}
