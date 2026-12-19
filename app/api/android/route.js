import { agentSlots, phoneCall } from "../../../lib/accounts.mjs";
import { PrismaClient } from "@prisma/client";
import { createHash } from "node:crypto";
const db = (globalThis.callDb ??= new PrismaClient());
const hash = (x) => createHash("sha256").update(x).digest("hex");
export async function POST(req) {
  const auth = req.headers.get("authorization") || "";
  const digest = hash(auth.slice(7));
  const phone = await db.phone.findFirst({ where: { digest } });
  if (!auth.startsWith("Bearer ") || phone?.digest !== digest)
    return new Response(null, { status: 401 });
  const owner =
    phone.id === 1 ? "" : agentSlots().find((x) => x.id === phone.id)?.owner;
  if (owner === undefined) return new Response(null, { status: 401 });
  const lastSeen = new Date();
  const size = Number(req.headers.get("content-length"));
  if (req.headers.get("x-check") === "1") {
    await db.phone.updateMany({ where: { digest }, data: { lastSeen } });
    return Response.json({ ok: true }, { headers: { "X-CallScribe": "ok" } });
  }
  const ext = req.headers.get("x-extension");
  const mime = {
    aac: "audio/aac",
    acc: "audio/aac",
    amr: "audio/amr",
    mp3: "audio/mpeg",
    wav: "audio/wav",
    m4a: "audio/mp4",
    mp4: "audio/mp4",
    webm: "audio/webm",
  }[ext];
  if (
    typeof mime !== "string" ||
    !Number.isInteger(size) ||
    size < 1 ||
    size > 24000000
  )
    return new Response(null, { status: 413 });
  const audio = Buffer.from(await req.arrayBuffer());
  if (size !== audio.length) return new Response(null, { status: 400 });
  const id = phoneCall(owner, hash(audio));
  const title =
    "Phone call " +
    lastSeen.toISOString().slice(0, 16).replace("T", " ") +
    " UTC." +
    ext;
  const accepted = await db.$transaction(async (tx) => {
    const valid = await tx.phone.updateMany({
      where: { digest },
      data: { lastSeen, lastUpload: lastSeen },
    });
    if (!valid.count) return false;
    await tx.call.upsert({
      where: { id },
      create: { id, title, mime, audio },
      update: {},
      select: { id: true },
    });
    return true;
  });
  return accepted
    ? Response.json({ id }, { status: 202, headers: { "X-CallScribe": "ok" } })
    : new Response(null, { status: 401 });
}
