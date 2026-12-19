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
            "SELECT id,name,login,admin,password IS NULL AS disabled FROM users ORDER BY name",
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
  const {
    action,
    name,
    login: raw,
    password,
    code,
    id,
  } = (await req.json().catch(() => ({}))) || {};
  if (action === "logout") {
    db.prepare("DELETE FROM sessions WHERE hash=?").run(
      hash(req.cookies.get("cs_session")?.value || ""),
    );
    const res = reply({ ok: true });
    res.cookies.delete("cs_session");
    return res;
  }
  if (action === "revoke" && user?.admin && typeof id === "string") {
    const agent = db
      .prepare("SELECT rowid+1 AS slot FROM users WHERE id=? AND admin=0")
      .get(id);
    if (!agent) return denied();
    await disconnectAgent(agent.slot, id);
    db.prepare("DELETE FROM sessions WHERE uid=? AND uid<>?").run(id, user.id);
    db.prepare("UPDATE users SET password=NULL WHERE id=? AND admin=0").run(id);
    return state(user);
  }
  const login = typeof raw === "string" ? raw.toLowerCase().trim() : "";
  if (
    !login ||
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
    db.prepare("DELETE FROM attempts WHERE until<?").run(now);
    if (
      db.prepare("SELECT failures FROM attempts WHERE login=?").get(login)
        ?.failures >= 8
    )
      return reply(
        { error: "Too many attempts. Try again in 10 minutes." },
        429,
      );
    db.prepare(
      "INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(login) DO UPDATE SET failures=failures+1",
    ).run(login, now + 600000);
    const row = db.prepare("SELECT * FROM users WHERE login=?").get(login);
    if (
      !row?.password ||
      !matches(await passwordKey(password, row.salt), row.password)
    )
      return reply({ error: "Incorrect login or password." }, 401);
    db.prepare("DELETE FROM attempts WHERE login=?").run(login);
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
    secure: req.nextUrl.protocol === "https:" || !!process.env.CALLSCRIBE_WEB_ORIGIN,
    path: "/",
    maxAge: 43200,
  });
  return res;
}
