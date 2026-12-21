import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { transcribe } from "./cloud/transcribe.mjs";
registerHooks({
  resolve(spec, ctx, next) {
    return next(spec === "next/server" ? "next/server.js" : spec, ctx);
  },
  load(url, ctx, next) {
    if (url.endsWith(".jsx"))
      return {
        format: "module",
        source: readFileSync(new URL(url), "utf8"),
        shortCircuit: true,
      };
    return next(url, ctx);
  },
});
Object.assign(process.env, {
  CALLSCRIBE_CLOUD_KEY: "fixture",
  CALLSCRIBE_SUPABASE_URL: "https://example.invalid",
  DEEPGRAM_API_KEY: "test",
  CALLSCRIBE_AI_NOTES: "0",
  CALLSCRIBE_DISPATCH_SECRET: "x".repeat(40),
});
const route = await import("./app/cloud/[resource]/route.jsx");
const { NextRequest } = await import("next/server.js");
const id = "10000000-0000-4000-8000-000000000000";
test("cloud sessions, scoping, retry, deletion and ticket validation", async (t) => {
  const seen = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const p = JSON.parse(init.body);
    seen.push(p);
    return Response.json(
      p.table === "cs_sessions"
        ? [{ uid: id }]
        : p.table === "cs_users"
          ? [{ id, admin: false }]
          : p.table === "cs_calls"
            ? [{ path: "test", cs_users: { name: "Agent" } }]
            : [],
    );
  });
  const run = (method, body, query = "", cookie = true, resource = "calls") =>
    route[method](
      new NextRequest("https://example.invalid/cloud/" + resource + query, {
        method,
        body: JSON.stringify(body),
        headers: {
          "content-type": "application/json",
          cookie: cookie ? "cs_session=test" : "",
        },
      }),
      { params: { resource } },
    );
  assert.equal((await run("GET", undefined, "", false)).status, 401);
  assert.equal(
    (await run("POST", { id, ticket: id }, "", false, "process")).status,
    401,
  );
  assert.equal(seen.length, 0);
  assert.equal((await run("GET", undefined, "?agent=other")).status, 200);
  assert.equal(seen.at(-1).op, "page");
  assert.equal(seen.at(-1).data.owner, id);
  assert.equal((await run("GET", undefined, "?id=" + id)).status, 200);
  assert.equal(
    (await run("POST", { title: "bad.exe", provider: "deepgram" })).status,
    400,
  );
  assert.equal(
    (await run("PATCH", { id, retry: true, provider: "deepgram" })).status,
    200,
  );
  assert.equal(seen.at(-2).query.status, "eq.Failed");
  assert.equal(seen.at(-1).op, "dispatch");
  assert.equal((await run("PATCH", { id, remove: true })).status, 200);
  assert.equal(seen.at(-2).method, "DELETE");
  assert.equal(seen.at(-1).op, "remove");
  for (const p of seen.filter((x) => x.table === "cs_calls"))
    assert.equal(p.query.owner, "eq." + id);
});
const sample = {
  metadata: { duration: 2 },
  results: {
    utterances: [{ start: 0, speaker: 0, language: "hi", transcript: "hello" }],
  },
};
for (const [mime, data, expected] of [
  ["audio/amr", sample, "Ready"],
  ["audio/aac", sample, "Ready"],
  ["audio/mpeg", {}, "invalid transcript"],
  ["audio/mpeg", { ...sample, results: { utterances: [] } }, "No speech"],
  ["audio/amr", sample, "converted audio"],
  ["audio/aac", sample, "convert the recording"],
]) {
  test(mime + " " + expected, async (t) => {
    let saved,
      uploaded,
      removed,
      converted = false;
    t.mock.method(globalThis, "fetch", async (url) =>
      url === "audio" ? new Response("bytes") : Response.json(data),
    );
    await transcribe(
      { id, ticket: id, path: "original", mime, title: "file.amr" },
      async (p, path) => {
        if (p.op === "sign") return { url: "audio" };
        if (p.op === "remove") removed = p.file;
        if (path) uploaded = path;
      },
      async (table, query, method, patch) => {
        if (!patch) return [{ path: "original" }];
        if (patch.path && expected === "converted audio") throw Error();
        saved = patch;
        return [patch];
      },
      async () => {
        converted = true;
        if (expected === "convert the recording") throw Error();
        return Buffer.from("mp3");
      },
    );
    if (expected === "Ready") {
      assert.ok(converted);
      assert.equal(removed, "original");
      assert.deepEqual(saved.result.languages, ["hi"]);
      assert.equal(saved.status, "Ready");
    } else {
      assert.equal(saved.status, "Failed");
      assert.ok(saved.error.includes(expected), saved.error);
      if (expected === "converted audio") {
        assert.match(uploaded, /\.mp3$/);
        assert.equal(removed, uploaded);
      }
    }
  });
}

import { spawnSync } from "node:child_process";
import { normalizeAudio, ffmpeg } from "./lib/audio.mjs";
test("actual FFmpeg decodes AMR-NB and AAC to MP3", async () => {
  const aac = spawnSync(ffmpeg, [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=0.4",
    "-c:a",
    "aac",
    "-f",
    "adts",
    "pipe:1",
  ]);
  assert.equal(aac.status, 0, aac.stderr?.toString());
  const frame = Buffer.concat([Buffer.from([4]), Buffer.alloc(12)]);
  const amr = Buffer.concat([Buffer.from("#!AMR\n"), ...Array(20).fill(frame)]);
  for (const data of [amr, aac.stdout]) {
    const mp3 = await normalizeAudio(data);
    assert.ok(mp3.length > 100);
    assert.ok(mp3.subarray(0, 3).toString() === "ID3" || mp3[0] === 255);
  }
});
