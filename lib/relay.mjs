import { createHash, createHmac, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
const dir = join(process.cwd(), ".callscribe");
const keyPath = join(dir, "website.key");
const refPath = join(dir, "project");
function privateFile(path) {
  try {
    return readFileSync(path, "utf8").trim();
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    return "";
  }
}
export function websiteKey() {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!privateFile(keyPath)) {
    try {
      writeFileSync(keyPath, randomBytes(32).toString("hex"), {
        flag: "wx",
        mode: 0o600,
      });
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
  }
  const key = privateFile(keyPath);
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error("Invalid server key");
  return key;
}
export const current = () => privateFile(refPath);
export function project(input) {
  const match = String(input)
    .trim()
    .match(/^(?:https:\/\/)?([a-z0-9]{20})(?:\.supabase\.co)?\/?$/);
  if (!match) throw Error("Invalid Supabase project reference");
  return match[1];
}
export const endpoint = (ref) =>
  "https://" + project(ref) + ".supabase.co/functions/v1/callscribe";
const secret = (ref) =>
  createHmac("sha256", websiteKey()).update(endpoint(ref)).digest("hex");
export function fingerprint(ref) {
  return createHash("sha256").update(secret(ref)).digest("hex");
}
export function connect(ref) {
  const tmp = refPath + ".new";
  writeFileSync(tmp, project(ref), { mode: 0o600 });
  renameSync(tmp, refPath);
}
export async function relay(ref, action, body = {}) {
  const response = await fetch(endpoint(ref), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + secret(ref),
      "x-operation": action,
    },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok || response.headers.get("x-callscribe") !== "ok")
    throw Error("Supabase request failed " + response.status);
  return action === "fetch"
    ? Buffer.from(await response.arrayBuffer())
    : response.json();
}
