import { normalizeAudio } from "../lib/audio.mjs";
import { randomUUID } from "node:crypto";
function notes(data) {
  const segments = data.results?.utterances || [];
  const speakers = new Map();
  const turns = segments
    .filter((s) => s.transcript?.trim())
    .map((s) => {
      if (!speakers.has(s.speaker)) speakers.set(s.speaker, speakers.size + 1);
      return {
        start: s.start,
        speaker: speakers.get(s.speaker),
        text: s.transcript.trim(),
      };
    });
  if (!turns.length) throw Error("silence");
  const sentences = turns.flatMap((t) => t.text.split(/(?<=[.!?])\s+/));
  const actions = sentences
    .filter((s) =>
      /\b(please|need to|i will|we will|i'll|we'll|must)\b/i.test(s),
    )
    .slice(0, 5);
  return {
    provider: "deepgram",
    turns,
    duration: data.metadata.duration,
    diarized: segments.every((s) => s.speaker != null),
    originalLanguage: true,
    languages: [],
    extractive: true,
    summary: sentences.slice(0, 3).join(" "),
    points: sentences.slice(3, 9),
    actions,
  };
}
export async function transcribe(job, call, db) {
  const filter = {
    id: "eq." + job.id,
    ticket: "eq." + job.ticket,
    status: "eq.Processing",
  };
  const save = (patch) => db("cs_calls", filter, "PATCH", patch);
  let message = "Could not download the recording. Retry later.";
  try {
    const { url } = await call({ op: "sign", file: job.path });
    const audio = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(45000),
    });
    if (!audio.ok) throw Error();
    let body = Buffer.from(await audio.arrayBuffer());
    let mime = job.mime;
    if (["audio/amr", "audio/aac"].includes(mime)) {
      message =
        "Could not convert the recording. Check the audio format and length.";
      body = await normalizeAudio(body);
      mime = "audio/mpeg";
      const path = randomUUID() + ".mp3";
      await call(body, path, mime);
      const rows = await save({
        mime,
        path,
        title: job.title.replace(/\.(aac|acc|amr)$/i, ".mp3"),
      });
      if (!rows.length) {
        await call({ op: "remove", file: path });
        return;
      }
      await call({ op: "remove", file: job.path });
    }
    message = "Could not reach Deepgram. Retry later.";
    const res = await fetch(
      "https://api.deepgram.com/v1/listen?model=nova-3&language=multi&smart_format=true&diarize_model=latest&utterances=true",
      {
        method: "POST",
        headers: {
          Authorization: "Token " + process.env.DEEPGRAM_API_KEY,
          "Content-Type": mime,
        },
        body,
        signal: AbortSignal.timeout(180000),
      },
    );
    if (!res.ok) {
      message =
        "Deepgram returned " +
        res.status +
        ". Check the provider key, quota and recording format.";
      throw Error();
    }
    message = "No speech detected.";
    const result = notes(await res.json());
    message = "Could not save the transcript.";
    await save({ result, status: "Ready", error: null });
  } catch {
    await save({ error: message, status: "Failed" });
  }
}
