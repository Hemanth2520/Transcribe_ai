import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
mkdirSync(".callscribe", { recursive: true });
export const accounts = (globalThis.accountStore ??= new DatabaseSync(
  ".callscribe/users.db",
));
accounts.exec(`PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,name TEXT,login TEXT UNIQUE,salt TEXT,password BLOB,admin INTEGER);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,uid TEXT,expires INTEGER);
CREATE TABLE IF NOT EXISTS ownership(callId TEXT PRIMARY KEY,uid TEXT,client TEXT);
CREATE INDEX IF NOT EXISTS user_calls ON ownership(uid);
CREATE TABLE IF NOT EXISTS attempts(login TEXT PRIMARY KEY, failures INTEGER,until INTEGER);`);
export function empty() {
  return !accounts.prepare("SELECT 1 FROM users LIMIT 1").get();
}
export function setupCode() {
  const path = ".callscribe/setup.txt";
  if (!existsSync(path))
    writeFileSync(path, randomBytes(18).toString("base64url"), {
      flag: "wx",
      mode: 0o600,
    });
  return readFileSync(path, "utf8").trim();
}
export const hash = (s) => createHash("sha256").update(s).digest("hex");
export function session(req) {
  const token = req.cookies.get("cs_session")?.value;
  return (
    token &&
    accounts
      .prepare(
        "SELECT id,name,login,admin FROM users JOIN sessions ON uid=id WHERE hash=? AND expires>?",
      )
      .get(hash(token), Date.now())
  );
}
export function allowed(req) {
  return (
    req.headers.get("sec-fetch-site") !== "cross-site" &&
    (!req.headers.get("origin") ||
      req.headers.get("origin") === process.env.CALLSCRIBE_WEB_ORIGIN ||
      req.headers.get("origin") === new URL(req.url).origin ||
      new URL(req.headers.get("origin")).host === req.headers.get("host"))
  );
}
export const denied = () =>
  Response.json({ error: "Sign in required" }, { status: 401 });
const derive = promisify(scrypt);
export async function passwordKey(password, salt) {
  return derive(password, salt, 64, {
    N: 131072,
    r: 8,
    p: 1,
    maxmem: 192 * 1024 * 1024,
  });
}
export function matches(a, b) {
  return timingSafeEqual(a, b);
}
export function scope(user) {
  if (user.admin) return {};
  return {
    id: {
      in: accounts
        .prepare("SELECT callId FROM ownership WHERE uid=?")
        .all(user.id)
        .map((x) => x.callId),
    },
  };
}
export function describe(rows) {
  const get = accounts.prepare(
    "SELECT name AS agent,client FROM ownership JOIN users ON uid=id WHERE callId=?",
  );
  return rows.map((row) => ({ ...row, ...get.get(row.id) }));
}

export function phoneSlot(user) {
  if (user.admin) return { id: 1, owner: "" };
  const row = accounts
    .prepare(
      "SELECT rowid+1 AS id,id AS owner FROM users WHERE id=? AND admin=0 AND password IS NOT NULL",
    )
    .get(user.id);
  if (!row) throw Error("Inactive account");
  return row;
}
export function agentSlots() {
  return accounts
    .prepare(
      "SELECT rowid+1 AS id,id AS owner FROM users WHERE admin=0 AND password IS NOT NULL",
    )
    .all();
}
export function phoneCall(owner, hash) {
  const id = "android-" + (owner ? owner + "-" : "") + hash;
  if (owner)
    accounts
      .prepare("INSERT OR IGNORE INTO ownership VALUES(?,?,?)")
      .run(id, owner, "");
  return id;
}
