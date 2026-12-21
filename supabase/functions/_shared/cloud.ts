const base = Deno.env.get("SUPABASE_URL")!;
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const bucket = "callscribe-library";
const headers = { apikey: key, Authorization: "Bearer " + key };
const mime: Record<string, string> = {
  aac: "audio/aac",
  acc: "audio/aac",
  amr: "audio/amr",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  mp4: "audio/mp4",
  m4a: "audio/mp4",
  webm: "audio/webm",
};
export async function sha(bytes: BufferSource) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");
}
export const digest = (s: string) => sha(new TextEncoder().encode(s));
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization,content-type,x-extension,x-check",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "X-CallScribe": "ok",
  "Cache-Control": "no-store",
};
export const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: cors });
async function service(
  path: string,
  method = "GET",
  data?: unknown,
  type = "application/json",
  prefer = "return=representation",
) {
  const res = await fetch(base + path, {
    method,
    headers: { ...headers, "content-type": type, Prefer: prefer },
    body: data instanceof ArrayBuffer ? data : JSON.stringify(data),
  });
  if (!res.ok) {
    console.error("Supabase operation", method, res.status);
    throw Error("Service error");
  }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
const db = (path: string, method?: string, data?: unknown, prefer?: string) =>
  service("/rest/v1/" + path, method, data, "application/json", prefer);
function pathFor(path: string) {
  if (!/^[a-z0-9_.-]{1,220}$/i.test(path) || path.includes(".."))
    throw Error("Invalid path");
  return "/storage/v1/object/" + bucket + "/" + path;
}
export async function trusted(req: Request) {
  const path = req.headers.get("x-object");
  if (path) {
    const bytes = await req.arrayBuffer();
    if (!bytes.byteLength || bytes.byteLength > 24000000) return reply({}, 413);
    await service(
      pathFor(path),
      "POST",
      bytes,
      req.headers.get("content-type") || "application/octet-stream",
    );
    return reply({ ok: true });
  }
  const { table, query, method, data, op, file, prefer } = await req.json();
  if (op === "init") {
    const buckets = await service("/storage/v1/bucket");
    const existing = buckets.find((b: { id: string }) => b.id === bucket);
    if (existing?.public) throw Error("Public bucket");
    if (!existing)
      await service("/storage/v1/bucket", "POST", {
        name: bucket,
        id: bucket,
        public: false,
        file_size_limit: 24000000,
      });
    return reply({ ok: true });
  }
  if (op === "sign") {
    pathFor(file);
    const signed = await service(
      "/storage/v1/object/sign/" + bucket + "/" + file,
      "POST",
      { expiresIn: 600 },
    );
    return reply({ url: base + "/storage/v1" + signed.signedURL });
  }
  if (op === "remove") {
    pathFor(file);
    await service("/storage/v1/object/" + bucket, "DELETE", {
      prefixes: [file],
    });
    return reply({ ok: true });
  }
  if (op === "page")
    return reply(await db("rpc/cs_page", "POST", { opts: data }));
  if (op === "limit") return reply(await db("rpc/cs_allow", "POST", data));
  if (op === "dispatch") {
    await db("rpc/cs_dispatch", "POST", {});
    return reply({ ok: true });
  }
  if (!["cs_users", "cs_sessions", "cs_uploads", "cs_calls"].includes(table))
    return reply({}, 400);
  return reply(
    await db(table + "?" + new URLSearchParams(query), method, data, prefer),
  );
}
export async function ingest(req: Request, phone: boolean) {
  const token = req.headers.get("authorization")?.slice(7) || "";
  if (!/^[a-f0-9]{64}$/.test(token)) return reply({}, 401);
  const hash = await digest(token);
  const now = new Date().toISOString();
  let user,
    title,
    client = "";
  if (phone) {
    const [match] = await db(
      "cs_users?select=id,admin&password=not.is.null&device=eq." + hash,
      "PATCH",
      { last_seen: now },
    );
    if (!match) return reply({}, 401);
    user = match;
    if (req.headers.get("x-check") === "1") return reply({ ok: true });
  } else {
    const [upload] = await db(
      "cs_uploads?digest=eq." + hash + "&expires=gt." + now,
      "DELETE",
    );
    if (!upload) return reply({}, 401);
    [user] = await db(
      "cs_users?select=id,admin&password=not.is.null&id=eq." + upload.uid,
    );
    if (!user) return reply({}, 403);
    title = upload.title;
    client = upload.client;
  }
  const ext = (
    title ? title.split(".").pop() : req.headers.get("x-extension")
  )?.toLowerCase();
  const length = Number(req.headers.get("content-length"));
  if (typeof mime[ext] !== "string" || !length || length > 24000000)
    return reply({ error: "Unsupported file or size. Maximum 24 MB." }, 413);
  const bytes = await req.arrayBuffer();
  if (bytes.byteLength !== length) return reply({}, 400);
  const id = phone
    ? "android-" + (user.admin ? "" : user.id + "-") + (await sha(bytes))
    : crypto.randomUUID();
  if (phone && (await db("cs_calls?select=id&id=eq." + id)).length)
    return reply({ id }, 202);
  const path = crypto.randomUUID() + "." + ext;
  await service(pathFor(path), "POST", bytes, mime[ext]);
  try {
    await db("cs_calls", "POST", {
      id,
      path,
      owner: user.id,
      client,
      mime: mime[ext],
      title:
        title ||
        "Phone call " + now.slice(0, 16).replace("T", " ") + " UTC." + ext,
    });
  } catch (error) {
    await service("/storage/v1/object/" + bucket, "DELETE", {
      prefixes: [path],
    });
    throw error;
  }
  if (phone)
    await db("cs_users?id=eq." + user.id, "PATCH", { last_upload: now });
  await db("rpc/cs_dispatch", "POST", {}).catch(() => {});
  return reply({ id }, 202);
}
