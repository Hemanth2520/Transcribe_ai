import { PrismaClient } from "@prisma/client";
import { accounts, agentSlots } from "../lib/accounts.mjs";
import { bridge } from "./bridge.mjs";
import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
process.loadEnvFile();
const { call, db } = bridge(
  process.env.SUPABASE_URL.replace(/\/$/, ""),
  readFileSync(".callscribe/cloud.key", "utf8").trim(),
);
const prisma = new PrismaClient();
const hash = (b) => createHash("sha256").update(b).digest("hex");
await call({ op: "init" });
const users = accounts.prepare("select * from users").all();
const admin = users.find((u) => u.admin);
const slots = agentSlots();
const phones = await prisma.phone.findMany();
for (const u of users) {
  const p = phones.find(
    (p) => p.id === (u.admin ? 1 : slots.find((s) => s.owner === u.id)?.id),
  );
  const { id, login, name, salt } = u;
  if (!(await db("cs_users", { id: "eq." + id, select: "id" })).length)
    await db("cs_users", {}, "POST", {
      id,
      login,
      name,
      salt,
      password: u.password ? Buffer.from(u.password).toString("hex") : null,
      admin: !!u.admin,
      device: p?.digest,
      last_seen: p?.lastSeen,
      last_upload: p?.lastUpload,
    });
}
console.log("Accounts verified", users.length, "paired", phones.length);
const calls = await prisma.call.findMany();
for (const [i, c] of calls.entries()) {
  const { id, title, mime, status, error, result, created, starred } = c;
  const meta = accounts
    .prepare("select uid,client from ownership where callId=?")
    .get(id);
  const owner = meta?.uid || admin.id;
  let [row] = await db("cs_calls", {
    id: "eq." + id,
    select: "path,owner,status",
  });
  if (!row) {
    const path = randomUUID() + "." + title.split(".").pop().toLowerCase();
    await call(c.audio, path, mime);
    [row] = await db("cs_calls", {}, "POST", {
      id,
      title,
      mime,
      status,
      error,
      result,
      created,
      starred,
      owner,
      client: meta?.client || "",
      path,
      provider: c.provider || "deepgram",
    });
  }
  assert.equal(row.owner, owner);
  const { url } = await call({ op: "sign", file: row.path });
  const res = await fetch(url);
  if (!res.ok || hash(Buffer.from(await res.arrayBuffer())) !== hash(c.audio))
    throw Error("Audio verification failed");
  console.log("Verified call", i + 1, "of", calls.length);
}
await prisma.$disconnect();
