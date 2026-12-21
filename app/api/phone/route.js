import { phoneAction } from "../../../lib/calls.mjs";
import { session, allowed, denied, phoneSlot } from "../../../lib/accounts.mjs";
import { current, endpoint, relay } from "../../../lib/relay.mjs";
import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { randomBytes, createHash } from "node:crypto";
const db = (globalThis.callDb ??= new PrismaClient());
const headers = { "Cache-Control": "no-store" };
export async function GET(req) {
  const user = session(req);
  if (!user || !allowed(req)) return denied();
  const { id, owner } = phoneSlot(user);
  const phone = await db.phone.findUnique({
    where: { id },
    select: { lastSeen: true, lastUpload: true },
  });
  const ref = current();
  let health = null;
  try {
    const value = JSON.parse(readFileSync(".callscribe/health", "utf8"));
    if (value.ref === ref) health = value;
  } catch {}
  return Response.json(
    {
      phone,
      health,
      suggestedUrl: user.admin ? process.env.SUPABASE_URL || "" : "",
      project: ref,
      endpoint: ref ? endpoint(ref) : null,
      origin: process.env.ANDROID_ORIGIN || null,
    },
    { headers },
  );
}
export async function POST(req) {
  const user = session(req);
  if (!user || !allowed(req)) return denied();
  const { id, owner } = phoneSlot(user);
  if (
    req.headers.get("x-phone-settings") !== "1" ||
    req.headers.get("sec-fetch-site") === "cross-site"
  )
    return new Response(null, { status: 403 });
  const { action } = await req.json();
  if (!phoneAction(action)) return denied();
  const ref = current();
  if (ref && owner && !(await relay(ref, "capabilities")).agentPhones)
    return new Response(null, { status: 503 });
  if (action === "disconnect") {
    if (ref) await relay(ref, "disconnect", { owner });
    await db.phone.deleteMany({ where: { id } });
    return Response.json({ ok: true });
  }
  if (action !== "pair") return new Response(null, { status: 400 });
  const token = randomBytes(32).toString("hex");
  const digest = createHash("sha256").update(token).digest("hex");
  if (ref) await relay(ref, "pair", { digest, owner });
  await db.phone.upsert({
    where: { id },
    create: { id, digest },
    update: { digest, lastSeen: null, lastUpload: null },
  });
  return Response.json({ token }, { headers });
}
