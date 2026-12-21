import {
  ipBucket,
  accountChange,
  lifecycle,
  removedPrefix,
} from "../../../lib/security.mjs";
import { limit } from "../../../lib/local.mjs";
import { current, relay } from "../../../lib/relay.mjs";
import { PrismaClient } from "@prisma/client";
async function disconnectAgent(slot, owner) {
  const prisma = (globalThis.callDb ??= new PrismaClient());
  const ref = current();
  if (ref && (await prisma.phone.findUnique({ where: { id: slot } })))
    await relay(ref, "disconnect", { owner });
  await prisma.phone.deleteMany({ where: { id: slot } });
}
import { NextResponse } from "next/server";
import { randomBytes, randomUUID } from "node:crypto";
import {
  accounts as db,
  session,
  allowed,
  empty,
  setupCode,
  hash,
  passwordKey,
  matches,
  denied,
} from "../../../lib/accounts.mjs";
const reply = (body, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
function state(user) {
  const setup = empty();
  if (setup) setupCode();
  return reply({
    user: user || null,
    setup,
    users: user?.admin
      ? db
          .prepare(
            "SELECT id,name,login,admin,password IS NULL AS disabled FROM users WHERE login NOT LIKE '!deleted:%' ORDER BY name",
          )
          .all()
      : [],
  });
}
export function GET(req) {
  return state(session(req));
}
export async function POST(req) {
  if (!allowed(req) || req.headers.get("x-account") !== "1") return denied();
  const user = session(req);
  const body = await req.json().catch(() => null);
  if (!body) return denied();
  const { action, name, login: raw, password, code, id } = body;
  if (action === "logout") {
    db.prepare("DELETE FROM sessions WHERE hash=?").run(
      hash(req.cookies.get("cs_session")?.value || ""),
    );
    const res = reply({ ok: true });
    res.cookies.delete("cs_session");
    return res;
  }

  if (action === "login" && limit(req, "login", 40))
    return reply({ error: "Too many attempts. Wait ten minutes." }, 429);
  if (lifecycle.includes(action)) {
    if (!user) return denied();
    const uid = action === "password" ? user.id : id;
    if (typeof uid !== "string") return denied();
    const t = db
      .prepare("SELECT *,rowid+1 slot FROM users WHERE id=?")
      .get(uid);
    const change = await accountChange(user, t, body);
    if (!change || (t.slot === 2 && "admin" in change && !change.admin))
      return reply(
        { error: "Check permissions, current password or account details." },
        400,
      );
    if (change.password === null) await disconnectAgent(t.slot, uid);
    const patch = { ...t, ...change };
    if (typeof patch.password === "string")
      patch.password = Buffer.from(patch.password, "hex");
    db.prepare(
      "UPDATE users SET name=?,admin=?,password=?,salt=?,login=? WHERE id=?",
    ).run(
      patch.name,
      Number(patch.admin),
      patch.password,
      patch.salt,
      patch.login,
      uid,
    );
    db.prepare("DELETE FROM attempts WHERE login=?").run(t.login);
    if (action !== "profile" || !!t.admin !== patch.admin)
      db.prepare("DELETE FROM sessions WHERE uid=?").run(uid);
    return state(action === "password" ? null : user);
  }
  const login = typeof raw === "string" ? raw.toLowerCase().trim() : "";
  if (
    !login ||
    login.startsWith(removedPrefix) ||
    login.startsWith("ip:") ||
    login.length > 100 ||
    typeof password !== "string" ||
    password.length > 256
  )
    return reply({ error: "Enter a login and password." }, 400);
  let account;
  if (action === "setup" || action === "add") {
    const first = action === "setup";
    if (first ? !empty() || !code || code !== setupCode() : !user?.admin)
      return reply({ error: "Check the setup code or your access." }, 403);
    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 60 ||
      password.length < 12
    )
      return reply(
        { error: "Enter a name and at least 12 password characters." },
        400,
      );
    const salt = randomBytes(16).toString("hex"),
      key = await passwordKey(password, salt);
    if (first && !empty()) return denied();
    const uid = randomUUID();
    if (
      !db
        .prepare("INSERT OR IGNORE INTO users VALUES(?,?,?,?,?,?)")
        .run(uid, name.trim(), login, salt, key, Number(first)).changes
    )
      return reply({ error: "Login already taken." }, 409);
    if (!first) return state(user);
    account = { id: uid, name: name.trim(), login, admin: 1 };
  } else if (action === "login") {
    const now = Date.now();
    const attempt = ipBucket(req, "login:" + hash(login));
    db.prepare("DELETE FROM attempts WHERE until<?").run(now);
    if (
      db.prepare("SELECT failures FROM attempts WHERE login=?").get(attempt)
        ?.failures >= 8
    )
      return reply(
        { error: "Too many attempts. Try again in 10 minutes." },
        429,
      );
    db.prepare(
      "INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(login) DO UPDATE SET failures=failures+1",
    ).run(attempt, now + 600000);
    const row = db.prepare("SELECT * FROM users WHERE login=?").get(login);
    if (
      !row?.password ||
      !matches(await passwordKey(password, row.salt), row.password)
    )
      return reply({ error: "Incorrect login or password." }, 401);
    db.prepare("DELETE FROM attempts WHERE login=?").run(attempt);
    account = { id: row.id, name: row.name, login, admin: row.admin };
  } else return denied();
  const token = randomBytes(32).toString("hex");
  db.prepare("DELETE FROM sessions WHERE expires<=?").run(Date.now());
  db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
    hash(token),
    account.id,
    Date.now() + 43200000,
  );
  const res = state(account);
  res.cookies.set("cs_session", token, {
    httpOnly: true,
    sameSite: "lax",
    secure:
      req.nextUrl.protocol === "https:" || !!process.env.CALLSCRIBE_WEB_ORIGIN,
    path: "/",
    maxAge: 43200,
  });
  return res;
}
