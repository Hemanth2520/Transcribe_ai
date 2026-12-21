import { validAudio, validId, listOptions } from "../../../lib/calls.mjs";
import { limit, summaries, changeCall } from "../../../lib/local.mjs";
import { randomUUID } from "node:crypto";
import {
  session,
  allowed,
  denied,
  scope,
  accounts,
  describe,
} from "../../../lib/accounts.mjs";
import { PrismaClient } from "@prisma/client";
const db = (globalThis.callDb ??= new PrismaClient());
const enabled = () => ({
  local: true,
  groq: !!process.env.GROQ_API_KEY?.trim(),
  "groq-turbo": !!process.env.GROQ_API_KEY?.trim(),
  deepgram: !!process.env.DEEPGRAM_API_KEY?.trim(),
  sarvam: !!process.env.SARVAM_API_KEY,
  openai: !!process.env.OPENAI_API_KEY,
});
const fail = (error, status = 400) => Response.json({ error }, { status });
export async function GET(req) {
  const user = session(req);
  if (!user) return denied();
  if (new URL(req.url).searchParams.has("models"))
    return Response.json(
      {
        enabled: enabled(),
        defaultProvider: process.env.TRANSCRIPTION_PROVIDER || "local",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  const id = new URL(req.url).searchParams.get("audio");
  if (id) {
    const row = await db.call.findFirst({
      where: { AND: [{ id }, scope(user)] },
    });
    if (!row) return fail("Missing call", 404);
    return new Response(row.audio, {
      headers: {
        "Content-Type": row.mime,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  }
  const q = new URL(req.url).searchParams;
  if (q.has("id")) {
    const id = q.get("id");
    if (!validId(id)) return fail("Invalid call");
    const row = await db.call.findFirst({
      where: { AND: [{ id }, scope(user)] },
      omit: { audio: true },
    });
    return row
      ? Response.json(describe([row])[0], {
          headers: { "Cache-Control": "no-store" },
        })
      : fail("Missing call", 404);
  }
  return Response.json(summaries(listOptions(q, user)), {
    headers: { "Cache-Control": "no-store" },
  });
}
export async function POST(req) {
  const user = session(req);
  const token = req.headers.get("authorization");
  if (
    token
      ? !process.env.PUSH_TOKEN || token !== "Bearer " + process.env.PUSH_TOKEN
      : req.headers.get("x-call-upload") !== "browser" ||
        req.headers.get("sec-fetch-site") === "cross-site"
  )
    return fail("Unauthorized", 401);
  if (!token && (!user || !allowed(req))) return denied();
  if (Number(req.headers.get("content-length")) > 24100000)
    return fail("Maximum file size is 24 MB.", 413);
  if (limit(req, "upload", 60)) return fail("Upload rate exceeded", 429);
  const form = await req.formData().catch(() => null);
  const provider =
    form?.get("provider") || process.env.TRANSCRIPTION_PROVIDER || "local";
  if (enabled()[provider] !== true)
    return fail("Select a configured transcription provider.");
  const file = form?.get("file");
  const mime = {
    aac: "audio/aac",
    acc: "audio/aac",
    amr: "audio/amr",
    mp3: "audio/mpeg",
    m4a: "audio/mp4",
    mp4: "audio/mp4",
    wav: "audio/wav",
    webm: "audio/webm",
  }[file?.name?.split(".").pop().toLowerCase()];
  if (
    !validAudio(file?.name) ||
    typeof mime !== "string" ||
    !file.size ||
    file.size > 24000000
  )
    return fail(
      "Choose a nonempty AAC, AMR, ACC, MP3, M4A, WAV, MP4 or WebM file up to 24 MB.",
    );
  const id = randomUUID();
  if (!token)
    accounts.prepare("INSERT INTO ownership VALUES(?,?,?)").run(
      id,
      user.id,
      String(form.get("client") || "")
        .trim()
        .slice(0, 80),
    );
  const row = await db.call.create({
    data: {
      id,
      provider,
      title: file.name.slice(-180),
      audio: Buffer.from(await file.arrayBuffer()),
      mime,
    },
    select: { id: true, status: true },
  });
  return Response.json(row, { status: 202 });
}
export async function PATCH(req) {
  const user = session(req);
  if (
    !user ||
    !allowed(req) ||
    !req.headers.get("content-type")?.includes("application/json")
  )
    return denied();
  const b = await req.json();
  const { id, starred, retry, remove, provider } = b;
  if (!validId(id)) return fail("Invalid call");
  if (b.edit || b.task)
    return changeCall(user, b)
      ? Response.json({ ok: true })
      : fail("Call changed. Reopen it and try again.", 409);
  if (typeof id !== "string") return fail("Missing call");
  const where = { AND: [{ id }, scope(user)] };
  if (
    retry &&
    provider !== undefined &&
    (typeof provider !== "string" || enabled()[provider] !== true)
  )
    return fail("Select a configured transcription provider.");
  if (remove) {
    const deleted = await db.call.deleteMany({ where });
    if (deleted.count)
      accounts.prepare("DELETE FROM ownership WHERE callId=?").run(id);
  } else if (retry)
    await db.call.updateMany({
      where: { ...where, status: "Failed" },
      data: { status: "Queued", error: null, provider },
    });
  else if (typeof starred === "boolean")
    await db.call.updateMany({ where, data: { starred } });
  return Response.json({ ok: true });
}
