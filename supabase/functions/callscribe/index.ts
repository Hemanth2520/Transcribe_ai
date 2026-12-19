// Deploy the version generated in Phone sync. It contains only a verifier.
const verifier = "WEBSITE_KEY_DIGEST";
const previous: string = "PREVIOUS_KEY_DIGEST".length === 64 ? "PREVIOUS_KEY_DIGEST" : verifier;
const storage = Deno.env.get("SUPABASE_URL") + "/storage/v1";
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const headers = { "X-CallScribe": "ok", "Cache-Control": "no-store" };
const respond = (value: unknown, status = 200) =>
  Response.json(value, { status, headers });
const hash = async (data: BufferSource) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
const encode = (x: string) => new TextEncoder().encode(x);
async function store(
  path: string,
  method = "GET",
  data?: unknown,
  optional = false,
) {
  const raw = data instanceof ArrayBuffer;
  const response = await fetch(storage + path, {
    method,
    headers: {
      apikey: service!,
      Authorization: "Bearer " + service,
      "Content-Type": raw ? "application/octet-stream" : "application/json",
      "x-upsert": "true",
    },
    body: raw ? data : JSON.stringify(data),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    if (
      optional &&
      (response.status === 404 ||
        Number(error.statusCode) === 404 ||
        error.error === "not_found" ||
        error.code === "NoSuchKey" ||
        error.code === "NoSuchBucket")
    )
      return null;
    throw Error("Storage request failed");
  }
  return response;
}
function inbox(verifier: string) {
  const bucket = "callscribe-" + verifier.slice(0, 16);
  async function record(filename: string, fields: Record<string, unknown>) {
    const response = await fetch(
      Deno.env.get("SUPABASE_URL") + "/rest/v1/callscribe_recordings",
      {
        method: "POST",
        headers: {
          apikey: service!,
          Authorization: "Bearer " + service,
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates,return=minimal",
        },
        body: JSON.stringify({ bucket, filename, ...fields }),
      },
    );
    if (!response.ok) throw Error("Recording table unavailable");
  }
  const object = "/object/" + bucket + "/";
  async function read(path: string) {
    const response = await store(object + path, "GET", undefined, true);
    return response?.json();
  }
  async function handle(req: Request) {
    if (req.method !== "POST" || !service || verifier.length !== 64)
      return respond({}, 403);
    const auth = req.headers.get("authorization") || "";
    if (!/^Bearer [a-f0-9]{64}$/.test(auth)) return respond({}, 401);
    const digest = await hash(encode(auth.slice(7)));
    const op = req.headers.get("x-operation");
    if (op) {
      if (digest !== verifier) return respond({}, 401);
      const body = await req.json();
      const owner = body.owner ?? "";
      if (
        typeof owner !== "string" ||
        (owner && !/^[0-9a-f-]{36}$/.test(owner))
      )
        return respond({}, 400);
      const root = owner ? "agents/" + owner + "/" : "";
      if (op === "capabilities") return respond({ agentPhones: true });

      if (op === "setup") {
        const existing = await store(
          "/bucket/" + bucket,
          "GET",
          undefined,
          true,
        );
        if (!existing)
          await store("/bucket", "POST", {
            id: bucket,
            name: bucket,
            public: false,
            file_size_limit: 24000000,
          });
        const settings = await (await store("/bucket/" + bucket))!.json();
        if (settings.public !== false) return respond({}, 403);
        if (!(await read(root + "device.json")))
          await store(object + root + "device.json", "POST", { digest: null });
        const table = await fetch(
          Deno.env.get("SUPABASE_URL") +
            "/rest/v1/callscribe_recordings?select=status&limit=0",
          {
            headers: { apikey: service!, Authorization: "Bearer " + service },
          },
        );
        if (!table.ok)
          return respond({ error: "Recording table unavailable" }, 503);
        return respond({ bucket });
      }
      if (op === "pair" || op === "disconnect") {
        if (op === "pair" && !/^[a-f0-9]{64}$/.test(body.digest))
          return respond({}, 400);
        if (owner && op === "pair")
          await store(object + "routes/" + body.digest + ".json", "POST", {
            owner,
          });
        await store(object + root + "device.json", "POST", {
          digest: op === "pair" ? body.digest : null,
        });
        return respond({ ok: true });
      }
      if (op === "list") {
        const files = await (await store("/object/list/" + bucket, "POST", {
          prefix: root + "inbox/",
          limit: 10,
          sortBy: { column: "created_at", order: "asc" },
        }))!.json();
        const device = await read(root + "device.json");
        const check = device?.digest
          ? await read("seen/" + device.digest + ".json")
          : null;
        return respond({
          files: files.map((f: { name: string; created_at: string }) => ({
            name: f.name,
            created: f.created_at,
          })),
          seen: check?.time,
          digest: device?.digest,
        });
      }
      if (!/^[a-f0-9]{64}\.(aac|acc|amr|mp3|m4a|mp4|wav|webm)$/.test(body.name))
        return respond({}, 400);
      if (op === "fetch")
        return new Response(
          (await store(object + root + "inbox/" + body.name))!.body,
          {
            headers,
          },
        );
      if (op === "ack") {
        await record(root + body.name, {
          imported_at: new Date().toISOString(),
        });
        await store("/object/" + bucket, "DELETE", {
          prefixes: [root + "inbox/" + body.name],
        });
        return respond({ ok: true });
      }
      return respond({}, 400);
    }
    let root = "";
    if ((await read("device.json"))?.digest !== digest) {
      const route = await read("routes/" + digest + ".json");
      if (!route?.owner) return respond({}, 401);
      root = "agents/" + route.owner + "/";
      if ((await read(root + "device.json"))?.digest !== digest)
        return respond({}, 401);
    }
    if (req.headers.get("x-check") === "1") {
      await store(object + "seen/" + digest + ".json", "POST", {
        time: new Date().toISOString(),
      });
      return respond({ ok: true });
    }
    const ext = req.headers.get("x-extension") || "";
    const length = Number(req.headers.get("content-length"));
    if (
      !/^(aac|acc|amr|mp3|m4a|mp4|wav|webm)$/.test(ext) ||
      length < 1 ||
      length > 24000000
    )
      return respond({}, 413);
    const audio = await req.arrayBuffer();
    if (audio.byteLength !== length) return respond({}, 400);
    const name = (await hash(audio)) + "." + ext;
    await store(object + root + "inbox/" + name, "POST", audio);
    await record(root + name, { size_bytes: length });
    return respond({ ok: true }, 202);
  }
  return handle;
}
const activeInbox = inbox(verifier);
const previousInbox = inbox(previous);
async function route(req: Request) {
  // Authentication failures leave the request body untouched.
  const result = await activeInbox(req);
  return result.status === 401 && previous !== verifier
    ? previousInbox(req)
    : result;
}
Deno.serve((req: Request) =>
  route(req).catch(() => respond({ error: "Storage unavailable" }, 502)),
);
