import { NextResponse, after } from "next/server";
import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
  scrypt,
} from "node:crypto";
import { promisify } from "node:util";
import { bridge } from "../../../cloud/bridge.mjs";
import { transcribe } from "../../../cloud/transcribe.mjs";
export const maxDuration = 300;
const base = process.env.CALLSCRIBE_SUPABASE_URL;
const { db, call, endpoint } = bridge(base, process.env.CALLSCRIBE_CLOUD_KEY);
const random = () => randomBytes(32).toString("hex");
const hash = (x) => createHash("sha256").update(x).digest("hex");
const derive = (password, salt) =>
  promisify(scrypt)(password, salt, 64, {
    N: 131072,
    r: 8,
    p: 1,
    maxmem: 192 * 1024 * 1024,
  });
const reply = (body, status = 200) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private,no-store" },
  });
const fail = (error = "Sign in required", status = 401) =>
  reply({ error }, status);
const token = (req) => hash(req.cookies.get("cs_session")?.value || "");
const eq = (x) => "eq." + x;
const by = (id) => ({ id: eq(id) });
const fields = "id,name,login,admin";
const uuid = (x) => typeof x === "string" && /^[a-f0-9-]{36}$/.test(x);
async function userFor(req) {
  if (!req.cookies.get("cs_session")) return null;
  const [s] = await db("cs_sessions", {
    digest: eq(token(req)),
    expires: "gt." + new Date().toISOString(),
    select: "uid",
  });
  if (!s) return null;
  return (
    (
      await db("cs_users", {
        ...by(s.uid),
        password: "not.is.null",
        select: fields,
      })
    )[0] || null
  );
}
async function state(user) {
  const users = user?.admin
    ? (
        await db("cs_users", {
          select: fields + ",password",
          order: "name.asc",
        })
      ).map(({ password, ...u }) => ({ ...u, disabled: !password }))
    : [];
  return reply({ user, users, setup: false });
}
async function account(req, user, b) {
  if (req.method === "GET") return state(user);
  if (req.method !== "POST" || req.headers.get("x-account") !== "1")
    return fail();
  const { action, password, name, id } = b;
  if (action === "logout") {
    await db("cs_sessions", { digest: eq(token(req)) }, "DELETE");
    const r = reply({ ok: true });
    r.cookies.delete("cs_session");
    return r;
  }
  if (action === "revoke" && user?.admin && uuid(id)) {
    await db("cs_users", { ...by(id), admin: "eq.false" }, "PATCH", {
      device: null,
      password: null,
    });
    if (id !== user.id) await db("cs_sessions", { uid: eq(id) }, "DELETE");
    return state(user);
  }
  const login = typeof b.login === "string" ? b.login.trim().toLowerCase() : "";
  if (
    !login ||
    login.length > 100 ||
    typeof password !== "string" ||
    password.length > 256
  )
    return fail("Invalid credentials", 400);
  const filter = { login: eq('"' + login.replace(/["\\]/g, "\\$&") + '"') };
  if (action === "add" && user?.admin) {
    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 60 ||
      password.length < 12
    )
      return fail("Enter a name and at least 12 password characters.", 400);
    if ((await db("cs_users", { ...filter, select: "id" })).length)
      return fail("Login already taken", 409);
    const salt = random();
    await db("cs_users", {}, "POST", {
      login,
      name: name.trim(),
      salt,
      password: (await derive(password, salt)).toString("hex"),
    });
    return state(user);
  }
  if (action !== "login") return fail();
  const [row] = await db("cs_users", filter);
  if (!row?.password) return fail("Incorrect login or password.");
  const active = Date.parse(row.until_at) > Date.now();
  if (active && row.failures >= 8)
    return fail("Try again in ten minutes.", 429);
  const updated = await db(
    "cs_users",
    { ...by(row.id), failures: eq(row.failures), password: "not.is.null" },
    "PATCH",
    {
      failures: active ? row.failures + 1 : 1,
      until_at: active ? row.until_at : new Date(Date.now() + 600000),
    },
  );
  if (!updated.length) return fail("Try again.", 429);
  if (
    !timingSafeEqual(
      await derive(password, row.salt),
      Buffer.from(row.password, "hex"),
    )
  )
    return fail("Incorrect login or password.");
  await db("cs_users", by(row.id), "PATCH", { failures: 0, until_at: null });
  const secret = random();
  await db("cs_sessions", {}, "POST", { digest: hash(secret), uid: row.id });
  const r = await state({
    id: row.id,
    name: row.name,
    login: row.login,
    admin: row.admin,
  });
  r.cookies.set("cs_session", secret, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: 43200,
  });
  return r;
}
async function handle(req, ctx) {
  if (!base || !process.env.CALLSCRIBE_CLOUD_KEY)
    return fail("Cloud service is not configured", 503);
  const { resource } = await ctx.params;
  const b = req.method === "GET" ? {} : await req.json().catch(() => null);
  if (!b) return fail("Expected JSON.", 400);
  if (resource === "process" && req.method === "POST") {
    if (
      !uuid(b.ticket) ||
      typeof b.id !== "string" ||
      !/^[\w-]{1,160}$/.test(b.id)
    )
      return fail();
    const [job] = await db(
      "cs_calls",
      { ...by(b.id), ticket: eq(b.ticket), status: "eq.Queued" },
      "PATCH",
      { status: "Processing", dispatched: new Date() },
    );
    if (!job) return fail();
    after(() => transcribe(job, call, db));
    return reply({ ok: true }, 202);
  }
  if (
    req.method !== "GET" &&
    (!req.headers.get("content-type")?.includes("application/json") ||
      req.headers.get("sec-fetch-site") === "cross-site" ||
      (req.headers.get("origin") &&
        req.headers.get("origin") !== "https://" + req.headers.get("host")))
  )
    return fail();
  const user = await userFor(req);
  if (resource === "account") return account(req, user, b);
  if (!user) return fail();
  if (resource === "phone") {
    if (req.method === "GET") {
      const [p] = await db("cs_users", {
        ...by(user.id),
        select: "device,last_seen,last_upload",
      });
      return reply({
        cloud: true,
        endpoint: base + "/functions/v1/callscribe",
        phone: p.device
          ? { lastSeen: p.last_seen, lastUpload: p.last_upload }
          : null,
      });
    }
    if (req.method !== "POST" || !["pair", "disconnect"].includes(b.action))
      return fail();
    const secret = b.action === "pair" ? random() : null;
    await db("cs_users", by(user.id), "PATCH", {
      device: secret ? hash(secret) : null,
      last_seen: null,
      last_upload: null,
    });
    return reply({ token: secret });
  }
  if (resource !== "calls") return fail("Not found", 404);
  const scope = user.admin ? {} : { owner: eq(user.id) };
  const q = req.nextUrl.searchParams;
  if (req.method === "GET" && q.has("models"))
    return reply({
      enabled: { deepgram: !!process.env.DEEPGRAM_API_KEY },
      defaultProvider: "deepgram",
      cloud: true,
    });
  const id = req.method === "GET" ? q.get("audio") : b.id;
  if (id != null && (typeof id !== "string" || !/^[\w-]{1,160}$/.test(id)))
    return fail("Invalid call", 400);
  if (req.method === "GET") {
    if (id) {
      const [row] = await db("cs_calls", {
        ...scope,
        ...by(id),
        select: "path",
      });
      if (!row) return fail("Missing call", 404);
      const { url } = await call({ op: "sign", file: row.path });
      return new Response(null, {
        status: 302,
        headers: { Location: url, "Cache-Control": "private,no-store" },
      });
    }
    const rows = await db("cs_calls", {
      ...scope,
      order: "created.desc",
      select:
        "id,title,status,created,client,starred,mime,provider,result,error,cs_users(name)",
    });
    return reply(
      rows.map(({ cs_users, ...r }) => ({ ...r, agent: cs_users.name })),
    );
  }
  if (req.method === "POST") {
    if (typeof b.title !== "string" || !b.title || b.provider !== "deepgram")
      return fail("Select Deepgram and a recording.", 400);
    const secret = random();
    await db("cs_uploads", {}, "POST", {
      uid: user.id,
      digest: hash(secret),
      title: b.title.slice(-180),
      client: String(b.client || "").slice(0, 80),
    });
    return reply({ endpoint, token: secret });
  }
  if (req.method !== "PATCH" || !id) return fail();
  const filter = { ...scope, ...by(id) };
  if (b.remove) {
    const [row] = await db("cs_calls", filter, "DELETE");
    if (row) await call({ op: "remove", file: row.path });
  } else if (b.retry) {
    await db("cs_calls", { ...filter, status: "eq.Failed" }, "PATCH", {
      provider: "deepgram",
      status: "Queued",
      attempts: 0,
      dispatched: null,
      error: null,
      ticket: randomUUID(),
    });
    await call({ op: "dispatch" });
  } else if (typeof b.starred === "boolean")
    await db("cs_calls", filter, "PATCH", { starred: b.starred });
  return reply({ ok: true });
}
async function route(req, ctx) {
  try {
    return await handle(req, ctx);
  } catch {
    return fail("Cloud service unavailable. Try again.", 502);
  }
}
export { route as GET, route as POST, route as PATCH };
