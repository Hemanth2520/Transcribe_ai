import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { collect } from "./lib/importer.mjs";
import { project } from "./lib/relay.mjs";
test("Supabase URL restrictions", () => {
  assert.equal(
    project("https://abcdefghijklmnopqrst.supabase.co"),
    "abcdefghijklmnopqrst",
  );
  assert.throws(() => project("https://other.example"));
  assert.throws(() => project("https://abcdefghijklmnopqrst.supabase.co/user"));
});
test("Recordings stay in the inbox on write failure or truncation", async () => {
  const audio = Buffer.from("synthetic recording");
  const name = createHash("sha256").update(audio).digest("hex") + ".wav";
  const files = [{ name, created: new Date().toISOString() }];
  let removed = false,
    fail = true,
    short = true;
  const db = {
    call: {
      upsert: async () => {
        if (fail) throw Error("disk full");
      },
    },
  };
  const send = async (_, action) => {
    if (action === "list") return { files };
    if (action === "fetch") return short ? audio.subarray(0, 3) : audio;
    if (action === "ack") removed = true;
  };
  await assert.rejects(collect(db, "test", send), /Incomplete/);
  assert.equal(removed, false);
  short = false;
  await assert.rejects(collect(db, "test", send), /disk full/);
  assert.equal(removed, false);
  fail = false;
  await collect(db, "test", send);
  assert.equal(removed, true);
});
