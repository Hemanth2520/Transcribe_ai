import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  validAudio,
  corrected,
  exportText,
  listOptions,
} from "./lib/calls.mjs";
import { accountChange, passwordKey } from "./lib/security.mjs";
globalThis.accountStore = new DatabaseSync(":memory:");
const { accounts } = await import("./lib/accounts.mjs");
const { summaries, changeCall } = await import("./lib/local.mjs");
const result = {
  duration: 10,
  turns: [{ text: "hello", speaker: 1, start: 0 }],
  actions: ["test"],
};
test("server pagination, owner, search, details and versioned edits", () => {
  accounts.exec(
    "ATTACH DATABASE ':memory:' AS library;CREATE TABLE library.Call(id text,title text,created int,starred int,status text,provider text,result text);INSERT INTO users(id,name) VALUES('a','Agent')",
  );
  for (let n = 0; n < 24; n++) {
    accounts
      .prepare("insert into library.Call values(?,?,?,0,'Ready','test',?)")
      .run("c" + n, "x.mp3", 100 + n, JSON.stringify(result));
    accounts
      .prepare("insert into ownership values(?,?,'')")
      .run("c" + n, n === 23 ? "b" : "a");
  }
  const user = { id: "a" };
  const page = (q) => summaries(listOptions(new URLSearchParams(q), user));
  const first = page("agent=b&q=hello");
  assert.equal(first.rows.length, 20);
  assert.equal(first.rows[0].id, "c22");
  assert.equal(first.rows[0].duration, 10);
  assert(!("result" in first.rows[0]));
  assert.equal(page("page=1").rows.length, 3);
  assert.equal(page("from=120&to=122").rows.length, 2);
  const patch = {
    id: "c22",
    version: "",
    edit: true,
    title: "updated.mp3",
    client: "new",
    turns: { 0: "correction" },
    labels: { 1: "Agent" },
  };
  assert(!changeCall({ id: "b" }, patch));
  assert(changeCall(user, patch));
  assert(!changeCall(user, patch));
  assert.equal(page("q=correction").rows.length, 1);
  assert.equal(page("q=new").rows.length, 1);
});
test("task identity, supported extensions and subtitles", () => {
  const task = { index: 0, text: "test", checked: true };
  const row = { status: "Ready", result };
  assert(corrected(row, { task, version: "" }).result.completed[0]);
  assert.equal(
    corrected(row, { task: { ...task, text: "changed" }, version: "" }),
    null,
  );
  assert(validAudio("file.AMR"));
  assert(!validAudio("file.mp3.exe"));
  assert.match(exportText(result, "srt"), /00:00:10,000/);
  assert.match(exportText(result, "vtt"), /^WEBVTT/);
  assert.match(exportText(result, "csv"), /Speaker 1/);
});
test("only administrators can restore users and own password requires proof", async () => {
  const admin = { admin: true, id: "a" },
    agent = { id: "b", login: "b", password: null };
  const b = { action: "restore", password: "hello world!" };
  assert.equal(await accountChange(agent, agent, b), null);
  const restored = await accountChange(admin, agent, b);
  assert.equal(
    (await passwordKey(b.password, restored.salt)).toString("hex"),
    restored.password,
  );
  assert.equal(
    await accountChange(
      agent,
      { ...agent, ...restored },
      { ...b, action: "password", current: "bad" },
    ),
    null,
  );
});
