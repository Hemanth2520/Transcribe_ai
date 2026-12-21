export const validAudio = (name) =>
  typeof name === "string" &&
  /\.(aac|acc|amr|mp3|m4a|mp4|wav|webm)$/i.test(name);
export const validId = (id) =>
  typeof id === "string" && /^[\w-]{1,160}$/.test(id);
export const phoneAction = (action) => ["pair", "disconnect"].includes(action);
export const pageSize = 20;
export function listOptions(q, user) {
  const date = (k) => {
    const n = Number(q.get(k));
    return Number.isSafeInteger(n) && n > 0 && n < 8640000000000000 ? n : null;
  };
  return {
    owner: user.admin ? q.get("agent") || null : user.id,
    term: (q.get("q") || "").trim().slice(0, 120),
    status: q.get("status") || null,
    star: q.get("star") === "1",
    ascending: q.get("asc") === "1",
    since: date("from"),
    before: date("to"),
    skip:
      Math.min(1000000, Math.max(0, parseInt(q.get("page"), 10) || 0)) *
      pageSize,
  };
}
export const pageResult = (rows) => ({
  rows: rows.slice(0, pageSize),
  more: rows.length > pageSize,
});
export function label(t) {
  return t.label || "Speaker " + t.speaker;
}
export function corrected(row, b) {
  const result = structuredClone(row.result);
  const valid = (v, n) => typeof v === "string" && v.trim() && v.length <= n;
  if (!result || row.status !== "Ready" || b.version !== (result.version || ""))
    return null;
  if (b.task) {
    const { index, text, checked } = b.task;
    if (
      !Number.isInteger(index) ||
      typeof text !== "string" ||
      result.actions[index] !== text ||
      typeof checked !== "boolean"
    )
      return null;
    result.completed = result.actions.map((_, i) =>
      i === index ? checked : !!result.completed?.[i],
    );
  } else {
    if (
      !valid(b.title, 180) ||
      typeof b.client !== "string" ||
      b.client.length > 80
    )
      return null;
    for (const [i, value] of Object.entries(b.turns || {})) {
      if (!/^\d+$/.test(i) || !result.turns[i] || !valid(value, 12000))
        return null;
      result.turns[i].text = value.trim();
      delete result.turns[i].translation;
    }
    for (const t of result.turns) {
      const name = b.labels?.[t.speaker];
      if (name !== undefined) {
        if (!valid(name, 50)) return null;
        t.label = name.trim();
      }
    }
  }
  result.version = crypto.randomUUID();
  return b.task
    ? { result }
    : { title: b.title.trim(), client: b.client.trim(), result };
}
export function exportText(r, type) {
  if (type === "json") return JSON.stringify(r, null, 2);
  const stamp = (sec) => {
    const ms = Math.round(sec * 1000);
    return (
      [
        Math.floor(ms / 3600000),
        Math.floor(ms / 60000) % 60,
        Math.floor(ms / 1000) % 60,
      ]
        .map((n) => String(n).padStart(2, "0"))
        .join(":") +
      (type === "srt" ? "," : ".") +
      String(ms % 1000).padStart(3, "0")
    );
  };
  const cell = (s) =>
    '"' +
    String(s)
      .replace(/^[\s]*[=+@-]/, "'$&")
      .replaceAll('"', '""') +
    '"';
  const csv = type === "csv";
  return (
    (csv ? "Start,End,Speaker,Text\r\n" : type === "vtt" ? "WEBVTT\n\n" : "") +
    r.turns
      .map((t, i) => {
        const end = Math.max(
          t.start + 0.001,
          t.end ?? r.turns[i + 1]?.start ?? r.duration ?? t.start + 1,
        );
        const who = r.diarized === false ? "" : label(t);
        if (csv) return [t.start, end, who, t.text].map(cell).join(",");
        const line = ((who ? who + ": " : "") + t.text)
          .replace(/\s+/g, " ")
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;");
        return (
          i + 1 + "\n" + stamp(t.start) + " --> " + stamp(end) + "\n" + line
        );
      })
      .join(csv ? "\r\n" : "\n\n")
  );
}
