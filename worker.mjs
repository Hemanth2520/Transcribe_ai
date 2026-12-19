import { normalizeAudio } from "./lib/audio.mjs";
import { poll } from "./lib/importer.mjs";
import { PrismaClient } from "@prisma/client";
import { setTimeout as sleep } from "node:timers/promises";
const db = new PrismaClient();
await db.call.updateMany({
  where: { status: "Processing" },
  data: { status: "Queued" },
});
poll(db);
while (true) {
  const call = await db.call.findFirst({
    where: { status: "Queued" },
    orderBy: { created: "asc" },
  });
  if (!call) {
    await sleep(1500);
    continue;
  }
  const where = { id: call.id };
  await db.call.updateMany({ where, data: { status: "Processing" } });
  try {
    if (["audio/amr", "audio/aac"].includes(call.mime)) {
      const audio = await normalizeAudio(call.audio);
      const converted = {
        audio,
        mime: "audio/mpeg",
        title: call.title.replace(/\.(aac|acc|amr)$/i, ".mp3"),
      };
      if (!(await db.call.updateMany({ where, data: converted })).count)
        continue;
      Object.assign(call, converted);
    }
    const form = new FormData();
    if (call.provider) form.append("provider", call.provider);
    form.append(
      "file",
      new Blob([call.audio], { type: call.mime }),
      call.title,
    );
    const res = await fetch("http://127.0.0.1:8100/process", {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(1200000),
    });
    const result = await res.json();
    if (!res.ok) throw Error(result.detail || "Processing failed");
    await db.call.updateMany({ where, data: { status: "Ready", result } });
  } catch (e) {
    await db.call.updateMany({
      where,
      data: { status: "Failed", error: String(e.message).slice(0, 240) },
    });
  }
}
