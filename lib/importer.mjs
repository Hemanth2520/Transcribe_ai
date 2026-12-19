import { agentSlots, phoneCall } from "./accounts.mjs";
import { current, relay } from "./relay.mjs";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
export async function collect(db, ref = current(), send = relay, owner = "") {
  if (!ref) return;
  const { files, seen, digest } = await send(ref, "list", { owner });
  if (seen && digest)
    await db.phone.updateMany({
      where: { digest },
      data: { lastSeen: new Date(seen) },
    });
  for (const { name, created } of files) {
    const [hash, ext] = name.split(".");
    const mime = {
      aac: "audio/aac",
      acc: "audio/aac",
      amr: "audio/amr",
      mp3: "audio/mpeg",
      m4a: "audio/mp4",
      mp4: "audio/mp4",
      webm: "audio/webm",
      wav: "audio/wav",
    }[ext];
    if (typeof mime !== "string") throw Error("Invalid recording");
    const audio = await send(ref, "fetch", { name, owner });
    if (
      !audio.length ||
      audio.length > 24000000 ||
      createHash("sha256").update(audio).digest("hex") !== hash
    )
      throw Error("Incomplete recording");
    const id = phoneCall(owner, hash);
    const date = new Date(created);
    const title =
      "Phone call " +
      date.toISOString().slice(0, 16).replace("T", " ") +
      " UTC." +
      ext;
    await db.call.upsert({
      where: { id },
      create: { id, title, mime, audio, created: date },
      update: {},
      select: { id: true },
    });
    if (digest)
      await db.phone.updateMany({
        where: { digest },
        data: { lastUpload: date },
      });
    await send(ref, "ack", { name, owner });
  }
}
export async function poll(db) {
  const ref = current();
  if (ref) {
    let ok = true;
    try {
      const slots = agentSlots();
      const phones = await db.phone.findMany({ select: { id: true } });
      const active = slots.filter((s) => phones.some((p) => p.id === s.id));
      for (const { owner } of [{ owner: "" }, ...active]) {
        try {
          await collect(db, ref, relay, owner);
        } catch {
          ok = false;
          console.warn("Phone inbox check failed");
        }
      }
    } catch {
      ok = false;
      console.warn("Supabase inbox check failed. Retrying.");
    }
    writeFileSync(
      ".callscribe/health",
      JSON.stringify({ ref, ok, time: Date.now() }),
      { mode: 0o600 },
    );
  }
  setTimeout(() => poll(db), 30000);
}
