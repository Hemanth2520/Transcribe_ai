import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { runInNewContext } from "node:vm";

test("Private bucket, distinct app and website keys, upload, import and revocation", async () => {
  const website = randomBytes(32).toString("hex"),
    phone = randomBytes(32).toString("hex");
  const hash = (x) => createHash("sha256").update(x).digest("hex");
  const code = readFileSync(
    "supabase/functions/callscribe/index.ts",
    "utf8",
  ).replace("WEBSITE_KEY_DIGEST", hash(website));
  let handler, bucket;
  const files = new Map(),
    records = [];
  const fetch = async (url, { method, body }) => {
    const path = new URL(url).pathname.replace("/storage/v1", "");
    if (path === "/rest/v1/callscribe_recordings") {
      if (body) records.push(JSON.parse(body));
      return Response.json([]);
    }
    if (path === "/bucket" && method === "POST") {
      bucket = JSON.parse(body);
      assert.equal(bucket.public, false);
      return Response.json(bucket);
    }
    if (path.startsWith("/bucket/"))
      return bucket
        ? Response.json(bucket)
        : Response.json({ statusCode: 404 }, { status: 400 });
    if (path.startsWith("/object/list/"))
      return Response.json(
        [...files.keys()]
          .filter((k) => k.startsWith(JSON.parse(body).prefix))
          .map((k) => ({ name: k.slice(JSON.parse(body).prefix.length) })),
      );
    if (method === "DELETE") {
      for (const key of JSON.parse(body).prefixes) files.delete(key);
      return Response.json({});
    }
    const key = path.split("/").slice(3).join("/");
    if (method === "POST") {
      files.set(key, body);
      return Response.json({});
    }
    return files.has(key)
      ? new Response(files.get(key))
      : Response.json({}, { status: 404 });
  };
  runInNewContext(stripTypeScriptTypes(code), {
    Request,
    Response,
    crypto,
    TextEncoder,
    Uint8Array,
    ArrayBuffer,
    fetch,
    Deno: {
      env: { get: () => "https://stub.invalid" },
      serve: (f) => (handler = f),
    },
  });
  const call = (key, op, data = {}, headers = {}) =>
    handler(
      new Request("https://stub.invalid", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + key,
          ...(op ? { "x-operation": op } : {}),
          ...headers,
        },
        body: op ? JSON.stringify(data) : data,
      }),
    );
  assert.equal((await call(phone, "setup")).status, 401);
  assert.equal((await call(website, "setup")).status, 200);
  assert.equal(
    (await call(website, "pair", { digest: hash(phone) })).status,
    200,
  );
  assert.equal((await call(phone, "list")).status, 401);
  assert.equal((await call(phone, null, "", { "x-check": "1" })).status, 200);
  const data = Buffer.from("test audio");
  assert.equal(
    (
      await call(phone, null, data, {
        "content-length": String(data.length),
        "x-extension": "wav",
      })
    ).status,
    202,
  );
  const { files: list, seen } = await (await call(website, "list")).json();
  assert.ok(seen);
  assert.equal(list.length, 1);
  assert.equal(
    await (await call(website, "fetch", list[0])).text(),
    "test audio",
  );
  assert.equal((await call(website, "ack", list[0])).status, 200);
  assert.equal(records[0].size_bytes, data.length);
  assert.equal(records[1].filename, records[0].filename);
  assert.ok(records[1].imported_at);
  assert.equal((await (await call(website, "list")).json()).files.length, 0);
  const owner = "13245768-0000-4000-8000-123456789abc";
  const agent = randomBytes(32).toString("hex");
  assert.equal(
    (await call(website, "pair", { owner, digest: hash(agent) })).status,
    200,
  );
  for (const ext of ["aac", "amr", "acc"]) {
    assert.equal(
      (
        await call(agent, null, data, {
          "content-length": String(data.length),
          "x-extension": ext,
        })
      ).status,
      202,
    );
  }
  assert.equal(
    (await (await call(website, "list", { owner })).json()).files.length,
    3,
  );
  assert.equal((await (await call(website, "list")).json()).files.length, 0);
  assert.equal((await call(website, "disconnect", { owner })).status, 200);
  assert.equal((await call(agent, null, "", { "x-check": "1" })).status, 401);
  assert.equal((await call(phone, null, "", { "x-check": "1" })).status, 200);
  assert.equal((await call(website, "disconnect")).status, 200);
  assert.equal((await call(phone, null, "", { "x-check": "1" })).status, 401);
});
