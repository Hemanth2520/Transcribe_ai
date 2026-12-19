import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { randomUUID, createHash } from "node:crypto";
globalThis.accountStore = new DatabaseSync(":memory:");
const { accounts, phoneSlot, scope, describe } =
  await import("./lib/accounts.mjs");
const { collect } = await import("./lib/importer.mjs");

test("Identical AMR recordings stay private to each agent and are deduplicated per account", async () => {
  const people = ["Admin", "Alice", "Bob"].map((name, i) => {
    const user = { id: randomUUID(), admin: Number(i === 0), name };
    accounts
      .prepare("INSERT INTO users(id,name,password,admin) VALUES(?,?,?,?)")
      .run(user.id, name, Buffer.alloc(1), user.admin);
    return user;
  });
  assert.equal(phoneSlot(people[0]).id, 1);
  assert.notEqual(phoneSlot(people[1]).id, phoneSlot(people[2]).id);
  const rows = new Map();
  const db = {
    call: { upsert: async ({ create }) => rows.set(create.id, create) },
  };
  const audio = Buffer.from("audio");
  const name = createHash("sha256").update(audio).digest("hex") + ".amr";
  for (const person of [people[1], people[2], people[1]]) {
    await collect(
      db,
      "test",
      async (_, op, body) => {
        assert.equal(body.owner, person.id);
        if (op === "list")
          return { files: [{ name, created: new Date().toISOString() }] };
        if (op === "fetch") return audio;
        assert.equal(op, "ack");
      },
      phoneSlot(person).owner,
    );
  }
  assert.equal(rows.size, 2);
  for (const user of people.slice(1)) {
    const ids = scope(user).id.in;
    assert.equal(ids.length, 1);
    const row = rows.get(ids[0]);
    assert.equal(row.mime, "audio/amr");
    assert.equal(describe([row])[0].agent, user.name);
  }
});
